/**
 * P2-3c 6 轨同步乐器叠轨合奏引擎 + 打牌音游音效 + 判定词终结和弦
 * 纯 Web Audio API 实时合成（零外部音频资产，共享 sound 的 AudioContext 与静音状态）
 */
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import type { CardHitCue, InstrumentTrackId, IntensityTier, JudgementRank } from './live-rhythm';

// 4 小节日摇和弦进行：Dm -> Bb -> C -> Am
const BASS_ROOTS = [73.42, 58.27, 65.41, 55.0] as const;
const GUITAR_POWER: readonly (readonly [number, number])[] = [
  [146.83, 220.0],
  [116.54, 174.61],
  [130.81, 196.0],
  [110.0, 164.81],
];
const SYNTH_CHORDS: readonly (readonly [number, number, number])[] = [
  [293.66, 349.23, 440.0],
  [233.08, 293.66, 349.23],
  [261.63, 329.63, 392.0],
  [220.0, 261.63, 329.63],
];
const VOCAL_LINE = [
  [440.0, 392.0, 349.23, 392.0, 440.0, 523.25, 440.0, 349.23],
  [349.23, 392.0, 440.0, 392.0, 349.23, 293.66, 349.23, 440.0],
  [523.25, 440.0, 392.0, 440.0, 523.25, 587.33, 523.25, 392.0],
  [440.0, 523.25, 587.33, 523.25, 440.0, 392.0, 349.23, 440.0],
] as const;
const LEAD_RIFF = [587.33, 698.46, 783.99, 880.0, 1046.5, 880.0, 783.99, 698.46] as const;

class LiveBandSynth {
  private noiseBuf: AudioBuffer | null = null;
  private timerId: number | null = null;
  private stepIdx = 0;
  private nextStepAt = 0;
  private stepDurationSec = 0.11;
  private activeTracks = new Map<InstrumentTrackId, IntensityTier>();

