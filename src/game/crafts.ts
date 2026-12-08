/**
 * D-026 卡牌工艺（4 种）与角色轻工艺（2 种）纯逻辑定义与数值结算
 * 严禁依赖 DOM 或浏览器 API。
 */
import type { CardCraftKind, MemberCraftKind } from '../content/types';
import type { CardInstance } from './battle-types';

export interface CardCraftMeta {
  id: CardCraftKind;
  name: string;
  badge: string;
  desc: string;
  flatScore: number;
  baseMult: number;
  grantsRetain?: boolean;
  grantsPutSelfBackstage?: boolean;
  alreadyRetainFlatScore?: number;
  recycleBonusGold: number;
}

export const CARD_CRAFT_META: Readonly<Record<CardCraftKind, CardCraftMeta>> = {
  foil: {
    id: 'foil',
    name: '闪膜',
    badge: '✦ 闪膜',
    desc: '基本分 +5',
    flatScore: 5,
    baseMult: 0,
    recycleBonusGold: 4,
  },
  emboss: {
    id: 'emboss',
    name: '浮雕',
    badge: '◆ 浮雕',
    desc: '赋予「保留」',
    flatScore: 0,
    baseMult: 0,
    grantsRetain: true,
    recycleBonusGold: 6,
  },
  holo: {
    id: 'holo',
    name: '全息',
    badge: '❖ 全息',
    desc: '打出后投入后台',
    flatScore: 0,
    baseMult: 0,
    grantsPutSelfBackstage: true,
    recycleBonusGold: 6,
  },
  full_art: {
    id: 'full_art',
    name: '出框',
    badge: '★ 出框',
    desc: '演奏倍率 +0.25',
    flatScore: 0,
    baseMult: 0.25,
    recycleBonusGold: 12,
  },
};

export interface MemberCraftMeta {
  id: MemberCraftKind;
  name: string;
  badge: string;
  desc: string;
  permBaseScore: number;
}

export const MEMBER_CRAFT_META: Readonly<Record<MemberCraftKind, MemberCraftMeta>> = {
  prism_standee: {
    id: 'prism_standee',
    name: '流麻立牌',
    badge: '✦ 流麻',
    desc: '本局基础能力值永久 +2',
    permBaseScore: 2,
  },
  full_art_stage: {
    id: 'full_art_stage',
    name: '出框海报',
    badge: '★ 海报',
    desc: '本局基础能力值永久 +3',
    permBaseScore: 3,
  },
};

export function isCardCraftKind(value: string | undefined): value is CardCraftKind {
  return value === 'foil' || value === 'emboss' || value === 'holo' || value === 'full_art';
}

export function getCardCraftMeta(craft: string | undefined): CardCraftMeta | null {
  return isCardCraftKind(craft) ? CARD_CRAFT_META[craft] : null;
}

export function getCardCraftRecycleBonus(craft: string | undefined): number {
  return getCardCraftMeta(craft)?.recycleBonusGold ?? 0;
}

export function getMemberCraftBaseBonus(craft: MemberCraftKind | undefined): number {
  return craft ? MEMBER_CRAFT_META[craft].permBaseScore : 0;
}

/** 计算一张工艺卡触发时提供的基本分与全队倍率加成（若与原卡效果重叠则以原卡优先，不做额外补偿） */
export function getCardCraftTriggerBonus(
  card: Pick<CardInstance, 'craft' | 'nativeRetain'>,
): { flatScore: number; baseMult: number; label: string } | null {
  const meta = getCardCraftMeta(card.craft);
  if (!meta) return null;
  const flatScore = meta.flatScore;
  const baseMult = meta.baseMult;
  if (flatScore === 0 && baseMult === 0) return null;
  return { flatScore, baseMult, label: meta.name };
}
