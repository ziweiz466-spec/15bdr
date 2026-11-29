/**
 * 卡牌展示模型：把“实例 + 永久强化 + 战斗内修正 + 待触发增益”合成 UI 可直接显示的结果。
 * UI 不得自行推导数值；所有展示数值都来自这里。
 */
import type { RunState } from '../run/types';
import type { CardRef, CardDef, CardColor, Rarity } from '../data/types';
import type { CardInstance, CombatState } from '../combat/types';
import { content } from '../../content';

const cardById = new Map(content.cards.map((card) => [card.id, card]));

export type CardBadge = 'upgraded' | 'battle-growth' | 'pending-bonus';

export interface CardView {
  uid: string;
  cardId: string;
  name: string;
  color: CardColor;
  rarity: Rarity;
  /** 永久强化（卡组实例）。 */
  upgraded: boolean;
  /** 本场战斗固定分成长。 */
  battleBonus: number;
  /** 待触发的“下一张牌固定分”增量（不写入实例）。 */
  pendingBonus: number;
  /** 按当前状态计算的固定分；非固定分卡为 null。 */
  currentScore: number | null;
  badges: CardBadge[];
  growthSources: string[];
  text: string;
}

function defOf(cardId: string): CardDef {
  const def = cardById.get(cardId);
  if (!def) throw new Error(`unknown card: ${cardId}`);
  return def;
}

/** 卡牌基础固定分（只统计无条件 score 元素）。 */
export function fixedScoreOf(def: CardDef): number {
  return def.effects.reduce((sum, effect) => (effect.kind === 'score' && !effect.when ? sum + effect.amount : sum), 0);
}

function upgradeBonus(color: CardColor): number {
  return color === 'red' ? 3 : 0;
}

function upgradedTextOf(def: CardDef): string {
  if (def.color === 'red') return `${def.text}（强化：额外 +3 固定分）`;
  if (def.color === 'blue') return `${def.text}（强化：额外抽 1 张）`;
  if (def.color === 'yellow') return `${def.text}（强化：基础倍率 +0.1）`;
  return def.text;
}

export function pendingScore(state: CombatState): number {
  return state.pending.reduce((sum, buff) => (buff.kind === 'score' ? sum + buff.amount : sum), 0);
}

/** 卡组（战斗外）的一张牌。 */
export function deckCardView(run: RunState, ref: CardRef): CardView {
  const def = defOf(ref.cardId);
  const upgraded = Boolean(ref.upgraded) || run.upgradedCardIds.includes(ref.cardId);
  const base = fixedScoreOf(def);
  const hasScore = def.effects.some((effect) => effect.kind === 'score');
  return {
    uid: ref.uid,
    cardId: ref.cardId,
    name: def.name,
    color: def.color,
    rarity: def.rarity,
    upgraded,
    battleBonus: 0,
    pendingBonus: 0,
    currentScore: hasScore ? base + (upgraded ? upgradeBonus(def.color) : 0) : null,
    badges: upgraded ? ['upgraded'] : [],
    growthSources: [],
    text: upgraded ? upgradedTextOf(def) : def.text,
  };
}

/** 战斗内的一张牌：叠加战斗成长与待触发增益。 */
export function combatCardView(state: CombatState, inst: CardInstance): CardView {
  const def = defOf(inst.cardId);
  const upgraded = Boolean(inst.upgraded) || state.upgradedCardIds.includes(def.id);
  const modifierBonus = (inst.modifiers ?? [])
    .filter((modifier) => modifier.property === 'score')
    .reduce((sum, modifier) => sum + modifier.value, 0);
  const battleBonus = state.cardBonus[inst.uid] ?? modifierBonus;
  const pendingBonus = pendingScore(state);
  const base = fixedScoreOf(def);
  const hasScore = def.effects.some((effect) => effect.kind === 'score');
  let currentScore = hasScore
    ? base + (upgraded ? upgradeBonus(def.color) : 0) + battleBonus + pendingBonus
    : null;
  if (currentScore !== null && def.color === 'red') {
    const tempo = state.backstage.filter((card) => card.cardId === 'card-v3-tempo').length;
    currentScore += state.morale * 2 + tempo * 6;
  }
  const badges: CardBadge[] = [];
  if (upgraded) badges.push('upgraded');
  if (battleBonus > 0) badges.push('battle-growth');
  if (pendingBonus > 0 && hasScore) badges.push('pending-bonus');
  const notes: string[] = [];
  if (battleBonus > 0) notes.push(`本场固定分 +${battleBonus}`);
  if (pendingBonus > 0 && hasScore) notes.push(`待触发增益 +${pendingBonus}（下一张牌）`);
  const growthSources = [
    ...new Set(
      (inst.modifiers ?? [])
        .filter((modifier) => modifier.property === 'score' && modifier.label)
        .map((modifier) => `${modifier.label} +${modifier.value}`),
    ),
  ];
  return {
    uid: inst.uid,
    cardId: inst.cardId,
    name: def.name,
    color: def.color,
    rarity: def.rarity,
    upgraded,
    battleBonus,
    pendingBonus: hasScore ? pendingBonus : 0,
    currentScore,
    badges,
    growthSources,
    text: `${upgraded ? upgradedTextOf(def) : def.text}${notes.length ? `（${notes.join('；')}）` : ''}`,
  };
}
