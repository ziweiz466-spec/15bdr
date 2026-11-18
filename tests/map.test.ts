import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/game/run/map';

const LAYER_SIZES = [1, 2, 3, 2, 2, 2, 3, 3, 1, 1];

describe('第一幕树状路线', () => {
  it('十列，列节点数 1-2-3-2-2-2-3-3-1-1，共 20 个节点', () => {
    const map = generateMap(42);
    expect(map).toHaveLength(10);
    expect(map.map((layer) => layer.length)).toEqual(LAYER_SIZES);
    expect(map.flat()).toHaveLength(20);
  });

  it('起点是单个教学战，终点是单个首领', () => {
    const map = generateMap(42);
    expect(map[0]).toHaveLength(1);
    expect(map[0]![0]!.kind).toBe('normal');
    expect(map[0]![0]!.enemyId).toBe('enemy-practice-room');
    expect(map[9]).toHaveLength(1);
    expect(map[9]![0]!.kind).toBe('boss');
  });

  it('第 6 层两个节点都是固定普通宝箱', () => {
    for (const seed of [1, 42, 20261118]) {
      const layer = generateMap(seed)[5]!;
      expect(layer).toHaveLength(2);
      expect(layer.map((node) => node.kind)).toEqual(['event', 'event']);
      expect(layer.map((node) => node.eventId)).toEqual([
        'ev-chest-common',
        'ev-chest-common-b',
      ]);
    }
  });

  it('所有 next 都指向存在的节点，且不是自环', () => {
    const map = generateMap(7);
    const byId = new Map(map.flat().map((node) => [node.id, node]));
    for (const node of map.flat()) {
      for (const nextId of node.next) {
        const target = byId.get(nextId);
        expect(target, `${node.id} → ${nextId}`).toBeDefined();
        expect(target!.layer).toBe(node.layer + 1);
        expect(target!.id).not.toBe(node.id);
      }
    }
  });

  it('从起点可达所有节点，且所有节点都能走到首领', () => {
    const map = generateMap(99);
    const byId = new Map(map.flat().map((node) => [node.id, node]));
    const seen = new Set<string>();
    const queue = [map[0]![0]!.id];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const next of byId.get(id)?.next ?? []) queue.push(next);
    }
    expect(seen.size).toBe(map.flat().length);

    const canReachBoss = new Set<string>([map[9]![0]!.id]);
    for (let layer = 9; layer >= 0; layer--) {
      for (const node of map[layer]!) {
        if (node.next.some((id) => canReachBoss.has(id))) canReachBoss.add(node.id);
      }
    }
    expect(canReachBoss.size).toBe(map.flat().length);
  });

  it('同一局内敌人不重复、事件不重复，且事件必带 eventId', () => {
    const map = generateMap(123);
    const enemies = map
      .flat()
      .filter((node) => node.kind === 'normal' || node.kind === 'elite' || node.kind === 'boss')
      .map((node) => node.enemyId);
    expect(new Set(enemies).size).toBe(enemies.length);
    const events = map.flat().filter((node) => node.kind === 'event');
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(new Set(events.map((node) => node.eventId)).size).toBe(events.length);
    for (const event of events) expect(event.eventId).toBeTruthy();
  });

  it('多组种子都保持层数、可达性与首领终局', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const map = generateMap(seed);
      expect(map.map((layer) => layer.length)).toEqual(LAYER_SIZES);
      const byId = new Map(map.flat().map((node) => [node.id, node]));
      for (const node of map.flat()) {
        for (const nextId of node.next) {
          expect(byId.get(nextId)?.layer).toBe(node.layer + 1);
        }
      }
      const seen = new Set<string>();
      const queue = [map[0]![0]!.id];
      while (queue.length > 0) {
        const id = queue.shift()!;
        if (seen.has(id)) continue;
        seen.add(id);
        for (const next of byId.get(id)?.next ?? []) queue.push(next);
      }
      expect(seen.size, `seed ${seed}`).toBe(20);
    }
  });

  it('列内类型顺序随种子变化', () => {
    const shapes = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const map = generateMap(seed);
      shapes.add(map.map((layer) => layer.map((node) => node.kind).join(',')).join('|'));
    }
    expect(shapes.size).toBeGreaterThan(1);
  });

  it('同层连线按顺序排列，不产生交叉', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const map = generateMap(seed);
      for (let layer = 0; layer < map.length - 1; layer++) {
        const targets = map[layer]!.flatMap((node) => node.next.map((id) => Number(id.split('-')[2])));
        for (let i = 1; i < targets.length; i++) {
          expect(targets[i]!, `seed ${seed} layer ${layer}`).toBeGreaterThanOrEqual(targets[i - 1]!);
        }
      }
    }
  });

  it('非 Boss 节点都有后继', () => {
    const map = generateMap(42);
    for (const node of map.slice(0, -1).flat()) {
      expect(node.next.length).toBeGreaterThan(0);
    }
  });

  it('同种子生成结果一致，不同种子会变化', () => {
    const a = generateMap(2026);
    const b = generateMap(2026);
    expect(a).toEqual(b);
    const c = generateMap(2027);
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
  });
});
