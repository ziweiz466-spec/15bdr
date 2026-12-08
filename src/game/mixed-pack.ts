/**
 * V5.2 1+3 混搭卡包与商店角色卡包生成器（含双保底、3 乐队入池过滤与冷落降权潜规则）
 * 配置拆至 ./mixed-pack-types.ts，结算拆至 ./mixed-pack-actions.ts & ./mixed-pack-inspect.ts，严守 350 行红线。
 * 纯逻辑模块，严禁依赖 DOM / 浏览器 API / Math.random。
 */
import { ALL_MEMBERS, CARD_BY_ID, PHASE1_CARDS } from '../content/catalog';
import type { CardCraftKind, CardDef, MemberDef, MemberRarity } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import { calcCardRecycleGold } from './card-pack';
import { createDefaultCharPity } from './char-pack';
import {
  getMemberRecycleGold,
  RARITY_ORDER,
  RARITY_RANK,
  SHUNNED_MEMBER_WEIGHT,
} from './member-roster';
import {
  abandonMixedPack,
  confirmMixedPack,
  getSlotRecycleGold,
  inspectMixedPackSlot,
  openMixedPack,
  previewMixedPack,
  recycleMixedPackSlot,
  type ConfirmMixedPackOptions,
  type ConfirmMixedPackResult,
  type MixedPackPreview,
  type MixedPackSlotCheck,
  type RecycleMixedPackSlotResult,
} from './mixed-pack-actions';
import {
  MIXED_PACK_SHOP_PRICES,
  MIXED_PACK_TIER_META,
  resolveMixedPackTierForNode,
  type MixedPackPayload,
  type MixedPackSlot,
  type MixedPackSlotState,
  type MixedPackTier,
  type MixedPackTierMeta,
} from './mixed-pack-types';
import { getRelicPackCraftRateBonus, getRelicPackExtraCardCount } from './relic-helpers';
import { getGeneralRewardPool, pickWeightedUniqueCard, type RewardRarity } from './reward-pool';
import type { CharPackPityState, RunState } from './run-types';

export {
  abandonMixedPack,
  confirmMixedPack,
  getSlotRecycleGold,
  inspectMixedPackSlot,
  MIXED_PACK_SHOP_PRICES,
  MIXED_PACK_TIER_META,
  openMixedPack,
  previewMixedPack,
  recycleMixedPackSlot,
  resolveMixedPackTierForNode,
  type ConfirmMixedPackOptions,
  type ConfirmMixedPackResult,
  type MixedPackPayload,
  type MixedPackPreview,
  type MixedPackSlot,
  type MixedPackSlotCheck,
  type MixedPackSlotState,
  type MixedPackTier,
  type MixedPackTierMeta,
  type RecycleMixedPackSlotResult,
};

function rollWeightedRarity(weights: Record<MemberRarity, number>, rng: SeededRngStream): MemberRarity {
  const entries = (Object.entries(weights) as [MemberRarity, number][]).filter(([, w]) => w > 0);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let r = rng.next() * total;
  for (const [rarity, w] of entries) {
    r -= w;
    if (r <= 0) return rarity;
  }
  return entries[entries.length - 1]?.[0] ?? 'R';
}

function rollCraftKind(weights: Partial<Record<CardCraftKind, number>>, rng: SeededRngStream): CardCraftKind {
  const entries = (Object.entries(weights) as [CardCraftKind, number][]).filter(([, w]) => w > 0);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rng.next() * total;
  for (const [k, w] of entries) {
    r -= w;
    if (r <= 0) return k;
  }
  return entries[entries.length - 1]?.[0] ?? 'foil';
}

/** 按冷落权重从候选列表加权抽取 1 名角色（全员冷落时仍可兜底正常抽取） */
function pickWeightedMember(
  candidates: readonly MemberDef[],
  shunnedIds: ReadonlySet<string>,
  rng: SeededRngStream,
): MemberDef | null {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0]!;
  let total = 0;
  const weights = candidates.map((m) => {
    const w = shunnedIds.has(m.id) ? SHUNNED_MEMBER_WEIGHT : 1;
    total += w;
    return w;
  });
  if (total <= 0) return rng.pick(candidates);
  let roll = rng.next() * total;
  for (let i = 0; i < candidates.length; i += 1) {
    roll -= weights[i]!;
    if (roll <= 0) return candidates[i]!;
  }
  return candidates[candidates.length - 1]!;
}

