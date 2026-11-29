/**
 * 第一幕路线图：横向 10 层、树状分叉与汇合。
 * 第 1 层热身；第 9 层固定排练室；第 10 层 Boss；中段混入精英/事件/商店。
 */
import { createRng } from '../../core/rng';
import { content } from '../../content';
import type { BandId } from '../data/types';

export type NodeKind = 'normal' | 'elite' | 'boss' | 'event' | 'rest' | 'shop' | 'chest';

export interface MapNode {
  id: string;
  layer: number;
  column: number;
  kind: NodeKind;
  enemyId: string;
  /** 事件节点的内容 id；战斗节点为空。 */
  eventId?: string;
  /** 该路线节点是宝箱怪伪装的精英战。 */
  chestMimic?: boolean;
  /** 可前往的下一层节点 id。 */
  next: string[];
}

/** 每列节点类型池；列内顺序按种子打乱，数量保持固定。 */
const LAYER_KINDS: NodeKind[][] = [
  ['normal'],
  ['normal', 'event'],
  ['normal', 'shop', 'chest'],
  ['elite', 'normal'],
  ['normal', 'event'],
  ['event', 'event'],
  ['elite', 'normal', 'event'],
  ['normal', 'shop', 'chest'],
  ['rest'],
  ['boss'],
];

/** 按种子生成列间连线：每个节点连 1–2 个后继，并保证每个后继至少有一个前驱。 */
function buildEdges(kindsByLayer: NodeKind[][]): number[][][] {
  const edges: number[][][] = [];
  for (let layer = 0; layer < kindsByLayer.length - 1; layer++) {
    const current = kindsByLayer[layer]!.length;
    const nextCount = kindsByLayer[layer + 1]!.length;
    const links: number[][] = Array.from({ length: current }, () => []);
    if (nextCount === 1) {
      for (const list of links) list.push(0);
    } else {
      // 每个后继只挂到一个前驱；前驱顺序与后继顺序一致，保证直线不交叉。
      for (let target = 0; target < nextCount; target++) {
        const parent = Math.round((target * (current - 1)) / (nextCount - 1));
        links[parent]!.push(target);
      }
      // 没有后继的节点补一条就近汇合边，避免死路；仍保持单调。
      for (let parent = 0; parent < current; parent++) {
        if (links[parent]!.length > 0) continue;
        const target = Math.min(
          nextCount - 1,
          Math.round((parent * (nextCount - 1)) / Math.max(1, current - 1)),
        );
        links[parent]!.push(target);
        links[parent]!.sort((a, b) => a - b);
      }
    }
    edges.push(links);
  }
  return edges;
}

const ENEMIES_BY_KIND: Record<'normal' | 'elite' | 'boss', string[]> = {
  normal: content.enemies.filter((enemy) => enemy.kind === 'normal').map((enemy) => enemy.id),
  elite: content.enemies.filter((enemy) => enemy.kind === 'elite').map((enemy) => enemy.id),
  boss: content.enemies.filter((enemy) => enemy.kind === 'boss').map((enemy) => enemy.id),
};

export const MAP_LAYER_COUNT = LAYER_KINDS.length;

export function generateMap(seed: number): MapNode[][] {
  const rng = createRng((seed ^ 0x9e3779b9) >>> 0);
  const used = new Set<string>();
  const usedEventIds = new Set<string>();
  const activeEvents = content.events.filter((event) => event.active !== false);
  let eventTagPool = rng.shuffle([...new Set(activeEvents.map((event) => event.tag))]);
  const kindsByLayer = LAYER_KINDS.map((kinds, layer) =>
    layer === 0 || layer === LAYER_KINDS.length - 1 ? kinds : rng.shuffle(kinds),
  );
  const edges = buildEdges(kindsByLayer);

  return kindsByLayer.map((kinds, layer) => {
    return kinds.map((kind, column) => {
      const next = (edges[layer]?.[column] ?? []).map((nextColumn) => `node-${layer + 1}-${nextColumn}`);
      if (kind === 'event' || kind === 'chest' || kind === 'rest' || kind === 'shop') {
        let eventId: string | undefined;
        if (kind === 'event' && layer === 5) {
          eventId = column === 0 ? 'ev-chest-common' : 'ev-chest-common-b';
        } else if (kind === 'event') {
          const tag = eventTagPool.find((candidate) =>
            activeEvents.some((event) => event.tag === candidate && !usedEventIds.has(event.id)),
          );
          const candidates = activeEvents.filter(
            (event) => event.tag === tag && !usedEventIds.has(event.id),
          );
          const picked = candidates.length
            ? rng.pick(candidates)
            : rng.pick(activeEvents.filter((event) => !usedEventIds.has(event.id)));
          eventId = picked?.id;
          if (picked) {
            usedEventIds.add(picked.id);
            eventTagPool = eventTagPool.filter((candidate) => candidate !== picked.tag);
          }
        }
        return {
          id: `node-${layer}-${column}`,
          layer,
          column,
          kind,
          enemyId: '',
          ...(eventId ? { eventId } : {}),
          next,
        } satisfies MapNode;
      }

      const basePool =
        layer === 0 ? ['enemy-practice-room'] : ENEMIES_BY_KIND[kind as 'normal' | 'elite' | 'boss'];
      let pool = basePool.filter((id) => !used.has(id));
      if (pool.length === 0) pool = basePool;
      const enemyId = rng.pick(pool);
      used.add(enemyId);
      return {
        id: `node-${layer}-${column}`,
        layer,
        column,
        kind,
        enemyId,
        next,
      } satisfies MapNode;
    });
  });
}

export function nodeAt(map: MapNode[][], layer: number, nodeId: string): MapNode | undefined {
  return map[layer]?.find((node) => node.id === nodeId);
}

export type { BandId };
