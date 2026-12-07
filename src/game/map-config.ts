/**
 * 三幕通用地图配置（ActMapConfig）与地图节点导航辅助函数（纯逻辑层）
 */
import type { SeededRngStream } from '../core/rng';
import type { RunMapState, RunNodeKind, RunPhase } from './run-types';

export const MAP_COLS = 5;
export const MAP_FLOORS = 10;

export interface FloorWeights {
  battle_easy?: number;
  battle_hard?: number;
  elite?: number;
  rehearsal?: number;
  shop?: number;
  event?: number;
}

/** 分幕难度与拓扑配置接口（三幕通用） */
export interface ActMapConfig {
  act: 1 | 2 | 3;
  startCount: number;
  minPaths: number;
  maxPaths: number;
  headlinerCount: number;
  bossPool: readonly string[];
  /** 第 2–3 层节点权重（不含精英） */
  earlyWeights: FloorWeights;
  /** 第 4–5 层节点权重 */
  midWeights: FloorWeights;
  /** 第 7–8 层节点权重（第 8 层自动剔除 rehearsal） */
  lateWeights: FloorWeights;
}

export const ACT_MAP_CONFIGS: Readonly<Record<1 | 2 | 3, ActMapConfig>> = {
  1: {
    act: 1,
    startCount: 3,
    minPaths: 4,
    maxPaths: 5,
    headlinerCount: 1,
    bossPool: ['enemy_rigged_jury', 'enemy_capital_producer'],
    earlyWeights: { battle_easy: 42, event: 40, shop: 18 },
    midWeights: { battle_easy: 20, battle_hard: 18, elite: 20, rehearsal: 16, event: 18, shop: 8 },
    lateWeights: { battle_hard: 28, elite: 24, shop: 16, event: 20, rehearsal: 12 },
  },
  2: {
    act: 2,
    startCount: 3,
    minPaths: 4,
    maxPaths: 5,
    headlinerCount: 1,
    bossPool: ['enemy_rigged_jury'],
    earlyWeights: { battle_easy: 38, event: 40, shop: 22 },
    midWeights: { battle_hard: 34, elite: 24, rehearsal: 14, event: 18, shop: 10 },
    lateWeights: { battle_hard: 30, elite: 28, shop: 16, event: 16, rehearsal: 10 },
  },
  3: {
    act: 3,
    startCount: 3,
    minPaths: 4,
    maxPaths: 5,
    headlinerCount: 1,
    bossPool: ['enemy_rigged_jury'],
    earlyWeights: { battle_easy: 34, event: 42, shop: 24 },
    midWeights: { battle_hard: 32, elite: 26, rehearsal: 14, event: 18, shop: 10 },
    lateWeights: { battle_hard: 28, elite: 30, shop: 16, event: 16, rehearsal: 10 },
  },
};

export function nodeIdOf(floor: number, col: number): string {
  return `f${floor}_c${col}`;
}

export function isEliteKind(kind: RunNodeKind): boolean {
  return kind === 'elite' || kind === 'elite_headliner';
}

/** 获取当前可点击进入的下一批节点 ID */
export function getSelectableNodeIds(map: RunMapState): string[] {
  if (!map.currentNodeId) {
    return map.nodes.filter((n) => n.floor === 1).map((n) => n.id);
  }
  const current = map.nodes.find((n) => n.id === map.currentNodeId);
  return current ? [...current.nextIds] : [];
}

/** 地图节点类型到全局 RunPhase 的映射 */
export function nodeKindToRunPhase(kind: RunNodeKind): RunPhase {
  switch (kind) {
    case 'battle_easy':
    case 'battle_hard':
    case 'elite':
    case 'elite_headliner':
    case 'boss':
      return 'battle';
    case 'rehearsal':
      return 'rehearsal';
    case 'shop':
      return 'shop';
    case 'event':
      return 'event';
    case 'chest':
      return 'chest';
  }
}

const ACT1_EASY_F1_POOL = ['enemy_cold_crowd', 'enemy_feedback_tester'] as const;
const ACT1_EASY_LATE_POOL = ['enemy_cold_crowd', 'enemy_feedback_tester', 'enemy_front_row_scalper'] as const;
const ACT1_HARD_POOL = ['enemy_feedback_tester', 'enemy_front_row_scalper', 'enemy_picky_blogger'] as const;
const ACT1_ELITE_POOL = ['enemy_strict_scout', 'enemy_encore_hecklers'] as const;

/** 根据地图节点与层级解析第一幕 8 敌分层出怪池（优先避开本幕已遇敌人，池耗尽时至少避开最近 1 场敌人） */
export function resolveNodeEnemyId(
  kind: RunNodeKind,
  map: RunMapState,
  floor = 1,
  rng?: SeededRngStream,
  seenEnemyIds?: readonly string[],
): string | undefined {
  const seenSet = new Set(seenEnemyIds ?? []);
  const lastSeen = seenEnemyIds && seenEnemyIds.length > 0 ? seenEnemyIds[seenEnemyIds.length - 1] : undefined;
  const pick = (pool: readonly string[]): string => {
    const unseen = pool.filter((id) => !seenSet.has(id));
    let candidates = unseen.length > 0 ? unseen : pool;
    if (unseen.length === 0 && lastSeen && pool.length > 1) {
      const nonRecent = pool.filter((id) => id !== lastSeen);
      if (nonRecent.length > 0) candidates = nonRecent;
    }
    return rng ? rng.pick(candidates) : candidates[0]!;
  };
  switch (kind) {
    case 'battle_easy':
      return floor <= 1 ? pick(ACT1_EASY_F1_POOL) : pick(ACT1_EASY_LATE_POOL);
    case 'battle_hard':
      return pick(ACT1_HARD_POOL);
    case 'elite':
    case 'elite_headliner':
      return pick(ACT1_ELITE_POOL);
    case 'boss':
      return map.bossEnemyId;
    default:
      return undefined;
  }
}
