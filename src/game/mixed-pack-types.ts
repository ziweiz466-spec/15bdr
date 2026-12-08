/**
 * V5.2 1+3 混搭卡包与商店角色卡包类型定义与档位元配置（默认全收 + 单向不可逆回收）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import type { SeededRngStream } from '../core/rng';
import type { CardCraftKind, MemberRarity } from '../content/types';
import type { RewardRarity } from './reward-pool';
import type { RunNodeKind } from './run-room-types';

export type MixedPackTier = 'common' | 'select' | 'master' | 'character';

/** V5.2 槽位状态：拆包默认 kept（收入），点击回收后不可逆置为 recycled */
export type MixedPackSlotState = 'kept' | 'recycled';

export type MixedPackSlot =
  | {
      slotIndex: number;
      kind: 'member';
      memberDefId: string;
      rarity: MemberRarity;
      state?: MixedPackSlotState;
      recycleGold?: number;
    }
  | {
      slotIndex: number;
      kind: 'card';
      cardId: string;
      craft?: CardCraftKind;
      state?: MixedPackSlotState;
      recycleGold?: number;
    };

export interface MixedPackPayload {
  tier: MixedPackTier;
  opened: boolean;
  resolved: boolean;
  isFloor1FirstBattle?: boolean;
  guaranteeRoleRarity?: 'R_OR_SR' | 'R_PLUS';
  slots: MixedPackSlot[];
  keptCardIds?: string[];
  keptMemberDefId?: string | null;
  recycledGoldTotal?: number;
  pickedSlotIndex?: number | null;
  replacedSlotIndex?: number | null;
  replacedMemberDefId?: string | null;
  abandoned?: boolean;
  abandonBonusGold?: number;
  resultSummary?: string;
}

/** V5.2 商店 3 档卡包基础售价（白银 55 / 黄金 85 / 角色卡包 50，含盲盒指南全回收补助亦严格防套利） */
export const MIXED_PACK_SHOP_PRICES: Readonly<Record<'common' | 'select' | 'character', number>> = {
  common: 55,
  select: 85,
  character: 50,
};

export interface MixedPackTierMeta {
  id: MixedPackTier;
  name: string;
  english: string;
  desc: string;
  memberCount: number;
  cardCount: number;
  allowExtraCardRelic: boolean;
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
    name: '白银卡包',
    english: 'SILVER 1+3',
    desc: '1 名乐手 + 3 张卡牌 · 默认全收，可单向回收换金',
    memberCount: 1,
    cardCount: 3,
    allowExtraCardRelic: true,
    memberWeights: { N: 65, R: 25, SR: 8, SSR: 2, UR: 0 },
    minMemberRarity: 'N',
    cardWeights: { common: 75, uncommon: 23, rare: 2 },
    craftRate: 0.08,
    craftWeights: { foil: 70, emboss: 20, holo: 10 },
  },
  select: {
    id: 'select',
    name: '黄金卡包',
    english: 'GOLD 1+3',
    desc: '1 名乐手 + 3 张卡牌 · 保底 ≥1 进阶+，25% 工艺率',
    memberCount: 1,
    cardCount: 3,
    allowExtraCardRelic: true,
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
    english: 'MASTER 1+3',
    desc: '1 名 R+ 乐手 + 3 张卡牌 · 必含稀有与工艺',
    memberCount: 1,
    cardCount: 3,
    allowExtraCardRelic: true,
    memberWeights: { N: 0, R: 45, SR: 38, SSR: 17, UR: 0 },
    minMemberRarity: 'R',
    cardWeights: { common: 20, uncommon: 50, rare: 30 },
    craftRate: 0.5,
    craftWeights: { foil: 25, emboss: 25, holo: 30, full_art: 20 },
    guaranteeRareCard: true,
    guaranteeCraftCard: true,
  },
  character: {
    id: 'character',
    name: '角色卡包',
    english: 'SCOUT PACK',
    desc: '固定产出 1 名 R+ 候选乐手 · 共享双保底与冷落降权',
    memberCount: 1,
    cardCount: 0,
    allowExtraCardRelic: false,
    memberWeights: { N: 0, R: 55, SR: 33, SSR: 12, UR: 0 },
    minMemberRarity: 'R',
    cardWeights: { common: 100, uncommon: 0, rare: 0 },
    craftRate: 0,
    craftWeights: {},
  },
};

export const ORDINARY_GOLD_UPGRADE_CHANCE = 0.15;

export function resolveMixedPackTierForNode(
  nodeKind: RunNodeKind,
  rng?: SeededRngStream,
  floor = 1,
): MixedPackTier {
  if (nodeKind === 'boss') return 'master';
  if (nodeKind === 'elite' || nodeKind === 'elite_headliner') return 'select';
  if (nodeKind === 'battle_hard') return 'select';
  if (rng && floor > 1 && rng.next() < ORDINARY_GOLD_UPGRADE_CHANCE) return 'select';
  return 'common';
}
