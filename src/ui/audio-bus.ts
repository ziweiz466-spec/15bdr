/**
 * 共享 WebAudio Master 压限与侧链退让总线（P2-5b Live 视听 2.2）
 * 拓扑：
 *   BGM → bgmDuckGain(侧链退让) → bgmLevelGain(35%↔100%) ┐
 *                                                        ├→ masterSum → Master Limiter → masterOut → destination
 *   SFX → sfxBus ────────────────────────────────────────┘
 */
import { AMBIENT_BACKING_GAIN, SIDECHAIN_DUCK_AMOUNT } from './live-presets';
import { loadUserPrefs, saveUserPrefs } from './user-prefs';

export interface MasterBusDiagnostics {
  hasMasterBus: boolean;
  hasLimiter: boolean;
  bgmLevel: number;
  lastDuckGain: number;
}

class MasterAudioBus {
  private ctx: AudioContext | null = null;
  private bgmDuckGain: GainNode | null = null;
  private bgmLevelGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private masterSum: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterOut: GainNode | null = null;
  private unlockBound = false;

  private _muted = loadUserPrefs().muted;
  private currentBgmLevel = AMBIENT_BACKING_GAIN;
  private lastDuckGain = 1.0;
  private readonly muteListeners = new Set<(muted: boolean) => void>();

  get muted(): boolean {
    return this._muted;
  }

  set muted(val: boolean) {
    this._muted = val;
    saveUserPrefs({ muted: val });
    if (this.masterOut && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterOut.gain.cancelScheduledValues(now);
      this.masterOut.gain.setTargetAtTime(val ? 0.0001 : 0.92, now, 0.015);
    }
    for (const fn of this.muteListeners) fn(val);
  }

  onMuteChange(fn: (muted: boolean) => void): () => void {
    this.muteListeners.add(fn);
    return () => this.muteListeners.delete(fn);
  }

  ensureContext(): AudioContext | null {
    if (this._muted || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.buildGraph(this.ctx);
      this.bindAutoUnlock();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  getBgmInput(): GainNode | null {
    return this.ensureContext() ? this.bgmDuckGain : null;
  }

  getSfxInput(): GainNode | null {
    return this.ensureContext() ? this.sfxBus : null;
  }

  setBgmLevel(level: number, fadeMs = 180): void {
    const clamped = Math.max(0.0001, Math.min(1.0, level));
    this.currentBgmLevel = clamped;
    const ctx = this.ctx;
    if (!ctx || !this.bgmLevelGain) return;
    const now = ctx.currentTime;
    const g = this.bgmLevelGain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(Math.max(0.0001, g.value), now);
    if (fadeMs <= 8) g.setValueAtTime(clamped, now);
    else g.linearRampToValueAtTime(clamped, now + fadeMs / 1000);
  }

  /** 对 BGM 总线施加瞬时侧链退让（默认压低 30% → 0.70），再平滑回弹至 1.0 */
  duckBgm(amount = SIDECHAIN_DUCK_AMOUNT, holdMs = 140, releaseMs = 260): void {
    const target = Math.max(0.25, Math.min(1.0, 1 - amount));
    this.lastDuckGain = target;
    const ctx = this.ctx;
    if (!ctx || !this.bgmDuckGain || this._muted) return;
    const now = ctx.currentTime;
    const attackSec = 0.014;
    const holdSec = Math.max(0.03, holdMs / 1000);
    const releaseSec = Math.max(0.08, releaseMs / 1000);
    const g = this.bgmDuckGain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(Math.max(0.0001, g.value), now);
    g.linearRampToValueAtTime(target, now + attackSec);
    g.setValueAtTime(target, now + attackSec + holdSec);
    g.linearRampToValueAtTime(1.0, now + attackSec + holdSec + releaseSec);
  }

  getDiagnostics(): MasterBusDiagnostics {
    return {
      hasMasterBus: Boolean(this.masterSum && this.bgmDuckGain && this.sfxBus),
      hasLimiter: Boolean(this.limiter),
      bgmLevel: this.currentBgmLevel,
      lastDuckGain: this.lastDuckGain,
    };
  }

  resetForTest(): void {
    this.ctx = null;
    this.bgmDuckGain = null;
    this.bgmLevelGain = null;
    this.sfxBus = null;
    this.masterSum = null;
    this.limiter = null;
    this.masterOut = null;
    this.currentBgmLevel = AMBIENT_BACKING_GAIN;
    this.lastDuckGain = 1.0;
  }

  private bindAutoUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    this.unlockBound = true;
    const unlock = () => {
      if (this.ctx && this.ctx.state === 'suspended' && !this._muted) {
        void this.ctx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  private buildGraph(ctx: AudioContext): void {
    const bgmDuck = ctx.createGain();
    const bgmLevel = ctx.createGain();
    const sfx = ctx.createGain();
    const sum = ctx.createGain();
    const out = ctx.createGain();

    bgmDuck.gain.setValueAtTime(1.0, ctx.currentTime);
    bgmLevel.gain.setValueAtTime(this.currentBgmLevel, ctx.currentTime);
    sfx.gain.setValueAtTime(1.0, ctx.currentTime);
    sum.gain.setValueAtTime(1.0, ctx.currentTime);
    out.gain.setValueAtTime(this._muted ? 0.0001 : 0.92, ctx.currentTime);

    bgmDuck.connect(bgmLevel);
    bgmLevel.connect(sum);
    sfx.connect(sum);

    if (typeof ctx.createDynamicsCompressor === 'function') {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-10, ctx.currentTime);
      comp.knee.setValueAtTime(8, ctx.currentTime);
      comp.ratio.setValueAtTime(10, ctx.currentTime);
      comp.attack.setValueAtTime(0.004, ctx.currentTime);
      comp.release.setValueAtTime(0.14, ctx.currentTime);
      sum.connect(comp);
      comp.connect(out);
      this.limiter = comp;
    } else {
      sum.connect(out);
      this.limiter = null;
    }

    out.connect(ctx.destination);
    this.bgmDuckGain = bgmDuck;
    this.bgmLevelGain = bgmLevel;
    this.sfxBus = sfx;
    this.masterSum = sum;
    this.masterOut = out;
  }
}

export const masterAudioBus = new MasterAudioBus();
