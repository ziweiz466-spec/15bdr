/**
 * P2-5c LIVE 演出快进控制器与终局结算段落（从 perform-runner.ts 拆分）
 */
import type { BattleState, PerformResult, ScoreStep } from '../game/battle-types';
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import { liveSynth } from './live-audio';
import { evaluateLiveJudgement, type LiveJudgement, type LiveMixSnapshot } from './live-rhythm';
import { formatCompactNumber } from './num-format';
import type { NumberTweenController } from './number-tween';
import { updateScoreBoardInPlace } from './perform-dom';
import {
  spawnFinalSurgeBeam,
  syncStageBackdropMode,
  triggerOverkillCelebration,
} from './perform-juice-fx';
import {
  calcFinalPtsRollMs,
  calcFinalSurgeTier,
  type JuiceTier,
  type PerformTimingConfig,
} from './perform-timeline';

export interface PerformFrame {
  drainToBar?: boolean;
  landOnBar?: boolean;
  liveMix?: LiveMixSnapshot;
  judgement?: LiveJudgement;
  finalTier?: JuiceTier;
  stampHoldMs?: number;
}

/** LIVE 演出快进控制器：支持空格键与左键单击空白区快进，附带 120ms 防误触保护 */
export class LivePlaybackController {
  skipped = false;
  private readonly armedAt: number;
  private readonly waiters = new Set<() => void>();
  private readonly root: HTMLElement;
  private readonly tweens: NumberTweenController;

  constructor(root: HTMLElement, tweens: NumberTweenController) {
    this.root = root;
    this.tweens = tweens;
    this.armedAt = performance.now() + 120;
    window.addEventListener('keydown', this.onKeyDown, true);
    this.root.addEventListener('pointerdown', this.onPointerDown, true);
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      this.triggerFastForward();
    }
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || performance.now() < this.armedAt) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, .modal-card')) return;
    this.triggerFastForward();
  };

  triggerFastForward(): void {
    if (this.skipped) return;
    this.skipped = true;
    this.tweens.flushAll(false);
    const pending = [...this.waiters];
    this.waiters.clear();
    for (const wake of pending) wake();
  }

  wait(ms: number): Promise<void> {
    const dur = Math.max(0, Math.round(ms));
    if (this.skipped || dur <= 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const wake = () => {
        window.clearTimeout(timer);
        this.waiters.delete(wake);
        resolve();
      };
      const timer = window.setTimeout(wake, dur);
      this.waiters.add(wake);
    });
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown, true);
    this.root.removeEventListener('pointerdown', this.onPointerDown, true);
    this.waiters.clear();
  }
}

/** 阶段 4：光柱轰击进度条 + 单焦点 PTS 动态 500–900ms 减速长滚 + 判定印章定格 950–1100ms */
export async function runPerformFinalePhase(opts: {
  root: HTMLElement;
  preState: BattleState;
  result: PerformResult;
  speed: SpeedMode;
  timing: PerformTimingConfig;
  isSlowStartLocked: boolean;
  liveMix: LiveMixSnapshot;
  tweens: NumberTweenController;
  ctrl: LivePlaybackController;
  onFxFrame: (frame: PerformFrame) => void;
}): Promise<void> {
  const { root, preState, result, speed, timing, isSlowStartLocked, liveMix, tweens, ctrl, onFxFrame } = opts;
  const judgement = evaluateLiveJudgement(result.turnScore, preState.targetScore, result.victory);
  const breaksTarget = result.victory || result.newTotalScore >= preState.targetScore;
  const finalTier = calcFinalSurgeTier(judgement.tierClass, breaksTarget);
  const totalStep: ScoreStep = {
    block: 'total',
    sourceId: 'total',
    sourceName: '总分区',
    note: `本回合得分 +${formatCompactNumber(result.turnScore)}`,
  };

  if (!ctrl.skipped) {
    sound.playScoreSurge(false);
    spawnFinalSurgeBeam(root, timing.surgeFlightMs, finalTier);
  }
  updateScoreBoardInPlace(root, {
    step: totalStep,
    targetScore: preState.targetScore,
    previewTotalScore: result.newTotalScore,
    boardHeat: finalTier,
    barNeonPulse: finalTier >= 3,
    isTotalSurge: true,
    isSlowStartLocked,
    showSkipHint: speed < 5,
  });
  if (!ctrl.skipped) onFxFrame({ liveMix, drainToBar: true, finalTier });
  await ctrl.wait(timing.surgeFlightMs);

  // 撞击进度条 + 启动单焦点 PTS 动态减速长滚（500–900ms，30% Sidechain Ducking）
  sound.playScoreSurge(true);
  updateScoreBoardInPlace(root, {
    step: totalStep,
    totalScore: result.newTotalScore,
    targetScore: preState.targetScore,
    previewTotalScore: result.newTotalScore,
    boardHeat: finalTier,
    barNeonPulse: finalTier >= 3,
    isTotalSurge: false,
    syncFillBar: true,
  });
  const finalPct = Math.min(100, Math.round((result.newTotalScore / Math.max(1, preState.targetScore)) * 100));
  tweens.syncBarPercentages(finalPct, finalPct);

  const ptsRollMs = ctrl.skipped ? 0 : calcFinalPtsRollMs(result.turnScore, preState.targetScore, speed);
  await tweens.rollFocus(root.querySelector<HTMLElement>('[data-num-key="pts"]'), {
    key: 'pts',
    focusId: 'pts',
    from: preState.totalScore,
    to: result.newTotalScore,
    durationMs: ptsRollMs,
    formatter: (v) => `${formatCompactNumber(v)} / ${formatCompactNumber(preState.targetScore)}`,
    playTicks: timing.allowRollTicks && !ctrl.skipped,
    isHeavy: true,
    easePower: 3.6,
    duckBgm: true,
    isSkipped: () => ctrl.skipped,
  });

  // PTS 落定“叮”后弹出位于算分板与舞台之间的判定印章，定格 950–1100ms
  liveSynth.fadeToBacking(600);
  liveSynth.playJudgementStinger(judgement.rank);
  const stampHoldMs = ctrl.skipped
    ? 140
    : judgement.tierClass === 'all-perfect'
      ? timing.allPerfectHoldMs
      : timing.stampHoldMs;

  onFxFrame({ liveMix, landOnBar: true, judgement, finalTier, stampHoldMs });
  if (finalTier >= 4 && !ctrl.skipped) {
    syncStageBackdropMode(root, 'overkill');
    triggerOverkillCelebration(root, speed);
  }
  await ctrl.wait(stampHoldMs);
}
