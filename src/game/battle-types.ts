/**
 * V4 战斗核心类型定义（纯逻辑，严禁依赖 DOM 或浏览器 API）
 */
import type {
  BackstageTriggerKind, BrewSpec, CardColor, CardCostSpec, CardEffectSpec, CardRarity,
  CountdownAccelTrigger, CountdownType, EnemyDef, MemberRarity, MemberStar, NegativeQuestSpec, QuestId, SupportAuraSpec,
} from '../content/types';
import type { SpecialBattleAffixId } from './battle-affixes';
import type { PendingBattleChoice } from './battle-choice-types';
import type { EnemyBattleRuntimeState } from './enemy-trait-types';
import type { BattleQuestState, QuestCompletionEvent } from './quest-engine';

export type { BattleQuestState, PendingBattleChoice, QuestCompletionEvent };

export type BattlePhase = 'setup' | 'perform' | 'victory' | 'defeat' | 'retreat';

export type PerformBlock =
  | 'members'
  | 'hand'
  | 'piles'
  | 'backstage'
  | 'enemy'
  | 'total';

export type BackstageLeaveReason = 'liberate' | 'consume' | 'evict' | 'retrieve' | 'perform_end';

export interface MemberSlot {
  /** 站位索引 0..4（对应 1..5 号位，演奏时从左到右结算） */
  slotIndex: number;
  defId: string;
  name: string;
  rarity?: MemberRarity;
  baseScore: number;
  permBonus: number;
  /** 本回合即时加减/乘算后的临时能力值增量（每次乘算立即折算进本字段，回合结束清零） */
  tempBonus: number;
  level: 0 | 1 | 2 | 3;
  /** V5.0 角色星级（1★–3★；N 卡固定为 1） */
  star?: MemberStar;
  /** 本回合是否处于「锁位」状态（锁定后不可拖动或换位，回合结束解除） */
  locked?: boolean;
  absent?: boolean;
  /** V5.1 Ave Mujica 【翻面】状态：表·素颜(false) ↔ 里·假面(true) */
  flipped?: boolean;
  flipProgress?: number;
  flipTarget?: number;
}

export interface CardInstance {
  uid: string;
  defId: string;
  name: string;
  color: CardColor;
  rarity: CardRarity;
  text: string;
  tooltip?: string;
  keywords: string[];
  requiresTarget?: boolean; retain?: boolean; nativeRetain?: boolean; innate?: boolean; exhaust?: boolean;
  backstageSupport?: boolean;
  backstagePerform?: boolean;
  destroyOnLeaveBackstage?: boolean;
  unplayable?: boolean;
  autoPlayOnDraw?: boolean;
  playCountValue?: number;
  backstageTrigger?: BackstageTriggerKind;
  costs?: CardCostSpec[];
  playEffects?: CardEffectSpec[];
  onDiscarded?: CardEffectSpec[];
  performEffects?: CardEffectSpec[];
  /** 状态牌叠层数；可选计数/倒计时/酝酿/驻场/任务/来源说明字段 */
  stacks: number;
  counter?: number;
  initialCountdown?: number;
  countdown?: number;
  cdType?: CountdownType;
  cdAccelOn?: CountdownAccelTrigger;
  cdAccelProgress?: number;
  countdownEffects?: CardEffectSpec[];
  zeroCountdownPerformEffects?: CardEffectSpec[];
  countsAsThreeColors?: boolean;
  countdownReady?: boolean;
  originNote?: string;
  brewSpec?: BrewSpec;
  handBrewPerTurn?: number;
  brewBonus?: number;
  brewTurns?: number;
  brewTriggersThisTurn?: number;
  doubleNextPlay?: boolean;
  supportAura?: SupportAuraSpec;
  questId?: QuestId;
  negativeQuest?: NegativeQuestSpec;
  /** V5.1 本回合被虹夏 3★ 等效果赋予的数值翻倍系数（默认 1） */
  valueMultiplier?: number;
  /** V6.0 本战永久赋予的【安可】次数（如虹夏 3★ 繁星之梦） */
  encoreBonus?: number;
  /** V6.0 完美连奏等按色追踪的回合临时任务计数 */
  questColorCounts?: Partial<Record<CardColor, number>>;
  /** 是否为【复制】产生的临时卡牌 */
  isCopiedTemp?: boolean;
  /** 是否被敌方特质归零（如五条悟无下限前 2 张牌） */
  zeroedByEnemy?: boolean;
  /** 局内持久实例标识与跨战改造字段（来自 RunCardInstance） */
  runCardUid?: string;
  permBonusScore?: number;
  craft?: string;
}

