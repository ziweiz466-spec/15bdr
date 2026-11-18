/**
 * 战斗状态类型。全部可 JSON 序列化，便于存档与测试复现。
 */
import type { BandId, CardEffect, CardRef, CardColor, Color, PassiveDef } from '../data/types';
import type { RngState } from '../../core/rng';

export type CombatPhase = 'player' | 'settling' | 'won' | 'lost';

export interface CardModifier {
  id: string;
  /** 来源：卡牌、角色被动、遗物或其他。 */
  source: 'card' | 'passive' | 'relic' | 'other';
  property: 'score' | 'baseMult' | 'mult' | 'draw';
  value: number;
  /** battle=本场战斗，turn=本回合。 */
  duration: 'battle' | 'turn';
  stackRule: 'stack' | 'max';
  /** 可读来源名，用于永久成长提示。 */
  label?: string;
}

export interface CardInstance {
  uid: string;
  cardId: string;
  /** 本实例是否已强化（整局永久或战斗内临时）。 */
  upgraded?: boolean;
  /** 本场战斗内挂在该实例上的修正。 */
  modifiers?: CardModifier[];
  /** 保留到后续战斗的标记（后台支援等）。 */
  flags?: string[];
  /** 是否为本场战斗内生成的复制品。 */
  createdInBattle?: boolean;
  /** 状态牌在后台的剩余倒计时。 */
  countdown?: number;
  /** 听泉鉴定：真品额外 +6，一眼假基础分归零。 */
  appraisal?: 'real' | 'fake';
  /** 丁真封锁：本回合不可打出。 */
  locked?: boolean;
  layers?: number;
}

interface PendingMeta {
  id?: string;
  source?: string;
  /** 剩余可用次数；缺省表示不限。 */
  remaining?: number;
  duration?: 'turn' | 'battle';
}

export interface PlayedCard {
  cardId: string;
  color: CardColor;
  /** 本次出牌造成的固定分变化（含费用/障碍惩罚）。 */
  scoreDelta: number;
}

export interface TurnStats {
  cardsPlayed: number;
  colorCount: Record<Color, number>;
  colors: Color[];
  backstageEntered: number;
  backstageLeft: number;
  drawn: number;
  discarded: number;
  lastColor: Color | null;
}

export type PendingBuff = (
  | { kind: 'score'; amount: number; colors: CardColor[] }
  | { kind: 'baseMult'; amount: number; colors: CardColor[] }
) &
  PendingMeta;

export interface ScoreBreakdown {
  base: number;
  cardScore: number;
  passiveScore: number;
  penalty: number;
  addPool: number;
  /** 出牌阶段面板值（不含角色基础分）。 */
  cardPool: number;
  baseMultiplier: number;
  multipliers: number[];
  /** 敌方实时惩罚因子，默认 1；与 baseMult/indep 相乘。 */
  bossMultFactor: number;
  total: number;
  perCharacter: { characterId: string; baseScore: number }[];
}

export interface BattleReward {
  /** 敌人基础金币。 */
  baseGold: number;
  /** 提前达成目标的额外金币（Boss 恒为 0）。 */
  earlyBonus: number;
  /** 计算提前奖励时剩余的回合数。 */
  remainingTurns: number;
  /** 遗物提供的额外金币。 */
  relicGold: number;
  totalGold: number;
}

export interface PendingChoice {
  kind: 'discard' | 'recover' | 'move';
  count: number;
}

export type GameEventType =
  | 'turnStart'
  | 'turnEnd'
  | 'draw'
  | 'cardPlayed'
  | 'backstageEntered'
  | 'backstageLeft'
  | 'discard'
  | 'exhaust'
  | 'cardCopied'
  | 'enemyEffect'
  | 'settle';

/** 规则层事件：只记录发生了什么，不驱动逻辑。 */
export interface GameEvent {
  seq: number;
  turn: number;
  type: GameEventType;
  source?: string;
  cardUid?: string;
  cardId?: string;
  data?: Record<string, number | string>;
}

export interface CombatEvent {
  type: 'score' | 'baseMult' | 'mult';
  source: string;
  label: string;
  oldValue: number;
  change: number;
  newValue: number;
}

/** 卡面效果顺序执行时的暂停点：等待玩家选择目标后继续。 */
export interface EffectCursor {
  effects: readonly CardEffect[];
  /** 下一个待执行效果的下标。 */
  index: number;
  source: 'card' | 'passive' | 'relic';
  options: PlayOptions;
  moved: boolean;
  released: boolean;
  card?: CardInstance;
  scoreBefore: number;
  previousColor?: Color | null;
}

