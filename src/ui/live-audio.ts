/**
 * P2-5b Live 视听 2.2 合奏调度状态机（35% 常驻底衬 ↔ 100% 逐人推亮 ↔ 600ms 平滑淡回）
 * 挂载共享 Master 压限与侧链退让总线，支持 5 套风格预设、2x 锁 BPM 与 Phase 4 Stems 升级接口。
 */
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import {
  AMBIENT_BACKING_GAIN,
  LIVE_BGM_PRESETS,
  type LivePresetId,
  type LiveStemAdapter,
  PERFORM_COUNTIN_GAIN,
  PERFORM_FADE_BACK_MS,
  PERFORM_PEAK_GAIN,
  resolveLiveBpm,
  type TrackVoiceVariant,
} from './live-presets';
import type { CardHitCue, InstrumentTrackId, IntensityTier, JudgementRank } from './live-rhythm';
import {
  type ActiveTrackEntry,
  playFmTone,
  playKick,
  playNoiseHit,
  playSynthNote,
  renderLiveStep,
  type SynthOutputRouter,
} from './live-voices';

export type LiveSynthMode = 'stopped' | 'backing' | 'perform' | 'fading_back';

export interface LivePlaybackSnapshot {
  mode: LiveSynthMode;
  presetId: LivePresetId;
  bpm: number;
  bgmLevel: number;
  activeTrackCount: number;
  hasStemAdapter: boolean;
}

class LiveBandSynth {
  private noiseBuf: AudioBuffer | null = null;
  private timerId: number | null = null;
  private fadeBackTimerId: number | null = null;
  private stopTimerId: number | null = null;
  private stepIdx = 0;
  private nextStepAt = 0;
  private stepDurationSec = 0.112;

  private mode: LiveSynthMode = 'stopped';
  private presetId: LivePresetId = 'jrock';
  private speed: SpeedMode = 1;
  private bpm = LIVE_BGM_PRESETS.jrock.baseBpm;
  private bgmLevel = AMBIENT_BACKING_GAIN;
  private resumeOnUnmute = false;
  private activeTracks = new Map<InstrumentTrackId, ActiveTrackEntry>();
  private stemAdapter: LiveStemAdapter | null = null;

  private readonly router: SynthOutputRouter = {
    getDest: (ctx, isSfx) => (isSfx ? sound.getSfxInput() : sound.getBgmInput()) ?? ctx.destination,
    getNoiseBuffer: (ctx) => this.getNoiseBuffer(ctx),
  };

  constructor() {
    sound.onMuteChange((muted) => {
      if (muted) {
        this.resumeOnUnmute = this.mode !== 'stopped';
        this.haltScheduler();
      } else if (this.resumeOnUnmute) {
        this.resumeOnUnmute = false;
        this.startBattleBacking(this.presetId, this.speed);
      }
    });
  }

  attachStemAdapter(adapter: LiveStemAdapter | null): void {
    this.stemAdapter = adapter;
  }

  getPlaybackState(): LivePlaybackSnapshot {
    return {
      mode: this.mode,
      presetId: this.presetId,
      bpm: this.bpm,
      bgmLevel: this.bgmLevel,
      activeTrackCount: this.activeTracks.size,
      hasStemAdapter: Boolean(this.stemAdapter),
    };
  }

