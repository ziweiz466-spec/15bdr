/**
 * Web Audio API 轻量合成音效（P2-5b Live 视听 2.2）
 * 挂载共享 Master 压限总线，支持单焦点老虎机滚字脆响（15ms 机械拨轮 + 落定“叮”）与 Sub-bass 拳击低音。
 */
import { masterAudioBus } from './audio-bus';
import { calcSlotTickFreqHz, SIDECHAIN_DUCK_AMOUNT } from './live-presets';

export type SfxKind =
  | 'hover'
  | 'select'
  | 'play_red'
  | 'play_blue'
  | 'play_yellow'
  | 'swap'
  | 'backstage_evict'
  | 'invalid'
  | 'victory'
  | 'defeat';

export type SubBassIntensity = 'light' | 'medium' | 'heavy';

export interface AudioBusDiagnostics {
  hasMasterBus: boolean;
  hasLimiter: boolean;
  bgmLevel: number;
  lastDuckGain: number;
  activeSlotFocus: string | null;
}

class SoundEngine {
  private activeSlotFocus: string | null = null;
  private activeSlotFocusUntil = 0;
  private lastSlotTickAt = 0;

  get muted(): boolean {
    return masterAudioBus.muted;
  }

  set muted(val: boolean) {
    masterAudioBus.muted = val;
  }

  onMuteChange(fn: (muted: boolean) => void): () => void {
    return masterAudioBus.onMuteChange(fn);
  }

  getContext(): AudioContext | null {
    return masterAudioBus.ensureContext();
  }

  getBgmInput(): GainNode | null {
    return masterAudioBus.getBgmInput();
  }

  getSfxInput(): GainNode | null {
    return masterAudioBus.getSfxInput();
  }

  setBgmLevel(level: number, fadeMs = 180): void {
    masterAudioBus.setBgmLevel(level, fadeMs);
  }

  duckBgm(amount = SIDECHAIN_DUCK_AMOUNT, holdMs = 140, releaseMs = 260): void {
    masterAudioBus.duckBgm(amount, holdMs, releaseMs);
  }

  getBusDiagnostics(): AudioBusDiagnostics {
    return {
      ...masterAudioBus.getDiagnostics(),
      activeSlotFocus: this.activeSlotFocus,
    };
  }

  resetForTest(): void {
    masterAudioBus.resetForTest();
    this.activeSlotFocus = null;
    this.activeSlotFocusUntil = 0;
    this.lastSlotTickAt = 0;
  }

  private tone(freq: number, duration: number, type: OscillatorType, gainPeak: number, delay = 0): void {
    const ctx = masterAudioBus.ensureContext();
    const dest = masterAudioBus.getSfxInput() ?? ctx?.destination;
    if (!ctx || !dest) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainPeak), now + Math.min(0.012, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  play(kind: SfxKind): void {
    switch (kind) {
      case 'hover':
        this.tone(540, 0.04, 'sine', 0.025);
        break;
      case 'select':
        this.tone(440, 0.07, 'triangle', 0.05);
        break;
      case 'play_red':
        this.tone(330, 0.11, 'triangle', 0.09);
        this.tone(495, 0.12, 'sine', 0.06, 0.03);
        break;
      case 'play_blue':
        this.tone(523.25, 0.09, 'sine', 0.07);
        this.tone(659.25, 0.13, 'triangle', 0.06, 0.035);
        break;
      case 'play_yellow':
        this.tone(587.33, 0.1, 'triangle', 0.08);
        this.tone(880, 0.16, 'sine', 0.07, 0.04);
        break;
      case 'swap':
        this.tone(392, 0.06, 'sine', 0.05);
        this.tone(523.25, 0.07, 'sine', 0.05, 0.03);
        break;
      case 'backstage_evict':
        this.tone(240, 0.12, 'sawtooth', 0.04);
        this.tone(180, 0.14, 'triangle', 0.05, 0.04);
        break;
      case 'invalid':
        this.tone(160, 0.12, 'sawtooth', 0.05);
        this.tone(130, 0.14, 'sawtooth', 0.04, 0.05);
        break;
      case 'victory':
        this.tone(523.25, 0.14, 'triangle', 0.09, 0);
        this.tone(659.25, 0.14, 'triangle', 0.09, 0.09);
        this.tone(783.99, 0.16, 'triangle', 0.1, 0.18);
        this.tone(1046.5, 0.34, 'sine', 0.11, 0.27);
        break;
      case 'defeat':
        this.tone(311.13, 0.18, 'sawtooth', 0.05, 0);
        this.tone(277.18, 0.18, 'sawtooth', 0.05, 0.16);
        this.tone(233.08, 0.35, 'triangle', 0.06, 0.32);
        break;
    }
  }

  /** 小丑牌式演奏跳字：随步数升调的清脆音阶 */
  playPerformStep(stepIndex: number, isMult: boolean, isTotal: boolean): void {
    if (isTotal) {
      this.tone(659.25, 0.16, 'triangle', 0.09, 0);
      this.tone(987.77, 0.28, 'sine', 0.1, 0.06);
      return;
    }
    const scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];
    const base = scale[Math.min(scale.length - 1, stepIndex)] ?? 880;
    const freq = isMult ? base * 1.25 : base;
    this.tone(freq, isMult ? 0.16 : 0.1, isMult ? 'triangle' : 'sine', isMult ? 0.085 : 0.065);
  }

