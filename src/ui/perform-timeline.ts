/**
 * V4.5 Live 视听 3.0 演出时间轴、全因果阶梯加速曲线与 4 级爽快感矩阵纯逻辑（零 DOM 依赖，支持 Vitest 单测）
 * 顺序：1. 起拍夜场压暗 → 2. 依次演奏吐分(蓝盒) → 3. 倍率/后台/敌人全因果加速结算 → 4. 碰撞合算 + PTS 长滚 + 印章定格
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
  orbFlightMs: number;
  normalMember: MemberPhaseTiming;
  soloMember: MemberPhaseTiming;
  baseRollMs: number;
  multRollMs: number;
  multAddStepMs: number;
  multMulStepMs: number;
  totalRollMs: number;
  stepBreathMs: number;
  hitStopMs: number;
  collideMs: number;
  surgeFlightMs: number;
  ptsRollMinMs: number;
  ptsRollMaxMs: number;
  stampHoldMs: number;
  allPerfectHoldMs: number;
  allowRollTicks: boolean;
}

const TIMING_BY_SPEED: Record<SpeedMode, PerformTimingConfig> = {
  1: {
    scale: 1.6, countInMs: 400, zeroMemberMs: 95, orbFlightMs: 300,
    normalMember: { enterMs: 140, fireMs: 420, holdMs: 240 }, // 800ms（落在 750–850ms）
    soloMember: { enterMs: 180, fireMs: 760, holdMs: 320 }, // 1260ms
    baseRollMs: 260, multRollMs: 210, multAddStepMs: 380, multMulStepMs: 480, totalRollMs: 280, stepBreathMs: 150,
    hitStopMs: 45, collideMs: 320, surgeFlightMs: 240,
    ptsRollMinMs: 500, ptsRollMaxMs: 900, stampHoldMs: 950, allPerfectHoldMs: 1100, allowRollTicks: true,
  },
  2: {
    scale: 0.85, countInMs: 220, zeroMemberMs: 50, orbFlightMs: 170,
    normalMember: { enterMs: 85, fireMs: 230, holdMs: 125 },
    soloMember: { enterMs: 100, fireMs: 410, holdMs: 170 },
    baseRollMs: 160, multRollMs: 130, multAddStepMs: 210, multMulStepMs: 270, totalRollMs: 170, stepBreathMs: 85,
    hitStopMs: 25, collideMs: 190, surgeFlightMs: 140,
    ptsRollMinMs: 280, ptsRollMaxMs: 480, stampHoldMs: 520, allPerfectHoldMs: 620, allowRollTicks: true,
  },
  5: {
    scale: 0.25, countInMs: 55, zeroMemberMs: 18, orbFlightMs: 45,
    normalMember: { enterMs: 25, fireMs: 55, holdMs: 25 },
    soloMember: { enterMs: 35, fireMs: 90, holdMs: 35 },
    baseRollMs: 0, multRollMs: 0, multAddStepMs: 55, multMulStepMs: 70, totalRollMs: 0, stepBreathMs: 20,
    hitStopMs: 0, collideMs: 45, surgeFlightMs: 45,
    ptsRollMinMs: 0, ptsRollMaxMs: 0, stampHoldMs: 160, allPerfectHoldMs: 190, allowRollTicks: false,
  },
};

export function getPerformTiming(speed: SpeedMode): PerformTimingConfig {
  return TIMING_BY_SPEED[speed];
}

/**
 * 全因果阶梯加速曲线（D-023）：
 * 前 5 步（idx 0–4）维持原速 1.0，第 6 步（idx 5）起每步递减 0.08，最低保底 0.42。
 */
export function getStepAccelFactor(idx: number): number {
  if (idx < 5) return 1;
  return Number(Math.max(0.42, 1 - (idx - 4) * 0.08).toFixed(4));
}

