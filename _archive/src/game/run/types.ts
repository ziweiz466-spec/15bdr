/**
 * 单局状态：第一幕路线图、金币/经验、战斗后卡牌与遗物奖励。
 * 全部可 JSON 序列化，便于存档。
 */
import type { BandId, CardRef, EventEffect } from '../data/types';
import type { CombatState } from '../combat/types';
import type { MapNode } from './map';

export type RunPhase = 'map' | 'battle' | 'reward' | 'event' | 'rest' | 'shop' | 'levelup' | 'won' | 'lost';

export type EventStage = 'choice' | 'pickCard' | 'pickCharacter' | 'pickRemove' | 'allocate' | 'result';

export type RestStage = 'choice' | 'pickCharacter' | 'pickCard' | 'result';

/** 休整点进行中的临时状态；结束后清空。 */
export interface RunRest {
  stage: RestStage;
  action: 'train' | 'remove' | null;
  message: string;
}

/** 事件进行中的临时状态；结束后清空。 */
export interface RunEvent {
  defId: string;
  stage: EventStage;
  optionId: string | null;
  /** 三选一候选（乐器店）或移除候选 uid。 */
  cardChoices: string[];
  /** 交互选择完成后仍需执行的效果。 */
  pendingEffects?: EventEffect[];
  /** 角色选择阶段对应的效果。 */
  characterEffect?: 'exp' | 'base' | 'adjacent';
  characterAmount?: number;
  characterAdjacentAmount?: number;
  /** 结果文本，供结果页展示。 */
  message: string;
  /** 本次已获得的金币变化，用于结果高亮。 */
  goldDelta: number;
}

export type ShopStage = 'browse' | 'pickRemove' | 'result';

export interface ShopItem {
  id: string;
  kind: 'card' | 'relic';
  refId: string;
  price: number;
  sold: boolean;
}

/** 商店访问期间的临时状态；离开后清空。 */
export interface RunShop {
  stage: ShopStage;
  items: ShopItem[];
  removePrice: number;
  removeUsed: boolean;
  message: string;
}

export interface RunState {
  seed: number;
  /** 玩家可见的主种子（6–8 位）；旧存档回退为数字种子。 */
  masterSeed: string;
  /** 各独立随机流已消耗的次数。 */
  rngCounters: Record<'map' | 'card' | 'relic' | 'event' | 'combat', number>;
  bandId: BandId;
  /** 本局五名角色（支持跨队自选）。 */
  characterIds: string[];
  phase: RunPhase;
  /** 当前所在层；-1 表示尚未选择第一个节点。 */
  layer: number;
  /** 当前节点 id。 */
  nodeId: string | null;
  /** 已走过的节点 id（用于路线图金色轨迹）。旧存档可能没有。 */
  visitedPath?: string[];
  gold: number;
  /** 尚未分配的经验池。 */
  expPool: number;
  /** 角色 id → 已分配经验（累计）。 */
  charExp: Record<string, number>;
  /** 已选过 LV2 专属卡的角色。 */
  lv2Chosen: string[];
  /** 角色 id → 已选 LV3 选项 id。 */
  lv3Chosen: Record<string, string>;
  /** 已解锁、进入本局稀有奖励池的专属卡（LV3 后）。 */
  unlockedRareCardIds?: string[];
  /** 升级时待选择；选择完成后清空。 */
  pendingLevel: { characterId: string; level: 2 | 3 } | null;
  /** LV2 本次三选一候选（从 4 张池中抽 3）。 */
  lv2Offer: string[];
  /** 升级选择结束后回到的界面。 */
  levelupFrom: 'reward' | 'rest' | 'event' | 'map' | null;
  /** 角色 id → 基础分加成（等级 - 1）。 */
  levels: Record<string, number>;
  /** 事件带来的永久基础分修正。 */
  characterBaseBonus?: Record<string, number>;
  /** 当前卡组（实例；uid 整局唯一，强化按实例记录）。 */
  deck: CardRef[];
  /** 当前卡组 defId 列表（兼容旧逻辑，与 deck 同步）。 */
  deckCardIds: string[];
  /** 新建卡牌实例的自增序号。 */
  uidSeq: number;
  /** 已强化过的卡牌 defId（同一 id 的所有副本视为已强化）。 */
  upgradedCardIds: string[];
  /** 遗物带来的按卡牌定义永久固定分加成。 */
  cardIdBonus?: Record<string, number>;
  /** 领取新琴弦/旧琴盒后待处理的卡牌选择。 */
  relicChoice?: {
    kind: 'red-upgrade' | 'remove';
    uids: string[];
  } | null;
  /** 已获得遗物 id。 */
  relics: string[];
  /** 第一幕路线图。 */
  map: MapNode[][];
  /** 奖励三选一候选。 */
  rewardOptions: string[];
  /** 本次战斗后获得的遗物 id。 */
  lastRelic: string | null;
  /** 战斗奖励中待领取的遗物（领取或跳过后清空）。 */
  pendingRelic: string | null;
  relicResolved: boolean;
  lastGold: number;
  lastExp: number;
  combat: CombatState | null;
  event: RunEvent | null;
  rest: RunRest | null;
  shop: RunShop | null;
}

export interface RunConfig {
  seed: number;
  /** 可选主种子；缺省时由数字种子生成兼容值。 */
  masterSeed?: string;
  bandId: BandId;
  /** 跨队自选队伍；缺省则用 bandId 的默认五人。 */
  characterIds?: string[];
}
