/**
 * D-026 TCG 分档卡包（普通演出包 / 精选巡演包 / 黑金典藏包）、保底、工艺出货与逐卡回收逻辑
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import { CARD_BY_ID, PHASE1_CARDS } from '../content/catalog';
import type { CardCraftKind, CardDef, CardPackTier } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import { getCardCraftRecycleBonus } from './crafts';
import {
  getRelicPackCraftRateBonus,
  getRelicPackExtraCardCount,
  getRelicPackRecycleGoldBonus,
} from './relics';
import { getGeneralRewardPool, getUnlockedExclusivePool, pickWeightedUniqueCard, type RewardRarity } from './reward-pool';
import { recordHistoryNote } from './run-history';
import type { RunController } from './run-state';
import type { CardPackPayload, RewardCardOption, RunCardOrigin, RunNodeKind, RunState } from './run-types';

export const PACK_PRICES: Readonly<Record<'common' | 'select', number>> = {
  common: 55,
  select: 95,
};

export const PACK_TIER_META: Readonly<
  Record<
    CardPackTier,
    {
      name: string;
      english: string;
      desc: string;
      rarityWeights: Record<RewardRarity, number>;
      craftRate: number;
      craftWeights: Partial<Record<CardCraftKind, number>>;
      guaranteeUncommonPlus?: boolean;
      guaranteeRare?: boolean;
      guaranteeCraft?: boolean;
    }
  >
> = {
  common: {
    name: '普通演出包',
    english: 'STREET PACK',
    desc: '基础卡池 · 8% 工艺率 · 计入稀有保底',
    rarityWeights: { common: 65, uncommon: 30, rare: 5 },
    craftRate: 0.08,
    craftWeights: { foil: 70, emboss: 20, holo: 10 },
  },
  select: {
    name: '精选巡演包',
    english: 'TOUR SELECT',
    desc: '必出 ≥1 进阶以上 · 28% 工艺率',
    rarityWeights: { common: 30, uncommon: 48, rare: 22 },
    craftRate: 0.28,
    craftWeights: { foil: 40, emboss: 25, holo: 25, full_art: 10 },
    guaranteeUncommonPlus: true,
  },
  master: {
    name: '黑金典藏包',
    english: 'MASTER BOX',
    desc: '必出 ≥1 稀有 + ≥1 工艺 · 50% 工艺率',
    rarityWeights: { common: 0, uncommon: 55, rare: 45 },
    craftRate: 0.5,
    craftWeights: { foil: 25, emboss: 25, holo: 30, full_art: 20 },
    guaranteeRare: true,
    guaranteeCraft: true,
  },
};

export const RECYCLE_BASE_GOLD: Readonly<Record<RewardRarity, number>> = {
  common: 8,
  uncommon: 16,
  rare: 35,
};

export function resolvePackTierForNode(nodeKind: RunNodeKind): CardPackTier {
  if (nodeKind === 'boss' || nodeKind === 'elite_headliner') return 'master';
  if (nodeKind === 'battle_hard' || nodeKind === 'elite') return 'select';
  return 'common';
}

export function calcCardRecycleGold(
  rarity: string,
  craft: CardCraftKind | undefined,
  ownedRelicIds: readonly string[],
): number {
  const base =
    rarity === 'rare'
      ? RECYCLE_BASE_GOLD.rare
      : rarity === 'uncommon'
        ? RECYCLE_BASE_GOLD.uncommon
        : RECYCLE_BASE_GOLD.common;
  return base + getCardCraftRecycleBonus(craft) + getRelicPackRecycleGoldBonus(ownedRelicIds);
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

/** 确定性生成分档卡包（含 2+1 隔离、周边盲盒指南+1张、Rare Pity、手作贴膜套装与黑金双保底） */
export function generateCardPack(
  state: Pick<RunState, 'members'> & Partial<Pick<RunState, 'relicIds' | 'rarePityBonus'>>,
  tier: CardPackTier,
  rng: SeededRngStream,
  options?: { cardPool?: readonly CardDef[]; isBattleReward?: boolean },
): CardPackPayload {
  const cardPool = options?.cardPool ?? PHASE1_CARDS;
  const ownedRelics = state.relicIds ?? [];
  const meta = PACK_TIER_META[tier];
  const cardCount = 3 + getRelicPackExtraCardCount(ownedRelics); // 默认 3 张，周边盲盒指南 4 张
  const generalPool = getGeneralRewardPool(cardPool);
  const { hasLv2Member, pool: exclusivePool } = getUnlockedExclusivePool(state.members, cardPool);

  const pityBonusPct = Math.max(0, state.rarePityBonus ?? 0);
  const baseWeights: Record<RewardRarity, number> = {
    common: Math.max(0, meta.rarityWeights.common - pityBonusPct),
    uncommon: meta.rarityWeights.uncommon,
    rare: meta.rarityWeights.rare + pityBonusPct,
  };
  const craftRate = Math.min(
    0.95,
    meta.craftRate + (options?.isBattleReward ? getRelicPackCraftRateBonus(ownedRelics) : 0),
  );

  const usedIds = new Set<string>();
  const cards: RewardCardOption[] = [];

  for (let i = 0; i < cardCount; i += 1) {
    const isLastSlot = i === cardCount - 1;
    let picked: CardDef | null = null;
    let slotKind: RewardCardOption['slotKind'] = 'general';
    let ownerMemberId: string | undefined;
    let fallbackReason: RewardCardOption['fallbackReason'];

    // 保底策略：最后 1 格若尚缺保底稀有度，强制提升权重
    const needRareNow =
      Boolean(meta.guaranteeRare) &&
      isLastSlot &&
      !cards.some((c) => CARD_BY_ID.get(c.cardId)?.rarity === 'rare');
    const needUncommonPlusNow =
      Boolean(meta.guaranteeUncommonPlus) &&
      isLastSlot &&
      !cards.some((c) => {
        const r = CARD_BY_ID.get(c.cardId)?.rarity;
        return r === 'uncommon' || r === 'rare';
      });
    const slotWeights: Record<RewardRarity, number> = needRareNow
      ? { common: 0, uncommon: 0, rare: 100 }
      : needUncommonPlusNow
        ? { common: 0, uncommon: 70, rare: 30 }
        : baseWeights;

    if (isLastSlot && exclusivePool.length > 0) {
      picked = pickWeightedUniqueCard(exclusivePool, usedIds, slotWeights, rng);
      if (picked) {
        slotKind = 'exclusive';
        ownerMemberId = picked.ownerMemberId;
      }
    }
    if (!picked) {
      picked = pickWeightedUniqueCard(generalPool, usedIds, slotWeights, rng);
      if (isLastSlot) {
        slotKind = 'exclusive_fallback';
        fallbackReason = hasLv2Member ? 'empty_exclusive_pool' : 'no_lv2_member';
      }
    }
    if (!picked) continue;
    usedIds.add(picked.id);

    const craft: CardCraftKind | undefined =
      rng.next() < craftRate ? rollCraftKind(meta.craftWeights, rng) : undefined;

    cards.push({
      cardId: picked.id,
      slotIndex: i as 0 | 1 | 2 | 3,
      slotKind,
      ownerMemberId,
      fallbackReason,
      craft,
      recycleGold: calcCardRecycleGold(picked.rarity, craft, ownedRelics),
      decision: null,
    });
  }

  // 黑金典藏包双保底：必出 ≥1 稀有 + ≥1 工艺
  if (meta.guaranteeRare && cards.length > 0 && !cards.some((c) => CARD_BY_ID.get(c.cardId)?.rarity === 'rare')) {
    const rareCand = pickWeightedUniqueCard(generalPool, usedIds, { common: 0, uncommon: 0, rare: 100 }, rng);
    if (rareCand) {
      const target = cards[0]!;
      target.cardId = rareCand.id;
      target.recycleGold = calcCardRecycleGold(rareCand.rarity, target.craft, ownedRelics);
    }
  }
  if (meta.guaranteeCraft && cards.length > 0 && !cards.some((c) => Boolean(c.craft))) {
    const target = cards[cards.length - 1]!;
    const craft = rollCraftKind(meta.craftWeights, rng);
    target.craft = craft;
    const def = CARD_BY_ID.get(target.cardId);
    target.recycleGold = calcCardRecycleGold(def?.rarity ?? 'common', craft, ownedRelics);
  }

  // 更新全局 Rare Pity（每出 1 张非稀有 +2%，出稀有归零）
  if ('rarePityBonus' in state || true) {
    let nextPity = state.rarePityBonus ?? 0;
    for (const c of cards) {
      if (CARD_BY_ID.get(c.cardId)?.rarity === 'rare') nextPity = 0;
      else nextPity = Math.min(40, nextPity + 2);
    }
    (state as { rarePityBonus?: number }).rarePityBonus = nextPity;
  }

  return {
    tier,
    opened: false,
    confirmed: false,
    cards,
    recycledGoldTotal: 0,
    keptCardIds: [],
  };
}

