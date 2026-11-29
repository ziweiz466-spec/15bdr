import type { CardDef } from './types';

/** 第一幕 V3.2 卡池只允许 card-v3-* 的通用/专属卡。 */
export function isV32PoolCard(card: CardDef): boolean {
  return Boolean(card.rewardPool) && card.id.startsWith('card-v3-');
}
