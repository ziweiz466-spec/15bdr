/**
 * V4.5 Live 视听 2.1 演出时间轴与 4 级爽快感矩阵纯逻辑（零 DOM 依赖，支持 Vitest 单测）
 * 顺序：1. 起拍聚光 → 2. 依次演奏吐分(→base) → 3. 倍率轰炸(→mult) → 4. 落地斩杀(→进度条) → 5. 并行恢复
 */
import type { PerformResult, ScoreStep } from '../game/battle-types';
import type { SpeedMode } from './battle-hud';

export type JuiceTier = 1 | 2 | 3 | 4;
export type MultBurstKind = 'add_mult' | 'mul_mult' | 'flat_bonus' | 'enemy';

export interface MemberPhaseTiming {
  enterMs: number;
  fireMs: number;
  holdMs: number;
}

export interface PerformTimingConfig {
  scale: number;
  countInMs: number;
  zeroMemberMs: number;
  normalMember: MemberPhaseTiming;
  soloMember: MemberPhaseTiming;
  multAddStepMs: number;
  multMulStepMs: number;
  hitStopMs: number;
  multMaxSteps: number;
  surgeFlightMs: number;
  stampHoldMs: number;
  allPerfectHoldMs: number;
  rollbackMs: number;
  allowRollTicks: boolean;
}

const TIMING_BY_SPEED: Record<SpeedMode, PerformTimingConfig> = {
  1: {
    scale: 1.6, countInMs: 280, zeroMemberMs: 90,
    normalMember: { enterMs: 140, fireMs: 320, holdMs: 160 },
    soloMember: { enterMs: 160, fireMs: 700, holdMs: 240 },
    multAddStepMs: 320, multMulStepMs: 420, hitStopMs: 45, multMaxSteps: 10,
    surgeFlightMs: 220, stampHoldMs: 530, allPerfectHoldMs: 730, rollbackMs: 360, allowRollTicks: true,
  },
  2: {
    scale: 0.85, countInMs: 150, zeroMemberMs: 45,
    normalMember: { enterMs: 80, fireMs: 170, holdMs: 80 },
    soloMember: { enterMs: 90, fireMs: 350, holdMs: 120 },
    multAddStepMs: 170, multMulStepMs: 230, hitStopMs: 25, multMaxSteps: 7,
    surgeFlightMs: 120, stampHoldMs: 300, allPerfectHoldMs: 400, rollbackMs: 200, allowRollTicks: true,
  },
  5: {
    scale: 0.25, countInMs: 50, zeroMemberMs: 18,
    normalMember: { enterMs: 25, fireMs: 50, holdMs: 20 },
    soloMember: { enterMs: 35, fireMs: 85, holdMs: 30 },
    multAddStepMs: 50, multMulStepMs: 65, hitStopMs: 0, multMaxSteps: 2,
    surgeFlightMs: 45, stampHoldMs: 105, allPerfectHoldMs: 125, rollbackMs: 70, allowRollTicks: false,
  },
};

export function getPerformTiming(speed: SpeedMode): PerformTimingConfig {
  return TIMING_BY_SPEED[speed];
}

export interface MemberRosterRef {
  defId: string;
  slotIndex: number;
  name: string;
}

export interface MemberPerformStep {
  defId: string;
  slotIndex: number;
  name: string;
  score: number;
  share: number;
  isZero: boolean;
  isSolo: boolean;
  juiceTier: 1 | 2 | 3;
  orbCount: number;
  enterMs: number;
  fireMs: number;
  holdMs: number;
  note: string;
}

export interface MultBurstStep {
  step: ScoreStep;
  kind: MultBurstKind;
  juiceTier: 1 | 2 | 3;
  durationMs: number;
  hitStopMs: number;
  projectedCombinedMult: number;
}

export interface PerformPlan {
  memberFinalScores: Map<string, number>;
  memberSteps: MemberPerformStep[];
  multSteps: MultBurstStep[];
  soloMemberId: string | null;
  totalBaseFinal: number;
  totalBaseMultFinal: number;
  totalIndepMultFinal: number;
  estimatedTotalMs: number;
}

