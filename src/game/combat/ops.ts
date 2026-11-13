/**
 * CardOps：卡牌区域移动的单入口。
 * UI 与自动玩家只能通过这里改变卡牌所在区域；具体规则仍由引擎执行。
 */
import type { CardInstance, CombatState } from './types';
import { exhaustCard } from './engine';

export type CardZone = 'draw' | 'hand' | 'discard' | 'backstage' | 'exhaust';

export function zoneOf(state: CombatState, uid: string): CardZone | null {
  const zones: [CardZone, CardInstance[]][] = [
    ['draw', state.drawPile],
    ['hand', state.hand],
    ['discard', state.discard],
    ['backstage', state.backstage],
    ['exhaust', state.exhaust],
  ];
  for (const [zone, list] of zones) {
    if (list.some((card) => card.uid === uid)) return zone;
  }
  return null;
}

/** 消耗一张手牌或弃牌堆的牌。 */
export function exhaust(state: CombatState, uid: string): boolean {
  return exhaustCard(state, uid);
}
