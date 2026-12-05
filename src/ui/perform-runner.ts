/**
 * V4.5 Live 视听 2.2 演出播放器（原地更新不腰斩 · 三段单焦点老虎机滚字 · 空格/单击快进）
 * 顺序：1. 起拍夜场压暗 → 2. 依次演奏吐分(单焦点 base) → 3. 倍率/后台/敌人(单焦点 total) → 4. 光柱与 PTS 长滚 + 印章定格
 */
import { RELIC_BY_ID } from '../content/catalog';
import type { BattleSession } from '../game/battle';
import type { BattleState, PerformResult, ScoreStep } from '../game/battle-types';
import { isPerformMultLocked } from '../game/enemy-traits';
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import { liveSynth } from './live-audio';
import { advanceLiveMixForStep, createInitialLiveMix } from './live-rhythm';
import { formatCompactNumber } from './num-format';
import type { NumberTweenController } from './number-tween';
import {
  triggerSlowStartLockBounce,
  updateScoreBoardInPlace,
  updateSourcesInPlace,
  updateStageMembersInPlace,
} from './perform-dom';
import {
  ejectBackstagePerformCardFx,
  playMemberVolleyFx,
  playMultBurstFx,
  syncStageBackdropMode,
} from './perform-juice-fx';
import { LivePlaybackController, type PerformFrame, runPerformFinalePhase } from './perform-playback';
import { buildPerformPlan, calcBoardHeatTier, getPerformTiming } from './perform-timeline';

export type { PerformFrame } from './perform-playback';

export interface PerformPlaybackResult {
  result: PerformResult;
  ejectedBackstageUids: Set<string>;
}

export function formatStepPop(step: ScoreStep): string {
  if (step.deltaScore !== undefined) return step.deltaScore >= 0 ? `+${step.deltaScore}` : `${step.deltaScore}`;
  if (step.deltaBaseMult !== undefined) return `+${step.deltaBaseMult} 倍率`;
  if (step.indepMult !== undefined) return `×${step.indepMult} 倍率`;
  return step.note;
}

