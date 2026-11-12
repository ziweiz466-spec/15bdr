/**
 * 单局状态：三场连续战斗、金币/经验与战斗后卡牌奖励。
 * 全部可 JSON 序列化，便于后续存档。
 */
import type { BandId } from '../data/types';
import type { CombatState } from '../combat/types';

export type RunPhase = 'battle' | 'reward' | 'won' | 'lost';

export interface RunState {
  seed: number;
  bandId: BandId;
  /** 0 起：当前/刚结束的战斗序号。 */
  battleIndex: number;
  phase: RunPhase;
  gold: number;
  /** 尚未分配的经验池。 */
  expPool: number;
  /** 角色 id → 已分配经验（累计）。 */
  charExp: Record<string, number>;
  /** 角色 id → 已提升等级。 */
  levels: Record<string, number>;
  /** 当前卡组（卡牌 defId 列表）。 */
  deckCardIds: string[];
  /** 本局固定敌人序列。 */
  enemyIds: string[];
  /** 奖励三选一候选。 */
  rewardOptions: string[];
  lastGold: number;
  lastExp: number;
  combat: CombatState | null;
}

export interface RunConfig {
  seed: number;
  bandId: BandId;
}
