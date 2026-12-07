/**
 * V5.1 5 选 1 混搭卡包生成器与新双保底状态机（D-032 终版定稿）
 * 交互结算动作拆至 ./mixed-pack-actions.ts，严守 350 行红线。
 * 纯逻辑模块，严禁依赖 DOM / 浏览器 API / Math.random。
 */
import { ALL_MEMBERS, CARD_BY_ID, PHASE1_CARDS } from '../content/catalog';
import type { CardCraftKind, CardDef, MemberDef, MemberRarity } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import { createDefaultCharPity } from './char-pack';
import { RARITY_ORDER, RARITY_RANK } from './member-roster';
import {
  abandonMixedPack,
  inspectMixedPackSlot,
  openMixedPack,
  pickMixedPackSlot,
  type MixedPackSlotCheck,
  type PickMixedPackResult,
} from './mixed-pack-actions';
import type { MixedPackPayload, MixedPackSlot, MixedPackTier } from './mixed-pack-types';
import { getRelicPackCraftRateBonus, getRelicPackExtraCardCount } from './relic-helpers';
import { getGeneralRewardPool, pickWeightedUniqueCard, type RewardRarity } from './reward-pool';
import type { CharPackPityState, RunNodeKind, RunState } from './run-types';

export {
  abandonMixedPack,
  inspectMixedPackSlot,
  openMixedPack,
  pickMixedPackSlot,
  type MixedPackPayload,
  type MixedPackSlot,
  type MixedPackSlotCheck,
  type MixedPackTier,
  type PickMixedPackResult,
};

/** V5.1 商店混搭卡包基础售价（普通 45 金 / 精选 80 金） */
export const MIXED_PACK_SHOP_PRICES: Readonly<Record<'common' | 'select', number>> = {
  common: 45,
  select: 80,
};

export interface MixedPackTierMeta {
  id: MixedPackTier;
  name: string;
  english: string;
  desc: string;
  secondMemberChance: number;
  memberWeights: Record<MemberRarity, number>;
  minMemberRarity: MemberRarity;
  cardWeights: Record<RewardRarity, number>;
  craftRate: number;
  craftWeights: Partial<Record<CardCraftKind, number>>;
  guaranteeUncommonPlusCard?: boolean;
  guaranteeRareCard?: boolean;
  guaranteeCraftCard?: boolean;
}

export const MIXED_PACK_TIER_META: Readonly<Record<MixedPackTier, MixedPackTierMeta>> = {
  common: {
    id: 'common',
    name: '普通混搭包',
    english: 'STREET MIX',
    desc: '5 选 1 混搭 · 1–2 名乐手 + 卡牌 · 零回收金',
    secondMemberChance: 0.25,
    memberWeights: { N: 65, R: 25, SR: 8, SSR: 2, UR: 0 },
    minMemberRarity: 'N',
    cardWeights: { common: 75, uncommon: 23, rare: 2 },
    craftRate: 0.08,
    craftWeights: { foil: 70, emboss: 20, holo: 10 },
  },
  select: {
    id: 'select',
    name: '精选混搭包',
    english: 'TOUR SELECT',
    desc: '5 选 1 混搭 · 60% 双乐手 · 卡牌必出 ≥1 进阶+',
    secondMemberChance: 0.6,
    memberWeights: { N: 35, R: 35, SR: 22, SSR: 8, UR: 0 },
    minMemberRarity: 'N',
    cardWeights: { common: 45, uncommon: 45, rare: 10 },
    craftRate: 0.25,
    craftWeights: { foil: 40, emboss: 25, holo: 25, full_art: 10 },
    guaranteeUncommonPlusCard: true,
  },
  master: {
    id: 'master',
    name: '黑金典藏包',
    english: 'MASTER MIX',
    desc: '5 选 1 典藏 · 2 名 R+ 乐手 + 3 张卡牌（必含稀有与工艺）',
    secondMemberChance: 1.0,
    memberWeights: { N: 0, R: 45, SR: 38, SSR: 17, UR: 0 },
    minMemberRarity: 'R',
    cardWeights: { common: 20, uncommon: 50, rare: 30 },
    craftRate: 0.5,
    craftWeights: { foil: 25, emboss: 25, holo: 30, full_art: 20 },
    guaranteeRareCard: true,
    guaranteeCraftCard: true,
  },
};

