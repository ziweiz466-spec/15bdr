/**
 * 演出跳字逐帧动画播放器（小丑牌式区块依次亮起与累计计数）
 */
import { RELIC_BY_ID } from '../content/catalog';
import type { BattleSession } from '../game/battle';
import type { BattleState, PerformResult, ScoreStep } from '../game/battle-types';
import { getMemberCurrentScore } from '../game/scoring';
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';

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
  const setupRawByMember = new Map<string, number>();
  let accScore = 0;
  for (const m of preState.members) {
    const raw = m.absent ? 0 : getMemberCurrentScore(m);
    setupRawByMember.set(m.defId, raw);
    accScore += raw;
  }

  const result = session.perform();
  const delayMs = speed === 1 ? 340 : speed === 2 ? 160 : 45;

  let accBase = preState.teamBaseMult;
  let accIndep = preState.teamIndepMults.reduce((p, v) => p * v, 1);
  const consumedSetupMember = new Set<string>();

  for (let i = 0; i < result.steps.length; i += 1) {
    const step = result.steps[i]!;
    if (step.block === 'total') {
      sound.playScoreSurge(false);
      onFrame({
        state: preState,
        step,
        liveScore: accScore,
        liveBaseMult: result.teamBaseMult,
        liveIndep: result.teamIndepMultProduct,
        liveTurnScore: result.turnScore,
        liveTotalScore: preState.totalScore,
        livePreviewTotalScore: result.newTotalScore,
      });
      await new Promise((r) => window.setTimeout(r, Math.round(delayMs * 0.85)));
      sound.playScoreSurge(true);
      onFrame({
        state: preState,
        step,
        liveScore: accScore,
        liveBaseMult: result.teamBaseMult,
        liveIndep: result.teamIndepMultProduct,
        liveTurnScore: result.turnScore,
        liveTotalScore: result.newTotalScore,
        livePreviewTotalScore: result.newTotalScore,
      });
      await new Promise((r) => window.setTimeout(r, Math.round(delayMs * 1.85)));
      continue;
    }

    if (step.deltaScore !== undefined) {
      if (step.block === 'members' && !consumedSetupMember.has(step.sourceId) && setupRawByMember.has(step.sourceId)) {
        consumedSetupMember.add(step.sourceId);
        const raw = setupRawByMember.get(step.sourceId) ?? 0;
        accScore = Math.max(0, accScore + (step.deltaScore - raw));
      } else {
        accScore = Math.max(0, accScore + step.deltaScore);
      }
    }
    if (step.deltaBaseMult !== undefined) accBase = Number((accBase + step.deltaBaseMult).toFixed(2));
    if (step.indepMult !== undefined) accIndep = Number((accIndep * step.indepMult).toFixed(2));
    if (step.block === 'enemy' && step.note.includes('锁定')) {
      accBase = 1.0;
      accIndep = 1.0;
    }

    sound.playPerformStep(i, Boolean(step.deltaBaseMult || step.indepMult), false);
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
    });
    await new Promise((r) => window.setTimeout(r, delayMs));
  }

  if (session.state.phase === 'victory') sound.play('victory');
  else if (session.state.phase === 'defeat') sound.play('defeat');
  return result;
}