  constructor() {
    sound.onMuteChange((muted) => {
      if (muted) this.stopSession();
    });
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuf && this.noiseBuf.sampleRate === ctx.sampleRate) return this.noiseBuf;
    const len = Math.floor(ctx.sampleRate * 0.45);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    return buf;
  }

  private note(ctx: AudioContext, freq: number, time: number, dur: number, type: OscillatorType, peak: number, filterHz?: number, slideToHz?: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    if (slideToHz) osc.frequency.exponentialRampToValueAtTime(slideToHz, time + dur * 0.85);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), time + Math.min(0.012, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    if (filterHz) {
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(filterHz, time);
      osc.connect(flt);
      flt.connect(gain);
    } else {
      osc.connect(gain);
    }
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private kick(ctx: AudioContext, time: number, gainPeak: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.11);
    gain.gain.setValueAtTime(gainPeak, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.13);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.15);
  }

  private noiseHit(ctx: AudioContext, time: number, dur: number, hpHz: number, gainPeak: number): void {
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const flt = ctx.createBiquadFilter();
    flt.type = 'highpass';
    flt.frequency.setValueAtTime(hpHz, time);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    src.connect(flt);
    flt.connect(gain);
    gain.connect(ctx.destination);
    src.start(time);
    src.stop(time + dur + 0.02);
  }

  /** 启动演奏叠轨合奏（0 轨底鼓先行，随后按 1→5 号位及后台逐步叠加） */
  startSession(speed: SpeedMode): void {
    this.stopSession();
    this.activeTracks.clear();
    this.stepIdx = 0;
    const ctx = sound.getContext();
    if (!ctx) return;
    if (speed >= 5) {
      this.kick(ctx, ctx.currentTime, 0.09);
      this.noiseHit(ctx, ctx.currentTime, 0.08, 4200, 0.03);
      return;
    }
    const bpm = speed === 2 ? 168 : 138;
    this.stepDurationSec = 60 / bpm / 4;
    this.nextStepAt = ctx.currentTime + 0.02;
    this.scheduleWindow();
    this.timerId = window.setInterval(() => this.scheduleWindow(), 32);
  }

  /** 切入或强化一条乐器音轨（并立即播放短促乐器切入 Accent） */
  activateTrack(trackId: InstrumentTrackId, tier: IntensityTier): void {
    const nextTier = Math.max(this.activeTracks.get(trackId) ?? 0, tier) as IntensityTier;
    this.activeTracks.set(trackId, nextTier);
    this.playTrackCutIn(trackId, nextTier);
  }

  stopSession(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    this.activeTracks.clear();
  }

  private scheduleWindow(): void {
    const ctx = sound.getContext();
    if (!ctx) { this.stopSession(); return; }
    const horizon = ctx.currentTime + 0.11;
    while (this.nextStepAt < horizon) {
      this.renderStep(ctx, this.stepIdx, this.nextStepAt);
      this.nextStepAt += this.stepDurationSec;
      this.stepIdx = (this.stepIdx + 1) % 64;
    }
  }

  private renderStep(ctx: AudioContext, step: number, t: number): void {
    const bar = Math.floor(step / 16) % 4;
    const inBar = step % 16;
    const root = BASS_ROOTS[bar]!;
    const power = GUITAR_POWER[bar]!;
    const chord = SYNTH_CHORDS[bar]!;
    const d = this.stepDurationSec;

    // 0 轨：稳定基础伴奏底鼓 & 轻闭镲
    if (inBar % 4 === 0) this.kick(ctx, t, 0.065);
    if (inBar % 4 === 2) this.noiseHit(ctx, t, 0.03, 6200, 0.016);

    // 1. 贝斯轨
    const bassTier = this.activeTracks.get('bass');
    if (bassTier === 1 && inBar % 4 === 0) this.note(ctx, root, t, d * 2.6, 'triangle', 0.095, 360);
    else if (bassTier === 2 && inBar % 2 === 0) this.note(ctx, inBar % 4 === 2 ? root * 2 : root, t, d * 1.5, 'sawtooth', 0.075, 480);
    else if (bassTier === 3) this.note(ctx, inBar % 4 === 3 ? root * 1.5 : inBar % 2 === 1 ? root * 2 : root, t, d * 0.9, 'sawtooth', 0.08, 620);

    // 2. 鼓组轨
    const drumTier = this.activeTracks.get('drums');
    if (drumTier) {
      if (inBar === 0 || inBar === 8 || (drumTier >= 2 && (inBar === 6 || inBar === 10)) || (drumTier === 3 && inBar === 14)) {
        this.kick(ctx, t, drumTier === 3 ? 0.13 : 0.105);
      }
      if (inBar === 4 || inBar === 12 || (drumTier === 3 && (inBar === 14 || inBar === 15))) {
        this.noiseHit(ctx, t, 0.085, 1600, drumTier === 3 ? 0.07 : 0.055);
        this.note(ctx, 190, t, 0.06, 'triangle', 0.06, undefined, 110);
      }
      if (drumTier >= 2 && inBar % 2 === 0) this.noiseHit(ctx, t, 0.04, 7000, 0.025);
      if (drumTier === 3 && inBar % 2 === 1) this.noiseHit(ctx, t, 0.028, 8200, 0.02);
    }

    // 3. 主唱主旋律轨
    const vocalTier = this.activeTracks.get('vocal');
    if (vocalTier) {
      const f = VOCAL_LINE[bar]![Math.floor(inBar / 2)]!;
      if (vocalTier === 1 && inBar % 4 === 0) this.note(ctx, f, t, d * 3.1, 'triangle', 0.068, 2200);
      else if (vocalTier >= 2 && inBar % 2 === 0) {
        this.note(ctx, vocalTier === 3 ? f * 2 : f, t, d * 1.7, 'triangle', vocalTier === 3 ? 0.065 : 0.058, 3200);
        if (vocalTier === 3) this.note(ctx, f * 1.5, t, d * 1.5, 'sine', 0.036, 2600);
      }
    }

    // 4. 节奏电吉他轨
    const rgTier = this.activeTracks.get('rhythm_guitar');
    if (rgTier && ((rgTier === 1 && (inBar === 0 || inBar === 8)) || (rgTier === 2 && inBar % 2 === 0) || rgTier === 3)) {
      const len = rgTier === 1 ? d * 3.2 : rgTier === 2 ? d * 1.2 : d * 0.85;
      const cut = rgTier === 3 ? 2800 : 1900;
      const vol = rgTier === 3 ? 0.05 : 0.042;
      this.note(ctx, power[0], t, len, 'sawtooth', vol, cut);
      this.note(ctx, power[1], t, len, 'sawtooth', vol * 0.85, cut);
    }

    // 5. 主音电吉他轨
    const lgTier = this.activeTracks.get('lead_guitar');
    if (lgTier === 1 && (inBar === 2 || inBar === 10)) this.note(ctx, LEAD_RIFF[inBar % 8]!, t, d * 1.9, 'square', 0.035, 2400);
    else if (lgTier === 2 && inBar % 2 === 0) this.note(ctx, LEAD_RIFF[(inBar / 2) % 8]!, t, d * 1.3, 'sawtooth', 0.045, 3200);
    else if (lgTier === 3) {
      const freq = LEAD_RIFF[(step + bar * 2) % LEAD_RIFF.length]!;
      this.note(ctx, freq, t, d * 0.9, 'sawtooth', 0.048, 3800, freq * 1.015);
    }

    // 6. 后台高潮和声 & 铜钹轨
    const synthTier = this.activeTracks.get('backstage_synth');
    if (synthTier) {
      if (inBar === 0 || (synthTier >= 2 && inBar === 8)) {
        for (const f of chord) this.note(ctx, synthTier === 3 ? f * 2 : f, t, d * (synthTier === 3 ? 5.5 : 4.2), 'sine', 0.032);
        if (synthTier >= 2 && inBar === 0) this.noiseHit(ctx, t, 0.24, 5200, synthTier === 3 ? 0.055 : 0.035);
      }
      if (synthTier === 3 && inBar % 2 === 0) this.note(ctx, chord[(inBar / 2) % 3]! * 2, t, d * 1.1, 'triangle', 0.034);
    }
  }

  /** 乐器切入 Accent（随乐器与三档强度变化音色与亮度） */
  playTrackCutIn(trackId: InstrumentTrackId, tier: IntensityTier): void {
    const ctx = sound.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const boost = tier === 3 ? 1.25 : tier === 2 ? 1.08 : 0.92;
    if (trackId === 'bass') this.note(ctx, 73.42, now, 0.16, 'sawtooth', 0.08 * boost, 520, 146.83);
    else if (trackId === 'drums') { this.kick(ctx, now, 0.11 * boost); this.noiseHit(ctx, now + 0.03, 0.14, 3400, 0.05 * boost); }
    else if (trackId === 'vocal') {
      this.note(ctx, 440, now, 0.14, 'triangle', 0.065 * boost, 3000);
      if (tier >= 2) this.note(ctx, 587.33, now + 0.04, 0.16, 'sine', 0.055 * boost);
    } else if (trackId === 'rhythm_guitar') {
      this.note(ctx, 146.83, now, 0.16, 'sawtooth', 0.055 * boost, 2600);
      this.note(ctx, 220.0, now, 0.16, 'sawtooth', 0.05 * boost, 2600);
      if (tier === 3) this.note(ctx, 293.66, now + 0.02, 0.18, 'sawtooth', 0.045, 3200);
    } else if (trackId === 'lead_guitar') {
      this.note(ctx, 587.33, now, 0.11, 'sawtooth', 0.05 * boost, 3600, 880);
      if (tier >= 2) this.note(ctx, 1174.66, now + 0.05, 0.15, 'triangle', 0.05 * boost);
    } else {
      this.noiseHit(ctx, now, 0.18, 4800, 0.045 * boost);
      this.note(ctx, 587.33, now, 0.22, 'triangle', 0.055 * boost);
      this.note(ctx, 880.0, now + 0.03, 0.24, 'sine', 0.05 * boost);
    }
  }

  /** 操作阶段打牌音游判定打击音效 */
  playCardHitCue(cue: CardHitCue): void {
    const ctx = sound.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (cue.kind === 'critical') {
      this.kick(ctx, now, 0.13);
      this.note(ctx, 293.66, now, 0.14, 'sawtooth', 0.065, 2600);
      this.note(ctx, 440.0, now + 0.02, 0.16, 'sawtooth', 0.06, 3000);
      this.note(ctx, 880.0, now + 0.05, 0.2, 'triangle', 0.065);
      this.noiseHit(ctx, now, 0.1, 4500, 0.04);
    } else if (cue.kind === 'max') {
      this.noiseHit(ctx, now, 0.12, 5200, 0.04);
      this.note(ctx, 523.25, now, 0.1, 'triangle', 0.07);
      this.note(ctx, 659.25, now + 0.035, 0.12, 'triangle', 0.07);
      this.note(ctx, 1046.5, now + 0.07, 0.2, 'sine', 0.075);
    } else if (cue.kind === 'sync') {
      this.noiseHit(ctx, now, 0.04, 6500, 0.025);
      this.note(ctx, 523.25, now, 0.08, 'sine', 0.065);
      this.note(ctx, 783.99, now + 0.03, 0.11, 'triangle', 0.06);
    } else if (cue.kind === 'boost') {
      this.note(ctx, 440.0, now, 0.09, 'triangle', 0.065);
      this.note(ctx, 659.25, now + 0.03, 0.12, 'triangle', 0.065);
      this.note(ctx, 880.0, now + 0.06, 0.14, 'sine', 0.055);
    } else {
      this.kick(ctx, now, 0.08);
      this.note(ctx, 329.63, now, 0.09, 'triangle', 0.07);
      this.note(ctx, 493.88, now + 0.025, 0.1, 'sine', 0.055);
    }
  }

  /** 敌人干扰（慢热/扣分）失谐刮碟音 */
  playEnemyGlitch(): void {
    const ctx = sound.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.note(ctx, 210, now, 0.16, 'sawtooth', 0.06, 900, 95);
    this.noiseHit(ctx, now + 0.02, 0.12, 2200, 0.045);
  }

  /** 终局音游判定词合奏收尾和弦 */
  playJudgementStinger(rank: JudgementRank): void {
    const ctx = sound.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (rank === 'ALL PERFECT!!') {
      this.kick(ctx, now, 0.15);
      this.noiseHit(ctx, now, 0.36, 4200, 0.07);
      [293.66, 440.0, 587.33, 739.99, 880.0, 1174.66].forEach((f, idx) =>
        this.note(ctx, f, now + idx * 0.028, 0.48, idx < 2 ? 'sawtooth' : 'triangle', 0.06, 3600),
      );
    } else if (rank === 'PERFECT!') {
      this.kick(ctx, now, 0.13);
      this.noiseHit(ctx, now, 0.24, 4600, 0.055);
      [293.66, 440.0, 587.33, 880.0].forEach((f, idx) => this.note(ctx, f, now + idx * 0.025, 0.36, 'triangle', 0.065));
    } else if (rank === 'GREAT') {
      this.kick(ctx, now, 0.1);
      this.note(ctx, 349.23, now, 0.22, 'triangle', 0.065);
      this.note(ctx, 523.25, now + 0.03, 0.26, 'sine', 0.065);
    } else {
      this.note(ctx, 293.66, now, 0.16, 'triangle', 0.055);
      this.note(ctx, 440.0, now + 0.04, 0.2, 'sine', 0.05);
    }
  }
}

export const liveSynth = new LiveBandSynth();
