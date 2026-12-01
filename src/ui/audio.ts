/**
 * Web Audio API 轻量合成音效（零外部音频依赖，支持静音开关与演奏跳字升调）
 */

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

class SoundEngine {
  private ctx: AudioContext | null = null;
  muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(freq: number, duration: number, type: OscillatorType, gainPeak: number, delay = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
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
}

export const sound = new SoundEngine();
