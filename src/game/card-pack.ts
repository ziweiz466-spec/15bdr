/**
 * V5.0 通用卡牌包引擎（普通演出包 50金 / 精选巡演包 85金 / 黑金典藏包）、5 包稀有大保底与逐卡回收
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
import { getGeneralRewardPool, pickWeightedUniqueCard, type RewardRarity } from './reward-pool';
import { recordHistoryNote } from './run-history';
import type { RunController } from './run-state';
import type {
  CardPackPayload,
  CardPackPityState,
  RewardCardOption,
  RunCardOrigin,
  RunNodeKind,
  RunState,
} from './run-types';

export const PACK_PRICES: Readonly<Record<'common' | 'select', number>> = {
  common: 50,
  select: 85,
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
    desc: '28 张通用卡池 · 3% 工艺率 · 保底 ≥1 进阶+ · 5 包稀有大保底',
    rarityWeights: { common: 65, uncommon: 29, rare: 6 },
    craftRate: 0.03,
    craftWeights: { foil: 75, emboss: 25 },
    guaranteeUncommonPlus: true,
  },
  select: {
    name: '精选巡演包',
    english: 'TOUR SELECT',
    desc: '必出 ≥1 进阶以上 · 10% 工艺率 · 共享 5 包稀有大保底',
    rarityWeights: { common: 25, uncommon: 53, rare: 22 },
    craftRate: 0.1,
    craftWeights: { foil: 50, emboss: 20, holo: 20, full_art: 10 },
    guaranteeUncommonPlus: true,
  },
  master: {
    name: '黑金典藏包',
    english: 'MASTER BOX',
    desc: '保底 ≥1 稀有 · 22% 工艺率',
    rarityWeights: { common: 0, uncommon: 55, rare: 45 },
    craftRate: 0.22,
    craftWeights: { foil: 25, emboss: 20, holo: 30, full_art: 25 },
    guaranteeRare: true,
  },
};

/** V5.2 卡牌基础回收价（普通 5 / 进阶 10 / 稀有 18，千局防套利校准） */
export const RECYCLE_BASE_GOLD: Readonly<Record<RewardRarity, number>> = {
  common: 5,
  uncommon: 10,
  rare: 18,
};

export function createDefaultCardPity(): CardPackPityState {
  return { packsSinceRare: 0 };
}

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
        : rarity === 'common'
          ? RECYCLE_BASE_GOLD.common
          : 0;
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

