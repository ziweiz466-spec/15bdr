/**
 * P2-5c LIVE 演出快进控制器与终局结算段落（从 perform-runner.ts 拆分）
 */
import { RELIC_BY_ID } from '../content/catalog';
import type { BattleState, CardInstance, PerformResult, ScoreStep } from '../game/battle-types';
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import { liveSynth } from './live-audio';
import { evaluateLiveJudgement, type LiveJudgement, type LiveMixSnapshot } from './live-rhythm';
import { formatCompactNumber, formatMultiplier } from './num-format';
import type { NumberTweenController } from './number-tween';
import { updateScoreBoardInPlace } from './perform-dom';
import {
  spawnFinalSurgeBeam,
  spawnImpactSparks,
  syncStageBackdropMode,
  triggerOverkillCelebration,
} from './perform-juice-fx';
import {
  openBackstageSpotlight,
  openRelicSpotlight,
  resolveBackstageExitMode,
  type SpotlightExitMode,
  type SpotlightHandle,
} from './perform-spotlight-fx';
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

/** 阶段 3 后台牌 / 遗物中心舞台聚光特写复用与退场分流器 */
export class SpotlightStepTracker {
  private active: {
    sourceKey: string;
    handle: SpotlightHandle;
    exitMode?: SpotlightExitMode;
    backstageUid?: string;
  } | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly preState: BattleState,
    private readonly backstageByUid: ReadonlyMap<string, CardInstance>,
    private readonly remainingBackstageUids: ReadonlySet<string>,
    private readonly ejectedBackstageUids: Set<string>,
    private readonly speed: SpeedMode,
    private readonly isSkipped: () => boolean,
  ) {}

  get currentHandle(): SpotlightHandle | null {
    return this.active?.handle ?? null;
  }

  getSourceKey(step: ScoreStep | undefined): string {
    if (!step) return '';
    if (RELIC_BY_ID.has(step.sourceId)) return `relic:${step.sourceId}`;
    if (step.block === 'backstage' && this.backstageByUid.has(step.sourceId)) return `bs:${step.sourceId}`;
    return '';
  }

  async ensureForStep(step: ScoreStep, accelFactor: number): Promise<SpotlightHandle | null> {
    const key = this.getSourceKey(step);
    if (this.active && this.active.sourceKey !== key) await this.dismiss();
    if (!key) return null;
    if (this.active) return this.active.handle;

    const relicDef = RELIC_BY_ID.get(step.sourceId);
    if (relicDef) {
      const handle = await openRelicSpotlight(this.root, relicDef, {
        speed: this.speed, accelFactor, isSkipped: this.isSkipped,
      });
      this.active = { sourceKey: key, handle };
      return handle;
    }
    const bsCard = this.backstageByUid.get(step.sourceId);
    if (!bsCard) return null;
    const handle = await openBackstageSpotlight(this.root, bsCard, {
      battleState: this.preState, speed: this.speed, accelFactor, isSkipped: this.isSkipped,
    });
    const exitMode: SpotlightExitMode =
      bsCard.color === 'purple' && !this.remainingBackstageUids.has(bsCard.uid)
        ? 'destroy'
        : resolveBackstageExitMode(bsCard);
    this.active = { sourceKey: key, handle, exitMode, backstageUid: bsCard.uid };
    return handle;
  }

  async dismissIfDifferentNext(nextStep: ScoreStep | undefined): Promise<void> {
    if (this.active && this.getSourceKey(nextStep) !== this.active.sourceKey) {
      await this.dismiss();
    }
  }

  async dismiss(): Promise<void> {
    if (!this.active) return;
    const cur = this.active;
    this.active = null;
    if (cur.backstageUid && cur.exitMode && cur.exitMode !== 'return_slot') {
      this.ejectedBackstageUids.add(cur.backstageUid);
    }
    await cur.handle.dismiss(cur.exitMode);
  }
}

/** 阶段 4：蓝×红合算碰撞爆发 + 光柱轰击进度条 + 单焦点 PTS 动态 500–900ms 减速长滚 + 判定印章定格 */
export async function runPerformFinalePhase(opts: {
  root: HTMLElement;
  preState: BattleState;
  result: PerformResult;
  speed: SpeedMode;
  timing: PerformTimingConfig;
  isSlowStartLocked: boolean;
  totalBaseFinal: number;
  liveMix: LiveMixSnapshot;
  tweens: NumberTweenController;
  ctrl: LivePlaybackController;
  onFxFrame: (frame: PerformFrame) => void;
}): Promise<void> {
  const { root, preState, result, speed, timing, isSlowStartLocked, totalBaseFinal, liveMix, tweens, ctrl, onFxFrame } = opts;
  const judgement = evaluateLiveJudgement(result.turnScore, preState.targetScore, result.victory);
  const breaksTarget = result.victory || result.newTotalScore >= preState.targetScore;
  const finalTier = calcFinalSurgeTier(judgement.tierClass, breaksTarget);
  const finalBaseMult = isSlowStartLocked ? 1 : result.teamBaseMult;
  const finalIndepMult = isSlowStartLocked ? 1 : result.teamIndepMultProduct;
  const finalCombined = finalBaseMult * finalIndepMult;
  const totalStep: ScoreStep = {
    block: 'total',
    sourceId: 'total',
    sourceName: '总分区',
    note: `${formatCompactNumber(totalBaseFinal)} × ${formatMultiplier(finalCombined)} = ${formatCompactNumber(result.turnScore)}`,
  };

  // 4A. 阶段 3 末蓝×红双盒碰撞合算：炸出酸橙黄巨型回合总分印章 + 分幕合算碰撞和弦
  tweens.syncDisplayedValue(root.querySelector<HTMLElement>('[data-num-key="base"]'), 'base', totalBaseFinal, formatCompactNumber);
  tweens.syncDisplayedValue(root.querySelector<HTMLElement>('[data-num-key="mult"]'), 'mult', finalCombined, formatMultiplier);
  tweens.syncDisplayedValue(root.querySelector<HTMLElement>('[data-num-key="total"]'), 'total', result.turnScore, formatCompactNumber);
  updateScoreBoardInPlace(root, {
    step: totalStep,
    baseVal: totalBaseFinal,
    baseMult: finalBaseMult,
    indepMult: finalIndepMult,
    turnScore: result.turnScore,
    targetScore: preState.targetScore,
    previewTotalScore: result.newTotalScore,
    boardHeat: finalTier,
    barNeonPulse: finalTier >= 3,
    isColliding: true,
    isTotalSurge: false,
    isSlowStartLocked,
    showSkipHint: speed < 5,
    syncBaseText: true,
    syncMultText: true,
    syncTotalText: true,
  });
  if (!ctrl.skipped) {
    liveSynth.playCollideChord(finalTier);
    const boardEl = root.querySelector<HTMLElement>('.formula-hanging');
    if (boardEl && speed < 5) {
      const r = boardEl.getBoundingClientRect();
      const cx = r.left + r.width * 0.5;
      const cy = r.top + r.height * 0.5;
      spawnImpactSparks(cx, cy, '#d9f926', finalTier >= 3 ? 10 : 6, finalTier >= 3 ? 68 : 48);
      spawnImpactSparks(cx - 12, cy, '#1890ff', 4, 40);
      spawnImpactSparks(cx + 12, cy, '#ff335c', 4, 40);
    }
    await ctrl.wait(timing.collideMs);
  }

  // 4B. 酸橙黄总分印章化作巨型光柱轰击进度条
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
    isColliding: false,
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
