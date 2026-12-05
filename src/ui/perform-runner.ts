/**
 * V4.5 Live 视听 2.1 演出播放器
 * 顺序：1. 起拍聚光 → 2. 依次演奏吐分(→base) → 3. 倍率轰炸(→mult) → 4. 落地斩杀(→进度条) → 5. 并行恢复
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
import {
  playMemberVolleyFx,
  playMultBurstFx,
  spawnFinalSurgeBeam,
  syncStageBackdropMode,
  triggerOverkillCelebration,
} from './perform-juice-fx';
import {
  buildPerformPlan,
  calcBoardHeatTier,
  calcFinalSurgeTier,
  getPerformTiming,
  type JuiceTier,
} from './perform-timeline';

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
  performingMemberId?: string | null;
  performingTier?: 1 | 2 | 3;
  soloMemberId?: string | null;
  drainedMemberIds?: Set<string>;
  isCountIn?: boolean;
  boardHeat?: 0 | 1 | 2 | 3 | 4;
  barNeonPulse?: boolean;
  finalTier?: JuiceTier;
  memberRollbackMs?: number;
  suppressTweens?: boolean;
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
  root: HTMLElement,
  session: BattleSession,
  speed: SpeedMode,
  onFrame: (frame: PerformFrame) => void,
): Promise<PerformResult> {
  const preState: BattleState = structuredClone(session.state);
  const result = session.perform();
  const timing = getPerformTiming(speed);
  const roster = preState.members.map((m) => ({ defId: m.defId, slotIndex: m.slotIndex, name: m.name }));

  let accBaseScore = 0;
  let accBaseMult = preState.teamBaseMult;
  let accIndepMult = preState.teamIndepMults.reduce((p, v) => p * v, 1);
  const plan = buildPerformPlan(result, speed, roster, accBaseMult, accIndepMult);
  let liveMix = createInitialLiveMix(preState);
  const remainingScores = new Map<string, number>(plan.memberFinalScores);
  const drainedIds = new Set<string>();

  const emitFrame = (step: ScoreStep, extra: Partial<PerformFrame> = {}) => {
    const liveScore = extra.liveScore ?? accBaseScore;
    const liveBaseMult = extra.liveBaseMult ?? accBaseMult;
    const liveIndep = extra.liveIndep ?? accIndepMult;
    const liveTurnScore = extra.liveTurnScore ?? Math.floor(liveScore * liveBaseMult * liveIndep);
    onFrame({
      state: preState, step, liveScore, liveBaseMult, liveIndep, liveTurnScore,
      liveTotalScore: extra.liveTotalScore ?? preState.totalScore,
      livePreviewTotalScore: extra.livePreviewTotalScore ?? preState.totalScore + liveTurnScore,
      liveMix, memberScoreOverrides: extra.memberScoreOverrides ?? new Map(remainingScores),
      drainedMemberIds: extra.drainedMemberIds ?? new Set(drainedIds),
      ...extra,
    });
  };

  liveSynth.enterLivePerform(speed);
  try {
    // ===== 阶段 1：起拍聚光（Count-in） =====
    sound.playPerformStep(0, false, false);
    emitFrame(
      { block: 'members', sourceId: '', sourceName: '起拍', note: '♪ ONE, TWO, LIVE! · 准备开演' },
      { liveScore: 0, liveTurnScore: 0, isCountIn: true, boardHeat: 0, suppressTweens: true },
    );
    syncStageBackdropMode(root, 'countin');
    await waitMs(timing.countInMs);

    // ===== 阶段 2：依次演奏吐分（Seq Perform → base） =====
    for (const mStep of plan.memberSteps) {
      if (mStep.isZero) {
        drainedIds.add(mStep.defId);
        syncStageBackdropMode(root, 'perform');
        emitFrame(
          { block: 'members', sourceId: mStep.defId, sourceName: mStep.name, deltaScore: 0, note: mStep.note },
          { boardHeat: calcBoardHeatTier(accBaseMult * accIndepMult, false), suppressTweens: true },
        );
        await waitMs(mStep.holdMs);
        continue;
      }

      const memberStepObj: ScoreStep = {
        block: 'members', sourceId: mStep.defId, sourceName: mStep.name, deltaScore: mStep.score, note: mStep.note,
      };
      const mixAdv = advanceLiveMixForStep(liveMix, memberStepObj, accBaseMult * accIndepMult, accBaseScore);
      liveMix = mixAdv.next;
      if (mixAdv.cutInTrack && mixAdv.cutInTier) {
        const trackMeta = liveMix.tracks.find((t) => t.memberId === mStep.defId);
        liveSynth.activateTrack(mixAdv.cutInTrack, mixAdv.cutInTier, trackMeta?.voiceVariant);
      }

      const heat = calcBoardHeatTier(accBaseMult * accIndepMult, mStep.isSolo);
      emitFrame(memberStepObj, {
        performingMemberId: mStep.defId, performingTier: mStep.juiceTier,
        soloMemberId: mStep.isSolo ? mStep.defId : null,
        boardHeat: heat, barNeonPulse: mStep.isSolo, suppressTweens: true,
      });
      syncStageBackdropMode(root, mStep.isSolo ? 'solo' : 'perform');
      await waitMs(mStep.enterMs);

      await playMemberVolleyFx(root, {
        memberId: mStep.defId, memberScore: mStep.score, startBase: accBaseScore,
        baseMult: accBaseMult, indepMult: accIndepMult, preTotalScore: preState.totalScore,
        targetScore: preState.targetScore, orbCount: mStep.orbCount, fireMs: mStep.fireMs,
        juiceTier: mStep.juiceTier, isSolo: mStep.isSolo, speed,
      });

      accBaseScore += mStep.score;
      remainingScores.set(mStep.defId, 0);
      drainedIds.add(mStep.defId);
      const turnNow = Math.floor(accBaseScore * accBaseMult * accIndepMult);

      emitFrame(memberStepObj, {
        performingMemberId: mStep.defId, performingTier: mStep.juiceTier,
        soloMemberId: mStep.isSolo ? mStep.defId : null,
        boardHeat: heat, barNeonPulse: mStep.isSolo || preState.totalScore + turnNow >= preState.targetScore,
        suppressTweens: true,
      });
      await waitMs(mStep.holdMs);
    }

    // ===== 阶段 3：倍率轰炸（Mult Burst → base × mult） =====
    syncStageBackdropMode(root, 'perform');
    for (let i = 0; i < plan.multSteps.length; i += 1) {
      const mBurst = plan.multSteps[i]!;
      const step = mBurst.step;
      const stepStartAt = performance.now();

      await playMultBurstFx(root, step, mBurst.kind, mBurst.juiceTier, mBurst.hitStopMs, speed, () => {
        if (step.deltaScore !== undefined) accBaseScore = Math.max(0, accBaseScore + step.deltaScore);
        if (step.deltaBaseMult !== undefined) accBaseMult = Number((accBaseMult + step.deltaBaseMult).toFixed(2));
        if (step.indepMult !== undefined) accIndepMult = Number((accIndepMult * step.indepMult).toFixed(4));
        if (step.block === 'enemy' && step.note.includes('锁定')) { accBaseMult = 1; accIndepMult = 1; }

        if (step.block === 'enemy') {
          liveSynth.playEnemyGlitch();
        } else {
          const mixAdv = advanceLiveMixForStep(liveMix, step, accBaseMult * accIndepMult, accBaseScore);
          liveMix = mixAdv.next;
          if (mixAdv.cutInTrack && mixAdv.cutInTier) liveSynth.activateTrack(mixAdv.cutInTrack, mixAdv.cutInTier);
          else sound.playPerformStep(i + 1, mBurst.kind !== 'flat_bonus', false);
        }

        const combinedNow = accBaseMult * accIndepMult;
        const turnNow = Math.floor(accBaseScore * combinedNow);
        emitFrame(step, {
          activeStepRelicId: RELIC_BY_ID.has(step.sourceId) ? step.sourceId : undefined,
          activeStepEnemy: step.block === 'enemy',
          boardHeat: calcBoardHeatTier(combinedNow, mBurst.juiceTier >= 3),
          barNeonPulse: combinedNow >= 5 || preState.totalScore + turnNow >= preState.targetScore,
        });
      });

      const spent = performance.now() - stepStartAt;
      await waitMs(Math.max(speed >= 5 ? 18 : 65, mBurst.durationMs - spent));
    }

    // ===== 阶段 4：落地斩杀 + 阶段 5：并行恢复（0 额外阻塞） =====
    const judgement = evaluateLiveJudgement(result.turnScore, preState.targetScore, result.victory);
    const breaksTarget = result.victory || result.newTotalScore >= preState.targetScore;
    const finalTier = calcFinalSurgeTier(judgement.tierClass, breaksTarget);
    const totalStep: ScoreStep = { block: 'total', sourceId: 'total', sourceName: '总分区', note: `本回合得分 +${result.turnScore}` };

    sound.playScoreSurge(false);
    spawnFinalSurgeBeam(root, timing.surgeFlightMs, finalTier);
    emitFrame(totalStep, {
      liveScore: 0, liveBaseMult: 1, liveIndep: 1, liveTurnScore: 0,
      livePreviewTotalScore: result.newTotalScore, drainToBar: true,
      memberScoreOverrides: zeroScoreMap(preState),
      drainedMemberIds: new Set(preState.members.map((m) => m.defId)),
      boardHeat: finalTier, barNeonPulse: finalTier >= 3, finalTier,
    });
    await waitMs(timing.surgeFlightMs);

    liveSynth.fadeToBacking(600);
    sound.playScoreSurge(true);
    liveSynth.playJudgementStinger(judgement.rank);

    emitFrame(totalStep, {
      liveScore: 0, liveBaseMult: 1, liveIndep: 1, liveTurnScore: 0,
      liveTotalScore: result.newTotalScore, livePreviewTotalScore: result.newTotalScore,
      landOnBar: true, judgement, finalTier,
      memberScoreOverrides: extractMemberScoreMap(session.state),
      drainedMemberIds: new Set(),
      memberRollbackMs: timing.rollbackMs,
    });
    if (finalTier >= 4) {
      syncStageBackdropMode(root, 'overkill');
      triggerOverkillCelebration(root, speed);
    }
    await waitMs(judgement.tierClass === 'all-perfect' ? timing.allPerfectHoldMs : timing.stampHoldMs);
  } finally {
    syncStageBackdropMode(root, 'idle');
    liveSynth.fadeToBacking(600);
  }

  if (session.state.phase === 'victory') sound.play('victory');
  else if (session.state.phase === 'defeat') sound.play('defeat');
  return result;
}
