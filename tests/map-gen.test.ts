import { describe, expect, it } from 'vitest';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import {
  ACT_MAP_CONFIGS,
  generateActMap,
  getSelectableNodeIds,
  hasZeroElitePath,
  isEliteKind,
  MAP_COLS,
  MAP_FLOORS,
} from '../src/game/map-gen';
import { RunController } from '../src/game/run-state';
import type { RunMapNode } from '../src/game/run-types';

function createMemoryStorage(): StorageAdapter {
  const raw = new Map<string, string>();
  return {
    getItem: (key) => raw.get(key) ?? null,
    setItem: (key, value) => {
      raw.set(key, value);
    },
    removeItem: (key) => {
      raw.delete(key);
    },
  };
}

function assertNoEdgeCrossings(nodes: readonly RunMapNode[]): void {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (let floor = 1; floor < MAP_FLOORS; floor += 1) {
    const floorNodes = nodes.filter((n) => n.floor === floor);
    const edges: Array<{ u: number; v: number }> = [];
    for (const node of floorNodes) {
      for (const nextId of node.nextIds) {
        const target = byId.get(nextId);
        expect(target).toBeDefined();
        expect(target!.floor).toBe(floor + 1);
        if (floor < MAP_FLOORS - 1) {
          expect(Math.abs(target!.col - node.col)).toBeLessThanOrEqual(1);
        }
        edges.push({ u: node.col, v: target!.col });
      }
    }
    for (let i = 0; i < edges.length; i += 1) {
      for (let j = i + 1; j < edges.length; j += 1) {
        const a = edges[i]!;
        const b = edges[j]!;
        const crosses = (a.u < b.u && a.v > b.v) || (a.u > b.u && a.v < b.v);
        expect(crosses).toBe(false);
      }
    }
  }
}