export function resolveMixedPackTierForNode(nodeKind: RunNodeKind): MixedPackTier {
  if (nodeKind === 'boss') return 'master';
  if (nodeKind === 'battle_hard' || nodeKind === 'elite' || nodeKind === 'elite_headliner') return 'select';
  return 'common';
}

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

function pickMemberWithFallback(
  targetRarity: MemberRarity,
  minRarity: MemberRarity,
  pool: readonly MemberDef[],
  usedIds: ReadonlySet<string>,
  rng: SeededRngStream,
): MemberDef | null {
  const minRank = RARITY_RANK[minRarity];
  const targetRank = Math.max(minRank, RARITY_RANK[targetRarity]);
  for (let rank = targetRank; rank >= minRank; rank -= 1) {
    const r = RARITY_ORDER[rank]!;
    const candidates = pool.filter((m) => m.rarity === r && !usedIds.has(m.id));
    if (candidates.length > 0) return rng.pick(candidates);
  }
  for (let rank = targetRank + 1; rank < RARITY_ORDER.length; rank += 1) {
    const r = RARITY_ORDER[rank]!;
    const candidates = pool.filter((m) => m.rarity === r && !usedIds.has(m.id));
    if (candidates.length > 0) return rng.pick(candidates);
  }
  const anyUnused = pool.filter((m) => !usedIds.has(m.id));
  return anyUnused.length > 0 ? rng.pick(anyUnused) : pool.length > 0 ? rng.pick(pool) : null;
}

export interface GenerateMixedPackOptions {
  cardPool?: readonly CardDef[];
  memberPool?: readonly MemberDef[];
  isBattleReward?: boolean;
  isFloor1FirstBattle?: boolean;
  guaranteeRoleRarity?: 'R_OR_SR' | 'R_PLUS';
}

/** 确定性生成 V5.1 5 选 1（或盲盒指南 6 选 1）混搭卡包并推进新双保底 */
export function generateMixedPack(
  state: Partial<Pick<RunState, 'relicIds' | 'charPity'>>,
  tier: MixedPackTier,
  rng: SeededRngStream,
  opts?: GenerateMixedPackOptions,
): MixedPackPayload {
  const meta = MIXED_PACK_TIER_META[tier];
  const ownedRelics = state.relicIds ?? [];
  const memberPool = opts?.memberPool ?? ALL_MEMBERS;
  const generalCards = getGeneralRewardPool(opts?.cardPool ?? PHASE1_CARDS);
  const pity: CharPackPityState = state.charPity ?? createDefaultCharPity();

  const totalSlots = 5 + getRelicPackExtraCardCount(ownedRelics);
  const memberCount = meta.secondMemberChance >= 1 ? 2 : rng.next() < meta.secondMemberChance ? 2 : 1;
  const cardCount = Math.max(1, totalSlots - memberCount);

  // V5.1 新双保底：连 4 包未见 SR+ → 第 5 包必升格 SR+(80/20)；前 6 包未见 SSR → 第 7 包起每包 +8%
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

    const picked = pickMemberWithFallback(rolled, slotMin, memberPool, usedMemberIds, rng);
    if (!picked) continue;
    usedMemberIds.add(picked.id);
    slots.push({ slotIndex: slots.length, kind: 'member', memberDefId: picked.id, rarity: picked.rarity });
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
    };
    cardSlots.push(slot);
    slots.push(slot);
  }
  if (meta.guaranteeCraftCard && cardSlots.length > 0 && !cardSlots.some((c) => Boolean(c.craft))) {
    cardSlots[cardSlots.length - 1]!.craft = rollCraftKind(meta.craftWeights, rng);
  }

  return {
    tier,
    opened: false,
    resolved: false,
    isFloor1FirstBattle: opts?.isFloor1FirstBattle,
    guaranteeRoleRarity: opts?.guaranteeRoleRarity,
    slots,
    pickedSlotIndex: null,
    replacedSlotIndex: null,
    abandoned: false,
    abandonBonusGold: 0,
  };
}
