/**
 * V4.5 敌人机制特质（第一幕 8 敌全覆盖：4 普通 + 2 精英 + 2 Boss）
 */
import type { EnemyDef } from '../content/types';
import { BACKSTAGE_CAPACITY, cardMatchesColor, pushToBackstage } from './backstage';
import type { BattleState, CardInstance } from './battle-types';

export const CENTER_SLOT_INDEX = 2;

export interface EnemyTraitHooks {
  createStatusInstance: (id: string, name: string, stacks: number) => CardInstance;
  createCardById: (id: string) => CardInstance | null;
  pickRandomIndex: (length: number) => number;
  hasOverflowRelic: () => boolean;
  onBackstageEvicted: (evicted: CardInstance) => void;
  recordEnterBackstage: () => void;
}

/** 获取当前战斗的后台上限（暗箱评审团降为 4 格，其余为 6 格） */
export function getBackstageCapacity(enemy: EnemyDef): number {
  return enemy.traitId === 'compressed_backstage' ? 4 : BACKSTAGE_CAPACITY;
}

/** 获取「解放后台」与「消耗后台」所需张数的额外修正（暗箱评审团 +1） */
export function getBackstageCostDelta(enemy: EnemyDef): number {
  return enemy.traitId === 'compressed_backstage' ? 1 : 0;
}

/** 获取敌人修正后的基础手牌上限（前排占位黄牛降为 7 张，其余为 10 张） */
export function getEnemyBaseHandLimit(enemy: EnemyDef): number {
  return enemy.traitId === 'edge_lock_hand_7' ? 7 : 10;
}

/** 获取每回合出牌次数上限（资本对赌制作人限 6 张，其余不限） */
export function getEnemyMaxPlaysPerTurn(enemy: EnemyDef): number {
  return enemy.traitId === 'capital_kpi' ? 6 : Number.POSITIVE_INFINITY;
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

/** 资本对赌制作人：偶数回合演奏时 2/4 号位（slotIndex 1/3）能力值减半 */
export function getEnemyPerformMemberFactor(enemy: EnemyDef, turn: number, slotIndex: number): number {
  if (enemy.traitId === 'capital_kpi' && turn % 2 === 0 && (slotIndex === 1 || slotIndex === 3)) {
    return 0.5;
  }
  return 1;
}

/** 挑剔的乐评博主：演奏时后台 ≥5 张则基本分 -25 */
export function getEnemyPerformFlatPenalty(enemy: EnemyDef, backstageCount: number): number {
  if (enemy.traitId === 'strict_opener' && backstageCount >= 5) {
    return 25;
  }
  return 0;
}

function pushEnemyNervous(state: BattleState, hooks: EnemyTraitHooks, stacks = 1): void {
  const nervous = hooks.createStatusInstance('status_nervous', '紧张', stacks);
  const res = pushToBackstage(
    state.backstage,
    nervous,
    'top',
    state.discardPile,
    state.backstageCapacity,
    { allowOverflow: hooks.hasOverflowRelic() },
  );
  if (res.evicted) hooks.onBackstageEvicted(res.evicted);
  if (res.pushed) hooks.recordEnterBackstage();
}

/** 每回合开始触发敌人特质（死守边栏 / 噪点压迫） */
export function applyEnemyTurnStartTrait(state: BattleState, hooks: EnemyTraitHooks): void {
  if (state.enemy.traitId === 'edge_lock_hand_7') {
    if (state.members[0] && !state.members[0].absent) state.members[0].locked = true;
    if (state.members[4] && !state.members[4].absent) state.members[4].locked = true;
  } else if (state.enemy.traitId === 'noise_pressure') {
    const blank = hooks.createCardById('token_blank_prep');
    if (blank) state.drawPile.unshift(blank);
    const active = state.members.filter((m) => !m.absent);
    if (active.length > 0) {
      const picked = active[Math.min(active.length - 1, Math.max(0, hooks.pickRandomIndex(active.length)))];
      if (picked) picked.locked = true;
    }
  }
}

/** 每次出牌后触发敌人特质（麦克风啸叫 / 苛刻开场白 / 噪点压迫） */
export function applyEnemyCardPlayedTrait(
  state: BattleState,
  card: CardInstance,
  hooks: EnemyTraitHooks,
): void {
  const trait = state.enemy.traitId;
  if (trait === 'mic_feedback') {
    if (cardMatchesColor(card.color, 'yellow') && !state.turnCounters.enemyYellowFeedbackTriggered) {
      state.turnCounters.enemyYellowFeedbackTriggered = true;
      pushEnemyNervous(state, hooks, 1);
    }
  } else if (trait === 'strict_opener') {
    if (state.turnCounters.actualCardsPlayed === 1 && !cardMatchesColor(card.color, 'blue')) {
      pushEnemyNervous(state, hooks, 1);
    }
  } else if (trait === 'noise_pressure') {
    if (state.turnCounters.actualCardsPlayed >= 5) {
      pushEnemyNervous(state, hooks, 1);
    }
  }
}

/** 回合结束（演奏后、清场前）触发敌人特质（资本对赌制作人：后台未满塞 1 张紧张） */
export function applyEnemyTurnEndTrait(state: BattleState, hooks: EnemyTraitHooks): void {
  if (state.enemy.traitId === 'capital_kpi' && state.backstage.length < state.backstageCapacity) {
    pushEnemyNervous(state, hooks, 1);
  }
}
