/**
 * V4 后台区双端堆栈与状态牌规则（方案 B：顶出另一端）
 * index 0 为顶部（投入/解放/取回），末尾为底部（埋入）。
 */
import type { CardColor } from '../content/types';
import type { CardInstance } from './battle-types';

export const BACKSTAGE_CAPACITY = 6;

export interface PushBackstageResult {
  /** 是否与已有同名状态牌合并叠层（未占新格） */
  merged: boolean;
  /** 满格时被从另一端顶出的卡牌（若无则为 null） */
  evicted: CardInstance | null;
}

/** 判定一张牌是否为状态牌（绿色正面状态或紫色负面状态：离开后台直接销毁，同名自动合并叠层） */
export function isStatusCard(card: Pick<CardInstance, 'color'>): boolean {
  return card.color === 'green' || card.color === 'purple';
}

/** 判定卡牌颜色是否匹配目标三原色（彩/全色牌 prism 视为红/黄/蓝三色） */
export function cardMatchesColor(color: CardColor, target: 'red' | 'blue' | 'yellow'): boolean {
  return color === target || color === 'prism';
}

/**
 * 预览将某张牌投入/埋入后台时，是否会触发满格顶出以及将被顶出的牌。
 * 供 UI 悬停高亮与逻辑判定复用。
 */
export function previewBackstageEviction(
  backstage: readonly CardInstance[],
  incoming: Pick<CardInstance, 'defId' | 'color'>,
  position: 'top' | 'bottom',
  capacity = BACKSTAGE_CAPACITY,
): CardInstance | null {
  if (isStatusCard(incoming) && backstage.some((item) => item.defId === incoming.defId)) {
    return null;
  }
  if (backstage.length < capacity) {
    return null;
  }
  return position === 'top'
    ? (backstage[backstage.length - 1] ?? null)
    : (backstage[0] ?? null);
}

/**
 * 将卡牌置入后台：
 * - 同名状态牌自动合并叠层数，不占新格子，不触发顶出。
 * - 满格时按方案 B 顶出另一端（顶部投入挤掉底部，底部埋入挤掉顶部）。
 * - 被顶出的状态牌直接销毁（不进弃牌堆），普通牌放入 discardPile。
 */
export function pushToBackstage(
  backstage: CardInstance[],
  card: CardInstance,
  position: 'top' | 'bottom',
  discardPile: CardInstance[],
  capacity = BACKSTAGE_CAPACITY,
): PushBackstageResult {
  if (isStatusCard(card)) {
    const existing = backstage.find((item) => item.defId === card.defId);
    if (existing) {
      existing.stacks += Math.max(1, card.stacks);
      return { merged: true, evicted: null };
    }
  }

  let evicted: CardInstance | null = null;
  if (backstage.length >= capacity) {
    evicted = position === 'top' ? (backstage.pop() ?? null) : (backstage.shift() ?? null);
    if (evicted && !isStatusCard(evicted)) {
      discardPile.push(evicted);
    }
  }

  if (position === 'top') {
    backstage.unshift(card);
  } else {
    backstage.push(card);
  }

  return { merged: false, evicted };
}

/**
 * 从后台顶部解放（移出至弃牌堆，状态牌则直接销毁）、取回（移出至手牌）或消耗（本场移除）。
 */
export function popBackstageTop(
  backstage: CardInstance[],
  destination: 'discard' | 'hand' | 'exhaust',
  discardPile: CardInstance[],
  hand: CardInstance[],
  exhaustPile: CardInstance[],
): CardInstance | null {
  const top = backstage.shift();
  if (!top) return null;

  if (isStatusCard(top) || destination === 'exhaust') {
    if (!isStatusCard(top) && destination === 'exhaust') {
      exhaustPile.push(top);
    }
    return top;
  }

  if (destination === 'hand') {
    hand.push(top);
  } else {
    discardPile.push(top);
  }
  return top;
}

/** 获取后台中指定状态牌的总层数（如「气势」「紧张」） */
export function getStatusStacks(backstage: readonly CardInstance[], statusDefId: string): number {
  let total = 0;
  for (const item of backstage) {
    if (item.defId === statusDefId) {
      total += item.stacks;
    }
  }
  return total;
}
