/**
 * V4 全局局内状态（RunState）与状态机类型定义
 * 纯逻辑层：严禁引入任何 DOM / 浏览器 API，所有字段均须可 JSON 序列化以支持房间级自动存档与 SL。
 */
import type { RngSnapshot } from '../core/rng';
import type { RunHistoryEntry } from './run-history';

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
  /** 本局永久基础能力值成长（排练室/遗物/角色工艺等） */
  permBaseScoreBonus?: number;
  /** 角色轻工艺（prism_standee 流麻立牌 / full_art_stage 出框海报） */
  craft?: 'prism_standee' | 'full_art_stage';
}

/** 局内持久卡牌来源（为战绩日志、跨战改造与 Phase 3 图鉴打底） */
export type RunCardOrigin =
  | 'starter'
  | 'member_starter'
  | 'reward'
  | 'shop'
  | 'rehearsal_lv2'
  | 'event'
  | 'migrated';

/** 局内持久卡牌实例（含唯一 uid、来源记录与跨战持久改造字段） */
export interface RunCardInstance {
  uid: string;
  defId: string;
  acquiredFloor?: number;
  origin?: RunCardOrigin;
  permRetain?: boolean;
  permBonusScore?: number;
  craft?: string;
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

export interface EventPayload {
  nodeKind: RunNodeKind;
  eventId: string;
  chosenId: string | null;
  pendingRemoveCount: number;
  resultLines: string[];
  addedCardIds: string[];
  addedRelicIds: string[];
  removedCardIds: string[];
  goldDelta: number;
  rehearsalPointsDelta: number;
  resolved: boolean;
}

/** 当前所在房间的可恢复上下文（用于刷新 SL 精确回到房间入口） */
export interface RunRoomPayload {
  nodeId?: string;
  nodeKind?: RunNodeKind;
  fromQuestionMark?: boolean;
  enemyId?: string;
  rewardGold?: number;
  rewardCardIds?: string[];
  rewardClaimedCard?: boolean;
  reward?: BattleRewardPayload;
  eventId?: string;
  event?: EventPayload;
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
  schemaVersion: 2;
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
  /** 主牌组持久卡牌实例列表（带唯一 uid 与局内持久状态） */
  deck: RunCardInstance[];
  /** 确定性卡牌实例自增序号 */
  nextCardUidSeq: number;
  /** 已获得遗物 id 列表 */
  relicIds: string[];
  /** 遗物跨战持久计数器（如便利店集点卡 konbiniStamps） */
  relicCounters?: Record<string, number>;
  /** 跨层剧情伏笔标记（D-025 连续剧情链） */
  eventFlags?: Record<string, string | number | boolean>;
  /** 稀有卡保底累进加成（D-026 每开出 1 张非稀有 +2%，开出稀有归零） */
  rarePityBonus?: number;
  /** 当前幕地图状态（出发确认后由地图生成器填充） */
  map: RunMapState | null;
  eventPity: EventPityState;
  currentRoom: RunRoomPayload | null;
  stats: RunStats;
  /** 逐层巡演历程日志（支持 SL 同步与局末完整复盘） */
  history: RunHistoryEntry[];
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

export const VALID_RUN_PHASES: readonly RunPhase[] = [
  'depart',
  'map',
  'battle',
  'reward',
  'rehearsal',
  'shop',
  'event',
  'chest',
  'summary',
];

/** 合法的全局阶段转换白名单 */
export const ALLOWED_RUN_TRANSITIONS: Readonly<Record<RunPhase, readonly RunPhase[]>> = {
  depart: ['map'],
  map: ['battle', 'rehearsal', 'shop', 'event', 'chest', 'summary'],
  battle: ['reward', 'summary', 'map'],
  reward: ['map', 'summary'],
  rehearsal: ['map'],
  shop: ['map'],
  event: ['map', 'battle', 'shop', 'chest', 'summary'],
  chest: ['map'],
  summary: [],
};

export const RUN_PHASE_LABELS: Readonly<Record<RunPhase, string>> = {
  depart: '出发整备',
  map: '巡演路线图',
  battle: 'Live 演出战斗',
  reward: '战后结算奖励',
  rehearsal: '排练室',
  shop: '乐器行商店',
  event: '突发事件',
  chest: '赞助宝箱',
  summary: '巡演战绩结算',
};

/** 升级到下一 LV 所需排练点（1-2-3 梯度，满级累计 6 点） */
export const MEMBER_UPGRADE_COSTS: Readonly<Record<0 | 1 | 2, number>> = {
  0: 1,
  1: 2,
  2: 3,
};

export function canTransitionRunPhase(from: RunPhase, to: RunPhase): boolean {
  return ALLOWED_RUN_TRANSITIONS[from].includes(to);
}