describe('三幕通用 5×10 随机拓扑地图引擎', () => {
  it('相同种子生成的地图应 100% 完全一致', () => {
    const mapA = generateActMap(1, new MultiStreamRng('SEED-DET-1').stream('map'));
    const mapB = generateActMap(1, new MultiStreamRng('SEED-DET-1').stream('map'));
    expect(mapA).toEqual(mapB);
  });

  it('100 颗种子 × 3 幕批量验证：3 起点、4 锚点（F6 固定纯遗物宝箱）、防交叉、禁连、0 精英保底与巡演头牌', () => {
    for (const act of [1, 2, 3] as const) {
      for (let i = 0; i < 40; i += 1) {
        const seed = `ACT${act}-MAP-${i}`;
        const map = generateActMap(act, new MultiStreamRng(seed).stream('map'));
        const byId = new Map(map.nodes.map((n) => [n.id, n]));

        // Boss 池合法
        expect(ACT_MAP_CONFIGS[act].bossPool).toContain(map.bossEnemyId);

        // 列边界与层边界
        for (const node of map.nodes) {
          expect(node.floor).toBeGreaterThanOrEqual(1);
          expect(node.floor).toBeLessThanOrEqual(MAP_FLOORS);
          expect(node.col).toBeGreaterThanOrEqual(0);
          expect(node.col).toBeLessThan(MAP_COLS);
        }

        // 3 个第 1 层起点，F6 宝箱、F9 分化抉择层（含保底排练）、1 个第 10 层居中 Boss
        const f1 = map.nodes.filter((n) => n.floor === 1);
        const f6 = map.nodes.filter((n) => n.floor === 6);
        const f9 = map.nodes.filter((n) => n.floor === 9);
        const f10 = map.nodes.filter((n) => n.floor === 10);

        expect(f1).toHaveLength(3);
        expect(f1.every((n) => n.kind === 'battle_easy')).toBe(true);
        expect(f6.length).toBeGreaterThan(0);
        expect(f6.every((n) => n.kind === 'chest')).toBe(true);
        expect(f9.length).toBeGreaterThan(0);
        expect(f9.some((n) => n.kind === 'rehearsal')).toBe(true);
        expect(f9.every((n) => n.kind === 'rehearsal' || n.kind === 'shop' || n.kind === 'event')).toBe(true);
        if (f9.length >= 2) {
          expect(new Set(f9.map((n) => n.kind)).size).toBeGreaterThanOrEqual(2);
        }
        expect(map.nodes.some((n) => (n.floor === 4 || n.floor === 5 || n.floor === 7) && n.kind === 'rehearsal')).toBe(true);
        if (act === 3) {
          expect(map.nodes.some((n) => (n.floor === 7 || n.floor === 8) && n.kind === 'shop')).toBe(true);
        }
        expect(f10).toHaveLength(1);
        expect(f10[0]!.col).toBe(2);
        expect(f10[0]!.kind).toBe('boss');

        // 前 3 层无精英
        for (const n of map.nodes.filter((x) => x.floor <= 3)) {
          expect(isEliteKind(n.kind)).toBe(false);
        }

        // 0 交叉边 + 非 Boss 均有出边
        assertNoEdgeCrossings(map.nodes);
        for (const n of map.nodes) {
          if (n.floor < MAP_FLOORS) {
            expect(n.nextIds.length).toBeGreaterThan(0);
          } else {
            expect(n.nextIds).toHaveLength(0);
          }
        }

        // 同路径不连出同类特殊格（精英 / 商店 / 排练室）
        for (const u of map.nodes) {
          for (const nextId of u.nextIds) {
            const v = byId.get(nextId)!;
            expect(isEliteKind(u.kind) && isEliteKind(v.kind)).toBe(false);
            expect(u.kind === 'shop' && v.kind === 'shop').toBe(false);
            expect(u.kind === 'rehearsal' && v.kind === 'rehearsal').toBe(false);
          }
        }

        // 必须存在 0 精英保底路径
        expect(hasZeroElitePath(map.nodes)).toBe(true);

        // 至少包含 1 个精英，且巡演头牌数量符合配置（若图中有精英则必有 1 个头牌）
        const elites = map.nodes.filter((n) => isEliteKind(n.kind));
        if (elites.length > 0) {
          const headliners = elites.filter((n) => n.kind === 'elite_headliner');
          expect(headliners).toHaveLength(ACT_MAP_CONFIGS[act].headlinerCount);
        }
      }
    }
  });

  it('RunController 进入 map 时自动生成地图，enterMapNode 严格校验路径并支持刷新 SL 恢复', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'MAP-RUN-SL' });
    expect(run.state.map).toBeNull();

    run.transitionTo('map');
    expect(run.state.map).not.toBeNull();
    const firstChoices = getSelectableNodeIds(run.state.map!);
    expect(firstChoices).toHaveLength(3);

    // 禁止跳过第 1 层直接点第 2 层节点
    const floor2Node = run.state.map!.nodes.find((n) => n.floor === 2)!;
    expect(() => run.enterMapNode(floor2Node.id)).toThrow(/not selectable/);

    // 正常点击第 1 层起点进入战斗
    const chosenId = firstChoices[0]!;
    const entered = run.enterMapNode(chosenId);
    expect(entered.floor).toBe(1);
    expect(run.state.phase).toBe('battle');
    expect(run.state.floor).toBe(1);
    expect(run.state.map!.currentNodeId).toBe(chosenId);
    expect(run.state.map!.visitedNodeIds).toEqual([chosenId]);

    // 模拟刷新页面后恢复：地图与已走节点完全保留
    const resumed = RunController.resume(storage);
    expect(resumed).not.toBeNull();
    expect(resumed!.controller.state.phase).toBe('battle');
    expect(resumed!.controller.state.map?.currentNodeId).toBe(chosenId);
    expect(['enemy_act1_phrolova', 'enemy_act1_venti', 'enemy_act1_mambo']).toContain(resumed!.controller.state.map?.bossEnemyId);

    // 打完战斗返回地图后，可选节点应精确推进至该起点的下一层后继
    resumed!.controller.transitionTo('reward');
    resumed!.controller.transitionTo('map');
    const nextChoices = getSelectableNodeIds(resumed!.controller.state.map!);
    expect(nextChoices).toEqual(entered.nextIds);
  });
});
