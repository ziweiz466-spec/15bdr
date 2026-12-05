/**
 * 数字滚动补间与目标进度条（白条预增 + 渐进填充）控制器
 */
import type { BattleState } from '../game/battle-types';
import { getMemberCurrentScore } from '../game/scoring';
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import { calcSlotTickIntervalMs } from './live-presets';
import { formatCompactNumber, formatMultiplier } from './num-format';

export interface TweenTargets {
  totalScore: number;
  targetScore: number;
  baseVal: number;
  combinedMult: number;
  turnPreview: number;
  fillPct: number;
  previewPct: number;
  memberScores: Map<string, number>;
  memberDurationMs?: number;
  suppressTicks?: boolean;
  instantBoard?: boolean;
}

export function getFxDuration(speed: SpeedMode, baseMs: number): number {
  if (speed >= 5) return Math.max(40, Math.round(baseMs * 0.25));
  if (speed === 2) return Math.round(baseMs * 0.85);
  return Math.round(baseMs * 1.6);
}

export function extractMemberScoreMap(state: BattleState): Map<string, number> {
  const map = new Map<string, number>();
  for (const m of state.members) map.set(m.defId, getMemberCurrentScore(m));
  return map;
}

export class NumberTweenController {
  private readonly displayedNums = new Map<string, number>();
  private readonly activeTweens = new Map<string, number>();
  private displayedFillPct = 0;
  private displayedPreviewPct = 0;

  reset(): void {
    for (const raf of this.activeTweens.values()) window.cancelAnimationFrame(raf);
    this.activeTweens.clear();
    this.displayedNums.clear();
    this.displayedFillPct = 0;
    this.displayedPreviewPct = 0;
  }

  apply(root: HTMLElement, targets: TweenTargets, speed: SpeedMode): void {
    const fillEl = root.querySelector<HTMLElement>('.zzz-bar-fill');
    const prevEl = root.querySelector<HTMLElement>('.zzz-bar-preview');
    if (fillEl && prevEl && (this.displayedFillPct !== targets.fillPct || this.displayedPreviewPct !== targets.previewPct)) {
      fillEl.style.transition = 'none';
      prevEl.style.transition = 'none';
      fillEl.style.width = `${this.displayedFillPct}%`;
      prevEl.style.width = `${this.displayedPreviewPct}%`;
      void fillEl.offsetWidth;
      fillEl.style.transition = '';
      prevEl.style.transition = '';
      fillEl.style.width = `${targets.fillPct}%`;
      prevEl.style.width = `${targets.previewPct}%`;
      this.displayedFillPct = targets.fillPct;
      this.displayedPreviewPct = targets.previewPct;
    }

    const dur = targets.instantBoard ? 0 : getFxDuration(speed, 360);
    const memberDur = targets.memberDurationMs ?? getFxDuration(speed, 320);
    const allowTicks = speed < 5 && !targets.suppressTicks && !targets.instantBoard;
    const prevPts = this.displayedNums.get('pts');
    if (allowTicks && prevPts !== undefined && Math.abs(prevPts - targets.totalScore) >= 0.5) {
      sound.setSlotFocus('pts', dur + 180);
      sound.duckBgm(0.3, Math.max(160, dur), 280);
    }
    this.tweenEl(root.querySelector<HTMLElement>('[data-num-key="pts"]'), 'pts', targets.totalScore, dur, (v) => `${formatCompactNumber(v)} / ${formatCompactNumber(targets.targetScore)}`, false, allowTicks);
    this.tweenEl(root.querySelector<HTMLElement>('[data-num-key="base"]'), 'base', targets.baseVal, dur, formatCompactNumber, false, allowTicks);
    this.tweenEl(root.querySelector<HTMLElement>('[data-num-key="mult"]'), 'mult', targets.combinedMult, dur, formatMultiplier, true, false);
    this.tweenEl(root.querySelector<HTMLElement>('[data-num-key="total"]'), 'total', targets.turnPreview, dur, formatCompactNumber, false, allowTicks);

    for (const [defId, val] of targets.memberScores) {
      const el = root.querySelector<HTMLElement>(`[data-member-score="${CSS.escape(defId)}"]`);
      this.tweenEl(el, `member:${defId}`, val, memberDur, formatCompactNumber, false, false);
    }
  }

  private tweenEl(
    el: HTMLElement | null,
    key: string,
    nextVal: number,
    durationMs: number,
    formatter: (v: number) => string,
    isFloat = false,
    playTicks = false,
  ): void {
    if (!el) return;
    const prev = this.displayedNums.get(key);
    this.displayedNums.set(key, nextVal);
    if (durationMs <= 0 || prev === undefined || Math.abs(prev - nextVal) < (isFloat ? 0.005 : 0.5)) {
      const oldRaf = this.activeTweens.get(key);
      if (oldRaf !== undefined) {
        window.cancelAnimationFrame(oldRaf);
        this.activeTweens.delete(key);
      }
      el.textContent = formatter(nextVal);
      return;
    }

    const oldRaf = this.activeTweens.get(key);
    if (oldRaf !== undefined) window.cancelAnimationFrame(oldRaf);

    el.classList.remove('is-num-up', 'is-num-down', 'is-rolling', 'is-roll-land');
    void el.offsetWidth;
    el.classList.add(nextVal >= prev ? 'is-num-up' : 'is-num-down', 'is-rolling');

    const start = performance.now();
    let lastTickAt = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / Math.max(16, durationMs));
      const eased = 1 - (1 - t) ** 3;
      const cur = prev + (nextVal - prev) * eased;
      el.textContent = formatter(isFloat ? cur : Math.round(cur));
      if (playTicks && t < 0.94 && now - lastTickAt >= calcSlotTickIntervalMs(t)) {
        lastTickAt = now;
        sound.playSlotRollTick(t, key);
      }
      if (t < 1) this.activeTweens.set(key, window.requestAnimationFrame(tick));
      else {
        el.textContent = formatter(nextVal);
        el.classList.remove('is-rolling');
        el.classList.add('is-roll-land');
        if (playTicks) sound.playSlotRollLand(key === 'pts' || key === 'total', key);
        this.activeTweens.delete(key);
      }
    };
    this.activeTweens.set(key, window.requestAnimationFrame(tick));
  }
}