function pickMemberWithFallback(
  targetRarity: MemberRarity,
  minRarity: MemberRarity,
  pool: readonly MemberDef[],
  usedIds: ReadonlySet<string>,
  shunnedIds: ReadonlySet<string>,
  rng: SeededRngStream,
): MemberDef | null {
  const minRank = RARITY_RANK[minRarity];
  const targetRank = Math.max(minRank, RARITY_RANK[targetRarity]);
  for (let rank = targetRank; rank >= minRank; rank -= 1) {
    const r = RARITY_ORDER[rank]!;
    const candidates = pool.filter((m) => m.rarity === r && !usedIds.has(m.id));
    if (candidates.length > 0) return pickWeightedMember(candidates, shunnedIds, rng);
  }
  for (let rank = targetRank + 1; rank < RARITY_ORDER.length; rank += 1) {
    const r = RARITY_ORDER[rank]!;
    const candidates = pool.filter((m) => m.rarity === r && !usedIds.has(m.id));
    if (candidates.length > 0) return pickWeightedMember(candidates, shunnedIds, rng);
  }
  const anyUnused = pool.filter((m) => !usedIds.has(m.id));
  if (anyUnused.length > 0) return pickWeightedMember(anyUnused, shunnedIds, rng);
  return pickWeightedMember(pool, shunnedIds, rng);
}

export interface GenerateMixedPackOptions {
  cardPool?: readonly CardDef[];
  memberPool?: readonly MemberDef[];
  /** 可选 3 乐队入池过滤（N 卡路人始终保留） */
  allowedBandIds?: readonly string[];
  isBattleReward?: boolean;
  isFloor1FirstBattle?: boolean;
  guaranteeRoleRarity?: 'R_OR_SR' | 'R_PLUS';
}