  setSlotFocus(focusId: string, ttlMs = 1100): void {
    this.activeSlotFocus = focusId;
    this.activeSlotFocusUntil = Date.now() + ttlMs;
  }

  clearSlotFocus(focusId?: string): void {
    if (!focusId || this.activeSlotFocus === focusId) {
      this.activeSlotFocus = null;
      this.activeSlotFocusUntil = 0;
    }
  }

  /** 单焦点老虎机滚字脆响（15ms 机械拨轮 + 爬升五声音阶） */
  playSlotRollTick(progress: number, focusId = 'default'): boolean {
    const nowMs = Date.now();
    if (this.activeSlotFocus && this.activeSlotFocus !== focusId && nowMs < this.activeSlotFocusUntil) {
      return false;
    }
    if (nowMs - this.lastSlotTickAt < 28) return false;
    this.activeSlotFocus = focusId;
    this.activeSlotFocusUntil = nowMs + 220;
    this.lastSlotTickAt = nowMs;

    const ctx = masterAudioBus.ensureContext();
    const dest = masterAudioBus.getSfxInput() ?? ctx?.destination;
    if (!ctx || !dest) return true;

    const now = ctx.currentTime;
    const freq = calcSlotTickFreqHz(progress);
    const dur = 0.015; // 15ms 机械拨轮脆响
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 1.35, now);
    osc.frequency.exponentialRampToValueAtTime(freq, now + dur);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    if (typeof ctx.createBiquadFilter === 'function') {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(420, now);
      osc.connect(hp);
      hp.connect(gain);
    } else {
      osc.connect(gain);
    }
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + dur + 0.008);
    return true;
  }

  /** 老虎机滚字落定“叮”清脆铃音（释放焦点锁） */
  playSlotRollLand(isHeavy = false, focusId?: string): void {
    if (focusId && this.activeSlotFocus && this.activeSlotFocus !== focusId && Date.now() < this.activeSlotFocusUntil) {
      return;
    }
    this.clearSlotFocus(focusId);
    const root = isHeavy ? 1174.66 : 1046.5;
    this.tone(root, isHeavy ? 0.22 : 0.14, 'sine', isHeavy ? 0.085 : 0.06, 0);
    this.tone(root * 1.5, isHeavy ? 0.26 : 0.16, 'triangle', isHeavy ? 0.055 : 0.04, 0.012);
    if (isHeavy) this.tone(root * 2, 0.28, 'sine', 0.035, 0.025);
  }

  /** Sub-bass 拳击低音重击 + 瞬时 30% 侧链退让 */
  playSubBassHit(intensity: SubBassIntensity = 'medium', duckHoldMs = 150): void {
    masterAudioBus.duckBgm(SIDECHAIN_DUCK_AMOUNT, duckHoldMs, intensity === 'heavy' ? 320 : 220);
    const ctx = masterAudioBus.ensureContext();
    const dest = masterAudioBus.getSfxInput() ?? ctx?.destination;
    if (!ctx || !dest) return;

    const now = ctx.currentTime;
    const dur = intensity === 'heavy' ? 0.26 : intensity === 'medium' ? 0.2 : 0.14;
    const peak = intensity === 'heavy' ? 0.24 : intensity === 'medium' ? 0.18 : 0.13;
    const sub = ctx.createOscillator();
    const gain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(intensity === 'heavy' ? 108 : 92, now);
    sub.frequency.exponentialRampToValueAtTime(intensity === 'heavy' ? 34 : 40, now + dur * 0.72);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    sub.connect(gain);
    gain.connect(dest);
    sub.start(now);
    sub.stop(now + dur + 0.02);
    this.tone(intensity === 'heavy' ? 185 : 160, 0.045, 'triangle', peak * 0.35, 0);
  }

  /** 进度条白条冲刺与总分落地冲击音（带 Sub-bass 重击 + 侧链退让） */
  playScoreSurge(isLanding = false): void {
    if (isLanding) {
      this.playSubBassHit('heavy', 220);
      this.tone(587.33, 0.16, 'triangle', 0.08, 0.02);
      this.tone(1174.66, 0.26, 'sine', 0.09, 0.06);
      return;
    }
    masterAudioBus.duckBgm(SIDECHAIN_DUCK_AMOUNT, 180, 260);
    this.tone(330, 0.1, 'sine', 0.06, 0);
    this.tone(495, 0.14, 'triangle', 0.065, 0.04);
  }

  playBackstageMove(isEnter: boolean): void {
    if (isEnter) {
      this.tone(420, 0.055, 'triangle', 0.06, 0);
      this.tone(640, 0.075, 'sine', 0.055, 0.035);
    } else {
      this.tone(620, 0.055, 'triangle', 0.055, 0);
      this.tone(360, 0.085, 'sine', 0.055, 0.035);
    }
  }

  playCoinPop(index: number, total: number, isMult: boolean, delaySec = 0): void {
    const ratio = total <= 1 ? 0.5 : index / (total - 1);
    const base = isMult ? 520 : 420;
    const freq = base + ratio * (isMult ? 620 : 540);
    this.tone(freq, 0.055, isMult ? 'triangle' : 'sine', isMult ? 0.045 : 0.04, delaySec);
  }
}

export const sound = new SoundEngine();