export async function playPerformAnimation(
  root: HTMLElement,
  session: BattleSession,
  speed: SpeedMode,
  tweens: NumberTweenController,
  onFxFrame: (frame: PerformFrame) => void,
): Promise<PerformPlaybackResult> {
  const preState: BattleState = structuredClone(session.state);
  const result = session.perform();
  const timing = getPerformTiming(speed);
  const roster = preState.members.map((m) => ({ defId: m.defId, slotIndex: m.slotIndex, name: m.name }));
  const slowStartLocked = isPerformMultLocked(preState.enemy, preState.turn);

  let accBaseScore = 0;
  let accBaseMult = slowStartLocked ? 1 : preState.teamBaseMult;
  let accIndepMult = slowStartLocked ? 1 : preState.teamIndepMults.reduce((p, v) => p * v, 1);
  const plan = buildPerformPlan(result, speed, roster, accBaseMult, accIndepMult, slowStartLocked);
  let liveMix = createInitialLiveMix(preState);
  const performedIds = new Set<string>();
  const ejectedBackstageUids = new Set<string>();
  const backstageByUid = new Map(preState.backstage.map((c) => [c.uid, c]));
  const ctrl = new LivePlaybackController(root, tweens);
  const isSkipped = () => ctrl.skipped;

  const baseNumEl = () => root.querySelector<HTMLElement>('[data-num-key="base"]');
  const totalNumEl = () => root.querySelector<HTMLElement>('[data-num-key="total"]');

  liveSynth.enterLivePerform(speed);
  try {
    // ===== 阶段 1：起拍夜场压暗 40%（Count-in，400ms） =====
    sound.playPerformStep(0, false, false);
    syncStageBackdropMode(root, 'countin');
    updateScoreBoardInPlace(root, {
      step: { block: 'members', sourceId: '', sourceName: '起拍', note: '♪ ONE, TWO, LIVE! · 准备开演' },
      baseVal: 0, baseMult: accBaseMult, indepMult: accIndepMult, turnScore: 0,
      totalScore: preState.totalScore, targetScore: preState.targetScore, previewTotalScore: preState.totalScore,
      boardHeat: 0, isSlowStartLocked: plan.isSlowStartLocked, showSkipHint: speed < 5,
      syncBaseText: true, syncMultText: true, syncTotalText: true, syncPtsText: true,
    });
    tweens.syncDisplayedValue(baseNumEl(), 'base', 0, formatCompactNumber);
    tweens.syncDisplayedValue(totalNumEl(), 'total', 0, formatCompactNumber);
    updateStageMembersInPlace(root, {
      isCountIn: true, memberSnapshotScores: plan.memberFinalScores, performedMemberIds: performedIds,
    });
    onFxFrame({ liveMix });
    await ctrl.wait(timing.countInMs);

    // ===== 阶段 2：依次演奏吐分（单焦点 base 老虎机滚字 · 角色演完常亮不归零） =====
    for (const mStep of plan.memberSteps) {
      if (mStep.isZero) {
        performedIds.add(mStep.defId);
        syncStageBackdropMode(root, 'perform');
        updateScoreBoardInPlace(root, {
          step: { block: 'members', sourceId: mStep.defId, sourceName: mStep.name, deltaScore: 0, note: mStep.note },
          boardHeat: calcBoardHeatTier(accBaseMult * accIndepMult, false),
          isSlowStartLocked: plan.isSlowStartLocked, showSkipHint: speed < 5,
        });
        updateStageMembersInPlace(root, { performedMemberIds: performedIds });
        await ctrl.wait(mStep.holdMs);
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
      syncStageBackdropMode(root, mStep.isSolo ? 'solo' : 'perform');
      updateScoreBoardInPlace(root, {
        step: memberStepObj, boardHeat: heat, barNeonPulse: mStep.isSolo,
        isSlowStartLocked: plan.isSlowStartLocked, showSkipHint: speed < 5,
      });
      updateStageMembersInPlace(root, {
        performingMemberId: mStep.defId, performingTier: mStep.juiceTier,
        soloMemberId: mStep.isSolo ? mStep.defId : null, performedMemberIds: performedIds,
        popMemberId: mStep.defId, popText: `+${formatCompactNumber(mStep.score)}`,
      });
      onFxFrame({ liveMix });
      await ctrl.wait(mStep.enterMs);

      const prevBase = accBaseScore;
      const nextBase = accBaseScore + mStep.score;
      let baseRollPromise: Promise<void> | null = null;
      const startBaseRoll = () => {
        if (baseRollPromise) return;
        const rollDur = mStep.isSolo ? Math.round(timing.baseRollMs * 1.45) : timing.baseRollMs;
        baseRollPromise = tweens.rollFocus(baseNumEl(), {
          key: 'base', focusId: 'base', from: prevBase, to: nextBase,
          durationMs: ctrl.skipped ? 0 : rollDur, formatter: formatCompactNumber,
          playTicks: timing.allowRollTicks && !ctrl.skipped, isHeavy: mStep.isSolo, isSkipped,
        });
      };

      await playMemberVolleyFx(root, {
        memberId: mStep.defId, orbCount: mStep.orbCount, fireMs: mStep.fireMs,
        orbFlightMs: timing.orbFlightMs, juiceTier: mStep.juiceTier, isSolo: mStep.isSolo,
        speed, isSkipped, onFirstHit: startBaseRoll,
      });
      startBaseRoll();
      await baseRollPromise;

      accBaseScore = nextBase;
      performedIds.add(mStep.defId);
      const turnNow = Math.floor(accBaseScore * accBaseMult * accIndepMult);
      tweens.syncDisplayedValue(totalNumEl(), 'total', turnNow, formatCompactNumber);
      updateScoreBoardInPlace(root, {
        baseVal: accBaseScore, turnScore: turnNow, targetScore: preState.targetScore,
        previewTotalScore: preState.totalScore + turnNow, boardHeat: heat,
        barNeonPulse: mStep.isSolo || preState.totalScore + turnNow >= preState.targetScore,
        isSlowStartLocked: plan.isSlowStartLocked, syncTotalText: true,
      });
      await ctrl.wait(mStep.holdMs);
    }

    updateStageMembersInPlace(root, { performedMemberIds: performedIds });
    syncStageBackdropMode(root, 'perform');

    // ===== 阶段 3：手牌 / 后台 / 遗物 / 敌人倍率与固定分（单焦点 total 老虎机滚字） =====
    for (let i = 0; i < plan.multSteps.length; i += 1) {
      const mBurst = plan.multSteps[i]!;
      const step = mBurst.step;
      const isRelic = RELIC_BY_ID.has(step.sourceId);

      // 一次性「后台演出」牌触发瞬间直接从挂袋弹飞向弃牌/消耗堆
      if (step.block === 'backstage' && !ejectedBackstageUids.has(step.sourceId)) {
        const bsCard = backstageByUid.get(step.sourceId);
        if (bsCard?.backstagePerform) {
          ejectedBackstageUids.add(step.sourceId);
          ejectBackstagePerformCardFx(root, step.sourceId, Boolean(bsCard.exhaust), ctrl.skipped ? 5 : speed);
        }
      }

      updateSourcesInPlace(root, {
        backstageUid: step.block === 'backstage' && !isRelic ? step.sourceId : null,
        handUid: step.block === 'hand' ? step.sourceId : null,
        relicId: isRelic ? step.sourceId : null,
        popText: mBurst.blockedBySlowStart ? '🔒 慢热锁定' : formatStepPop(step),
      });
      if (step.block === 'members') {
        updateStageMembersInPlace(root, {
          performedMemberIds: performedIds, popMemberId: step.sourceId,
          popText: mBurst.blockedBySlowStart ? '🔒 慢热锁定' : formatStepPop(step),
        });
      }

      const prevTurnScore = Math.floor(accBaseScore * accBaseMult * accIndepMult);
      await playMultBurstFx(
        root, step, mBurst.kind, mBurst.juiceTier, mBurst.hitStopMs, speed,
        () => {
          if (mBurst.blockedBySlowStart) {
            liveSynth.playEnemyGlitch();
            triggerSlowStartLockBounce(root);
            updateScoreBoardInPlace(root, {
              step: { ...step, note: `🔒 慢热锁倍生效：${step.sourceName} 倍率被弹开` },
              baseMult: 1, indepMult: 1, isSlowStartLocked: true, activeStepEnemy: true,
              showSkipHint: speed < 5, syncMultText: true,
            });
            return;
          }

          if (step.deltaScore !== undefined) accBaseScore = Math.max(0, accBaseScore + step.deltaScore);
          if (step.deltaBaseMult !== undefined) accBaseMult = Number((accBaseMult + step.deltaBaseMult).toFixed(2));
          if (step.indepMult !== undefined) accIndepMult = Number((accIndepMult * step.indepMult).toFixed(4));
          if (step.block === 'enemy' && step.note.includes('锁定')) {
            accBaseMult = 1; accIndepMult = 1;
            triggerSlowStartLockBounce(root);
          }

          if (step.block === 'enemy') {
            liveSynth.playEnemyGlitch();
          } else {
            const mixAdv = advanceLiveMixForStep(liveMix, step, accBaseMult * accIndepMult, accBaseScore);
            liveMix = mixAdv.next;
            if (mixAdv.cutInTrack && mixAdv.cutInTier) liveSynth.activateTrack(mixAdv.cutInTrack, mixAdv.cutInTier);
            else sound.playPerformStep(i + 1, mBurst.kind !== 'flat_bonus', false);
          }

          const combinedNow = plan.isSlowStartLocked ? 1 : accBaseMult * accIndepMult;
          const turnNow = Math.floor(accBaseScore * combinedNow);
          tweens.syncDisplayedValue(baseNumEl(), 'base', accBaseScore, formatCompactNumber);
          updateScoreBoardInPlace(root, {
            step, baseVal: accBaseScore, baseMult: accBaseMult, indepMult: accIndepMult,
            targetScore: preState.targetScore, previewTotalScore: preState.totalScore + turnNow,
            boardHeat: calcBoardHeatTier(combinedNow, mBurst.juiceTier >= 3),
            barNeonPulse: combinedNow >= 5 || preState.totalScore + turnNow >= preState.targetScore,
            isSlowStartLocked: plan.isSlowStartLocked, activeStepEnemy: step.block === 'enemy',
            showSkipHint: speed < 5, syncBaseText: step.deltaScore !== undefined,
            syncMultText: step.deltaBaseMult !== undefined || step.indepMult !== undefined || step.block === 'enemy',
          });
          onFxFrame({ liveMix });
        },
        { blockedBySlowStart: mBurst.blockedBySlowStart, isSkipped },
      );

      const nextTurnScore = Math.floor(accBaseScore * (plan.isSlowStartLocked ? 1 : accBaseMult * accIndepMult));
      if (!mBurst.blockedBySlowStart && nextTurnScore !== prevTurnScore) {
        await tweens.rollFocus(totalNumEl(), {
          key: 'total', focusId: 'total', from: prevTurnScore, to: nextTurnScore,
          durationMs: ctrl.skipped ? 0 : timing.totalRollMs, formatter: formatCompactNumber,
          playTicks: timing.allowRollTicks && !ctrl.skipped, isHeavy: mBurst.kind === 'mul_mult', isSkipped,
        });
      }
      await ctrl.wait(timing.stepBreathMs);
    }

    updateSourcesInPlace(root, {});
    updateStageMembersInPlace(root, { performedMemberIds: performedIds });

    // ===== 阶段 4：光柱落地 + PTS 动态长滚 + 判定印章定格 =====
    await runPerformFinalePhase({
      root, preState, result, speed, timing,
      isSlowStartLocked: plan.isSlowStartLocked, liveMix, tweens, ctrl, onFxFrame,
    });
  } finally {
    ctrl.dispose();
    tweens.flushAll(true);
    sound.clearSlotFocus();
    syncStageBackdropMode(root, 'idle');
    liveSynth.fadeToBacking(600);
  }

  if (session.state.phase === 'victory') sound.play('victory');
  else if (session.state.phase === 'defeat') sound.play('defeat');
  return { result, ejectedBackstageUids };
}
