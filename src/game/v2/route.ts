/** V2 第一幕 10 层路线：1 热身、9 整备、10 Boss；前 3 层无精英。 */
import { createRng } from '../../core/rng';
import { enemiesByKind, type V2Enemy } from './enemies';

export type V2NodeKind = 'warmup' | 'battle' | 'elite' | 'event' | 'shop' | 'rest' | 'boss';

export interface V2RouteNode {
  id: string;
  layer: number;
  kind: V2NodeKind;
  enemyId?: string;
}

export interface V2Route {
  seed: string;
  layers: V2RouteNode[][];
}

const BOSSES = () => enemiesByKind('boss');

export function createV2Route(seed: string): V2Route {
  const rng = createRng(`route:${seed}`);
  const layers: V2RouteNode[][] = [];
  const push = (layer: number, kind: V2NodeKind, enemy?: V2Enemy): void => {
    const list = layers[layer] ?? [];
    list.push({
      id: `l${layer + 1}n${list.length + 1}`,
      layer,
      kind,
      enemyId: enemy?.id,
    });
    layers[layer] = list;
  };

  for (let i = 0; i < 2; i += 1) push(0, 'warmup', enemiesByKind('warmup')[0]);

  for (let layer = 1; layer <= 7; layer += 1) {
    const count = layer === 7 ? 1 : 2;
    for (let i = 0; i < count; i += 1) {
      const roll = rng.next();
      if (layer >= 3 && roll < 0.2) {
        push(layer, 'elite', rng.pick(enemiesByKind('elite')));
      } else if (roll < 0.42) {
        push(layer, 'event');
      } else if (roll < 0.5) {
        push(layer, 'shop');
      } else {
        push(layer, 'battle', rng.pick(enemiesByKind('battle')));
      }
    }
  }

  push(8, 'rest');
  push(9, 'boss', rng.pick(BOSSES()));
  return { seed, layers };
}

export function routeNode(route: V2Route, id: string): V2RouteNode | undefined {
  return route.layers.flat().find((node) => node.id === id);
}