export interface CardPlayTarget {
  /** 目标角色站位索引 0..4 */
  memberSlot?: number;
  /** 作为前置代价弃置的另一张手牌 uid（单张） */
  discardHandUid?: string;
  /** 作为前置代价弃置的多张手牌 uid 列表（如《王炸破音》需弃 2 张） */
  preCostDiscardUids?: string[];
  /** 《暗度陈仓》等：指定埋入后台的手牌 uid */
  buryHandUid?: string;
  /** 《走后门》/《温柔提醒》等：指定投入后台顶部的手牌 uid */
  putBackstageHandUid?: string;
  /** 《红茶招待+》等：指定从后台取回的卡牌 uid 列表（0..maxCount 张） */
  retrieveBackstageUids?: string[];
  /** 《创可贴》等：指定赋予本场「保留」的手牌 uid */
  retainHandUid?: string;
  /** 《即兴编排》等：指定弃置的手牌 uid 列表 */
  discardHandUids?: string[];
  /** 《温柔的微笑》等：检视牌堆顶时选择投入后台的索引（默认 0） */
  scryPickIndex?: number;
  /** V6.0 【预知 N】：每张检视牌的去向（留顶/置底/弃置/销毁） */
  scryActions?: Record<string, 'top' | 'bottom' | 'discard' | 'destroy'>;
  /** 《精简歌单》：手牌中至多选择 N 张牌消耗 */
  exhaustHandUids?: string[];
  /** 《镜像音轨》：手牌中选择 1 张牌复制 */
  copyHandUid?: string;
  advanceCountdownUid?: string;
}

export interface ScoreStep {
  block: PerformBlock;
  sourceId: string;
  sourceName: string;
  deltaScore?: number;
  deltaBaseMult?: number;
  indepMult?: number;
  memberMultFactor?: number;
  note: string;
}

export interface MemberAbilityTargetDelta {
  memberDefId: string;
  memberName: string;
  slotIndex: number;
  beforeScore: number;
  afterScore: number;
  delta: number;
  factor?: number;
}

export interface MemberAbilityStep {
  sourceKind: 'member' | 'backstage' | 'relic' | 'quest' | 'enemy';
  sourceId: string;
  sourceName: string;
  label: string;
  note: string;
  targets: MemberAbilityTargetDelta[];
}

export interface PerformResult {
  turn: number;
  sumMemberSegments: number;
  performFlatBonus: number;
  enemyPenalty: number;
  teamBaseMult: number;
  teamIndepMultProduct: number;
  turnScore: number;
  newTotalScore: number;
  victory: boolean;
  steps: ScoreStep[];
  abilitySteps?: MemberAbilityStep[];
  /** V5.2 超时体力续命结果标记 */
  staminaConsumed?: boolean;
  staminaRemaining?: number;
  overtimeGranted?: boolean;
  overtimeNotice?: string;
}

export interface BattleOvertimeEvent {
  turn: number;
  staminaLeft: number;
  newMaxTurns: number;
  message: string;
}