/** 算分板热度分级（控制字号膨胀与白→金→炽红→霓虹紫红变色） */
export function calcBoardHeatTier(combinedMult: number, isSoloOrOverkill = false): 0 | 1 | 2 | 3 | 4 {
  if (combinedMult >= 10) return 4;
  if (combinedMult >= 5 || isSoloOrOverkill) return 3;
  if (combinedMult >= 2.2) return 2;
  if (combinedMult > 1.01) return 1;
  return 0;
}

/** 根据单角色得分与占比计算 2.1 爽快感层级与发弹数 */
export function calcMemberJuice(
  score: number,
  share: number,
  speed: SpeedMode,
): { isSolo: boolean; juiceTier: 1 | 2 | 3; orbCount: number } {
  if (score <= 0) return { isSolo: false, juiceTier: 1, orbCount: 0 };
  const isSolo = share >= 0.5;
  const juiceTier: 1 | 2 | 3 = isSolo ? 3 : score >= 15 ? 2 : 1;
  if (speed >= 5) return { isSolo, juiceTier, orbCount: isSolo ? 4 : juiceTier === 2 ? 3 : 2 };
  if (isSolo) {
    const scaled = Math.min(14, Math.max(8, Math.round(8 + Math.log10(Math.max(10, score)) * 2.4)));
    return { isSolo: true, juiceTier: 3, orbCount: scaled };
  }
  if (juiceTier === 2) {
    const scaled = Math.min(6, Math.max(4, Math.round(4 + (score - 15) / 18)));
    return { isSolo: false, juiceTier: 2, orbCount: scaled };
  }
  return { isSolo: false, juiceTier: 1, orbCount: score >= 8 ? 3 : 2 };
}

/** 终局落地爽感层级（Tier 4 = ALL PERFECT 或绿条击穿目标分） */
export function calcFinalSurgeTier(
  judgementTier: 'good' | 'great' | 'perfect' | 'all-perfect',
  breaksTarget: boolean,
): JuiceTier {
  if (judgementTier === 'all-perfect' || breaksTarget) return 4;
  if (judgementTier === 'perfect') return 3;
  if (judgementTier === 'great') return 2;
  return 1;
}

