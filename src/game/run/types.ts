/**
 * 单局状态：第一幕路线图、金币/经验、战斗后卡牌与遗物奖励。
 * 全部可 JSON 序列化，便于存档。
 */
import type { BandId } from '../data/types';
import type { CombatState } from '../combat/types';
import type { MapNode } from './map';

export type RunPhase = 'map' | 'battle' | 'reward' | 'won' | 'lost';

export interface RunState {
  seed: number;
  bandId: BandId;
  /** 本局五名角色（支持跨队自选）。 */
  characterIds: string[];
  phase: RunPhase;
  /** 当前所在层；-1 表示尚未选择第一个节点。 */
  layer: number;
  /** 当前节点 id。 */
  nodeId: string | null;
  gold: number;
  /** 尚未分配的经验池。 */
  expPool: number;
  /** 角色 id → 已分配经验（累计）。 */
  charExp: Record<string, number>;
  /** 角色 id → 基础分加成（等级 - 1）。 */
  levels: Record<string, number>;
  /** 当前卡组（卡牌 defId 列表）。 */
  deckCardIds: string[];
  /** 已获得遗物 id。 */
  relics: string[];
  /** 第一幕路线图。 */
  map: MapNode[][];
  /** 奖励三选一候选。 */
  rewardOptions: string[];
  /** 本次战斗后获得的遗物 id。 */
  lastRelic: string | null;
  lastGold: number;
  lastExp: number;
  combat: CombatState | null;
}

export interface RunConfig {
  seed: number;
  bandId: BandId;
  /** 跨队自选队伍；缺省则用 bandId 的默认五人。 */
  characterIds?: string[];
}
