import { describe, expect, it } from 'vitest';
import { generateMap, type MapNode } from '../src/game/run/map';
import { content } from '../src/content';

const LAYER_SIZES = [1, 2, 3, 2, 2, 2, 3, 3, 1, 1];

function reachable(map: MapNode[]): Set<string> {
  const byId = new Map(map.map((node) => [node.id, node]));
  const seen = new Set<string>();
  const queue = [map[0]!.id];
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const node = byId.get(id);
    if (!node) continue;
    for (const next of node.next) queue.push(next);
  }
  return seen;
}

describe('第一幕内容与随机性验收', () => {
  it('200 组种子：结构、可达、无交叉、无重敌', () => {
    const kinds = new Set<string>();
    const enemies = new Set<string>();
    const events = new Set<string>();
    for (let seed = 0; seed < 200; seed++) {
      const map = generateMap(seed).flat();
      expect(map).toHaveLength(20);
      expect(map.map((node) => node.layer)).toEqual(
        LAYER_SIZES.flatMap((size, layer) => Array.from({ length: size }, () => layer)),
      );
      expect(map[map.length - 1]!.kind).toBe('boss');
      expect(map[0]!.enemyId).toBe('enemy-practice-room');
      expect(reachable(map).size).toBe(map.length);

      for (const node of map) {
        kinds.add(node.kind);
        if (node.enemyId) enemies.add(node.enemyId);
        if (node.eventId) events.add(node.eventId);
        expect(node.next.every((id) => map.some((item) => item.id === id))).toBe(true);
        if (node.kind !== 'boss') expect(node.next.length).toBeGreaterThan(0);
      }
      const battleEnemies = map.filter((node) => node.enemyId).map((node) => node.enemyId);
      expect(new Set(battleEnemies).size).toBe(battleEnemies.length);

      const routeEvents = map.filter((node) => node.eventId).map((node) => node.eventId);
      expect(new Set(routeEvents).size).toBe(routeEvents.length);
      const tags = routeEvents.map(
        (id) => content.events.find((event) => event.id === id)?.tag ?? id,
      );
      expect(new Set(tags).size).toBe(tags.length);

      // 同层连线按顺序单调，不交叉。
      for (let layer = 0; layer < LAYER_SIZES.length - 1; layer++) {
        const row = map.filter((node) => node.layer === layer).sort((a, b) => a.column - b.column);
        let previous = -1;
        for (const node of row) {
          const indices = node.next
            .map((id) => map.findIndex((item) => item.id === id))
            .sort((a, b) => a - b);
          expect(indices[0]).toBeGreaterThanOrEqual(previous);
          previous = indices[indices.length - 1] ?? previous;
        }
      }
    }
    expect(kinds).toEqual(new Set(['normal', 'elite', 'event', 'chest', 'rest', 'shop', 'boss']));
    expect(enemies.size).toBe(13);
    expect(events.size).toBe(12);
    const normalEvents = [...events].filter((id) => !id.startsWith('ev-chest-common'));
    expect(normalEvents.length).toBe(10);
    expect([...events].filter((id) => id.startsWith('ev-chest-common')).length).toBe(2);
  });
});
