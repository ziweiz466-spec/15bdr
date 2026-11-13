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

/** 每列节点类型；顺序固定，敌人与事件按种子抽取。 */
const LAYER_KINDS: NodeKind[][] = [
  ['normal'],
  ['event', 'normal'],
  ['normal', 'elite', 'normal'],
  ['rest', 'normal'],
  ['elite', 'shop', 'event'],
  ['normal', 'elite'],
  ['boss'],
];

/** 固定边：EDGES[layer][column] = 下一列可去的 column 列表。 */
const EDGES: number[][][] = [
  [[0, 1]],
  [[0, 1], [1, 2]],
  [[0], [0, 1], [1]],
  [[0, 1], [1, 2]],
  [[0], [0, 1], [1]],
  [[0], [0]],
  [],
];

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

  return LAYER_KINDS.map((kinds, layer) => {
    return kinds.map((kind, column) => {
      const next = (EDGES[layer]?.[column] ?? []).map((nextColumn) => `node-${layer + 1}-${nextColumn}`);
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
