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
  alreadyRetainFlatScore?: number;
  recycleBonusGold: number;
}

export const CARD_CRAFT_META: Readonly<Record<CardCraftKind, CardCraftMeta>> = {
  foil: {
    id: 'foil',
    name: '闪膜',
    badge: '✦ 闪膜',
    desc: '打出或后台演奏时基本分 +12',
    flatScore: 12,
    baseMult: 0,
    recycleBonusGold: 6,
  },
  emboss: {
    id: 'emboss',
    name: '浮雕',
    badge: '◆ 浮雕',
    desc: '赋予「保留」；已有保留则基本分 +15',
    flatScore: 0,
    baseMult: 0,
    grantsRetain: true,
    alreadyRetainFlatScore: 15,
    recycleBonusGold: 10,
  },
  holo: {
    id: 'holo',
    name: '全息',
    badge: '❖ 全息',
    desc: '打出或后台演奏时全队基础倍率 +0.2',
    flatScore: 0,
    baseMult: 0.2,
    recycleBonusGold: 12,
  },
  full_art: {
    id: 'full_art',
    name: '出框',
    badge: '★ 出框',
    desc: '打出或后台演奏时基本分 +18 且全队倍率 +0.25',
    flatScore: 18,
    baseMult: 0.25,
    recycleBonusGold: 20,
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

/** 计算一张工艺卡触发时提供的基本分与全队倍率加成 */
export function getCardCraftTriggerBonus(
  card: Pick<CardInstance, 'craft' | 'nativeRetain'>,
): { flatScore: number; baseMult: number; label: string } | null {
  const meta = getCardCraftMeta(card.craft);
  if (!meta) return null;
  const flatScore =
    meta.id === 'emboss'
      ? card.nativeRetain
        ? (meta.alreadyRetainFlatScore ?? 15)
        : 0
      : meta.flatScore;
  const baseMult = meta.baseMult;
  if (flatScore === 0 && baseMult === 0) return null;
  return { flatScore, baseMult, label: meta.name };
}
