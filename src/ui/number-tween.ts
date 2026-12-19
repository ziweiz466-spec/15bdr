/**
 * 数字滚动补间与目标进度条（白条预增 + 渐进填充）控制器
 * P2-5c 升级：新增 Promise 化单焦点老虎机滚字（rollFocus）与快进瞬落（flushAll）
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

export interface SlotRollOptions {
  key: string;
  focusId: string;
  from: number;
  to: number;
  durationMs: number;
  formatter: (v: number) => string;
  isFloat?: boolean;
  playTicks?: boolean;
  isHeavy?: boolean;
  easePower?: number;
  duckBgm?: boolean;
  isSkipped?: () => boolean;
}

interface ActiveSlotTask {
  raf: number;
  finish: () => void;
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
  private readonly activeSlotTasks = new Map<string, ActiveSlotTask>();
  private displayedFillPct = 0;
  private displayedPreviewPct = 0;

  reset(): void {
    this.flushAll(true);
    this.displayedNums.clear();
    this.displayedFillPct = 0;
    this.displayedPreviewPct = 0;
  }

  /** 快进或切状态时立即将所有活跃老虎机补间落定并 resolve */
  flushAll(silent = false): void {
    for (const raf of this.activeTweens.values()) window.cancelAnimationFrame(raf);
    this.activeTweens.clear();
    const tasks = [...this.activeSlotTasks.values()];
    this.activeSlotTasks.clear();
    for (const task of tasks) {
      window.cancelAnimationFrame(task.raf);
      if (!silent) task.finish();
    }
  }

  /** 静默同步缓存值与显示文本（不触发补间、不抢焦点） */
  syncDisplayedValue(el: HTMLElement | null, key: string, val: number, formatter?: (v: number) => string): void {
    this.displayedNums.set(key, val);
    const oldRaf = this.activeTweens.get(key);
    if (oldRaf !== undefined) {
      window.cancelAnimationFrame(oldRaf);
      this.activeTweens.delete(key);
    }
    if (el && formatter) {
      el.classList.remove('is-rolling');
      el.textContent = formatter(val);
    }
  }

  /** 同步进度条缓存百分比（供 LIVE 原地推进后交接给操作态） */
  syncBarPercentages(fillPct: number, previewPct: number): void {
    this.displayedFillPct = fillPct;
    this.displayedPreviewPct = previewPct;
  }

  /**
   * P2-5c 单焦点老虎机滚动（await 落定后再放行下一步）：
   * - 同一时间仅允许 1 个焦点滚字发声（配合 sound.setSlotFocus）
   * - 支持先快后慢衰减曲线与 35→120ms 机械拨轮脆响 + 落定“叮”
   * - 支持快进（isSkipped / flushAll）瞬落并 resolve
   */
  rollFocus(el: HTMLElement | null, opts: SlotRollOptions): Promise<void> {
    const prevTask = this.activeSlotTasks.get(opts.key);
    if (prevTask) {
      window.cancelAnimationFrame(prevTask.raf);
      this.activeSlotTasks.delete(opts.key);
      prevTask.finish();
    }
    const oldRaf = this.activeTweens.get(opts.key);
    if (oldRaf !== undefined) {
      window.cancelAnimationFrame(oldRaf);
      this.activeTweens.delete(opts.key);
    }

    const from = opts.from;
    const to = opts.to;
    this.displayedNums.set(opts.key, to);

    const delta = Math.abs(to - from);
    const threshold = opts.isFloat ? 0.005 : 0.5;
    if (!el || opts.durationMs <= 16 || delta < threshold || opts.isSkipped?.()) {
      if (el) {
        el.classList.remove('is-rolling');
        el.textContent = opts.formatter(to);
      }
      return Promise.resolve();
    }

    const playTicks = Boolean(opts.playTicks);
    if (playTicks) {
      sound.setSlotFocus(opts.focusId, opts.durationMs + 220);
      if (opts.duckBgm) {
        sound.duckBgm(0.3, Math.max(160, opts.durationMs), 280);
      }
    }

    el.classList.remove('is-num-up', 'is-num-down', 'is-rolling', 'is-roll-land');
    void el.offsetWidth;
    el.classList.add(to >= from ? 'is-num-up' : 'is-num-down', 'is-rolling');

    const power = opts.easePower ?? 3.2;
    const start = performance.now();
    let lastTickAt = 0;

    return new Promise<void>((resolve) => {
      let settled = false;
      const finish = (withLandSound: boolean) => {
        if (settled) return;
        settled = true;
        this.activeSlotTasks.delete(opts.key);
        el.textContent = opts.formatter(to);
        el.classList.remove('is-rolling');
        el.classList.add('is-roll-land');
        if (playTicks && withLandSound) {
          sound.playSlotRollLand(Boolean(opts.isHeavy), opts.focusId);
        } else if (playTicks) {
          sound.clearSlotFocus(opts.focusId);
        }
        resolve();
      };

      const tick = (now: number) => {
        if (settled) return;
        if (opts.isSkipped?.()) {
          finish(false);
          return;
        }
        const t = Math.min(1, (now - start) / Math.max(16, opts.durationMs));
        const eased = 1 - (1 - t) ** power;
        const cur = from + (to - from) * eased;
        el.textContent = opts.formatter(opts.isFloat ? cur : Math.round(cur));

        if (playTicks && t < 0.94 && now - lastTickAt >= calcSlotTickIntervalMs(t)) {
          lastTickAt = now;
          sound.playSlotRollTick(t, opts.focusId);
        }

        if (t < 1) {
          const raf = window.requestAnimationFrame(tick);
          this.activeSlotTasks.set(opts.key, { raf, finish: () => finish(false) });
        } else {
          finish(true);
        }
      };

      const raf = window.requestAnimationFrame(tick);
      this.activeSlotTasks.set(opts.key, { raf, finish: () => finish(false) });
    });
  }

  /** 操作阶段及战后切回合的常规数字与进度条更新 */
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

    const dur = targets.instantBoard ? 0 : getFxDuration(speed, 260);
    const memberDur = targets.memberDurationMs ?? getFxDuration(speed, 240);
    this.tweenEl(root.querySelector<HTMLElement>('[data-num-key="pts"]'), 'pts', targets.totalScore, dur, formatCompactNumber, false);
    const targetEl = root.querySelector<HTMLElement>('[data-num-key="target"]');
    if (targetEl) targetEl.textContent = formatCompactNumber(targets.targetScore);
    this.tweenEl(root.querySelector<HTMLElement>('[data-num-key="base"]'), 'base', targets.baseVal, dur, formatCompactNumber, false);
    this.tweenEl(root.querySelector<HTMLElement>('[data-num-key="mult"]'), 'mult', targets.combinedMult, dur, formatMultiplier, true);
    this.tweenEl(root.querySelector<HTMLElement>('[data-num-key="total"]'), 'total', targets.turnPreview, dur, formatCompactNumber, false);

    for (const [defId, val] of targets.memberScores) {
      const el = root.querySelector<HTMLElement>(`[data-member-score="${CSS.escape(defId)}"]`);
      this.tweenEl(el, `member:${defId}`, val, memberDur, formatCompactNumber, false);
    }
  }

  private tweenEl(
    el: HTMLElement | null,
    key: string,
    nextVal: number,
    durationMs: number,
    formatter: (v: number) => string,
    isFloat = false,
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
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / Math.max(16, durationMs));
      const eased = 1 - (1 - t) ** 3;
      const cur = prev + (nextVal - prev) * eased;
      el.textContent = formatter(isFloat ? cur : Math.round(cur));
      if (t < 1) this.activeTweens.set(key, window.requestAnimationFrame(tick));
      else {
        el.textContent = formatter(nextVal);
        el.classList.remove('is-rolling');
        el.classList.add('is-roll-land');
        this.activeTweens.delete(key);
      }
    };
    this.activeTweens.set(key, window.requestAnimationFrame(tick));
  }
}