  /** 进战启动 35% 常驻底衬（鼓 + 温润贝斯），不随回合结束掐断 */
  startBattleBacking(presetId: LivePresetId, speed: SpeedMode): void {
    this.clearPendingTimers();
    const presetChanged = this.presetId !== presetId;
    this.presetId = presetId;
    this.speed = speed;
    this.bpm = resolveLiveBpm(presetId, speed);
    this.stepDurationSec = 60 / this.bpm / 4;
    this.activeTracks.clear();
    this.mode = 'backing';
    this.bgmLevel = AMBIENT_BACKING_GAIN;
    sound.setBgmLevel(AMBIENT_BACKING_GAIN, 240);

    if (this.stemAdapter?.ready) {
      this.stemAdapter.setStemGain('rhythm', AMBIENT_BACKING_GAIN, 240);
      this.stemAdapter.setStemGain('bass', AMBIENT_BACKING_GAIN, 240);
      this.stemAdapter.setStemGain('melody', 0, 240);
      this.stemAdapter.setStemGain('climax', 0, 240);
    }

    const ctx = sound.getContext();
    if (!ctx) return;
    if (presetChanged || this.timerId === null) {
      this.haltScheduler();
      this.mode = 'backing';
      this.stepIdx = 0;
      this.nextStepAt = ctx.currentTime + 0.03;
      this.scheduleWindow();
      this.timerId = window.setInterval(() => this.scheduleWindow(), 32);
    }
  }

  startSession(speed: SpeedMode): void {
    this.enterLivePerform(speed);
  }

  /** 切入 Live 演出阶段（无缝延续当前节拍，平滑推亮至起拍态 56%） */
  enterLivePerform(speed: SpeedMode): void {
    this.clearPendingTimers();
    this.speed = speed;
    this.bpm = resolveLiveBpm(this.presetId, speed);
    this.stepDurationSec = 60 / this.bpm / 4;
    this.activeTracks.clear();

    const ctx = sound.getContext();
    if (!ctx) {
      this.mode = 'perform';
      this.bgmLevel = PERFORM_COUNTIN_GAIN;
      return;
    }

    if (this.timerId === null) {
      this.stepIdx = 0;
      this.nextStepAt = ctx.currentTime + 0.02;
      this.scheduleWindow();
      this.timerId = window.setInterval(() => this.scheduleWindow(), 32);
    }
    this.mode = 'perform';
    this.bgmLevel = PERFORM_COUNTIN_GAIN;
    sound.setBgmLevel(PERFORM_COUNTIN_GAIN, 180);

    if (speed >= 5) {
      playKick(ctx, this.router, ctx.currentTime, 0.11, true);
      playNoiseHit(ctx, this.router, ctx.currentTime, 0.08, 4200, 0.035, true);
    }
  }

  setSpeed(speed: SpeedMode): void {
    this.speed = speed;
    this.bpm = resolveLiveBpm(this.presetId, speed);
    this.stepDurationSec = 60 / this.bpm / 4;
  }

  /** 逐人推亮乐器轨（向 100% 推子平滑攀升 + 播放切入 Accent） */
  activateTrack(trackId: InstrumentTrackId, tier: IntensityTier, variant: TrackVoiceVariant = 'primary'): void {
    const prev = this.activeTracks.get(trackId);
    const nextTier = Math.max(prev?.tier ?? 0, tier) as IntensityTier;
    this.activeTracks.set(trackId, { tier: nextTier, variant: prev?.variant ?? variant });

    const targetLevel = Math.min(PERFORM_PEAK_GAIN, Number((PERFORM_COUNTIN_GAIN + this.activeTracks.size * 0.11).toFixed(2)));
    this.bgmLevel = targetLevel;
    sound.setBgmLevel(targetLevel, 140);
    if (this.stemAdapter?.ready) {
      this.stemAdapter.setStemGain(trackId === 'backstage_synth' ? 'climax' : 'melody', targetLevel, 140);
    }
    this.playTrackCutIn(trackId, nextTier);
  }

