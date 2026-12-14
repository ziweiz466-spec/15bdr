/**
 * 三幕通用地图配置（ActMapConfig）与地图节点导航辅助函数（纯逻辑层）
 */
import { getEnemiesByAct } from '../content/catalog';
import type { SeededRngStream } from '../core/rng';
import type { RunMapNode, RunMapState, RunNodeKind, RunPhase } from './run-types';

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
  /** 第 7–8 层节点权重 */
  lateWeights: FloorWeights;
  /** 第 9 层 Boss 前分化抉择层权重 */
  f9Weights: FloorWeights;
}

export const ACT_MAP_CONFIGS: Readonly<Record<1 | 2 | 3, ActMapConfig>> = {
  1: {
    act: 1,
    startCount: 3,
    minPaths: 4,
    maxPaths: 5,
    headlinerCount: 0,
    bossPool: ['enemy_act1_phrolova', 'enemy_act1_venti', 'enemy_act1_mambo'],
    earlyWeights: { battle_easy: 42, event: 40, shop: 18 },
    midWeights: { battle_easy: 30, elite: 18, rehearsal: 26, event: 18, shop: 8 },
    lateWeights: { battle_easy: 24, elite: 24, shop: 16, event: 16, rehearsal: 20 },
    f9Weights: { rehearsal: 46, shop: 30, event: 24 },
  },
  2: {
    act: 2,
    startCount: 3,
    minPaths: 4,
    maxPaths: 5,
    headlinerCount: 0,
    bossPool: ['enemy_act2_furina', 'enemy_act2_aventurine', 'enemy_act2_robin'],
    earlyWeights: { battle_easy: 38, event: 40, shop: 22 },
    midWeights: { battle_easy: 28, elite: 22, rehearsal: 24, event: 16, shop: 10 },
    lateWeights: { battle_easy: 24, elite: 26, shop: 18, event: 14, rehearsal: 18 },
    f9Weights: { rehearsal: 42, shop: 34, event: 24 },
  },
  3: {
    act: 3,
    startCount: 3,
    minPaths: 4,
    maxPaths: 5,
    headlinerCount: 0,
    bossPool: ['enemy_act3_miku', 'enemy_act3_aha', 'enemy_act3_flandre'],
    earlyWeights: { battle_easy: 44, event: 50, shop: 6 },
    midWeights: { battle_easy: 26, elite: 24, rehearsal: 24, event: 16, shop: 10 },
    lateWeights: { battle_easy: 16, elite: 24, shop: 28, event: 12, rehearsal: 20 },
    f9Weights: { rehearsal: 36, shop: 44, event: 20 },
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

/** 根据地图所属幕数、节点与层级解析三幕 45 敌分层出怪池（优先避开本幕已遇敌人，池耗尽时避开最近 1 场） */
export function resolveNodeEnemyId(
  kind: RunNodeKind,
  map: RunMapState,
  floor = 1,
  rng?: SeededRngStream,
  seenEnemyIds?: readonly string[],
): string | undefined {
  const actEnemies = getEnemiesByAct(map.act);
  const easyPool = actEnemies.filter((e) => e.pool === 'easy').map((e) => e.id);
  const hardPool = actEnemies.filter((e) => e.pool === 'hard').map((e) => e.id);
  const normalPool = actEnemies.filter((e) => e.tier === 'normal').map((e) => e.id);
  const elitePool = actEnemies.filter((e) => e.tier === 'elite').map((e) => e.id);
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
    case 'battle_easy': {
      const targetPool = floor >= 4
        ? (hardPool.length > 0 ? hardPool : normalPool)
        : (easyPool.length > 0 ? easyPool : normalPool);
      return pick(targetPool.length > 0 ? targetPool : normalPool);
    }
    case 'battle_hard':
      return pick(hardPool.length > 0 ? hardPool : normalPool);
    case 'elite':
    case 'elite_headliner':
      return pick(elitePool);
    case 'boss':
      return map.bossEnemyId;
    default:
      return undefined;
  }
}

function hasSpecialNeighborConflict(
  node: RunMapNode,
  targetKind: 'rehearsal' | 'shop',
  parentsById: Map<string, RunMapNode[]>,
  byId: Map<string, RunMapNode>,
): boolean {
  const parents = parentsById.get(node.id) ?? [];
  if (parents.some((p) => p.kind === targetKind)) return true;
  return node.nextIds.some((id) => byId.get(id)?.kind === targetKind);
}

/** V6.4-B 地图节奏保底：F4–F7 必有排练室岔路、Act 3 F7–F8 必有终局商店、F9 保底排练且多节点必分化 */
export function applyV64MapPacingGuards(
  act: 1 | 2 | 3,
  nodes: RunMapNode[],
  parentsById: Map<string, RunMapNode[]>,
  byId: Map<string, RunMapNode>,
  rng: SeededRngStream,
): void {
  const midFloors = nodes.filter((n) => n.floor === 4 || n.floor === 5 || n.floor === 7);
  if (!midFloors.some((n) => n.kind === 'rehearsal')) {
    const cands = rng.shuffle(midFloors.filter((n) => !isEliteKind(n.kind) && n.kind !== 'shop'));
    const pick = cands.find((c) => !hasSpecialNeighborConflict(c, 'rehearsal', parentsById, byId));
    if (pick) pick.kind = 'rehearsal';
  }

  if (act === 3) {
    const latePrep = nodes.filter((n) => n.floor === 7 || n.floor === 8);
    if (!latePrep.some((n) => n.kind === 'shop')) {
      const preferred = rng.shuffle(latePrep.filter((n) => !isEliteKind(n.kind) && n.kind !== 'rehearsal'));
      const fallback = rng.shuffle(latePrep.filter((n) => !isEliteKind(n.kind) && n.kind !== 'shop'));
      const pick = [...preferred, ...fallback].find((c) => !hasSpecialNeighborConflict(c, 'shop', parentsById, byId));
      if (pick) pick.kind = 'shop';
    }
  }

  const f9 = nodes.filter((n) => n.floor === 9);
  if (f9.length === 0) return;
  if (!f9.some((n) => n.kind === 'rehearsal')) {
    const clean = rng.shuffle(f9).find((n) => !(parentsById.get(n.id) ?? []).some((p) => p.kind === 'rehearsal'));
    if (clean) {
      clean.kind = 'rehearsal';
    } else {
      const target = rng.pick(f9);
      for (const p of parentsById.get(target.id) ?? []) {
        if (p.kind === 'rehearsal') p.kind = 'battle_easy';
      }
      target.kind = 'rehearsal';
    }
  }
  if (f9.length >= 2 && new Set(f9.map((n) => n.kind)).size === 1) {
    const alt = rng.shuffle(f9).find((n) => !(parentsById.get(n.id) ?? []).some((p) => p.kind === 'shop'));
    if (alt) alt.kind = 'shop';
    else f9[f9.length - 1]!.kind = 'event';
  }
}
