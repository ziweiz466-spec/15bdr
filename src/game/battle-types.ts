/**
 * V4 战斗核心类型定义（纯逻辑，严禁依赖 DOM 或浏览器 API）
 */
import type { CardColor, CardCostSpec, CardEffectSpec, CardRarity, EnemyDef } from '../content/types';

export type BattlePhase = 'setup' | 'perform' | 'victory' | 'defeat';

export type PerformBlock =
  | 'members'
  | 'hand'
  | 'piles'
  | 'backstage'
  | 'enemy'
  | 'total';

export interface MemberSlot {
  /** 站位索引 0..4（对应 1..5 号位，演奏时从左到右结算） */
  slotIndex: number;
  defId: string;
  name: string;
  baseScore: number;
  permBonus: number;
  tempBonus: number;
  /** 角色个人倍率（默认 1.0，可在操作阶段被卡牌调整） */
  personalMult: number;
  level: 0 | 1 | 2 | 3;
  absent?: boolean;
}

export interface CardInstance {
  uid: string;
  defId: string;
  name: string;
  color: CardColor;
  rarity: CardRarity;
  text: string;
  keywords: string[];
  requiresTarget?: boolean;
  retain?: boolean;
  exhaust?: boolean;
  backstageSupport?: boolean;
  costs?: CardCostSpec[];
  playEffects?: CardEffectSpec[];
  performEffects?: CardEffectSpec[];
  /** 状态牌叠层数（如「气势」） */
  stacks: number;
  /** 可选计数器/倒计时角标 */
  counter?: number;
  countdown?: number;
}

export interface CardPlayTarget {
  /** 目标角色站位索引 0..4 */
  memberSlot?: number;
  /** 作为前置代价弃置的另一张手牌 uid */
  discardHandUid?: string;
}

export interface ScoreStep {
  block: PerformBlock;
  sourceId: string;
  sourceName: string;
  deltaScore?: number;
  deltaBaseMult?: number;
  indepMult?: number;
  note: string;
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
}

export interface BattleTurnCounters {
  cardsPlayed: number;
  liberatedCount: number;
}

export interface BattleState {
  turn: number;
  maxTurns: number;
  phase: BattlePhase;
  enemy: EnemyDef;
  targetScore: number;
  totalScore: number;
  /** 剩余回合折算金币（提前达标时结算） */
  remainingTurnGold: number;
  /** 1..5 号位角色列表 */
  members: MemberSlot[];
  drawPile: CardInstance[];
  hand: CardInstance[];
  discardPile: CardInstance[];
  exhaustPile: CardInstance[];
  /** 后台 6 格堆栈：index 0 为顶部（Top），末尾为底部（Bottom） */
  backstage: CardInstance[];
  /** 全队基础倍率（初始 1.0，累加型直接相加） */
  teamBaseMult: number;
  /** 全队独立倍率列表（各来源相乘，不设上限） */
  teamIndepMults: number[];
  turnCounters: BattleTurnCounters;
  lastPerform?: PerformResult;
}