/** 确定性生成 V5.0 通用卡牌包（纯 28 张通用卡池、包内小保底、5 包全局稀有大保底、黑金双保底） */
export function generateCardPack(
  state: Partial<Pick<RunState, 'relicIds' | 'cardPity' | 'rarePityBonus'>>,
  tier: CardPackTier,
  rng: SeededRngStream,
  options?: { cardPool?: readonly CardDef[]; isBattleReward?: boolean },
): CardPackPayload {
  const cardPool = options?.cardPool ?? PHASE1_CARDS;
  const ownedRelics = state.relicIds ?? [];
  const meta = PACK_TIER_META[tier];
  const cardCount = 3 + getRelicPackExtraCardCount(ownedRelics);
  const generalPool = getGeneralRewardPool(cardPool);

  const pity: CardPackPityState = state.cardPity ?? {
    packsSinceRare: Math.floor((state.rarePityBonus ?? 0) / 4),
  };
  const hardRarePity = pity.packsSinceRare >= 4;
  const pityBonusPct = Math.min(20, Math.max(0, pity.packsSinceRare * 4));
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
    const isThirdOrLast = i === 2 || i === cardCount - 1;
    const isLastSlot = i === cardCount - 1;
    const hasRare = cards.some((c) => CARD_BY_ID.get(c.cardId)?.rarity === 'rare');
    const hasUncommonPlus = cards.some((c) => {
      const r = CARD_BY_ID.get(c.cardId)?.rarity;
      return r === 'uncommon' || r === 'rare';
    });

    const needRareNow = (Boolean(meta.guaranteeRare) || hardRarePity) && isLastSlot && !hasRare;
    const needUncommonPlusNow = Boolean(meta.guaranteeUncommonPlus) && isThirdOrLast && !hasUncommonPlus;
    const slotWeights: Record<RewardRarity, number> = needRareNow
      ? { common: 0, uncommon: 0, rare: 100 }
      : needUncommonPlusNow
        ? { common: 0, uncommon: 75, rare: 25 }
        : baseWeights;

    const prismWeight = (c: CardDef) => (c.color === 'prism' ? 0.6 : 1);
    const picked = pickWeightedUniqueCard(generalPool, usedIds, slotWeights, rng, prismWeight);
    if (!picked) continue;
    usedIds.add(picked.id);

    const craft: CardCraftKind | undefined =
      rng.next() < craftRate ? rollCraftKind(meta.craftWeights, rng) : undefined;

    cards.push({
      cardId: picked.id,
      slotIndex: i as 0 | 1 | 2 | 3,
      slotKind: 'general',
      craft,
      recycleGold: calcCardRecycleGold(picked.rarity, craft, ownedRelics),
      decision: 'keep',
    });
  }

  // 黑金包或 5 包大保底兜底：必出 ≥1 张稀有
  if (
    (meta.guaranteeRare || hardRarePity) &&
    cards.length > 0 &&
    !cards.some((c) => CARD_BY_ID.get(c.cardId)?.rarity === 'rare')
  ) {
    const rareCand = pickWeightedUniqueCard(generalPool, usedIds, { common: 0, uncommon: 0, rare: 100 }, rng, (c) => (c.color === 'prism' ? 0.6 : 1));
    if (rareCand) {
      const target = cards[0]!;
      target.cardId = rareCand.id;
      target.recycleGold = calcCardRecycleGold(rareCand.rarity, target.craft, ownedRelics);
    }
  }
  // 黑金典藏包硬双保底：必出 ≥1 工艺
  if (meta.guaranteeCraft && cards.length > 0 && !cards.some((c) => Boolean(c.craft))) {
    const target = cards[cards.length - 1]!;
    const craft = rollCraftKind(meta.craftWeights, rng);
    target.craft = craft;
    const def = CARD_BY_ID.get(target.cardId);
    target.recycleGold = calcCardRecycleGold(def?.rarity ?? 'common', craft, ownedRelics);
  }

  // 更新 V5.0 全局 5 包稀有大保底计数
  const gotRare = cards.some((c) => CARD_BY_ID.get(c.cardId)?.rarity === 'rare');
  pity.packsSinceRare = gotRare ? 0 : pity.packsSinceRare + 1;
  state.cardPity = pity;
  state.rarePityBonus = pity.packsSinceRare * 4;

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
  for (const card of pack.cards) {
    if (card.decision === null) card.decision = 'keep';
  }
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
  return pack.opened && !pack.confirmed;
}

export function confirmCardPackAllocation(
  run: RunController,
  pack: CardPackPayload,
  origin: RunCardOrigin,
  nodeKind?: RunNodeKind,
): { ok: boolean; reason?: string; keptCount: number; recycledGold: number } {
  if (!pack.opened) return { ok: false, reason: '请先撕开卡包', keptCount: 0, recycledGold: 0 };
  if (pack.confirmed) return { ok: false, reason: '该卡包已完成分配', keptCount: 0, recycledGold: 0 };

  let recycledGold = 0;
  const keptCardIds: string[] = [];
  for (const card of pack.cards) {
    if (card.decision === 'recycle') {
      recycledGold += card.recycleGold ?? RECYCLE_BASE_GOLD.common;
    } else {
      card.decision = 'keep';
      const def = CARD_BY_ID.get(card.cardId);
      run.addCardToDeck(card.cardId, {
        origin,
        acquiredFloor: run.state.floor,
        craft: card.craft,
        permRetain: card.craft === 'emboss' && !def?.retain ? true : undefined,
      });
      keptCardIds.push(card.cardId);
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