export function openCardPack(pack: CardPackPayload): boolean {
  if (pack.opened) return false;
  pack.opened = true;
  return true;
}

export function setPackCardDecision(
  pack: CardPackPayload,
  slotIndex: number,
  decision: 'keep' | 'recycle',
): boolean {
  if (!pack.opened || pack.confirmed) return false;
  const card = pack.cards.find((c) => c.slotIndex === slotIndex);
  if (!card) return false;
  card.decision = decision;
  return true;
}

export function recycleAllPackCards(pack: CardPackPayload): boolean {
  if (!pack.opened || pack.confirmed) return false;
  for (const card of pack.cards) card.decision = 'recycle';
  return true;
}

export function isPackReadyToConfirm(pack: CardPackPayload): boolean {
  return pack.opened && !pack.confirmed && pack.cards.every((c) => c.decision === 'keep' || c.decision === 'recycle');
}

export function confirmCardPackAllocation(
  run: RunController,
  pack: CardPackPayload,
  origin: RunCardOrigin,
  nodeKind?: RunNodeKind,
): { ok: boolean; reason?: string; keptCount: number; recycledGold: number } {
  if (!pack.opened) return { ok: false, reason: '请先撕开卡包', keptCount: 0, recycledGold: 0 };
  if (pack.confirmed) return { ok: false, reason: '该卡包已完成分配', keptCount: 0, recycledGold: 0 };
  if (!isPackReadyToConfirm(pack)) {
    return { ok: false, reason: '请为每张卡牌选择「收入卡组」或「回收换金」', keptCount: 0, recycledGold: 0 };
  }

  let recycledGold = 0;
  const keptCardIds: string[] = [];
  for (const card of pack.cards) {
    if (card.decision === 'keep') {
      const def = CARD_BY_ID.get(card.cardId);
      run.addCardToDeck(card.cardId, {
        origin,
        acquiredFloor: run.state.floor,
        craft: card.craft,
        permRetain: card.craft === 'emboss' && !def?.retain ? true : undefined,
      });
      keptCardIds.push(card.cardId);
    } else if (card.decision === 'recycle') {
      recycledGold += card.recycleGold ?? 8;
    }
  }
  if (recycledGold > 0) run.addGold(recycledGold);

  pack.confirmed = true;
  pack.recycledGoldTotal = recycledGold;
  pack.keptCardIds = keptCardIds;
  const label = PACK_TIER_META[pack.tier].name;
  recordHistoryNote(
    run.state,
    `拆封${label}：收入 ${keptCardIds.length} 张卡，回收 +${recycledGold} 金币`,
    nodeKind,
  );
  return { ok: true, keptCount: keptCardIds.length, recycledGold };
}
