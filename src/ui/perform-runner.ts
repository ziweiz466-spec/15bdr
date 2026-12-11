/**
 * V4.5 Live 视听 3.0 演出播放器（小丑牌蓝红双域单盒受击 · 中心舞台聚光特写 · 终局蓝红碰撞合算）
 * 顺序：1. 起拍夜场压暗 → 2. 角色 1→5（含蓝域能力跃升前奏 → 蓝盒滚字）
 *       → 3. 手牌/后台聚光/遗物聚光/敌人（全因果加速 · 单盒蓝/红滚字）→ 4. 蓝×红合算碰撞 + PTS 长滚 + 印章定格
 */
import { RELIC_BY_ID } from '../content/catalog';
import type { BattleSession } from '../game/battle';
import type { BattleState, PerformResult, ScoreStep } from '../game/battle-types';
import { isPerformMultLocked } from '../game/enemy-traits';
import { getMemberRawScore } from '../game/perform-members';
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import { liveSynth } from './live-audio';
import { advanceLiveMixForStep, createInitialLiveMix } from './live-rhythm';
import { formatCompactNumber, formatMultiplier } from './num-format';
import type { NumberTweenController } from './number-tween';
import { runPrePerformAbilityPhase } from './perform-ability-fx';
import {
  resolveScoreSourceElement,
  triggerSlowStartLockBounce,
  updateScoreBoardInPlace,
  updateSingleMemberScoreInPlace,
  updateSourcesInPlace,
  updateStageMembersInPlace,
} from './perform-dom';
import { playMemberVolleyFx, playMultBurstFx, syncStageBackdropMode } from './perform-juice-fx';
import {
  LivePlaybackController,
  type PerformFrame,
  runPerformFinalePhase,
  SpotlightStepTracker,
} from './perform-playback';
import {
  clearAllSpotlightFx,
  resolveSpotlightBubbleSpec,
  spawnDomainBubble,
} from './perform-spotlight-fx';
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
  const roster = preState.members.map((m) => ({
    defId: m.defId, slotIndex: m.slotIndex, name: m.name, rawScore: getMemberRawScore(m),
  }));
  const slowStartLocked = isPerformMultLocked(preState.enemy, preState.turn);

  let accBaseScore = 0;
  let accBaseMult = slowStartLocked ? 1 : preState.teamBaseMult;
  let accIndepMult = slowStartLocked ? 1 : preState.teamIndepMults.reduce((p, v) => p * v, 1);
  const plan = buildPerformPlan(result, speed, roster, accBaseMult, accIndepMult, slowStartLocked);
  let liveMix = createInitialLiveMix(preState);
  const performedIds = new Set<string>();
  const ejectedBackstageUids = new Set<string>();
  const backstageByUid = new Map(preState.backstage.map((c) => [c.uid, c]));
  const remainingBackstageUids = new Set(session.state.backstage.map((c) => c.uid));
  const ctrl = new LivePlaybackController(root, tweens);
  const isSkipped = () => ctrl.skipped;

  const baseNumEl = () => root.querySelector<HTMLElement>('[data-num-key="base"]');
  const multNumEl = () => root.querySelector<HTMLElement>('[data-num-key="mult"]');
  const totalNumEl = () => root.querySelector<HTMLElement>('[data-num-key="total"]');

  const spotlight = new SpotlightStepTracker(
    root, preState, backstageByUid, remainingBackstageUids, ejectedBackstageUids, speed, isSkipped,
  );

  liveSynth.enterLivePerform(speed);
  try {
    // ===== 阶段 1：起拍夜场压暗 40%（Count-in，保留原角色能力值待阶段 2 演出跃升） =====
    sound.playPerformStep(0, false, false);
    syncStageBackdropMode(root, 'countin');
    const initCombined = plan.isSlowStartLocked ? 1 : accBaseMult * accIndepMult;
    updateScoreBoardInPlace(root, {
      step: { block: 'members', sourceId: '', sourceName: '起拍', note: '♪ ONE, TWO, LIVE! · 准备开演' },
      baseVal: 0, baseMult: accBaseMult, indepMult: accIndepMult, turnScore: 0,
      totalScore: preState.totalScore, targetScore: preState.targetScore, previewTotalScore: preState.totalScore,
      boardHeat: 0, isSlowStartLocked: plan.isSlowStartLocked, showSkipHint: speed < 5,
      syncBaseText: true, syncMultText: true, syncTotalText: true, syncPtsText: true,
    });
    tweens.syncDisplayedValue(baseNumEl(), 'base', 0, formatCompactNumber);
    tweens.syncDisplayedValue(multNumEl(), 'mult', initCombined, formatMultiplier);
    tweens.syncDisplayedValue(totalNumEl(), 'total', 0, formatCompactNumber);
    updateStageMembersInPlace(root, { isCountIn: true, performedMemberIds: performedIds });
    onFxFrame({ liveMix });
    await ctrl.wait(timing.countInMs);

    // ===== 阶段 1.5：角色能力发动结算（先结算影响角色能力值的演奏期效果并更新变色提示） =====
    await runPrePerformAbilityPhase({
      root,
      abilitySteps: result.abilitySteps,
      speed,
      ctrl,
    });

    // ===== 阶段 2：角色区 1→5（按次序吐分灌入左侧蓝盒） =====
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
      });
      onFxFrame({ liveMix });
      await ctrl.wait(mStep.enterMs);

      // 角色能力跃升已在阶段 1.5 提前结算并更新；此处仅保底同步文本后向蓝盒发射音符球
      const hasPreAbilityPass = result.abilitySteps !== undefined;
      const memberCardEl = updateSingleMemberScoreInPlace(
        root,
        mStep.defId,
        mStep.score,
        !hasPreAbilityPass && Boolean(mStep.preBoostLabel),
      );
      if (!hasPreAbilityPass && mStep.preBoostLabel && !ctrl.skipped) {
        liveSynth.playChipsHit(mStep.slotIndex);
        spawnDomainBubble(memberCardEl, mStep.preBoostLabel, 'chips_mul', {
          durationMs: speed >= 5 ? 180 : speed === 2 ? 420 : 620,
        });
        await ctrl.wait(speed >= 5 ? 25 : speed === 2 ? 120 : 190);
      }
      if (!ctrl.skipped) {
        spawnDomainBubble(memberCardEl, `+${formatCompactNumber(mStep.score)}`, 'chips_add', {
          durationMs: speed >= 5 ? 180 : speed === 2 ? 440 : 660,
        });
      }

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
      const turnNow = Math.floor(accBaseScore * (plan.isSlowStartLocked ? 1 : accBaseMult * accIndepMult));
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

    // ===== 阶段 3：手牌 / 后台聚光 / 遗物聚光 / 敌人（全因果加速 · 单盒受击滚字） =====
    for (let i = 0; i < plan.multSteps.length; i += 1) {
      const mBurst = plan.multSteps[i]!;
      const step = mBurst.step;
      const isRelic = RELIC_BY_ID.has(step.sourceId);
      const handle = await spotlight.ensureForStep(step, mBurst.accelFactor);

      const bubble = resolveSpotlightBubbleSpec(step, mBurst.blockedBySlowStart);
      if (handle) {
        handle.popBubble(bubble.text, bubble.tone);
        updateSourcesInPlace(root, { relicId: isRelic ? step.sourceId : null });
      } else {
        updateSourcesInPlace(root, { handUid: step.block === 'hand' ? step.sourceId : null });
        if (step.block === 'members') {
          updateStageMembersInPlace(root, { performedMemberIds: performedIds });
        }
        if (!ctrl.skipped) {
          const srcEl = resolveScoreSourceElement(root, step, isRelic);
          spawnDomainBubble(srcEl, bubble.text, bubble.tone, {
            durationMs: Math.round((speed >= 5 ? 180 : speed === 2 ? 460 : 680) * mBurst.accelFactor),
          });
        }
      }

      const prevBase = accBaseScore;
      const prevCombined = plan.isSlowStartLocked ? 1 : accBaseMult * accIndepMult;
      const defaultFlightMs = speed >= 5 ? 36 : speed === 2 ? 110 : 175;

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
          if (step.deltaBaseMult !== undefined) accBaseMult = Number((accBaseMult + step.deltaBaseMult).toFixed(4));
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
            liveSynth.playPerformBurstSfx(mBurst.kind, i, step.indepMult);
          }

          const combinedNow = plan.isSlowStartLocked ? 1 : accBaseMult * accIndepMult;
          const turnNow = Math.floor(accBaseScore * combinedNow);
          updateScoreBoardInPlace(root, {
            step, baseVal: accBaseScore, baseMult: accBaseMult, indepMult: accIndepMult, turnScore: turnNow,
            targetScore: preState.targetScore, previewTotalScore: preState.totalScore + turnNow,
            boardHeat: calcBoardHeatTier(combinedNow, mBurst.juiceTier >= 3),
            barNeonPulse: combinedNow >= 5 || preState.totalScore + turnNow >= preState.targetScore,
            isSlowStartLocked: plan.isSlowStartLocked, activeStepEnemy: step.block === 'enemy',
            showSkipHint: speed < 5, syncTotalText: true,
          });
          tweens.syncDisplayedValue(totalNumEl(), 'total', turnNow, formatCompactNumber);
          onFxFrame({ liveMix });
        },
        {
          blockedBySlowStart: mBurst.blockedBySlowStart,
          isSkipped,
          sourceElOverride: spotlight.currentHandle?.el ?? null,
          flightMsOverride: Math.round(defaultFlightMs * mBurst.accelFactor),
        },
      );

      // 单盒受击滚字：基础分变仅滚蓝盒，倍率变仅滚红盒（严禁阶段 3 让降权总分抢焦点）
      const nextCombined = plan.isSlowStartLocked ? 1 : accBaseMult * accIndepMult;
      if (!mBurst.blockedBySlowStart && accBaseScore !== prevBase) {
        await tweens.rollFocus(baseNumEl(), {
          key: 'base', focusId: 'base', from: prevBase, to: accBaseScore,
          durationMs: ctrl.skipped ? 0 : Math.round(timing.baseRollMs * mBurst.accelFactor),
          formatter: formatCompactNumber, playTicks: timing.allowRollTicks && !ctrl.skipped, isSkipped,
        });
      }
      if (!mBurst.blockedBySlowStart && Math.abs(nextCombined - prevCombined) >= 0.005) {
        await tweens.rollFocus(multNumEl(), {
          key: 'mult', focusId: 'mult', from: prevCombined, to: nextCombined,
          durationMs: ctrl.skipped ? 0 : Math.round(timing.multRollMs * mBurst.accelFactor),
          formatter: formatMultiplier, isFloat: true,
          playTicks: timing.allowRollTicks && !ctrl.skipped, isHeavy: mBurst.kind === 'mul_mult', isSkipped,
        });
      }

      await ctrl.wait(mBurst.breathMs);
      await spotlight.dismissIfDifferentNext(plan.multSteps[i + 1]?.step);
    }

    await spotlight.dismiss();
    updateSourcesInPlace(root, {});
    updateStageMembersInPlace(root, { performedMemberIds: performedIds });

    // ===== 阶段 4：蓝×红合算碰撞 + 光柱落地 + PTS 动态长滚 + 判定印章定格 =====
    await runPerformFinalePhase({
      root, preState, result, speed, timing,
      isSlowStartLocked: plan.isSlowStartLocked, totalBaseFinal: plan.totalBaseFinal,
      liveMix, tweens, ctrl, onFxFrame,
    });
  } finally {
    clearAllSpotlightFx(root);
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
