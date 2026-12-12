/**
 * 三幕 30 层战斗敌人目标分缩放纯逻辑
 * 数值锚点对齐三幕静态基准（实际战斗以 enemies.json 静态 targetScore 为准，无额外层数乘算）：
 * - 第一幕（地下 LiveHouse，F1–F10）：240~360 / 420~460 / 520
 * - 第二幕（巡演音乐节，F11–F20）：400~580 / 640~750 / 920
 * - 第三幕（武道馆终局，F21–F30）：800~1150 / 1250~1500 / 1950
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

/** 第一幕分节点目标分基线（P3-10f 三幕曲线校准） */
export const ACT1_TARGET_SCORE_BASELINE: ActTargetBaseline = {
  easyF1: 240,
  easyF2: 260,
  easyF3Plus: 280,
  hardF4: 320,
  hardEarly: 335,
  hardMid: 350,
  hardLate: 360,
  eliteEarly: 420,
  eliteLate: 460,
  eliteHeadlinerEarly: 440,
  eliteHeadlinerLate: 480,
  boss: 520,
};

/** 第二幕分节点目标分基线（巡演音乐节 · F11–F20） */
export const ACT2_TARGET_SCORE_BASELINE: ActTargetBaseline = {
  easyF1: 400,
  easyF2: 420,
  easyF3Plus: 460,
  hardF4: 500,
  hardEarly: 520,
  hardMid: 550,
  hardLate: 580,
  eliteEarly: 640,
  eliteLate: 750,
  eliteHeadlinerEarly: 700,
  eliteHeadlinerLate: 780,
  boss: 920,
};

/** 第三幕分节点目标分基线（武道馆终局 · F21–F30） */
export const ACT3_TARGET_SCORE_BASELINE: ActTargetBaseline = {
  easyF1: 800,
  easyF2: 825,
  easyF3Plus: 880,
  hardF4: 960,
  hardEarly: 1000,
  hardMid: 1075,
  hardLate: 1150,
  eliteEarly: 1250,
  eliteLate: 1500,
  eliteHeadlinerEarly: 1380,
  eliteHeadlinerLate: 1580,
  boss: 1950,
};

export const ACT_STAGE_THEMES: Readonly<Record<1 | 2 | 3, string>> = {
  1: '地下 LiveHouse',
  2: '巡演音乐节',
  3: '武道馆终局',
};

export function getActTargetScore(act: 1 | 2 | 3, kind: RunNodeKind, floor: number): number | null {
  const b = act === 3 ? ACT3_TARGET_SCORE_BASELINE : act === 2 ? ACT2_TARGET_SCORE_BASELINE : ACT1_TARGET_SCORE_BASELINE;
  if (kind === 'battle_easy') {
    return floor >= 4 ? b.hardMid : b.easyF1;
  }
  if (kind === 'battle_hard') return b.hardMid;
  if (kind === 'elite' || kind === 'elite_headliner') return b.eliteEarly;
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

/** 根据当前 RunState 房间上下文解析实际出战敌人定义（难度收束于 3 幕敌人池静态 targetScore，不再按层缩放） */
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
  return (
    (room?.enemyId ? ENEMY_BY_ID.get(room.enemyId) : undefined) ??
    actPool.find((e) => e.tier === expectedTier) ??
    actPool[0]!
  );
}