  /** Live 收尾：600ms 平滑淡回 35% 常驻底衬（永不掐断，已处于淡回/底衬态时幂等跳过） */
  fadeToBacking(fadeMs = PERFORM_FADE_BACK_MS): void {
    if (this.mode === 'stopped' || this.mode === 'backing' || this.mode === 'fading_back') return;
    this.clearPendingTimers();
    this.mode = 'fading_back';
    this.bgmLevel = AMBIENT_BACKING_GAIN;
    sound.setBgmLevel(AMBIENT_BACKING_GAIN, fadeMs);
    if (this.stemAdapter?.ready) {
      this.stemAdapter.setStemGain('melody', 0, fadeMs);
      this.stemAdapter.setStemGain('climax', 0, fadeMs);
      this.stemAdapter.setStemGain('rhythm', AMBIENT_BACKING_GAIN, fadeMs);
      this.stemAdapter.setStemGain('bass', AMBIENT_BACKING_GAIN, fadeMs);
    }
    const finalize = () => {
      this.fadeBackTimerId = null;
      this.activeTracks.clear();
      if (this.mode === 'fading_back') this.mode = 'backing';
    };
    if (typeof window !== 'undefined' && fadeMs > 0) {
      this.fadeBackTimerId = window.setTimeout(finalize, fadeMs);
    } else {
      finalize();
    }
  }

  /** 退出战斗页面时平滑淡出并停止底衬调度器 */
  stopBattleBacking(fadeMs = 260): void {
    this.clearPendingTimers();
    this.resumeOnUnmute = false;
    if (this.mode === 'stopped' && this.timerId === null) return;
    sound.setBgmLevel(0.0001, fadeMs);
    this.stemAdapter?.stopAll(fadeMs);
    if (typeof window !== 'undefined' && fadeMs > 0 && this.timerId !== null) {
      this.stopTimerId = window.setTimeout(() => {
        this.stopTimerId = null;
        this.haltScheduler();
      }, fadeMs);
    } else {
      this.haltScheduler();
    }
  }

  stopSession(): void {
    this.stopBattleBacking(0);
  }

  private clearPendingTimers(): void {
    if (this.fadeBackTimerId !== null) { window.clearTimeout(this.fadeBackTimerId); this.fadeBackTimerId = null; }
    if (this.stopTimerId !== null) { window.clearTimeout(this.stopTimerId); this.stopTimerId = null; }
  }

