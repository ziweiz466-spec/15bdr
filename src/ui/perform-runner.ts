/**
 * 演出跳字逐帧动画播放器（小丑牌式区块依次亮起与累计计数）
 */
import { RELIC_BY_ID } from '../content/catalog';
import type { BattleSession } from '../game/battle';
import type { BattleState, PerformResult, ScoreStep } from '../game/battle-types';
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import { calcOrbCount } from './card-flight';
import { liveSynth } from './live-audio';
import {
  advanceLiveMixForStep,
  createInitialLiveMix,
  evaluateLiveJudgement,
  type LiveJudgement,
  type LiveMixSnapshot,
} from './live-rhythm';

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
}

export function formatStepPop(step: ScoreStep): string {
  if (step.deltaScore !== undefined) return step.deltaScore >= 0 ? `+${step.deltaScore}` : `${step.deltaScore}`;
  if (step.deltaBaseMult !== undefined) return `+${step.deltaBaseMult} 倍率`;
  if (step.indepMult !== undefined) return `×${step.indepMult} 倍率`;
  return step.note;
}

export async function playPerformAnimation(
  session: BattleSession,
  speed: SpeedMode,
  onFrame: (frame: PerformFrame) => void,
): Promise<PerformResult> {
  const preState: BattleState = structuredClone(session.state);
  const result = session.perform();
  const scale = speed === 1 ? 1.55 : speed === 2 ? 0.9 : 0.28;

  let accScore = 0;
  let accFlat = 0;
  let accBase = preState.teamBaseMult;
  let accIndep = preState.teamIndepMults.reduce((p, v) => p * v, 1);
  let liveMix = createInitialLiveMix(preState);

  liveSynth.startSession(speed);
  try {
    for (let i = 0; i < result.steps.length; i += 1) {
      const step = result.steps[i]!;
      if (step.block === 'total') {
        const judgement = evaluateLiveJudgement(result.turnScore, preState.targetScore, result.victory);
        // 1. 顿帧停顿 + 白条冲出 + 计分板归零传输能量球至进度条
        sound.playScoreSurge(false);
        onFrame({
          state: preState,
          step,
          liveScore: 0,
          liveBaseMult: 1,
          liveIndep: 1,
          liveTurnScore: 0,
          liveTotalScore: preState.totalScore,
          livePreviewTotalScore: result.newTotalScore,
          drainToBar: true,
          liveMix,
        });
        await new Promise((r) => window.setTimeout(r, Math.round(360 * scale)));
        // 2. 绿条暴涨追平 + 停止叠轨循环并敲响终局和弦 + 弹出音游判定印章
        liveSynth.stopSession();
        sound.playScoreSurge(true);
        liveSynth.playJudgementStinger(judgement.rank);
        onFrame({
          state: preState,
          step,
          liveScore: 0,
          liveBaseMult: 1,
          liveIndep: 1,
          liveTurnScore: 0,
          liveTotalScore: result.newTotalScore,
          livePreviewTotalScore: result.newTotalScore,
          landOnBar: true,
          liveMix,
          judgement,
        });
        const holdBase = judgement.tierClass === 'all-perfect' ? 760 : 620;
        await new Promise((r) => window.setTimeout(r, Math.round(holdBase * scale)));
        continue;
      }

      if (step.deltaScore !== undefined) {
        accScore = Math.max(0, accScore + step.deltaScore);
        if (step.block === 'backstage' && step.deltaScore > 0) accFlat += step.deltaScore;
      }
      if (step.deltaBaseMult !== undefined) accBase = Number((accBase + step.deltaBaseMult).toFixed(2));
      if (step.indepMult !== undefined) accIndep = Number((accIndep * step.indepMult).toFixed(2));
      if (step.block === 'enemy' && step.note.includes('锁定')) {
        accBase = 1.0;
        accIndep = 1.0;
      }

      const isMult = Boolean(step.deltaBaseMult || step.indepMult);
      const orbAmount = isMult ? (step.indepMult ?? step.deltaBaseMult ?? 1) : Math.max(0, step.deltaScore ?? 0);
      const orbs = orbAmount > 0 ? calcOrbCount(orbAmount, isMult) : 0;
      const baseStepMs = step.block === 'members' ? 280 : 230;
      const stepMs = Math.min(640, baseStepMs + orbs * 22) * scale;

      if (step.block === 'enemy') {
        liveSynth.playEnemyGlitch();
      } else {
        const mixAdv = advanceLiveMixForStep(liveMix, step, accBase * accIndep, accFlat);
        liveMix = mixAdv.next;
        if (mixAdv.cutInTrack && mixAdv.cutInTier) {
          liveSynth.activateTrack(mixAdv.cutInTrack, mixAdv.cutInTier);
        } else {
          sound.playPerformStep(i, isMult, false);
        }
      }

      onFrame({
        state: preState,
        step,
        liveScore: accScore,
        liveBaseMult: accBase,
        liveIndep: accIndep,
        liveTotalScore: preState.totalScore,
        livePreviewTotalScore: preState.totalScore,
        activeStepRelicId: RELIC_BY_ID.has(step.sourceId) ? step.sourceId : undefined,
        activeStepEnemy: step.block === 'enemy',
        liveMix,
      });
      await new Promise((r) => window.setTimeout(r, Math.round(stepMs)));
    }
  } finally {
    liveSynth.stopSession();
  }

  if (session.state.phase === 'victory') sound.play('victory');
  else if (session.state.phase === 'defeat') sound.play('defeat');
  return result;
}
