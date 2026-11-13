/**
 * 第一幕路线图：横向 7 列、树状分叉与汇合。
 * 列节点数 1-2-3-2-3-2-1；边显式声明，节点类型与敌人按种子生成。
 * 起点固定为教学战；终点固定为首领。生成规则仍可在后续章节扩展。
 */
import { createRng } from '../../core/rng';
import { content } from '../../content';
import type { BandId } from '../data/types';

export type NodeKind = 'normal' | 'elite' | 'boss' | 'event' | 'rest' | 'shop';

export interface MapNode {
  id: string;
  layer: number;
  column: number;
  kind: NodeKind;
  enemyId: string;
  /** 事件节点的内容 id；战斗节点为空。 */
  eventId?: string;
  /** 可前往的下一层节点 id。 */
  next: string[];
}

/** 每列节点类型池；列内顺序按种子打乱，数量保持固定。 */
const LAYER_KINDS: NodeKind[][] = [
  ['normal'],
  ['event', 'normal'],
  ['normal', 'elite', 'normal'],
  ['rest', 'normal'],
  ['elite', 'shop', 'event'],
  ['normal', 'elite'],
  ['boss'],
];

/** 按种子生成列间连线：每个节点连 1–2 个后继，并保证每个后继至少有一个前驱。 */
function buildEdges(rng: ReturnType<typeof createRng>, kindsByLayer: NodeKind[][]): number[][][] {
  const edges: number[][][] = [];
  for (let layer = 0; layer < kindsByLayer.length - 1; layer++) {
    const current = kindsByLayer[layer]!.length;
    const nextCount = kindsByLayer[layer + 1]!.length;
    const links: number[][] = Array.from({ length: current }, () => []);
    for (let column = 0; column < current; column++) {
      // 按列位置对齐后继，避免长距离交叉线。
      const center = current === 1 ? (nextCount - 1) / 2 : (column / (current - 1)) * (nextCount - 1);
      const base = Math.min(nextCount - 1, Math.max(0, Math.floor(center)));
      links[column]!.push(base);
      if (nextCount > 1 && rng.next() < 0.6) {
        const second = base + (rng.next() < 0.5 ? -1 : 1);
        if (second >= 0 && second < nextCount) links[column]!.push(second);
      }
    }
    // 教学保底：保证第一层任意节点都能看到第二层的精英（玩家可主动挑战）。
    if (layer === 1) {
      const eliteColumn = kindsByLayer[2]!.indexOf('elite');
      if (eliteColumn >= 0) {
        for (const list of links) {
          if (!list.includes(eliteColumn)) list.push(eliteColumn);
        }
      }
    }
    const covered = new Set(links.flat());
    for (let target = 0; target < nextCount; target++) {
      if (covered.has(target)) continue;
      const candidates = links
        .map((list, column) => ({ column, list }))
        .filter((entry) => entry.list.length < 2);
      const pick = rng.pick(candidates.length > 0 ? candidates : links.map((list, column) => ({ column, list })));
      pick.list.push(target);
    }
    for (const list of links) list.sort((a, b) => a - b);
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
  let eventPool = rng.shuffle(content.events.map((event) => event.id));
  const kindsByLayer = LAYER_KINDS.map((kinds, layer) =>
    layer === 0 || layer === LAYER_KINDS.length - 1 ? kinds : rng.shuffle(kinds),
  );
  const edges = buildEdges(rng, kindsByLayer);

  return kindsByLayer.map((kinds, layer) => {
    return kinds.map((kind, column) => {
      const next = (edges[layer]?.[column] ?? []).map((nextColumn) => `node-${layer + 1}-${nextColumn}`);
      if (kind === 'event' || kind === 'rest' || kind === 'shop') {
        const eventId = kind === 'event' ? (eventPool[0] ?? content.events[0]?.id) : undefined;
        if (kind === 'event') eventPool = eventPool.slice(1);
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
