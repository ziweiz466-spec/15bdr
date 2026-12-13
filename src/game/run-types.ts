/**
 * V5.0 全局局内状态（RunState）与状态机类型定义
 * 纯逻辑层：严禁引入任何 DOM / 浏览器 API，所有字段均须可 JSON 序列化以支持房间级自动存档与 SL。
 */
import type { CardCraftKind, EventTag, MemberStar } from '../content/types';
import type { RngSnapshot } from '../core/rng';
import type { RunHistoryEntry } from './run-history';
import type { CharPackPayload, RehearsalLv2Choice, RunNodeKind, RunRoomPayload } from './run-room-types';

export * from './run-room-types';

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

export interface RunMemberState {
  defId: string;
  /** 兼容字段：V5.0 下与 star 保持同步（N 卡为 1，非 N 为 1/2/3） */
  level: 0 | 1 | 2 | 3;
  /** V5.0 角色星级（1★–3★；N 卡固定为 1） */
  star: MemberStar;
  /** V5.0 当前星级累计升星点数（1★→2★ 需 2 点，2★→3★ 需 3 点） */
  starPoints: number;
  /** 1-5 号位索引（0..4），跨战斗持久保留站位 */
  slotIndex: number;
  /** V5.2 累计分配给该角色的排练点数（不设上限） */
  rehearsalPointsSpent?: number;
  /** V5.2 由排练点独立带来的永久能力值加成（1★/2★ +2/点，3★ +4/点，不设上限） */
  rehearsalScoreBonus?: number;
  /** 本局永久基础能力值成长（遗物/事件/3★重复角色卡等） */
  permBaseScoreBonus?: number;
}

/** 局内持久卡牌来源 */
export type RunCardOrigin =
  | 'starter'
  | 'member_starter'
  | 'member_signature'
  | 'member_tool'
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
  craft?: CardCraftKind | string;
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

/** V5.0 角色卡包共享双保底计数器 */
export interface CharPackPityState {
  /** 连续未出 SR+ 的角色包数（满 4 则第 5 包必出 ≥1 槽 SR+） */
  packsSinceSrPlus: number;
  /** 连续未出 SSR+ 的角色包数（满 6 起每包 +8%） */
  packsSinceSsrPlus: number;
  /** V5.3 白银包连续只出 N 卡路人计数（连 2 包则第 3 包必出 ≥1 名 R+，触发清零） */
  silverNStreak?: number;
}

/** V5.0 通用卡牌包全局稀有大保底计数器 */
export interface CardPackPityState {
  /** 连续未出稀有的卡包数（每包 +4% 单张稀有率，连 4 包未出则第 5 包必出 ≥1 张稀有） */
  packsSinceRare: number;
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

export interface StarterBlessingOffer {
  tier: 'choice_2' | 'choice_3';
  optionIds: string[];
  resolved: boolean;
  pickedId?: string | null;
}

export interface RunState {
  schemaVersion: 3;
  runId: string;
  seed: string;
  devMode: boolean;
  phase: RunPhase;
  act: 1 | 2 | 3;
  floor: number;
  gold: number;
  /** V5.2 局外剩余体力（默认 3，超时战斗自动扣 1 体力续打 1 回合） */
  stamina: number;
  /** V5.2 局外体力上限（默认 3） */
  maxStamina: number;
  /** V5.2 待分配排练点池（开局 0，不设上限；非 N 角色每点 +2，3★ 双倍 +4） */
  rehearsalPoints: number;
  /** 乐器行累计删牌次数（用于递增价计算） */
  shopRemoveCount: number;
  /** V5.0 商店全局价格倍率（默认 1.0；高利贷事件 ×1.25） */
  shopPriceMultiplier: number;
  members: RunMemberState[];
  /** V5.0 开局新手招募包（depart 阶段未选定第 5 人前存在） */
  starterCharPack?: CharPackPayload | null;
  /** 主牌组持久卡牌实例列表（带唯一 uid 与局内持久状态） */
  deck: RunCardInstance[];
  /** 确定性卡牌实例自增序号 */
  nextCardUidSeq: number;
  /** 已获得遗物 id 列表 */
  relicIds: string[];
  /** 开局启程祝福 ID（独立池，绝不进常规遗物池） */
  blessingId?: string | null;
  /** 开局待选启程祝福（2 选 1 或 3 选 1；首局自动装配热身麦时为 null） */
  starterBlessingOffer?: StarterBlessingOffer | null;
  /** 遗物跨战持久计数器（如便利店集点卡 konbiniStamps / 热身麦 warmupBattlesUsed） */
  relicCounters?: Record<string, number>;
  /** 跨层剧情伏笔与已触发事件标记 */
  eventFlags?: Record<string, string | number | boolean>;
  /** 本局已遇到过的事件 ID（全三幕防重复） */
  seenEventIds?: string[];
  /** 相邻 `?` 节点类型冷却标签（禁止连续刷出同标签事件） */
  lastEventTag?: EventTag;
  /** 本幕已遇到过的敌人 ID（避免同幕重复遇敌，按遭遇先后排序） */
  seenEnemyIds?: string[];
  /** V5.2 冷落潜规则：被玩家在卡包回收或满编替换离队的非 N 角色 ID（后续卡包大幅降权） */
  shunnedMemberIds: string[];
  /** V5.3 同卡去重：上一个混搭包出现过的普通/进阶通用卡 ID（紧邻下一包权重临时降为 0×） */
  lastMixedPackGeneralCardIds?: string[];
  /** V5.0 角色卡包共享双保底计数 */
  charPity: CharPackPityState;
  /** V5.0 通用卡牌包 5 包稀有大保底计数 */
  cardPity: CardPackPityState;
  /** 兼容字段：与 cardPity.packsSinceRare * 4 同步 */
  rarePityBonus?: number;
  /** 兼容保留字段（V5.0 不再产生全局 LV2 选卡） */
  pendingGlobalLv2Choice?: RehearsalLv2Choice | null;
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
  /** 若显式传入 5 名成员 ID，则跳过新手拆包直接按指定阵容开局（供单测与沙盒使用） */
  memberIds?: readonly string[];
  /** 跳过启程祝福抽样与局外进度计数（供模拟基线使用） */
  skipStarterBlessing?: boolean;
  createdAt?: string;
}

export interface RunSaveSummary {
  runId: string;
  seed: string;
  act: 1 | 2 | 3;
  floor: number;
  phase: RunPhase;
  gold: number;
  stamina: number;
  maxStamina: number;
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

/** V5.2 局外默认体力与上限 */
export const DEFAULT_MAX_STAMINA = 3;

/** 兼容常量：升级到下一星级所需点数（V5.1：1★→2★ 需 2 点，2★→3★ 需 3 点） */
export const MEMBER_UPGRADE_COSTS: Readonly<Record<0 | 1 | 2, number>> = {
  0: 2,
  1: 2,
  2: 3,
};

export function canTransitionRunPhase(from: RunPhase, to: RunPhase): boolean {
  return ALLOWED_RUN_TRANSITIONS[from].includes(to);
}
