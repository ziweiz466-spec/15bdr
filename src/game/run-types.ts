/**
 * V4 全局局内状态（RunState）与状态机类型定义
 * 纯逻辑层：严禁引入任何 DOM / 浏览器 API，所有字段均须可 JSON 序列化以支持房间级自动存档与 SL。
 */
import type { RngSnapshot } from '../core/rng';

/** 全局局内阶段（不含仅存在于 UI 外壳的 title 主界面） */
export type RunPhase =
  | 'depart'
  | 'map'
  | 'battle'
  | 'reward'
  | 'rehearsal'
  | 'shop'
  | 'event'
  | 'chest'
  | 'summary';

/** 地图节点类型（供 P2-1b 三幕 5×10 DAG 地图复用） */
export type RunNodeKind =
  | 'battle_easy'
  | 'battle_hard'
  | 'elite'
  | 'elite_headliner'
  | 'boss'
  | 'rehearsal'
  | 'shop'
  | 'event'
  | 'chest';

export interface RunMemberState {
  defId: string;
  level: 0 | 1 | 2 | 3;
  /** 1-5 号位索引（0..4），跨战斗持久保留站位 */
  slotIndex: number;
}

export interface RunMapNode {
  id: string;
  floor: number;
  col: number;
  kind: RunNodeKind;
  nextIds: string[];
  visited?: boolean;
}

export interface RunMapState {
  act: 1 | 2 | 3;
  bossEnemyId: string;
  nodes: RunMapNode[];
  currentNodeId: string | null;
  visitedNodeIds: string[];
}

/** `?` 突发事件动态保底权重池（85 / 10 / 3 / 2） */
export interface EventPityState {
  eventWeight: number;
  battleWeight: number;
  shopWeight: number;
  chestWeight: number;
  lastWasShop: boolean;
}

/** 战后 2+1 选卡槽位来源 */
export type RewardCardSlotKind = 'general' | 'exclusive' | 'exclusive_fallback';

export interface RewardCardOption {
  cardId: string;
  slotIndex: 0 | 1 | 2;
  slotKind: RewardCardSlotKind;
  ownerMemberId?: string;
  fallbackReason?: 'no_lv2_member' | 'empty_exclusive_pool';
}

export interface BattleRewardPayload {
  nodeKind: RunNodeKind;
  enemyId: string;
  enemyName: string;
  turnsUsed: number;
  maxTurns: number;
  remainingTurns: number;
  baseGold: number;
  turnBonusGold: number;
  totalGold: number;
  rehearsalPoints: number;
  goldClaimed: boolean;
  rehearsalClaimed: boolean;
  relicBonusGold?: number;
  relicId?: string | null;
  relicClaimed?: boolean;
  cardOptions: RewardCardOption[];
  pickedCardId: string | null;
  skippedCard: boolean;
  isBossVictory: boolean;
}

export interface ChestPayload {
  nodeKind: RunNodeKind;
  relicId: string | null;
  bonusGold: number;
  opened: boolean;
  claimed: boolean;
  emptyPoolFallback: boolean;
}

export type RehearsalPrimaryAction = 'gain_points' | 'remove_card';

export interface RehearsalLv2Choice {
  memberDefId: string;
  candidateCardIds: string[];
  pickedCardId: string | null;
  skipped: boolean;
}

export interface RehearsalPayload {
  nodeKind: RunNodeKind;
  /** 本房间主休整二选一是否已执行（+2 排练点 vs 永久删 1 张牌） */
  primaryAction: RehearsalPrimaryAction | null;
  pointsGained: number;
  removedCardId: string | null;
  /** 若某成员刚刚升至 LV2 且存在专属卡池，待完成的当场 4 抽 3 三选一 */
  pendingLv2Choice: RehearsalLv2Choice | null;
}

export interface ShopCardOffer {
  offerId: string;
  cardId: string;
  price: number;
  sold: boolean;
}

export interface ShopRelicOffer {
  offerId: string;
  relicId: string;
  price: number;
  sold: boolean;
}

export interface ShopPayload {
  nodeKind: RunNodeKind;
  cards: ShopCardOffer[];
  relics: ShopRelicOffer[];
  removeUsed: boolean;
  removedCardId: string | null;
}

/** 当前所在房间的可恢复上下文（用于刷新 SL 精确回到房间入口） */
export interface RunRoomPayload {
  nodeId?: string;
  nodeKind?: RunNodeKind;
  enemyId?: string;
  rewardGold?: number;
  rewardCardIds?: string[];
  rewardClaimedCard?: boolean;
  reward?: BattleRewardPayload;
  eventId?: string;
  chestRelicId?: string;
  chest?: ChestPayload;
  rehearsal?: RehearsalPayload;
  shop?: ShopPayload;
  outcome?: 'victory' | 'defeat';
}

export interface RunStats {
  battlesWon: number;
  elitesWon: number;
  bossesWon: number;
  cardsAdded: number;
  cardsRemoved: number;
  goldEarned: number;
  totalScore: number;
  turnsUsed: number;
}

export interface RunState {
  schemaVersion: 1;
  runId: string;
  seed: string;
  devMode: boolean;
  phase: RunPhase;
  act: 1 | 2 | 3;
  floor: number;
  gold: number;
  rehearsalPoints: number;
  /** 乐器行累计删牌次数（用于递增价计算） */
  shopRemoveCount: number;
  members: RunMemberState[];
  /** 主牌组卡牌 defId 列表 */
  deckCardIds: string[];
  /** 已获得遗物 id 列表 */
  relicIds: string[];
  /** 当前幕地图状态（出发确认后由地图生成器填充） */
  map: RunMapState | null;
  eventPity: EventPityState;
  currentRoom: RunRoomPayload | null;
  stats: RunStats;
  /** 房间入口时的多流随机状态快照（SL 严格回到该快照） */
  rngSnapshot: RngSnapshot;
  updatedAt: string;
}

export interface CreateRunOptions {
  seed: string;
  devMode?: boolean;
  memberIds?: readonly string[];
  createdAt?: string;
}

export interface RunSaveSummary {
  runId: string;
  seed: string;
  act: 1 | 2 | 3;
  floor: number;
  phase: RunPhase;
  gold: number;
  rehearsalPoints: number;
  deckSize: number;
  relicCount: number;
  updatedAt: string;
  recoveredFromBackup: boolean;
}
