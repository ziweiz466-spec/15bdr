/**
 * 第一幕（及后续多幕）战斗敌人目标分缩放纯逻辑
 * 抽离自 UI 桥接层，确保实战与千局 AI 模拟共享完全一致的敌人目标分基线。
 * P2-4 千局模拟校准：按第 1–3 层（全员 LV0 热身）→ 第 4–5 层（初遇精英/首次排练）→ 第 6–8 层（宝箱+LV2 成型）→ 第 10 层 Boss 平滑爬坡。
 */
import { ENEMY_BY_ID, PHASE1_ENEMIES } from '../content/catalog';
import type { EnemyDef } from '../content/types';
import type { RunNodeKind, RunState } from './run-types';

/** 第一幕分节点目标分基线（V5.1 GAME_SPEC §7.3 阶梯上调定稿） */
export const ACT1_TARGET_SCORE_BASELINE = {
  easyF1: 280,
  easyF2: 350,
  easyF3Plus: 400,
  hardF4: 540,
  hardEarly: 600,
  hardMid: 680,
  hardLate: 780,
  eliteEarly: 600,
  eliteLate: 680,
  eliteHeadlinerEarly: 640,
  eliteHeadlinerLate: 780,
  boss: 1250,
} as const;

export function getAct1TargetScore(kind: RunNodeKind, floor: number): number | null {
  if (kind === 'battle_easy') {
    if (floor <= 1) return ACT1_TARGET_SCORE_BASELINE.easyF1;
    if (floor === 2) return ACT1_TARGET_SCORE_BASELINE.easyF2;
    return ACT1_TARGET_SCORE_BASELINE.easyF3Plus;
  }
  if (kind === 'battle_hard') {
    if (floor <= 4) return ACT1_TARGET_SCORE_BASELINE.hardF4;
    if (floor <= 5) return ACT1_TARGET_SCORE_BASELINE.hardEarly;
    if (floor <= 7) return ACT1_TARGET_SCORE_BASELINE.hardMid;
    return ACT1_TARGET_SCORE_BASELINE.hardLate;
  }
  if (kind === 'elite') {
    return floor <= 5 ? ACT1_TARGET_SCORE_BASELINE.eliteEarly : ACT1_TARGET_SCORE_BASELINE.eliteLate;
  }
  if (kind === 'elite_headliner') {
    return floor <= 5
      ? ACT1_TARGET_SCORE_BASELINE.eliteHeadlinerEarly
      : ACT1_TARGET_SCORE_BASELINE.eliteHeadlinerLate;
  }
  if (kind === 'boss') return ACT1_TARGET_SCORE_BASELINE.boss;
  return null;
}

/** V5.1 F6+ 战斗初始后台注入 1 张「空白筹备」 */
export function getInitialBlankPrepForFloor(floor: number): number {
  return floor >= 6 ? 1 : 0;
}

/** 根据当前 RunState 房间上下文解析实际出战敌人定义（含层级目标分缩放） */
export function resolveRunBattleEnemy(
  state: Pick<RunState, 'act' | 'floor' | 'currentRoom'>,
): EnemyDef {
  const room = state.currentRoom;
  const kind: RunNodeKind = room?.nodeKind ?? 'battle_easy';
  const expectedTier =
    kind === 'boss'
      ? 'boss'
      : kind === 'elite' || kind === 'elite_headliner'
        ? 'elite'
        : 'normal';
  const base =
    (room?.enemyId ? ENEMY_BY_ID.get(room.enemyId) : undefined) ??
    PHASE1_ENEMIES.find((e) => e.tier === expectedTier) ??
    PHASE1_ENEMIES[0]!;

  let targetScore = base.targetScore;
  if (state.act === 1) {
    const scaled = getAct1TargetScore(kind, state.floor);
    if (scaled !== null) targetScore = scaled;
  }

  return targetScore === base.targetScore ? base : { ...base, targetScore };
}
