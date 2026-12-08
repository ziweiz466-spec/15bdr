/**
 * 三幕 30 层战斗敌人目标分缩放纯逻辑
 * 数值锚点严格对齐三幕总难度曲线规划：
 * - 第一幕（地下 LiveHouse，F1–F10，V5.2 千局模拟校准 D-039）：280 → 380/500 → 510/640 → 620
 * - 第二幕（巡演音乐节，F11–F20）：1500 → 2400/3400 → 2600/3200 → 4800
 * - 第三幕（武道馆终局，F21–F30）：5500 → 8500/12000 → 9500/11500 → 18000
 */
import { ENEMY_BY_ID, getEnemiesByAct } from '../content/catalog';
import type { EnemyDef } from '../content/types';
import type { RunNodeKind, RunState } from './run-types';

export interface ActTargetBaseline {
  easyF1: number;
  easyF2: number;
  easyF3Plus: number;
  hardF4: number;
  hardEarly: number;
  hardMid: number;
  hardLate: number;
  eliteEarly: number;
  eliteLate: number;
  eliteHeadlinerEarly: number;
  eliteHeadlinerLate: number;
  boss: number;
}

/** 第一幕分节点目标分基线（V5.2 千局模拟校准定案） */
export const ACT1_TARGET_SCORE_BASELINE: ActTargetBaseline = {
  easyF1: 280,
  easyF2: 320,
  easyF3Plus: 350,
  hardF4: 380,
  hardEarly: 420,
  hardMid: 450,
  hardLate: 500,
  eliteEarly: 510,
  eliteLate: 590,
  eliteHeadlinerEarly: 550,
  eliteHeadlinerLate: 640,
  boss: 620,
};

/** 第二幕分节点目标分基线（巡演音乐节 · F11–F20） */
export const ACT2_TARGET_SCORE_BASELINE: ActTargetBaseline = {
  easyF1: 1500,
  easyF2: 1750,
  easyF3Plus: 2000,
  hardF4: 2400,
  hardEarly: 2700,
  hardMid: 3000,
  hardLate: 3400,
  eliteEarly: 2600,
  eliteLate: 3000,
  eliteHeadlinerEarly: 2900,
  eliteHeadlinerLate: 3200,
  boss: 4800,
};

/** 第三幕分节点目标分基线（武道馆终局 · F21–F30） */
export const ACT3_TARGET_SCORE_BASELINE: ActTargetBaseline = {
  easyF1: 5500,
  easyF2: 6400,
  easyF3Plus: 7200,
  hardF4: 8500,
  hardEarly: 9500,
  hardMid: 10800,
  hardLate: 12000,
  eliteEarly: 9500,
  eliteLate: 10800,
  eliteHeadlinerEarly: 10500,
  eliteHeadlinerLate: 11500,
  boss: 18000,
};

export const ACT_STAGE_THEMES: Readonly<Record<1 | 2 | 3, string>> = {
  1: '地下 LiveHouse',
  2: '巡演音乐节',
  3: '武道馆终局',
};

export function getActTargetScore(act: 1 | 2 | 3, kind: RunNodeKind, floor: number): number | null {
  const b = act === 3 ? ACT3_TARGET_SCORE_BASELINE : act === 2 ? ACT2_TARGET_SCORE_BASELINE : ACT1_TARGET_SCORE_BASELINE;
  if (kind === 'battle_easy') {
    if (floor <= 1) return b.easyF1;
    if (floor === 2) return b.easyF2;
    return b.easyF3Plus;
  }
  if (kind === 'battle_hard') {
    if (floor <= 4) return b.hardF4;
    if (floor <= 5) return b.hardEarly;
    if (floor <= 7) return b.hardMid;
    return b.hardLate;
  }
  if (kind === 'elite') {
    return floor <= 5 ? b.eliteEarly : b.eliteLate;
  }
  if (kind === 'elite_headliner') {
    return floor <= 5 ? b.eliteHeadlinerEarly : b.eliteHeadlinerLate;
  }
  if (kind === 'boss') return b.boss;
  return null;
}

export function getAct1TargetScore(kind: RunNodeKind, floor: number): number | null {
  return getActTargetScore(1, kind, floor);
}

/** V5.1 F6+（及第 2/3 幕全层）战斗初始后台注入 1 张「空白筹备」 */
export function getInitialBlankPrepForFloor(floor: number, act: 1 | 2 | 3 = 1): number {
  return act > 1 || floor >= 6 ? 1 : 0;
}

/** 根据当前 RunState 房间上下文解析实际出战敌人定义（含三幕层级目标分缩放） */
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
  const actPool = getEnemiesByAct(state.act);
  const base =
    (room?.enemyId ? ENEMY_BY_ID.get(room.enemyId) : undefined) ??
    actPool.find((e) => e.tier === expectedTier) ??
    actPool[0]!;

  let targetScore = base.targetScore;
  const scaled = getActTargetScore(state.act, kind, state.floor);
  if (scaled !== null) targetScore = scaled;

  return targetScore === base.targetScore ? base : { ...base, targetScore };
}
