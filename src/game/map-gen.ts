/**
 * 三幕通用 5 列 × 10 层随机拓扑地图引擎（纯逻辑层，严禁 DOM/浏览器 API）
 *
 * 规则摘要（对齐 GAME_SPEC.md 与 D-013）：
 * - 5 列（0..4）× 10 层（1..10），第 1 层固定 3 起点，发射 4–5 条随机游走路径，第 10 层汇合到唯一 Boss（col=2）。
 * - 相邻层移动范围 Δcol ∈ {-1, 0, +1}，严格禁止任何两条边交叉。
 * - 锚点：1 层全 battle_easy、6 层全 chest（纯遗物赞助宝箱）、9 层分化抉择层（含保底排练室）、10 层 boss。
 * - 防恶心约束：前 3 层无精英、同路径禁连同类特殊格（精英/商店/排练室）、
 *   分岔口兄弟节点尽量不同型、全图必保底 ≥1 条 0 精英安全路径，并指定「巡演头牌」强化精英。
 * - V6.4-B 节奏：提高 F4–F7 道中排练室岔路率、F9 改为多态抉择层、Act 3 商店后移并保底 F7–F8 终局整备商店。
 */
import type { SeededRngStream } from '../core/rng';
import {
  ACT_MAP_CONFIGS,
  applyV64MapPacingGuards,
  isEliteKind,
  MAP_COLS,
  MAP_FLOORS,
  nodeIdOf,
  type ActMapConfig,
  type FloorWeights,
} from './map-config';
import type { RunMapNode, RunMapState, RunNodeKind } from './run-types';

export {
  ACT_MAP_CONFIGS,
  getSelectableNodeIds,
  isEliteKind,
  MAP_COLS,
  MAP_FLOORS,
  nodeIdOf,
  nodeKindToRunPhase,
  resolveNodeEnemyId,
  type ActMapConfig,
  type FloorWeights,
} from './map-config';

function specialGroup(kind: RunNodeKind): 'elite' | 'shop' | 'rehearsal' | null {
  if (isEliteKind(kind)) return 'elite';
  if (kind === 'shop') return 'shop';
  if (kind === 'rehearsal') return 'rehearsal';
  return null;
}

/** 构建防交叉随机游走骨架：返回每层每列连向下一层的列集合 */
function buildWalkTopology(
  config: ActMapConfig,
  rng: SeededRngStream,
): { activeByFloor: Set<number>[]; edgesByFloor: Map<number, Set<number>>[] } {
  const activeByFloor: Set<number>[] = Array.from({ length: MAP_FLOORS + 1 }, () => new Set<number>());
  const edgesByFloor: Map<number, Set<number>>[] = Array.from(
    { length: MAP_FLOORS + 1 },
    () => new Map<number, Set<number>>(),
  );

  // 第 1 层严格选 3 个不同起点
  const starts = rng.shuffle([0, 1, 2, 3, 4]).slice(0, config.startCount).sort((a, b) => a - b);

  // 总路径数 4–5 条：每个起点至少 1 条，剩余随机分配给已有起点
  const pathCount = rng.int(config.minPaths, config.maxPaths);
  const pathStarts = [...starts];
  while (pathStarts.length < pathCount) {
    pathStarts.push(rng.pick(starts));
  }

  for (const startCol of pathStarts) {
    let col = startCol;
    activeByFloor[1]!.add(col);

    for (let floor = 1; floor < MAP_FLOORS - 1; floor += 1) {
      const floorEdges = edgesByFloor[floor]!;
      const candidates: number[] = [];

      for (const delta of [-1, 0, 1]) {
        const nextCol = col + delta;
        if (nextCol < 0 || nextCol >= MAP_COLS) continue;
        let crosses = false;
        for (const [u, targets] of floorEdges.entries()) {
          for (const v of targets) {
            if ((u < col && v > nextCol) || (u > col && v < nextCol)) {
              crosses = true;
              break;
            }
          }
          if (crosses) break;
        }
        if (!crosses) candidates.push(nextCol);
      }

      const chosen = candidates.length > 0 ? rng.pick(candidates) : col;
      let targets = floorEdges.get(col);
      if (!targets) {
        targets = new Set<number>();
        floorEdges.set(col, targets);
      }
      targets.add(chosen);
      activeByFloor[floor + 1]!.add(chosen);
      col = chosen;
    }

    // 第 9 层所有活跃节点统一汇合至第 10 层 Boss（col = 2）
    const f9Edges = edgesByFloor[MAP_FLOORS - 1]!;
    let bossTargets = f9Edges.get(col);
    if (!bossTargets) {
      bossTargets = new Set<number>();
      f9Edges.set(col, bossTargets);
    }
    bossTargets.add(2);
    activeByFloor[MAP_FLOORS]!.add(2);
  }

  return { activeByFloor, edgesByFloor };
}

function pickWeightedKind(
  weights: FloorWeights,
  disallowed: Set<RunNodeKind>,
  avoid: Set<RunNodeKind>,
  rng: SeededRngStream,
): RunNodeKind {
  const entries = (Object.entries(weights) as [RunNodeKind, number][]).filter(
    ([kind, w]) => w > 0 && !disallowed.has(kind),
  );
  if (entries.length === 0) return 'battle_easy';

  const preferred = entries.filter(([kind]) => !avoid.has(kind));
  const pool = preferred.length > 0 ? preferred : entries;
  const total = pool.reduce((sum, [, w]) => sum + w, 0);
  let roll = rng.next() * total;
  for (const [kind, w] of pool) {
    roll -= w;
    if (roll <= 0) return kind;
  }
  return pool[pool.length - 1]![0];
}