/** 将一次 PerformResult 编排为 V4.5 Live 2.1 顺序演出计划 */
export function buildPerformPlan(
  result: PerformResult,
  speed: SpeedMode,
  roster?: MemberRosterRef[],
  initialBaseMult = 1,
  initialIndepMult = 1,
): PerformPlan {
  const timing = getPerformTiming(speed);
  const memberFinalScores = new Map<string, number>();
  const memberNames = new Map<string, string>();
  const memberOrderIds: string[] = [];
  const rawMultSteps: ScoreStep[] = [];

  if (roster && roster.length > 0) {
    for (const m of [...roster].sort((a, b) => a.slotIndex - b.slotIndex)) {
      memberFinalScores.set(m.defId, 0);
      memberNames.set(m.defId, m.name);
      memberOrderIds.push(m.defId);
    }
  }

  for (const step of result.steps) {
    if (step.block === 'total') continue;
    if (step.block === 'members' && step.deltaScore !== undefined && !step.deltaBaseMult && !step.indepMult) {
      if (!memberFinalScores.has(step.sourceId)) {
        memberOrderIds.push(step.sourceId);
        memberNames.set(step.sourceId, step.sourceName);
      }
      memberFinalScores.set(step.sourceId, (memberFinalScores.get(step.sourceId) ?? 0) + step.deltaScore);
      continue;
    }
    rawMultSteps.push(step);
  }

  let totalMemberScore = 0;
  for (const s of memberFinalScores.values()) if (s > 0) totalMemberScore += s;

  let soloMemberId: string | null = null;
  let maxSoloScore = 0;
  const memberSteps: MemberPerformStep[] = memberOrderIds.map((defId, idx) => {
    const score = Math.max(0, memberFinalScores.get(defId) ?? 0);
    const share = totalMemberScore > 0 ? score / totalMemberScore : 0;
    const isZero = score <= 0;
    const { isSolo, juiceTier, orbCount } = calcMemberJuice(score, share, speed);
    if (isSolo && score > maxSoloScore) {
      maxSoloScore = score;
      soloMemberId = defId;
    }
    const phase = isSolo ? timing.soloMember : timing.normalMember;
    const name = memberNames.get(defId) ?? defId;
    const slotIndex = roster?.find((r) => r.defId === defId)?.slotIndex ?? idx;
    return {
      defId, slotIndex, name, score, share: Number(share.toFixed(4)),
      isZero, isSolo, juiceTier, orbCount,
      enterMs: isZero ? 0 : phase.enterMs,
      fireMs: isZero ? 0 : phase.fireMs,
      holdMs: isZero ? timing.zeroMemberMs : phase.holdMs,
      note: isZero ? `${name} · 0 分跳过` : isSolo ? `SOLO · ${name} 狂飙吐分 +${score}` : `${name} 演奏吐分 +${score}`,
    };
  });

  const compactedMults = compactMultSteps(rawMultSteps, timing.multMaxSteps);
  let accBase = initialBaseMult;
  let accIndep = initialIndepMult;
  const multSteps: MultBurstStep[] = compactedMults.map((step) => {
    if (step.deltaBaseMult !== undefined) accBase = Number((accBase + step.deltaBaseMult).toFixed(2));
    if (step.indepMult !== undefined) accIndep = Number((accIndep * step.indepMult).toFixed(4));
    if (step.block === 'enemy' && step.note.includes('锁定')) {
      accBase = 1;
      accIndep = 1;
    }
    const combined = Number((accBase * accIndep).toFixed(4));
    const kind = classifyMultStep(step);
    const isMul = kind === 'mul_mult';
    const juiceTier: 1 | 2 | 3 = (isMul && (combined >= 5 || (step.indepMult ?? 1) >= 2)) || combined >= 5 ? 3 : isMul ? 2 : 1;
    return {
      step, kind, juiceTier,
      durationMs: isMul ? timing.multMulStepMs : timing.multAddStepMs,
      hitStopMs: isMul ? timing.hitStopMs : 0,
      projectedCombinedMult: combined,
    };
  });

  const totalBaseFinal = Math.max(0, result.sumMemberSegments + result.performFlatBonus - result.enemyPenalty);
  const memberTotalMs = memberSteps.reduce((acc, s) => acc + s.enterMs + s.fireMs + s.holdMs, 0);
  const multTotalMs = multSteps.reduce((acc, s) => acc + s.durationMs, 0);
  const estimatedTotalMs = timing.countInMs + memberTotalMs + multTotalMs + timing.surgeFlightMs + timing.stampHoldMs;

  return {
    memberFinalScores, memberSteps, multSteps, soloMemberId,
    totalBaseFinal, totalBaseMultFinal: result.teamBaseMult, totalIndepMultFinal: result.teamIndepMultProduct,
    estimatedTotalMs,
  };
}

function classifyMultStep(step: ScoreStep): MultBurstKind {
  if (step.block === 'enemy') return 'enemy';
  if (step.indepMult !== undefined && step.indepMult !== 1) return 'mul_mult';
  if (step.deltaBaseMult !== undefined && step.deltaBaseMult !== 0) return 'add_mult';
  return 'flat_bonus';
}

function compactMultSteps(steps: ScoreStep[], maxSteps: number): ScoreStep[] {
  if (steps.length <= maxSteps) return steps;
  const keepCount = Math.max(1, maxSteps - 1);
  const head = steps.slice(0, keepCount);
  const tail = steps.slice(keepCount);
  head.push(mergeStepsSummary(tail, `其余 ${tail.length} 项倍率合并`));
  return head;
}

function mergeStepsSummary(steps: ScoreStep[], note: string): ScoreStep {
  let deltaScore = 0, hasScore = false;
  let deltaBaseMult = 0, hasBaseMult = false;
  let indepMult = 1, hasIndep = false;
  let hasEnemy = false;

  for (const s of steps) {
    if (s.deltaScore !== undefined) { deltaScore += s.deltaScore; hasScore = true; }
    if (s.deltaBaseMult !== undefined) { deltaBaseMult += s.deltaBaseMult; hasBaseMult = true; }
    if (s.indepMult !== undefined) { indepMult *= s.indepMult; hasIndep = true; }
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