export interface BattleTurnCounters {
  cardsPlayed: number;
  /** 本回合实际打出的卡牌张数（不受双踩加速/曲速拉满翻倍影响，用于敌人限牌/噪点压迫） */
  actualCardsPlayed: number;
  enemyYellowFeedbackTriggered: boolean;
  liberatedCount: number;
  lastCardColor?: CardColor;
  backstageLeftThisTurn: boolean;
  backstageLeftCount: number;
  backstageEnteredThisTurn: number;
  redTargetMemberIds: string[];
  redCardsPlayedThisTurn: number;
  redHitsByMember: Record<string, number>;
  nextYellowSkipBackstageCost: boolean;
  relicEnterTriggered: boolean;
  relicLeaveTriggered: boolean;
  yellowPlayedThisTurn: boolean;
  overclockAmpUsedThisTurn: boolean;
  /** 《双C位宣言》：本回合 2 号位也视为 3 号位 */
  dualCenterActive: boolean;
  /** 《曲速拉满》：本回合每张牌计为打出 2 张 */
  doubleCardPlayCount: boolean;
  /** 本回合已打出的非《粉红电吉他》红牌数（用于每回合首张红牌额外抽 1） */
  nonGuitarRedPlayed: number;
  /** 要乐奈 LV3 本回合已再生芭菲次数（每回合上限 2 次） */
  ranaParfaitRegenCount: number;
  /** 本回合是否已打出红/蓝牌（旧款效果器踏板） */
  redPlayedThisTurn: boolean;
  bluePlayedThisTurn: boolean;
  /** 本回合连续同色出牌记录（无线返听耳机） */
  colorStreakColor?: CardColor;
  colorStreakCount: number;
  /** 双轨混音台本回合已触发次数（每回合上限 2 次） */
  dualMixerTriggers: number;
  /** 要乐奈 3★ 招牌卡本回合已免费打出牌库顶次数（每回合上限 3 次） */
  freeTopDeckPlaysUsed: number;
  /** N 卡摄影师本回合是否已触发「首次有牌进入后台基本分 +3」 */
  npcPhotographerTriggered: boolean;
  /** V5.1 出框工艺本回合已触发额外抽 1 的卡牌 uid 列表（每回合每卡限 1 防无限） */
  fullArtCraftDrawnUids: string[];
  /** V5.1 本回合临时手牌上限修正（如延时效果器 +2）与驻场每回合限 1 标记 */
  turnHandLimitDelta: number;
  firstRetrieveDrawUsed: boolean;
  firstRedSupportBonusUsed: boolean;
  nijikaLiberateTriggers: number;
  ritsuRedBlueCount: number;
  discardedCountThisTurn: number;
  sakikoFirstConsumeUsed: boolean;
  umiriTriColorTriggered: boolean;
  firstCardEchoUsed?: boolean;
  firstHandDiscardRelicTriggered?: boolean;
  lastCostLiberatedColors?: CardColor[];
  soulGemTriggersThisTurn?: number;
  condenserMicUsedThisTurn?: boolean;
  twinMetronomeUsedThisTurn?: boolean;
  contractLimitPlays?: number;
  jointDefaultPenalty?: number;
  derivativesTriggeredThisTurn?: number;
  agedTapeUsedThisTurn?: boolean;
  ritsuRedBlueTotalThisTurn?: number;
}

export function createEmptyTurnCounters(): BattleTurnCounters {
  return {
    cardsPlayed: 0, actualCardsPlayed: 0, enemyYellowFeedbackTriggered: false, liberatedCount: 0,
    backstageLeftThisTurn: false, backstageLeftCount: 0, backstageEnteredThisTurn: 0,
    redTargetMemberIds: [], redCardsPlayedThisTurn: 0, redHitsByMember: {}, nextYellowSkipBackstageCost: false,
    relicEnterTriggered: false, relicLeaveTriggered: false, yellowPlayedThisTurn: false,
    overclockAmpUsedThisTurn: false, dualCenterActive: false, doubleCardPlayCount: false,
    nonGuitarRedPlayed: 0, ranaParfaitRegenCount: 0, redPlayedThisTurn: false, bluePlayedThisTurn: false,
    colorStreakCount: 0, dualMixerTriggers: 0, freeTopDeckPlaysUsed: 0, npcPhotographerTriggered: false,
    fullArtCraftDrawnUids: [], turnHandLimitDelta: 0, firstRetrieveDrawUsed: false, firstRedSupportBonusUsed: false,
    nijikaLiberateTriggers: 0, ritsuRedBlueCount: 0, discardedCountThisTurn: 0,
    sakikoFirstConsumeUsed: false, umiriTriColorTriggered: false,
  };
}