/** 终结段 PTS 老虎机减速长滚时长（1x 按单回合得分动态落在 500–900ms） */
export function calcFinalPtsRollMs(turnScore: number, targetScore: number, speed: SpeedMode): number {
  const timing = getPerformTiming(speed);
  if (turnScore <= 0 || timing.ptsRollMaxMs <= 0) return 0;
  const ratio = Math.min(1, turnScore / Math.max(1, targetScore));
  const magnitude = Math.min(1, Math.log10(Math.max(10, turnScore)) / 3.5);
  const weight = Math.min(1, Math.max(0, ratio * 0.65 + magnitude * 0.35));
  return Math.round(timing.ptsRollMinMs + (timing.ptsRollMaxMs - timing.ptsRollMinMs) * weight);
}

export interface MemberRosterRef {
  defId: string;
  slotIndex: number;
  name: string;
  /** 演奏前角色面板上的即时能力值（用于判定演奏期快照跃升/乘算蓝域前奏） */
  rawScore?: number;
}

export interface MemberPerformStep {
  defId: string;
  slotIndex: number;
  name: string;
  preRawScore: number;
  preBoostLabel: string | null;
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
  accelFactor: number;
  durationMs: number;
  breathMs: number;
  hitStopMs: number;
  projectedCombinedMult: number;
  blockedBySlowStart: boolean;
}