export interface CombatState {
  /** 下一张红牌结算后回到抽牌堆顶（野猫拨弦）。 */
  nextRedToTop?: boolean;
  nextRedToTopSourceUid?: string;
  /** 假面：本回合第一张牌不产生得分与倍率。 */
  maskFirstCard?: boolean;
  composerBuff?: { score: number; baseMult: number };
  seed: number;
  rng: RngState;
  bandId: BandId;
  /** 本场使用的五名角色（跨队自选）。 */
  characterIds: string[];
  /** 已强化的卡牌 defId；同一 id 的副本都按强化后计算。 */
  upgradedCardIds: string[];
  enemyId: string;
  turn: number;
  phase: CombatPhase;
  totalScore: number;
  targetScore: number;
  turnLimit: number;
  drawPile: CardInstance[];
  hand: CardInstance[];
  discard: CardInstance[];
  backstage: CardInstance[];
  /** 离场后不再回到抽牌堆的牌（设备障碍）。 */
  spent: CardInstance[];
  /** 通用消耗区：本场战斗不再回到抽牌/弃牌/手牌/后台。 */
  exhaust: CardInstance[];
  playedThisTurn: PlayedCard[];
  stats: TurnStats;
  pending: PendingBuff[];
  /** 打出卡牌后等待玩家选择的弃牌数量。 */
  pendingDiscard: number;
  /** 待从弃牌堆选择并置入后台的张数。 */
  pendingRecover: number;
  /** 待置入后台的手牌数。 */
  pendingMove: number;
  /** 当前待置入后台的位置（由来源效果决定）。 */
  pendingMovePosition?: 'top' | 'bottom';
  /** 多请求队列：按效果发生顺序依次要求玩家选择。 */
  pendingQueue: PendingChoice[];
  /** 卡面效果顺序执行的暂停点。 */
  effectCursor: EffectCursor | null;
  /** 本回合累加池的三部分。 */
  scoreCard: number;
  scorePassive: number;
  /** 负值表示惩罚。 */
  scorePenalty: number;
  baseMultiplier: number;
  multipliers: number[];
  bossMultFactor: number;
  /** 每回合限一次被动的已触发标记。 */
  onceFlags: Record<string, boolean>;
  lastDiscardedCardId?: string;
  /** 敌人一次性效果已触发标记。 */
  enemyFlags: Record<string, boolean>;
  catCounter?: number;
  triggerCounts?: Record<string, number>;
  ranaTopPlayed?: boolean;
  ranaResolving?: boolean;
  ranaLastTriggerUid?: string | null;
  ranaLastTriggerCount?: number;
  ranaFreeUid?: string | null;
  ranaFreeCount?: number;
  /** 待播放的演出事件（纯表现层，不参与规则）。 */
  presentation?: PresentationEvent[];
  heroFlags: Record<string, boolean>;
  /** 本场战斗内由被动永久提高的基础表演分。 */
  heroBonus: Record<string, number>;
  /** 开演结算后、任何战中成长之前的基础表演分快照（UI 对比用）。 */
  baseScoreInitial?: Record<string, number>;
  /** 被遗物固定的座位下标（0 起），不可拖动/换位。 */
  lockedSeats?: number[];
  /** 本场战斗内由被动永久提高的卡牌固定分（按 uid）。 */
  cardBonus: Record<string, number>;
  /** 待生效的"下一张牌独立倍率"。 */
  nextCardMults: number[];
  /** 下回合抽牌阶段的额外抽牌。 */
  nextTurnDraw: number;
  /** 当前正在打出的卡牌 uid（用于排除"选择一张手牌"时选中自己）。 */
  playingUid: string | null;
  backstageCap: number;
  /** 可配置规则（默认值可被卡牌/遗物改写）。 */
  drawPerTurn: number;
  handLimit: number;
  /** null 表示不限出牌数。 */
  maxPlaysPerTurn: number | null;
  levels: Record<string, number>;
  /** 角色 id → LV3 完整被动列表（覆盖 LV1 基础被动与 extraPassives）。 */
  passiveOverrides: Record<string, PassiveDef[]>;
  relics: string[];
  log: string[];
  /** 本次演奏的结构化数值事件，回合开始时清空。 */
  events: CombatEvent[];
  /** 上一次结算的事件快照，供结算播放使用。 */
  lastEvents: CombatEvent[];
  /** 条件卡触发统计：卡 id -> 打出次数与条件满足次数。 */
  conditionStats: Record<string, { total: number; met: number }>;
  /** 规则层事件流，按发生顺序追加。 */
  gameEvents: GameEvent[];
  /** 战斗内生成卡牌的 uid 计数。 */
  copySeq: number;
  /** 当前效果来源名，用于事件与日志。 */
  sourceName: string;
  lastBreakdown: ScoreBreakdown | null;
  /** 本场已累计金币。 */
  gold: number;
  /** 气势层数：每层使红色牌固定分 +4。 */
  morale: number;
  /** 是否处于独奏态（后藤一里）。 */
  solo?: boolean;
  soloTurn?: number;
  /** 本回合连续打出的红牌张数。 */
  consecutiveRed?: number;
  /** 本回合获得【全色】的手牌 uid。 */
  allColorUids?: string[];
  /** 下一张打出的牌临时视为全色。 */
  nextAllColor?: boolean;
  /** 本回合计数。 */
  copiedThisTurn?: number;
  retrievedThisTurn?: number;
  baseLoweredThisTurn?: number;
  exhaustedThisTurn?: number;
  colorChangedThisTurn?: number;
  /** 本场所有红牌固定分加成。 */
  redCardFlatBonus?: number;
  /** 本场按卡牌 id 累计的固定分成长（所有同名牌生效）。 */
  cardIdBonus: Record<string, number>;
  /** 胜利时的奖励明细；未胜利为 null。 */
  lastReward: BattleReward | null;
}

