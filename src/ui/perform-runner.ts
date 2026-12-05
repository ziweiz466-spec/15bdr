/**
 * V4.5 演出跳字逐帧动画播放器（方案 A：起拍亮牌 → 先算倍率 → 齐奏与 Solo → 落地定格 → 并行恢复）
 */
import { RELIC_BY_ID } from '../content/catalog';
import type { BattleSession } from '../game/battle';
import type { BattleState, PerformResult, ScoreStep } from '../game/battle-types';
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import { liveSynth } from './live-audio';
import {
  advanceLiveMixForStep,
  createInitialLiveMix,
  evaluateLiveJudgement,
  type LiveJudgement,
  type LiveMixSnapshot,
} from './live-rhythm';
import { extractMemberScoreMap } from './number-tween';
import { buildPerformPlan, getPerformTiming } from './perform-timeline';

export interface PerformFrame {
  state: BattleState;
  step: ScoreStep;
  liveScore: number;
  liveBaseMult: number;
  liveIndep: number;
  liveTurnScore?: number;
  liveTotalScore?: number;
  livePreviewTotalScore?: number;
  activeStepRelicId?: string;
  activeStepEnemy?: boolean;
  drainToBar?: boolean;
  landOnBar?: boolean;
  liveMix?: LiveMixSnapshot;
  judgement?: LiveJudgement;
  memberScoreOverrides?: Map<string, number>;
  soloMemberId?: string | null;
  drainedMemberIds?: Set<string>;
  suppressStageShake?: boolean;
  isEnsembleTick?: boolean;
  memberRollbackMs?: number;
}

export function formatStepPop(step: ScoreStep): string {
  if (step.deltaScore !== undefined) return step.deltaScore >= 0 ? `+${step.deltaScore}` : `${step.deltaScore}`;
  if (step.deltaBaseMult !== undefined) return `+${step.deltaBaseMult} 倍率`;
  if (step.indepMult !== undefined) return `×${step.indepMult} 倍率`;
  return step.note;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, Math.max(0, Math.round(ms))));
}

function zeroScoreMap(state: BattleState): Map<string, number> {
  const m = new Map<string, number>();
  for (const member of state.members) m.set(member.defId, 0);
  return m;
}