export interface BattleLifetimeCounters {
  firstDiscardCostTriggered: boolean;
  iemMonitorTriggered: boolean;
  npcLightingTriggered: boolean;
  purpleGeneratedOrConsumed: number;
  postBattleBonusGold: number;
  nextTurnDrawBonus: number; nextTurnBaseMultBonus?: number; nextTurnIndepMults?: number[];
  nextTurnMemberTempBonuses: Record<string, number>; prevTurnMemberSlots: Record<string, number>;
  backstageConsumedTotal: number; mutsumiLockedTurns: number;
  memberContribution: Record<string, number>; memberPeakTurn: Record<string, number>;
  extraFlags?: Record<string, number | boolean>;
}

export function createEmptyBattleCounters(): BattleLifetimeCounters {
  return {
    firstDiscardCostTriggered: false, iemMonitorTriggered: false, npcLightingTriggered: false,
    purpleGeneratedOrConsumed: 0, postBattleBonusGold: 0, nextTurnDrawBonus: 0, nextTurnMemberTempBonuses: {},
    prevTurnMemberSlots: {}, backstageConsumedTotal: 0, mutsumiLockedTurns: 0,
    memberContribution: {}, memberPeakTurn: {},
  };
}

export interface BattleState {
  turn: number;
  maxTurns: number;
  phase: BattlePhase;
  enemy: EnemyDef;
  runFloor?: number;
  initialBlankPrepRule?: boolean;
  /** V5.0 特殊战斗事件词缀（如地下擂台 / 加演赌约 / 三回合速通） */
  specialAffix?: SpecialBattleAffixId;
  relicIds: string[];
  blessingId?: string | null;
  relicCounters?: Record<string, number>;
  backstageCapacity: number;
  handLimit: number;
  /** 本回合已打出卡牌附带的永久/工艺基本分增量（回合末清零） */
  turnFlatBonus: number;
  /** 本回合生效的诅咒扣分（如上回合末留手的「高音啸叫」） */
  turnCursePenalty: number;
  /** 下回合将生效的诅咒扣分 */
  nextTurnCursePenalty: number;
  targetScore: number;
  totalScore: number;
  /** 剩余回合折算金币（提前达标时结算） */
  remainingTurnGold: number;
  /** V5.2 局外剩余体力（仅局内或显式传入时启用超时续命） */
  staminaRemaining?: number;
  /** V5.2 本场战斗已通过体力续命追加的额外回合数 */
  overtimeTurnsUsed?: number;
  /** V5.2 最近一次体力续命事件提示（供 UI 提示或测试校验） */
  lastOvertimeEvent?: BattleOvertimeEvent | null;
  /** 1..5 号位角色列表 */
  members: MemberSlot[];
  drawPile: CardInstance[];
  hand: CardInstance[];
  discardPile: CardInstance[];
  exhaustPile: CardInstance[];
  /** 后台堆栈：index 0 为顶部（Top），末尾为底部（Bottom） */
  backstage: CardInstance[];
  /** 全队基础倍率（初始 1.0，累加型直接相加） */
  teamBaseMult: number;
  /** 全队独立倍率列表（各来源相乘，不设上限） */
  teamIndepMults: number[];
  turnCounters: BattleTurnCounters;
  battleCounters: BattleLifetimeCounters;
  /** V5.1 本场战斗已激活的跨回合【任务】列表 */
  quests: BattleQuestState[];
  /** 任务卡在后台达成并消耗后的待播动画事件队列 */
  pendingQuestCompletions?: QuestCompletionEvent[];
  /** 三幕 45 敌人运行时特质状态 */
  enemyState?: EnemyBattleRuntimeState;
  pendingChoice?: PendingBattleChoice;
  lastPerform?: PerformResult;
  pendingMemberMultPops?: { memberDefId: string; factor: number }[];
  pendingAutoPlayLogs?: { cardDefId: string; cardName: string; color: string; text: string }[];
}