  private haltScheduler(): void {
    this.clearPendingTimers();
    if (this.timerId !== null) { window.clearInterval(this.timerId); this.timerId = null; }
    this.activeTracks.clear();
    this.mode = 'stopped';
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

  private scheduleWindow(): void {
    const ctx = sound.getContext();
    if (!ctx) { this.haltScheduler(); return; }
    const horizon = ctx.currentTime + 0.11;
    const preset = LIVE_BGM_PRESETS[this.presetId];
    while (this.nextStepAt < horizon) {
      const swing = this.stepIdx % 2 === 1 ? preset.swingRatio * this.stepDurationSec : 0;
      renderLiveStep(ctx, this.router, preset, this.mode === 'backing', this.activeTracks, this.stepIdx, this.nextStepAt + swing, this.stepDurationSec);
      this.nextStepAt += this.stepDurationSec;
      this.stepIdx = (this.stepIdx + 1) % 64;
    }
  }

  playTrackCutIn(trackId: InstrumentTrackId, tier: IntensityTier): void {
    const ctx = sound.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const boost = tier === 3 ? 1.2 : tier === 2 ? 1.06 : 0.92;
    if (trackId === 'bass') playSynthNote(ctx, this.router, 73.42, now, 0.16, 'sawtooth', 0.075 * boost, 520, 146.83, true);
    else if (trackId === 'drums') { playKick(ctx, this.router, now, 0.11 * boost, true); playNoiseHit(ctx, this.router, now + 0.03, 0.13, 3400, 0.045 * boost, true); }
    else if (trackId === 'vocal') playFmTone(ctx, this.router, 440, now, 0.16, 0.065 * boost, 2, true);
    else if (trackId === 'rhythm_guitar') {
      playSynthNote(ctx, this.router, 146.83, now, 0.15, 'sawtooth', 0.055 * boost, 2600, undefined, true);
      playSynthNote(ctx, this.router, 220.0, now, 0.15, 'sawtooth', 0.05 * boost, 2600, undefined, true);
    } else if (trackId === 'lead_guitar') playSynthNote(ctx, this.router, 587.33, now, 0.11, 'sawtooth', 0.05 * boost, 3600, 880, true);
    else {
      playNoiseHit(ctx, this.router, now, 0.18, 4800, 0.045 * boost, true);
      playFmTone(ctx, this.router, 587.33, now, 0.22, 0.055 * boost, 2, true);
    }
  }

  playCardHitCue(cue: CardHitCue): void {
    const ctx = sound.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (cue.kind === 'critical') {
      playKick(ctx, this.router, now, 0.12, true);
      playSynthNote(ctx, this.router, 293.66, now, 0.14, 'sawtooth', 0.06, 2600, undefined, true);
      playSynthNote(ctx, this.router, 880.0, now + 0.04, 0.18, 'triangle', 0.06, undefined, undefined, true);
      playNoiseHit(ctx, this.router, now, 0.09, 4500, 0.038, true);
    } else if (cue.kind === 'max') {
      playNoiseHit(ctx, this.router, now, 0.11, 5200, 0.038, true);
      playFmTone(ctx, this.router, 523.25, now, 0.12, 0.065, 2, true);
      playFmTone(ctx, this.router, 1046.5, now + 0.06, 0.2, 0.07, 2, true);
    } else if (cue.kind === 'sync') {
      playNoiseHit(ctx, this.router, now, 0.04, 6500, 0.025, true);
      playSynthNote(ctx, this.router, 523.25, now, 0.08, 'sine', 0.06, undefined, undefined, true);
      playSynthNote(ctx, this.router, 783.99, now + 0.03, 0.11, 'triangle', 0.055, undefined, undefined, true);
    } else if (cue.kind === 'boost') {
      playSynthNote(ctx, this.router, 440.0, now, 0.09, 'triangle', 0.06, undefined, undefined, true);
      playSynthNote(ctx, this.router, 659.25, now + 0.03, 0.12, 'triangle', 0.06, undefined, undefined, true);
    } else {
      playKick(ctx, this.router, now, 0.075, true);
      playSynthNote(ctx, this.router, 329.63, now, 0.09, 'triangle', 0.065, undefined, undefined, true);
    }
  }

  playEnemyGlitch(): void {
    const ctx = sound.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    playSynthNote(ctx, this.router, 210, now, 0.16, 'sawtooth', 0.06, 900, 95, true);
    playNoiseHit(ctx, this.router, now + 0.02, 0.12, 2200, 0.045, true);
  }

  playJudgementStinger(rank: JudgementRank): void {
    const ctx = sound.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const chord = LIVE_BGM_PRESETS[this.presetId].synthChords[0]!;
    if (rank === 'ALL PERFECT!!') {
      playNoiseHit(ctx, this.router, now, 0.34, 4200, 0.065, true);
      [chord[0], chord[1], chord[2], chord[0] * 2, chord[2] * 2].forEach((f, idx) =>
        playFmTone(ctx, this.router, f, now + idx * 0.028, 0.46, 0.06, 2, true),
      );
    } else if (rank === 'PERFECT!') {
      playNoiseHit(ctx, this.router, now, 0.22, 4600, 0.05, true);
      [chord[0], chord[1], chord[2], chord[0] * 2].forEach((f, idx) =>
        playSynthNote(ctx, this.router, f, now + idx * 0.024, 0.34, 'triangle', 0.06, undefined, undefined, true),
      );
    } else if (rank === 'GREAT') {
      playSynthNote(ctx, this.router, chord[1], now, 0.2, 'triangle', 0.06, undefined, undefined, true);
      playSynthNote(ctx, this.router, chord[2], now + 0.03, 0.24, 'sine', 0.06, undefined, undefined, true);
    } else {
      playSynthNote(ctx, this.router, chord[0], now, 0.16, 'triangle', 0.055, undefined, undefined, true);
      playSynthNote(ctx, this.router, chord[2], now + 0.04, 0.2, 'sine', 0.05, undefined, undefined, true);
    }
  }
}

export const liveSynth = new LiveBandSynth();