export async function playPerformAnimation(
  session: BattleSession,
  speed: SpeedMode,
  onFrame: (frame: PerformFrame) => void,
): Promise<PerformResult> {
  const preState: BattleState = structuredClone(session.state);
  const result = session.perform();
  const timing = getPerformTiming(speed);
  const plan = buildPerformPlan(result, speed);

  let accFlat = 0;
  let accBase = preState.teamBaseMult;
  let accIndep = preState.teamIndepMults.reduce((p, v) => p * v, 1);
  let liveMix = createInitialLiveMix(preState);

  liveSynth.startSession(speed);
  try {
    // ===== 阶段 1：起拍亮牌（Count-in） =====
    sound.playPerformStep(0, false, false);
    onFrame({
      state: preState,
      step: { block: 'members', sourceId: '', sourceName: '起拍', note: 'Count-in · 角色亮牌准备！' },
      liveScore: 0,
      liveBaseMult: accBase,
      liveIndep: accIndep,
      liveTurnScore: 0,
      liveTotalScore: preState.totalScore,
      livePreviewTotalScore: preState.totalScore,
      liveMix,
      memberScoreOverrides: plan.memberFinalScores,
      suppressStageShake: true,
    });
    await waitMs(timing.countInMs);

    // ===== 阶段 2：先算倍率 & 预填固定加分（Mult Prep） =====
    for (let i = 0; i < plan.prepSteps.length; i += 1) {
      const step = plan.prepSteps[i]!;
      if (step.deltaScore !== undefined) {
        accFlat = Math.max(0, accFlat + step.deltaScore);
      }
      if (step.deltaBaseMult !== undefined) {
        accBase = Number((accBase + step.deltaBaseMult).toFixed(2));
      }
      if (step.indepMult !== undefined) {
        accIndep = Number((accIndep * step.indepMult).toFixed(4));
      }
      if (step.block === 'enemy' && step.note.includes('锁定')) {
        accBase = 1.0;
        accIndep = 1.0;
      }

      const isMult = Boolean(step.deltaBaseMult || step.indepMult);
      if (step.block === 'enemy') {
        liveSynth.playEnemyGlitch();
      } else {
        const mixAdv = advanceLiveMixForStep(liveMix, step, accBase * accIndep, accFlat);
        liveMix = mixAdv.next;
        if (mixAdv.cutInTrack && mixAdv.cutInTier) {
          liveSynth.activateTrack(mixAdv.cutInTrack, mixAdv.cutInTier);
        } else {
          sound.playPerformStep(i + 1, isMult, false);
        }
      }

      const prepTurnPreview = Math.floor(accFlat * accBase * accIndep);
      onFrame({
        state: preState,
        step,
        liveScore: accFlat,
        liveBaseMult: accBase,
        liveIndep: accIndep,
        liveTurnScore: prepTurnPreview,
        liveTotalScore: preState.totalScore,
        livePreviewTotalScore: preState.totalScore + prepTurnPreview,
        activeStepRelicId: RELIC_BY_ID.has(step.sourceId) ? step.sourceId : undefined,
        activeStepEnemy: step.block === 'enemy',
        liveMix,
        memberScoreOverrides: plan.memberFinalScores,
        suppressStageShake: true,
      });
      await waitMs(timing.prepStepMs);
    }

    // 对齐权威终值（防浮点/扣减误差）
    accBase = plan.totalBaseMultFinal;
    accIndep = plan.totalIndepMultFinal;

    // ===== 阶段 3：齐奏与 Solo（Ensemble → Solo） =====
    for (const track of plan.drainTracks) {
      const stepDummy: ScoreStep = { block: 'members', sourceId: track.defId, sourceName: track.defId, deltaScore: track.totalScore, note: '' };
      const mixAdv = advanceLiveMixForStep(liveMix, stepDummy, accBase * accIndep, accFlat);
      liveMix = mixAdv.next;
      if (mixAdv.cutInTrack && mixAdv.cutInTier) {
        liveSynth.activateTrack(mixAdv.cutInTrack, mixAdv.cutInTier);
      }
    }

    if (plan.drainTracks.length > 0) {
      const maxDrainMs = Math.max(...plan.drainTracks.map((t) => t.durationMs));
      const startAt = performance.now();
      let lastTickAt = 0;

      while (true) {
        const now = performance.now();
        const elapsed = Math.min(maxDrainMs, now - startAt);
        const isEnd = elapsed >= maxDrainMs;

        const overrides = new Map<string, number>();
        const drainedSet = new Set<string>();
        const activeIds: string[] = [];
        let drainedSum = 0;

        for (const tr of plan.drainTracks) {
          const p = isEnd ? 1 : Math.min(1, elapsed / tr.durationMs);
          const eased = 1 - Math.pow(1 - p, 1.8);
          const rem = isEnd ? 0 : Math.round(tr.totalScore * (1 - eased));
          overrides.set(tr.defId, rem);
          drainedSum += tr.totalScore - rem;
          if (rem <= 0) drainedSet.add(tr.defId);
          else activeIds.push(tr.defId);
        }

        const liveScore = isEnd
          ? plan.totalBaseFinal
          : Math.max(0, Math.min(plan.totalBaseFinal, accFlat + drainedSum));
        const liveTurnScore = isEnd ? result.turnScore : Math.floor(liveScore * accBase * accIndep);
        const soloId =
          activeIds.length === 1 && plan.soloEligibleId === activeIds[0]
            ? activeIds[0]!
            : null;

        if (timing.allowRollTicks && !isEnd && now - lastTickAt >= timing.tickIntervalMs) {
          lastTickAt = now;
          sound.playSlotRollTick(Math.min(1, elapsed / maxDrainMs));
        }

        const leadName = soloId
          ? preState.members.find((m) => m.defId === soloId)?.name ?? '主C'
          : null;
        onFrame({
          state: preState,
          step: {
            block: 'members',
            sourceId: soloId ?? '',
            sourceName: leadName ?? '全员齐奏',
            note: leadName ? `SOLO · ${leadName} 独奏收尾！` : 'ENSEMBLE · 全员齐奏吐分中',
          },
          liveScore,
          liveBaseMult: accBase,
          liveIndep: accIndep,
          liveTurnScore,
          liveTotalScore: preState.totalScore,
          livePreviewTotalScore: preState.totalScore + liveTurnScore,
          liveMix,
          memberScoreOverrides: overrides,
          soloMemberId: soloId,
          drainedMemberIds: drainedSet,
          isEnsembleTick: true,
        });

        if (isEnd) break;
        await waitMs(timing.frameIntervalMs);
      }
    }

    // ===== 阶段 4：落地定格（Drain & Stamp） + 阶段 5：并行滚动恢复（Rollback） =====
    const judgement = evaluateLiveJudgement(result.turnScore, preState.targetScore, result.victory);
    const totalStep: ScoreStep = { block: 'total', sourceId: 'total', sourceName: '总分区', note: `本回合得分 +${result.turnScore}` };

    sound.playScoreSurge(false);
    onFrame({
      state: preState,
      step: totalStep,
      liveScore: 0,
      liveBaseMult: 1,
      liveIndep: 1,
      liveTurnScore: 0,
      liveTotalScore: preState.totalScore,
      livePreviewTotalScore: result.newTotalScore,
      drainToBar: true,
      liveMix,
      memberScoreOverrides: zeroScoreMap(preState),
      drainedMemberIds: new Set(preState.members.map((m) => m.defId)),
    });
    await waitMs(Math.round(240 * timing.scale));

    liveSynth.stopSession();
    sound.playScoreSurge(true);
    liveSynth.playJudgementStinger(judgement.rank);

    // 阶段 5 并行执行（0 额外阻塞）：在落地瞬间触发角色卡面回滚至下回合基础分
    const rollbackTargets = extractMemberScoreMap(session.state);
    onFrame({
      state: preState,
      step: totalStep,
      liveScore: 0,
      liveBaseMult: 1,
      liveIndep: 1,
      liveTurnScore: 0,
      liveTotalScore: result.newTotalScore,
      livePreviewTotalScore: result.newTotalScore,
      landOnBar: true,
      liveMix,
      judgement,
      memberScoreOverrides: rollbackTargets,
      memberRollbackMs: timing.rollbackMs,
    });
    const holdBase = judgement.tierClass === 'all-perfect' ? timing.allPerfectHoldMs : timing.stampHoldMs;
    await waitMs(holdBase);
  } finally {
    liveSynth.stopSession();
  }

  if (session.state.phase === 'victory') sound.play('victory');
  else if (session.state.phase === 'defeat') sound.play('defeat');
  return result;
}
