/**
 * V4.5 Live 演出时间轴与齐奏/Solo 漏斗曲线纯逻辑（零 DOM 依赖，支持 Vitest 单测）
 */
import type { PerformResult, ScoreStep } from '../game/battle-types';
import type { SpeedMode } from './battle-hud';

export interface PerformTimingConfig {
  scale: number;
  countInMs: number;
  prepStepMs: number;
  prepMaxSteps: number;
  stampHoldMs: number;
  allPerfectHoldMs: number;
  rollbackMs: number;
  tickIntervalMs: number;
  allowRollTicks: boolean;
  frameIntervalMs: number;
}

const TIMING_BY_SPEED: Record<SpeedMode, PerformTimingConfig> = {
  1: {
    scale: 1.35,
    countInMs: 340,
    prepStepMs: 240,
    prepMaxSteps: 6,
    stampHoldMs: 680,
    allPerfectHoldMs: 820,
    rollbackMs: 320,
    tickIntervalMs: 62,
    allowRollTicks: true,
    frameIntervalMs: 50,
  },
  2: {
    scale: 0.78,
    countInMs: 190,
    prepStepMs: 140,
    prepMaxSteps: 5,
    stampHoldMs: 400,
    allPerfectHoldMs: 480,
    rollbackMs: 180,
    tickIntervalMs: 48,
    allowRollTicks: true,
    frameIntervalMs: 40,
  },
  5: {
    scale: 0.24,
    countInMs: 70,
    prepStepMs: 45,
    prepMaxSteps: 1,
    stampHoldMs: 140,
    allPerfectHoldMs: 140,
    rollbackMs: 60,
    tickIntervalMs: 999,
    allowRollTicks: false,
    frameIntervalMs: 32,
  },
};

export function getPerformTiming(speed: SpeedMode): PerformTimingConfig {
  return TIMING_BY_SPEED[speed];
}

/**
 * 齐奏与 Solo 漏斗曲线（进入倍速缩放前的基准 ms）：
 * r_i = ln(1 + S_i) / ln(1 + S_max)
 * D_i = 380 + 620 * r_i^1.35
 * 当存在明显核心（S_max >= 1.5 * S_second 或仅 1 人有分）时，主 C 额外获得 Solo 独占时段：
 * ΔD_mvp = clamp(220 * log10(S_max / max(1, S_second)), 160, 420)
 */
export function calcMemberDrainDuration(
  score: number,
  maxScore: number,
  secondMaxScore: number,
): number {
  if (score <= 0 || maxScore <= 0) return 0;
  const r = Math.log(1 + score) / Math.log(1 + maxScore);
  const base = 380 + 620 * Math.pow(r, 1.35);
  const hasClearMvp = score === maxScore && (secondMaxScore <= 0 || maxScore >= 1.5 * secondMaxScore);
  if (!hasClearMvp) return Math.round(base);
  const ratio = maxScore / Math.max(1, secondMaxScore);
  const soloBonus = Math.min(420, Math.max(160, 220 * Math.log10(ratio)));
  return Math.round(base + soloBonus);
}

export interface MemberDrainTrack {
  defId: string;
  totalScore: number;
  durationMs: number;
}

export interface PerformPlan {
  memberFinalScores: Map<string, number>;
  prepSteps: ScoreStep[];
  drainTracks: MemberDrainTrack[];
  soloEligibleId: string | null;
  totalBaseFinal: number;
  totalBaseMultFinal: number;
  totalIndepMultFinal: number;
}

/** 将一次 PerformResult 重排为「阶段1 起拍亮牌 → 阶段2 倍率/固定分 → 阶段3 齐奏/Solo」计划 */
export function buildPerformPlan(
  result: PerformResult,
  speed: SpeedMode,
): PerformPlan {
  const timing = getPerformTiming(speed);
  const memberFinalScores = new Map<string, number>();
  const rawPrepSteps: ScoreStep[] = [];

  for (const step of result.steps) {
    if (step.block === 'total') continue;
    if (step.block === 'members' && step.deltaScore !== undefined && !step.deltaBaseMult && !step.indepMult) {
      memberFinalScores.set(step.sourceId, (memberFinalScores.get(step.sourceId) ?? 0) + step.deltaScore);
      continue;
    }
    rawPrepSteps.push(step);
  }

  const prepSteps = compactPrepSteps(rawPrepSteps, timing.prepMaxSteps, speed >= 5);

  const positiveScores = [...memberFinalScores.entries()]
    .filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1]);

  const maxScore = positiveScores[0]?.[1] ?? 0;
  const secondMaxScore = positiveScores[1]?.[1] ?? 0;
  const soloEligibleId =
    positiveScores.length > 0 && (positiveScores.length === 1 || maxScore >= 1.5 * secondMaxScore)
      ? positiveScores[0]![0]
      : null;

  const drainTracks: MemberDrainTrack[] = positiveScores.map(([defId, score]) => ({
    defId,
    totalScore: score,
    durationMs: Math.max(80, Math.round(calcMemberDrainDuration(score, maxScore, secondMaxScore) * timing.scale)),
  }));

  const totalBaseFinal = Math.max(0, result.sumMemberSegments + result.performFlatBonus - result.enemyPenalty);
  return {
    memberFinalScores,
    prepSteps,
    drainTracks,
    soloEligibleId,
    totalBaseFinal,
    totalBaseMultFinal: result.teamBaseMult,
    totalIndepMultFinal: result.teamIndepMultProduct,
  };
}

function compactPrepSteps(steps: ScoreStep[], maxSteps: number, mergeAll: boolean): ScoreStep[] {
  if (steps.length === 0) return [];
  if (!mergeAll && steps.length <= maxSteps) return steps;
  if (mergeAll) {
    return [mergeStepsSummary(steps, '同区倍率与效果瞬并')];
  }
  const keepCount = Math.max(1, maxSteps - 1);
  const head = steps.slice(0, keepCount);
  const tail = steps.slice(keepCount);
  head.push(mergeStepsSummary(tail, `其余 ${tail.length} 项效果合并`));
  return head;
}

function mergeStepsSummary(steps: ScoreStep[], note: string): ScoreStep {
  let deltaScore = 0;
  let hasScore = false;
  let deltaBaseMult = 0;
  let hasBaseMult = false;
  let indepMult = 1;
  let hasIndep = false;
  let hasEnemy = false;

  for (const s of steps) {
    if (s.deltaScore !== undefined) {
      deltaScore += s.deltaScore;
      hasScore = true;
    }
    if (s.deltaBaseMult !== undefined) {
      deltaBaseMult += s.deltaBaseMult;
      hasBaseMult = true;
    }
    if (s.indepMult !== undefined) {
      indepMult *= s.indepMult;
      hasIndep = true;
    }
    if (s.block === 'enemy') hasEnemy = true;
  }

  return {
    block: hasEnemy ? 'enemy' : steps[0]!.block,
    sourceId: steps[0]!.sourceId,
    sourceName: steps[0]!.sourceName,
    deltaScore: hasScore ? deltaScore : undefined,
    deltaBaseMult: hasBaseMult ? Number(deltaBaseMult.toFixed(2)) : undefined,
    indepMult: hasIndep ? Number(indepMult.toFixed(4)) : undefined,
    note: steps.length === 1 ? steps[0]!.note : note,
  };
}
