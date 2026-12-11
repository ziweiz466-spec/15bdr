/**
 * D-044 模式 A 报表类型、目标函数 Fitness 计算与超模/废卡告警分级（从 monte-carlo-mode-a.ts 拆分）
 */
import type { MemberStar } from '../content/types';
import type { BattleBotSkill } from './ai-battle-bot';

export type ModeAAlertKind = 'OVER_WINRATE' | 'OVER_FITNESS' | 'LOW_WINRATE' | 'HIGH_DEAD_HAND';
export type ModeAHealthStatus = 'overpowered' | 'underpowered' | 'anomalous' | 'healthy';

export interface ModeABatchMetrics {
  runs: number;
  wins: number;
  winRate: number;
  avgEffectiveTurns: number;
  avgWinScore: number;
  overkillRatio: number;
  appearancesInHand: number;
  unplayedAtPerform: number;
  deadHandRate: number;
}

export interface ModeAEvaluationResult {
  subjectKind: 'card' | 'member';
  id: string;
  name: string;
  rarity: string;
  colorOrBand: string;
  runs: number;
  copiesOrStar: number;
  baselineWinRate: number;
  treatmentWinRate: number;
  deltaWinRate: number;
  deltaTurnsSaved: number;
  deadHandRate: number;
  overkillRatio: number;
  fitness: number;
  staticNetValueAct1?: number;
  alerts: ModeAAlertKind[];
  status: ModeAHealthStatus;
}

export interface ModeASweepReport {
  runsPerSubject: number;
  baselineWinRate: number;
  cards: ModeAEvaluationResult[];
  members: ModeAEvaluationResult[];
  overpoweredCards: ModeAEvaluationResult[];
  underpoweredCards: ModeAEvaluationResult[];
}

export interface ModeAOptions {
  runs?: number;
  copies?: number;
  star?: MemberStar;
  skill?: BattleBotSkill;
  seedPrefix?: string;
  targetScoreOverride?: number;
}

export function classifyModeAAlerts(
  deltaWinRate: number,
  fitness: number,
  deadHandRate: number,
): { alerts: ModeAAlertKind[]; status: ModeAHealthStatus } {
  const alerts: ModeAAlertKind[] = [];
  if (deltaWinRate > 0.18) alerts.push('OVER_WINRATE');
  if (fitness > 28) alerts.push('OVER_FITNESS');
  if (deltaWinRate < 0.01) alerts.push('LOW_WINRATE');
  if (deadHandRate > 0.35) alerts.push('HIGH_DEAD_HAND');

  const hasOver = alerts.includes('OVER_WINRATE') || alerts.includes('OVER_FITNESS');
  const hasUnder = alerts.includes('LOW_WINRATE') || alerts.includes('HIGH_DEAD_HAND');
  const status: ModeAHealthStatus =
    hasOver && hasUnder ? 'anomalous' : hasOver ? 'overpowered' : hasUnder ? 'underpowered' : 'healthy';
  return { alerts, status };
}

export function computeModeAFitness(
  deltaWinRate: number,
  deltaTurnsSaved: number,
  deadHandRate: number,
  overkillRatio: number,
): number {
  const raw =
    100 * deltaWinRate +
    15 * deltaTurnsSaved -
    20 * deadHandRate -
    5 * Math.max(0, overkillRatio - 0.35);
  return Number(raw.toFixed(2));
}
