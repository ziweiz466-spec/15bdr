/**
 * 第一幕路线图（原型）：横向 6 层、分支与汇合，层间按固定边连接。
 * 节点类型目前只有普通/精英/首领；事件/休整/商店待系统实现后接入。
 * 具体层数与生成规则仍待 DEC-127；当前结构用于跑通路线选择与战斗闭环。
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

const LAYER_KINDS: NodeKind[][] = [
  ['normal', 'normal'],
  ['event', 'normal'],
  ['normal', 'elite'],
  ['event', 'rest'],
  ['elite', 'shop'],
  ['boss'],
];

/** 固定边：起点→第一层全连；之后逐步收束，形成分支与汇合。 */
const EDGES: number[][][] = [
  [[0, 1], [0, 1]],
  [[0], [0, 1]],
  [[0, 1], [1]],
  [[0, 1], [0, 1]],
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
  const eventIds = content.events.map((event) => event.id);
  let eventPool = rng.shuffle([...eventIds]);
  return LAYER_KINDS.map((kinds, layer) => {
    const picked: string[] = [];
    return kinds.map((kind, column) => {
      if (kind === 'event' || kind === 'rest' || kind === 'shop') {
        const eventId = kind === 'event' ? eventPool[0] ?? eventIds[0]! : undefined;
        if (kind === 'event') eventPool = eventPool.slice(1);
        return {
          id: `node-${layer}-${column}`,
          layer,
          column,
          kind,
          enemyId: '',
          ...(eventId ? { eventId } : {}),
          next: (EDGES[layer]?.[column] ?? []).map((nextColumn) => `node-${layer + 1}-${nextColumn}`),
        } satisfies MapNode;
      }
      // 第一层固定为两个教学敌人，避免开局随机到高目标分敌人。
      const basePool =
        layer === 0 && kind === 'normal'
          ? ['enemy-practice-room', 'enemy-metronome']
          : ENEMIES_BY_KIND[kind];
      let pool = basePool.filter((id) => !used.has(id) && !picked.includes(id));
      if (pool.length === 0) pool = basePool;
      const enemyId = rng.pick(pool);
      picked.push(enemyId);
      used.add(enemyId);
      return {
        id: `node-${layer}-${column}`,
        layer,
        column,
        kind,
        enemyId,
        next: (EDGES[layer]?.[column] ?? []).map((nextColumn) => `node-${layer + 1}-${nextColumn}`),
      } satisfies MapNode;
    });
  });
}

export function nodeAt(map: MapNode[][], layer: number, nodeId: string): MapNode | undefined {
  return map[layer]?.find((node) => node.id === nodeId);
}

export type { BandId };
