/**
 * 第一幕路线图（原型）：6 层、每层 1–2 个节点，层间全连接。
 * 具体层数与分支规则待 DEC-127 确认；当前结构用于跑通普通/精英/Boss 与遗物。
 */
import { createRng } from '../../core/rng';
import { content } from '../../content';
import type { BandId } from '../data/types';

export type NodeKind = 'normal' | 'elite' | 'boss';

export interface MapNode {
  id: string;
  layer: number;
  column: number;
  kind: NodeKind;
  enemyId: string;
}

const LAYER_KINDS: NodeKind[][] = [
  ['normal', 'normal'],
  ['normal', 'elite'],
  ['elite', 'normal'],
  ['normal'],
  ['normal', 'normal'],
  ['boss'],
];

const ENEMIES_BY_KIND: Record<NodeKind, string[]> = {
  normal: content.enemies.filter((enemy) => enemy.kind === 'normal').map((enemy) => enemy.id),
  elite: content.enemies.filter((enemy) => enemy.kind === 'elite').map((enemy) => enemy.id),
  boss: content.enemies.filter((enemy) => enemy.kind === 'boss').map((enemy) => enemy.id),
};

export const MAP_LAYER_COUNT = LAYER_KINDS.length;

export function generateMap(seed: number): MapNode[][] {
  const rng = createRng((seed ^ 0x9e3779b9) >>> 0);
  const used = new Set<string>();
  return LAYER_KINDS.map((kinds, layer) => {
    const picked: string[] = [];
    return kinds.map((kind, column) => {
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
      } satisfies MapNode;
    });
  });
}

export function nodeAt(map: MapNode[][], layer: number, nodeId: string): MapNode | undefined {
  return map[layer]?.find((node) => node.id === nodeId);
}

export type { BandId };