/** 检查是否存在从第 1 层到第 10 层的 0 精英安全路径 */
export function hasZeroElitePath(nodes: readonly RunMapNode[]): boolean {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const queue = nodes.filter((n) => n.floor === 1 && !isEliteKind(n.kind));
  const seen = new Set<string>(queue.map((n) => n.id));

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.floor === MAP_FLOORS) return true;
    for (const nextId of cur.nextIds) {
      if (seen.has(nextId)) continue;
      const next = byId.get(nextId);
      if (!next || isEliteKind(next.kind)) continue;
      seen.add(nextId);
      queue.push(next);
    }
  }
  return false;
}

/** 将一条从第 1 层到第 10 层的路径上的精英降级为困难战，确保 0 精英保底线 */
function enforceZeroElitePath(nodes: RunMapNode[], rng: SeededRngStream): void {
  if (hasZeroElitePath(nodes)) return;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let cur = rng.pick(nodes.filter((n) => n.floor === 1));
  while (cur.floor < MAP_FLOORS) {
    if (isEliteKind(cur.kind)) cur.kind = 'battle_easy';
    const next = byId.get(rng.pick(cur.nextIds));
    if (!next) break;
    cur = next;
  }
}

/** 确保全图至少有 1 个精英（不破坏 0 精英路径与禁连约束），并提升 headlinerCount 个为巡演头牌 */
function ensureEliteAndHeadliner(
  nodes: RunMapNode[],
  parentsById: Map<string, RunMapNode[]>,
  config: ActMapConfig,
  rng: SeededRngStream,
): void {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let elites = nodes.filter((n) => isEliteKind(n.kind));

  if (elites.length === 0) {
    const candidates = rng.shuffle(
      nodes.filter((n) => n.floor >= 4 && n.floor <= 8 && n.floor !== 6),
    );
    for (const cand of candidates) {
      const parents = parentsById.get(cand.id) ?? [];
      const children = cand.nextIds.map((id) => byId.get(id)).filter((x): x is RunMapNode => Boolean(x));
      if (parents.some((p) => isEliteKind(p.kind)) || children.some((c) => isEliteKind(c.kind))) {
        continue;
      }
      const prevKind = cand.kind;
      cand.kind = 'elite';
      if (hasZeroElitePath(nodes)) {
        elites = [cand];
        break;
      }
      cand.kind = prevKind;
    }
  }

  if (config.headlinerCount > 0) {
    const preferredElites = elites.filter((n) => n.floor >= 5);
    const headlinerPool = rng.shuffle(preferredElites.length > 0 ? preferredElites : elites);
    for (let i = 0; i < Math.min(config.headlinerCount, headlinerPool.length); i += 1) {
      headlinerPool[i]!.kind = 'elite_headliner';
    }
  }
}

/** 生成指定幕的 5×10 随机拓扑地图 */
export function generateActMap(
  act: 1 | 2 | 3,
  rng: SeededRngStream,
  customConfig?: ActMapConfig,
): RunMapState {
  const config = customConfig ?? ACT_MAP_CONFIGS[act];
  const { activeByFloor, edgesByFloor } = buildWalkTopology(config, rng);

  const nodes: RunMapNode[] = [];
  const byId = new Map<string, RunMapNode>();
  const parentsById = new Map<string, RunMapNode[]>();

  for (let floor = 1; floor <= MAP_FLOORS; floor += 1) {
    const cols = [...activeByFloor[floor]!].sort((a, b) => a - b);
    for (const col of cols) {
      const nextCols = [...(edgesByFloor[floor]!.get(col) ?? [])].sort((a, b) => a - b);
      const node: RunMapNode = {
        id: nodeIdOf(floor, col),
        floor,
        col,
        kind: 'battle_easy',
        nextIds: nextCols.map((nc) => nodeIdOf(floor + 1, nc)),
      };
      nodes.push(node);
      byId.set(node.id, node);
      parentsById.set(node.id, []);
    }
  }

  for (const node of nodes) {
    for (const nextId of node.nextIds) {
      parentsById.get(nextId)?.push(node);
    }
  }

  for (let floor = 1; floor <= MAP_FLOORS; floor += 1) {
    for (const node of nodes.filter((n) => n.floor === floor)) {
      if (floor === 1) {
        node.kind = 'battle_easy';
        continue;
      }
      if (floor === 6) {
        node.kind = 'chest';
        continue;
      }
      if (floor === 10) {
        node.kind = 'boss';
        continue;
      }

      const weights =
        floor <= 3
          ? config.earlyWeights
          : floor <= 5
            ? config.midWeights
            : floor <= 8
              ? config.lateWeights
              : config.f9Weights;

      const disallowed = new Set<RunNodeKind>();
      if (floor <= 3) disallowed.add('elite');

      const parents = parentsById.get(node.id) ?? [];
      for (const p of parents) {
        const group = specialGroup(p.kind);
        if (group === 'elite') disallowed.add('elite');
        if (group === 'shop') disallowed.add('shop');
        if (group === 'rehearsal') disallowed.add('rehearsal');
      }

      const avoid = new Set<RunNodeKind>();
      for (const p of parents) {
        for (const sibId of p.nextIds) {
          if (sibId === node.id) continue;
          const sib = byId.get(sibId);
          if (sib && sib.col < node.col) avoid.add(sib.kind);
        }
      }

      node.kind = pickWeightedKind(weights, disallowed, avoid, rng);
    }
  }

  enforceZeroElitePath(nodes, rng);
  ensureEliteAndHeadliner(nodes, parentsById, config, rng);
  applyV64MapPacingGuards(act, nodes, parentsById, byId, rng);

  return {
    act,
    bossEnemyId: rng.pick(config.bossPool),
    nodes,
    currentNodeId: null,
    visitedNodeIds: [],
  };
}