export interface PerformPlan {
  memberFinalScores: Map<string, number>;
  memberSteps: MemberPerformStep[];
  multSteps: MultBurstStep[];
  soloMemberId: string | null;
  isSlowStartLocked: boolean;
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

/** 纯函数：计算角色在演奏快照跃升时的蓝域前奏气泡文案（如 ×2 / ×1.5 / +14） */
export function formatBlueBoostLabel(preRawScore: number, finalScore: number): string | null {
  if (finalScore <= preRawScore) return null;
  if (preRawScore > 0) {
    const ratio = finalScore / preRawScore;
    if (ratio >= 1.2 && Math.abs(ratio * 100 - Math.round(ratio * 100)) < 0.05) {
      const clean = Number(ratio.toFixed(2));
      return `×${clean}`;
    }
    return `+${finalScore - preRawScore}`;
  }
  return `+${finalScore}`;
}

/** 根据单角色得分与占比计算 2.2 爽快感层级与发弹数 */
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

/** 将一次 PerformResult 编排为 V4.5 Live 2.2 顺序演出计划 */
export function buildPerformPlan(
  result: PerformResult,
  speed: SpeedMode,
  roster?: MemberRosterRef[],
  initialBaseMult = 1,
  initialIndepMult = 1,
  isSlowStartLocked = false,
): PerformPlan {
  const timing = getPerformTiming(speed);
  const memberFinalScores = new Map<string, number>();
  const memberMultFactors = new Map<string, number>();
  const memberNames = new Map<string, string>();
  const memberOrderIds: string[] = [];
  const rawMultSteps: ScoreStep[] = [];
  let slowLocked = isSlowStartLocked;

  if (roster && roster.length > 0) {
    for (const m of [...roster].sort((a, b) => a.slotIndex - b.slotIndex)) {
      memberFinalScores.set(m.defId, 0);
      memberNames.set(m.defId, m.name);
      memberOrderIds.push(m.defId);
    }
  }

  for (const step of result.steps) {
    if (step.block === 'total') continue;
    if (step.block === 'enemy' && step.note.includes('锁定')) slowLocked = true;
    if (step.block === 'members' && step.deltaScore !== undefined && !step.deltaBaseMult && !step.indepMult) {
      if (!memberFinalScores.has(step.sourceId)) {
        memberOrderIds.push(step.sourceId);
        memberNames.set(step.sourceId, step.sourceName);
      }
      memberFinalScores.set(step.sourceId, (memberFinalScores.get(step.sourceId) ?? 0) + step.deltaScore);
      if (step.memberMultFactor && step.memberMultFactor !== 1) {
        memberMultFactors.set(
          step.sourceId,
          Number(((memberMultFactors.get(step.sourceId) ?? 1) * step.memberMultFactor).toFixed(4)),
        );
      }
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
    const rosterEntry = roster?.find((r) => r.defId === defId);
    const preRawScore = rosterEntry?.rawScore ?? score;
    const explicitMult = memberMultFactors.get(defId);
    const preBoostLabel =
      explicitMult && explicitMult !== 1
        ? `×${Number(explicitMult.toFixed(2))}`
        : formatBlueBoostLabel(preRawScore, score);
    const share = totalMemberScore > 0 ? score / totalMemberScore : 0;
    const isZero = score <= 0;
    const { isSolo, juiceTier, orbCount } = calcMemberJuice(score, share, speed);
    if (isSolo && score > maxSoloScore) { maxSoloScore = score; soloMemberId = defId; }
    const phase = isSolo ? timing.soloMember : timing.normalMember;
    const name = memberNames.get(defId) ?? defId;
    const slotIndex = rosterEntry?.slotIndex ?? idx;
    return {
      defId, slotIndex, name, preRawScore, preBoostLabel, score, share: Number(share.toFixed(4)),
      isZero, isSolo, juiceTier, orbCount,
      enterMs: isZero ? 0 : phase.enterMs,
      fireMs: isZero ? 0 : phase.fireMs,
      holdMs: isZero ? timing.zeroMemberMs : phase.holdMs,
      note: isZero ? `${name} · 0 分跳过` : isSolo ? `SOLO · ${name} 狂飙吐分 +${score}` : `${name} 演奏吐分 +${score}`,
    };
  });

  let accBase = slowLocked ? 1 : initialBaseMult;
  let accIndep = slowLocked ? 1 : initialIndepMult;
  const multSteps: MultBurstStep[] = rawMultSteps.map((step, idx) => {
    const kind = classifyMultStep(step);
    const blockedBySlowStart = slowLocked && (kind === 'add_mult' || kind === 'mul_mult');
    if (!blockedBySlowStart) {
      if (step.deltaBaseMult !== undefined) accBase = Number((accBase + step.deltaBaseMult).toFixed(2));
      if (step.indepMult !== undefined) accIndep = Number((accIndep * step.indepMult).toFixed(4));
    }
    if (step.block === 'enemy' && step.note.includes('锁定')) { accBase = 1; accIndep = 1; }
    const combined = Number((accBase * accIndep).toFixed(4));
    const isMul = kind === 'mul_mult' && !blockedBySlowStart;
    const juiceTier: 1 | 2 | 3 =
      blockedBySlowStart ? 1 : (isMul && (combined >= 5 || (step.indepMult ?? 1) >= 2)) || combined >= 5 ? 3 : isMul ? 2 : 1;
    const accelFactor = getStepAccelFactor(idx);
    const baseDuration = isMul ? timing.multMulStepMs : timing.multAddStepMs;
    return {
      step, kind, juiceTier, accelFactor,
      durationMs: Math.round(baseDuration * accelFactor),
      breathMs: Math.round(timing.stepBreathMs * accelFactor),
      hitStopMs: isMul ? Math.round(timing.hitStopMs * accelFactor) : 0,
      projectedCombinedMult: combined, blockedBySlowStart,
    };
  });

  const totalBaseFinal = Math.max(0, result.sumMemberSegments + result.performFlatBonus - result.enemyPenalty);
  const memberTotalMs = memberSteps.reduce((acc, s) => acc + s.enterMs + s.fireMs + s.holdMs, 0);
  const multTotalMs = multSteps.reduce((acc, s) => acc + s.durationMs + s.breathMs, 0);
  const ptsRollEst = calcFinalPtsRollMs(result.turnScore, Math.max(1, result.newTotalScore), speed);
  const estimatedTotalMs = timing.countInMs + memberTotalMs + multTotalMs + timing.surgeFlightMs + ptsRollEst + timing.stampHoldMs;

  return {
    memberFinalScores, memberSteps, multSteps, soloMemberId, isSlowStartLocked: slowLocked,
    totalBaseFinal, totalBaseMultFinal: result.teamBaseMult, totalIndepMultFinal: result.teamIndepMultProduct, estimatedTotalMs,
  };
}

function classifyMultStep(step: ScoreStep): MultBurstKind {
  if (step.block === 'enemy') return 'enemy';
  if (step.indepMult !== undefined && step.indepMult !== 1) return 'mul_mult';
  if (step.deltaBaseMult !== undefined && step.deltaBaseMult !== 0) return 'add_mult';
  return 'flat_bonus';
}
