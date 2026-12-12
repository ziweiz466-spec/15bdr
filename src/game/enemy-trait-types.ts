/**
 * 三幕 45 敌人运行时状态与钩子类型定义（纯逻辑，严禁依赖 DOM）
 */
import type { CardColor } from '../content/types';
import type { CardInstance } from './battle-types';

export type PrimaryColor = 'red' | 'yellow' | 'blue';

export const OFF_PITCH_STATUS_ID = 'status_off_pitch';
export const OFF_PITCH_MULT_PENALTY = 0.15;
export const DISTRACTED_STATUS_ID = 'status_distracted';
export const STIFF_STATUS_ID = 'status_stiff';
export const MIMIC_CHEST_CARD_ID = 'token_mimic_chest';
export const RICKROLL_TAPE_CARD_ID = 'token_rickroll_tape';
export const AUDIO_FEEDBACK_CARD_ID = 'token_audio_feedback';
export const STAGE_FRIGHT_CARD_ID = 'token_stage_fright';
export const SIGNAL_CROSSTALK_CARD_ID = 'token_signal_crosstalk';
export const MADARA_MEMBER_SCORE_CAP = 90;

export interface EnemyBattleRuntimeState {
  /** 赛马娘·神曼波：全局累计出牌数（每 6 张强制结束回合） */
  mamboPlayCount: number;
  /** 赛马娘·神曼波：已达 6 牌，等待强制进入演奏 */
  forceEndTurnPending: boolean;
  /** 赛马娘·神曼波：第 4 回合目标分 ×1.2 是否已生效 */
  mamboScaled: boolean;
  /** 东海帝王：战初目标分 -15% 是否已生效 */
  teioReduced: boolean;
  /** 蓝蓝路：本回合第 4 张牌起累计的演奏扣分 */
  lanlanluPenaltyThisTurn: number;
  /** 芙莉莲宝箱怪等造成的本战持久手牌上限修正 */
  handLimitDelta: number;
  /** 战中金币余额快照（若提供）与累计金币变动 */
  availableGold?: number;
  battleGoldDelta: number;
  /** 王境泽：下回合/本回合全队基础倍率额外加成 */
  nextTurnBaseMultBonus: number;
  currentTurnBaseMultBonus: number;
  /** 大司马：本回合打出的第 1 张牌 uid */
  firstPlayedCardUid?: string;
  /** 庞麦郎：本回合发生过换位的角色 defId */
  movedMemberIdsThisTurn: string[];
  /** 虎先锋：本回合首张红牌是否已被弹反 */
  tigerParriedThisTurn: boolean;
  /** 华强：永久锁位名单（member defId） */
  huaqiangPermLockedIds: string[];
  /** 芙宁娜：本回合公示禁令色 */
  furinaBannedColor?: PrimaryColor;
  /** 砂金：基准目标分（用于每回合波动） */
  aventurineBaseTarget?: number;
  /** 卡芙卡：本回合指定优先打出的手牌 uid 与是否已结算 */
  kafkaForcedUid?: string;
  kafkaResolvedThisTurn: boolean;
  /** 瑞克摇：本回合抽到诈骗磁带后禁止额外抽牌 */
  noExtraDrawThisTurn: boolean;
  /** 星神阿哈：本回合效果翻倍色 / 效果归零色 */
  ahaDoubleColor?: PrimaryColor;
  ahaZeroColor?: PrimaryColor;
  /** 芙兰朵露：单回合护盾上限与累计已破段数 */
  flandreShieldCap?: number;
  flandreShieldsBroken: number;
  /** 弗洛洛：累计因解放/消耗后台而增加的目标分 */
  phrolovaTargetAdded: number;
  /** 最近的敌方特质触发简报（供 UI 展示） */
  lastTraitLog?: string;
}

export function createEmptyEnemyRuntimeState(initialGold?: number): EnemyBattleRuntimeState {
  return {
    mamboPlayCount: 0,
    forceEndTurnPending: false,
    mamboScaled: false,
    teioReduced: false,
    lanlanluPenaltyThisTurn: 0,
    handLimitDelta: 0,
    availableGold: initialGold,
    battleGoldDelta: 0,
    nextTurnBaseMultBonus: 0,
    currentTurnBaseMultBonus: 0,
    movedMemberIdsThisTurn: [],
    tigerParriedThisTurn: false,
    huaqiangPermLockedIds: [],
    kafkaResolvedThisTurn: false,
    noExtraDrawThisTurn: false,
    flandreShieldsBroken: 0,
    phrolovaTargetAdded: 0,
  };
}

export interface EnemyTraitHooks {
  createStatusInstance: (id: string, name: string, stacks: number) => CardInstance;
  createCardById: (id: string) => CardInstance | null;
  pickRandomIndex: (length: number) => number;
  hasOverflowRelic: () => boolean;
  onBackstageEvicted: (evicted: CardInstance) => void;
  onBackstageConsumed?: (consumed: CardInstance) => void;
  onPurpleGenerated?: (stacks: number) => void;
  recordEnterBackstage: () => void;
  onGoldDelta?: (delta: number) => void;
}

export function colorToZh(color: CardColor | PrimaryColor): string {
  if (color === 'red') return '红';
  if (color === 'yellow') return '黄';
  if (color === 'blue') return '蓝';
  if (color === 'green') return '绿';
  if (color === 'purple') return '紫';
  if (color === 'prism') return '彩';
  return String(color);
}

/** 拼接敌方特质触发简报（避免同阶段多条静默触发互相覆盖） */
export function appendEnemyTraitLog(es: EnemyBattleRuntimeState | undefined, message: string): void {
  if (!es || !message) return;
  if (!es.lastTraitLog) es.lastTraitLog = message;
  else if (!es.lastTraitLog.includes(message)) es.lastTraitLog = `${es.lastTraitLog}；${message}`;
}