export interface CombatConfig {
  seed: number;
  bandId: BandId;
  /** 覆盖队伍角色（须恰好 5 人）。 */
  characterIds?: string[];
  enemyId: string;
  /** 覆盖初始卡组，便于测试（无实例信息）。 */
  deckCardIds?: string[];
  /** 覆盖初始卡组（含实例 uid 与强化状态）。 */
  deck?: CardRef[];
  levels?: Record<string, number>;
  /** 事件带来的永久基础分修正。 */
  characterBaseBonus?: Record<string, number>;
  /** 目标分缩放（按地图层数），默认 1。 */
  targetScale?: number;
  /** LV3 被动覆盖：角色 id → 完整被动列表（或单条旧格式）。 */
  passiveOverrides?: Record<string, PassiveDef | PassiveDef[]>;
  relics?: string[];
  upgradedCardIds?: string[];
  cardIdBonus?: Record<string, number>;
  drawPerTurn?: number;
  handLimit?: number;
  maxPlaysPerTurn?: number | null;
  backstageCap?: number;
}

export interface PlayOptions {
  /** 是否由牌库顶效果直接打出。 */
  fromTop?: boolean;
  /** 费用支付：需要从手牌置入后台的 uid。 */
  costUids?: string[];
  /** 费用支付：后台自选费用的 uid。 */
  backstageCostUids?: string[];
  /** 效果需要置入后台的手牌 uid；缺省时自动取最前面的合法牌。 */
  moveUids?: string[];
  /** 效果需要弃掉的手牌 uid；缺省时自动取最前面的合法牌。 */
  discardUids?: string[];
  /** 为 true 时弃牌效果暂不结算，留到 UI 选择（先抽牌再弃牌）。 */
  deferDiscard?: boolean;
}

export type PresentationDirection = 'TO_BACKSTAGE' | 'TO_DISCARD' | 'TO_EXHAUST' | 'TO_HAND';

export type PresentationEvent =
  | { kind: 'CARD_AUTO_PLAY'; cardId: string; sourceLabel: string }
  | { kind: 'CARD_FORCE_MOVE'; cardId: string; direction: PresentationDirection; sourceLabel: string }
  | { kind: 'ENEMY_TRIGGER'; enemyName: string; ruleTitle: string; detailText: string }
  | { kind: 'PASSIVE_TRIGGER'; targetType: 'ROLE' | 'BACKSTAGE'; targetIndex: number; floatText: string }
  | { kind: 'SCORE_DELTA'; base: number; mult: number; turnTotal: number };

export interface CombatView {
  turn: number;
  phase: CombatPhase;
  totalScore: number;
  targetScore: number;
  turnLimit: number;
  hand: CardInstance[];
  drawCount: number;
  discardCount: number;
  backstage: CardInstance[];
  backstageCap: number;
  log: string[];
  gold: number;
  lastReward: BattleReward | null;
}
