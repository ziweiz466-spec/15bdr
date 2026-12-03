/**
 * V4 敌人机制特质（小丑牌式极简机制破坏）
 */
import type { EnemyDef } from '../content/types';
import { BACKSTAGE_CAPACITY, cardMatchesColor } from './backstage';
import type { CardInstance } from './battle-types';

export const CENTER_SLOT_INDEX = 2;

/** 获取当前战斗的后台上限（暗箱评审团降为 4 格，其余为 6 格） */
export function getBackstageCapacity(enemy: EnemyDef): number {
  return enemy.traitId === 'compressed_backstage' ? 4 : BACKSTAGE_CAPACITY;
}

/** 获取「解放后台」与「消耗后台」所需张数的额外修正（暗箱评审团 +1） */
export function getBackstageCostDelta(enemy: EnemyDef): number {
  return enemy.traitId === 'compressed_backstage' ? 1 : 0;
}

/** 校验某张牌是否可指定目标站位（严苛的唱片星探：3 号位无法被指定为红牌目标） */
export function canTargetMemberSlot(
  enemy: EnemyDef,
  card: Pick<CardInstance, 'color'>,
  slotIndex: number,
): boolean {
  if (
    enemy.traitId === 'biased_spotlight' &&
    cardMatchesColor(card.color, 'red') &&
    slotIndex === CENTER_SLOT_INDEX
  ) {
    return false;
  }
  return true;
}

/** 冷场观众：第 1、2 回合演奏阶段，演奏倍率锁定为 ×1.0 */
export function isPerformMultLocked(enemy: EnemyDef, turn: number): boolean {
  return enemy.traitId === 'slow_start' && (turn === 1 || turn === 2);
}