/** 确定性生成 V5.2 1+3 混搭包（盲盒指南 1+4）或商店角色卡包（1 枚），推进双保底并执行冷落降权 */
export function generateMixedPack(
  state: Partial<Pick<RunState, 'relicIds' | 'charPity' | 'shunnedMemberIds'>>,
  tier: MixedPackTier,
  rng: SeededRngStream,
  opts?: GenerateMixedPackOptions,
): MixedPackPayload {
  const meta = MIXED_PACK_TIER_META[tier];
  const ownedRelics = state.relicIds ?? [];
  const rawMemberPool = opts?.memberPool ?? ALL_MEMBERS;
  const bandFilter = opts?.allowedBandIds ? new Set(opts.allowedBandIds) : null;
  const memberPool = bandFilter
    ? rawMemberPool.filter((m) => m.rarity === 'N' || bandFilter.has(m.bandId))
    : rawMemberPool;
  const generalCards = getGeneralRewardPool(opts?.cardPool ?? PHASE1_CARDS);
  const pity: CharPackPityState = state.charPity ?? createDefaultCharPity();
  const shunnedSet = new Set(state.shunnedMemberIds ?? []);

  const memberCount = meta.memberCount;
  const cardCount = meta.cardCount > 0
    ? meta.cardCount + (meta.allowExtraCardRelic ? getRelicPackExtraCardCount(ownedRelics) : 0)
    : 0;

  // 双保底：连 4 包未见 SR+ → 第 5 包必升格 SR+(80/20)；前 6 包未见 SSR → 第 7 包起每包 +8%
  const hardSrPlus = pity.packsSinceSrPlus >= 4;
  const softSsrBonusPct = pity.packsSinceSsrPlus >= 6 ? (pity.packsSinceSsrPlus - 5) * 8 : 0;

  const adjustedMemberWeights: Record<MemberRarity, number> = { ...meta.memberWeights };
  if (softSsrBonusPct > 0) {
    let deduct = softSsrBonusPct;
    for (const low of ['N', 'R', 'SR'] as const) {
      const take = Math.min(adjustedMemberWeights[low], deduct);
      adjustedMemberWeights[low] -= take;
      deduct -= take;
    }
    adjustedMemberWeights.SSR += softSsrBonusPct;
  }

  const slots: MixedPackSlot[] = [];
  const usedMemberIds = new Set<string>();
  const wantRorSr = Boolean(opts?.isFloor1FirstBattle) || opts?.guaranteeRoleRarity === 'R_OR_SR';
  const wantRPlus = opts?.guaranteeRoleRarity === 'R_PLUS';

  for (let i = 0; i < memberCount; i += 1) {
    const isLastMember = i === memberCount - 1;
    let rolled = rollWeightedRarity(adjustedMemberWeights, rng);
    let slotMin: MemberRarity = meta.minMemberRarity;

    const hasSrPlus = slots.some((s) => s.kind === 'member' && RARITY_RANK[s.rarity] >= RARITY_RANK.SR);
    const hasRPlus = slots.some((s) => s.kind === 'member' && RARITY_RANK[s.rarity] >= RARITY_RANK.R);
    const hasRorSr = slots.some((s) => s.kind === 'member' && (s.rarity === 'R' || s.rarity === 'SR'));

    if (isLastMember && hardSrPlus && !hasSrPlus) {
      rolled = rng.next() < 0.8 ? 'SR' : 'SSR';
      slotMin = 'SR';
    } else if (isLastMember && wantRorSr && !hasRorSr && !hasSrPlus) {
      rolled = rng.next() < 0.72 ? 'R' : 'SR';
      slotMin = 'R';
    } else if (isLastMember && wantRPlus && !hasRPlus) {
      rolled = 'R';
      slotMin = 'R';
    }

    const picked = pickMemberWithFallback(rolled, slotMin, memberPool, usedMemberIds, shunnedSet, rng);
    if (!picked) continue;
    usedMemberIds.add(picked.id);
    slots.push({
      slotIndex: slots.length,
      kind: 'member',
      memberDefId: picked.id,
      rarity: picked.rarity,
      state: 'kept',
      recycleGold: getMemberRecycleGold(picked.rarity),
    });
  }

  const gotSrPlus = slots.some((s) => s.kind === 'member' && RARITY_RANK[s.rarity] >= RARITY_RANK.SR);
  const gotSsrPlus = slots.some((s) => s.kind === 'member' && RARITY_RANK[s.rarity] >= RARITY_RANK.SSR);
  pity.packsSinceSrPlus = gotSrPlus ? 0 : pity.packsSinceSrPlus + 1;
  pity.packsSinceSsrPlus = gotSsrPlus ? 0 : pity.packsSinceSsrPlus + 1;
  state.charPity = pity;

  const usedCardIds = new Set<string>();
  const craftRate = Math.min(
    0.95,
    meta.craftRate + (opts?.isBattleReward ? getRelicPackCraftRateBonus(ownedRelics) : 0),
  );
  const cardSlots: Extract<MixedPackSlot, { kind: 'card' }>[] = [];
  for (let i = 0; i < cardCount; i += 1) {
    const isLastCard = i === cardCount - 1;
    const hasRare = cardSlots.some((c) => CARD_BY_ID.get(c.cardId)?.rarity === 'rare');
    const hasUncommonPlus = cardSlots.some((c) => {
      const r = CARD_BY_ID.get(c.cardId)?.rarity;
      return r === 'uncommon' || r === 'rare';
    });
    const weights: Record<RewardRarity, number> =
      meta.guaranteeRareCard && isLastCard && !hasRare
        ? { common: 0, uncommon: 0, rare: 100 }
        : meta.guaranteeUncommonPlusCard && isLastCard && !hasUncommonPlus
          ? { common: 0, uncommon: 80, rare: 20 }
          : meta.cardWeights;
    const picked = pickWeightedUniqueCard(generalCards, usedCardIds, weights, rng);
    if (!picked) continue;
    usedCardIds.add(picked.id);
    const craft = rng.next() < craftRate ? rollCraftKind(meta.craftWeights, rng) : undefined;
    const slot: Extract<MixedPackSlot, { kind: 'card' }> = {
      slotIndex: slots.length,
      kind: 'card',
      cardId: picked.id,
      craft,
      state: 'kept',
      recycleGold: calcCardRecycleGold(picked.rarity, craft, ownedRelics),
    };
    cardSlots.push(slot);
    slots.push(slot);
  }
  if (meta.guaranteeCraftCard && cardSlots.length > 0 && !cardSlots.some((c) => Boolean(c.craft))) {
    const target = cardSlots[cardSlots.length - 1]!;
    target.craft = rollCraftKind(meta.craftWeights, rng);
    const def = CARD_BY_ID.get(target.cardId);
    target.recycleGold = calcCardRecycleGold(def?.rarity ?? 'common', target.craft, ownedRelics);
  }

  return {
    tier,
    opened: false,
    resolved: false,
    isFloor1FirstBattle: opts?.isFloor1FirstBattle,
    guaranteeRoleRarity: opts?.guaranteeRoleRarity,
    slots,
    keptCardIds: [],
    keptMemberDefId: null,
    recycledGoldTotal: 0,
    pickedSlotIndex: null,
    replacedSlotIndex: null,
    replacedMemberDefId: null,
    abandoned: false,
    abandonBonusGold: 0,
  };
}
