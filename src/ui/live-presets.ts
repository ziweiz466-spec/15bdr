/**
 * P2-5b Live 视听 2.2 纯逻辑层（零 DOM 依赖，支持 Vitest 完整单测）
 * 涵盖：5 套分幕风格预设（舒展型 BPM 108–148）、2x 锁 BPM（1.0x~1.06x）、
 *       同轨去重分流器、老虎机滚字减速间隔曲线（35ms→120ms）与 Phase 4 Stems 接口预留。
 */
import type { SpeedMode } from './battle-hud';
import type { InstrumentTrackId } from './live-rhythm';

export type LivePresetId = 'jrock' | 'citypop' | 'edm' | 'wafu_rock' | 'gothic_metal';

export type LiveTimbreStyle = 'rock_dist' | 'rhodes_fm' | 'supersaw' | 'koto_pluck' | 'gothic_organ';

export type TrackVoiceVariant = 'primary' | 'harmony_oct' | 'harmony_fifth';

export interface LiveBgmPreset {
  id: LivePresetId;
  label: string;
  baseBpm: number;
  timbre: LiveTimbreStyle;
  bassRoots: readonly [number, number, number, number];
  guitarPower: readonly (readonly [number, number])[];
  synthChords: readonly (readonly [number, number, number])[];
  vocalLine: readonly (readonly number[])[];
  leadRiff: readonly number[];
  kickSteps: readonly number[];
  snareSteps: readonly number[];
  swingRatio: number;
}

/** Phase 4 预留：4 条外部 .ogg Stems 升级接口 */
export type LiveStemChannel = 'rhythm' | 'bass' | 'melody' | 'climax';

export interface LiveStemAdapter {
  readonly ready: boolean;
  loadStems(urls: Partial<Record<LiveStemChannel, string>>): Promise<void>;
  startAll(offsetSec?: number): void;
  setStemGain(channel: LiveStemChannel, gain: number, fadeMs?: number): void;
  stopAll(fadeMs?: number): void;
}

export const AMBIENT_BACKING_GAIN = 0.35;
export const PERFORM_COUNTIN_GAIN = 0.56;
export const PERFORM_PEAK_GAIN = 1.0;
export const PERFORM_FADE_BACK_MS = 600;
export const SIDECHAIN_DUCK_AMOUNT = 0.3;

export const LIVE_BGM_PRESETS: Readonly<Record<LivePresetId, LiveBgmPreset>> = {
  jrock: {
    id: 'jrock',
    label: 'J-Rock · 日摇青春',
    baseBpm: 134,
    timbre: 'rock_dist',
    // Dm -> Bb -> C -> Am
    bassRoots: [73.42, 58.27, 65.41, 55.0],
    guitarPower: [
      [146.83, 220.0],
      [116.54, 174.61],
      [130.81, 196.0],
      [110.0, 164.81],
    ],
    synthChords: [
      [293.66, 349.23, 440.0],
      [233.08, 293.66, 349.23],
      [261.63, 329.63, 392.0],
      [220.0, 261.63, 329.63],
    ],
    vocalLine: [
      [440.0, 392.0, 349.23, 392.0, 440.0, 523.25, 440.0, 349.23],
      [349.23, 392.0, 440.0, 392.0, 349.23, 293.66, 349.23, 440.0],
      [523.25, 440.0, 392.0, 440.0, 523.25, 587.33, 523.25, 392.0],
      [440.0, 523.25, 587.33, 523.25, 440.0, 392.0, 349.23, 440.0],
    ],
    leadRiff: [587.33, 698.46, 783.99, 880.0, 1046.5, 880.0, 783.99, 698.46],
    kickSteps: [0, 8, 10],
    snareSteps: [4, 12],
    swingRatio: 0,
  },
  citypop: {
    id: 'citypop',
    label: 'City Pop · 霓虹夜风',
    baseBpm: 114,
    timbre: 'rhodes_fm',
    // Fmaj7 -> Em7 -> Dm7 -> Cmaj7
    bassRoots: [87.31, 82.41, 73.42, 65.41],
    guitarPower: [
      [174.61, 261.63],
      [164.81, 246.94],
      [146.83, 220.0],
      [130.81, 196.0],
    ],
    synthChords: [
      [349.23, 440.0, 523.25],
      [329.63, 392.0, 493.88],
      [293.66, 349.23, 440.0],
      [261.63, 329.63, 392.0],
    ],
    vocalLine: [
      [523.25, 493.88, 440.0, 392.0, 440.0, 523.25, 587.33, 523.25],
      [493.88, 440.0, 392.0, 329.63, 392.0, 440.0, 493.88, 392.0],
      [440.0, 392.0, 349.23, 329.63, 349.23, 440.0, 523.25, 440.0],
      [392.0, 440.0, 493.88, 523.25, 587.33, 523.25, 440.0, 392.0],
    ],
    leadRiff: [659.25, 783.99, 880.0, 987.77, 1046.5, 987.77, 783.99, 659.25],
    kickSteps: [0, 6, 8, 14],
    snareSteps: [4, 12],
    swingRatio: 0.08,
  },
  edm: {
    id: 'edm',
    label: 'EDM · 脉冲音浪',
    baseBpm: 126,
    timbre: 'supersaw',
    // Am -> F -> C -> G
    bassRoots: [55.0, 87.31, 65.41, 98.0],
    guitarPower: [
      [110.0, 164.81],
      [174.61, 261.63],
      [130.81, 196.0],
      [196.0, 293.66],
    ],
    synthChords: [
      [220.0, 261.63, 329.63],
      [349.23, 440.0, 523.25],
      [261.63, 329.63, 392.0],
      [196.0, 246.94, 293.66],
    ],
    vocalLine: [
      [440.0, 523.25, 659.25, 523.25, 440.0, 392.0, 440.0, 523.25],
      [523.25, 587.33, 659.25, 587.33, 523.25, 440.0, 523.25, 659.25],
      [659.25, 587.33, 523.25, 440.0, 523.25, 587.33, 659.25, 783.99],
      [587.33, 659.25, 783.99, 659.25, 587.33, 493.88, 587.33, 440.0],
    ],
    leadRiff: [659.25, 783.99, 880.0, 1046.5, 1174.66, 1046.5, 880.0, 783.99],
    kickSteps: [0, 4, 8, 12],
    snareSteps: [4, 12],
    swingRatio: 0,
  },
  wafu_rock: {
    id: 'wafu_rock',
    label: 'Wafu Rock · 和风疾走',
    baseBpm: 140,
    timbre: 'koto_pluck',
    // Em -> C -> D -> Bm (Yo / In-sen pentatonic flavor)
    bassRoots: [82.41, 65.41, 73.42, 61.74],
    guitarPower: [
      [164.81, 246.94],
      [130.81, 196.0],
      [146.83, 220.0],
      [123.47, 185.0],
    ],
    synthChords: [
      [329.63, 392.0, 493.88],
      [261.63, 329.63, 392.0],
      [293.66, 369.99, 440.0],
      [246.94, 293.66, 369.99],
    ],
    vocalLine: [
      [493.88, 587.33, 659.25, 587.33, 493.88, 440.0, 392.0, 493.88],
      [523.25, 493.88, 392.0, 329.63, 392.0, 493.88, 523.25, 493.88],
      [587.33, 659.25, 739.99, 659.25, 587.33, 493.88, 440.0, 587.33],
      [493.88, 440.0, 369.99, 329.63, 369.99, 440.0, 493.88, 587.33],
    ],
    leadRiff: [659.25, 739.99, 987.77, 1174.66, 1318.51, 987.77, 739.99, 659.25],
    kickSteps: [0, 6, 8, 10, 14],
    snareSteps: [4, 12],
    swingRatio: 0,
  },
  gothic_metal: {
    id: 'gothic_metal',
    label: 'Gothic Metal · 假面交响',
    baseBpm: 144,
    timbre: 'gothic_organ',
    // Cm -> Ab -> Bb -> G (harmonic minor tension)
    bassRoots: [65.41, 51.91, 58.27, 49.0],
    guitarPower: [
      [130.81, 196.0],
      [103.83, 155.56],
      [116.54, 174.61],
      [98.0, 146.83],
    ],
    synthChords: [
      [261.63, 311.13, 392.0],
      [207.65, 261.63, 311.13],
      [233.08, 293.66, 349.23],
      [196.0, 246.94, 293.66],
    ],
    vocalLine: [
      [523.25, 493.88, 523.25, 622.25, 587.33, 523.25, 466.16, 392.0],
      [415.3, 466.16, 523.25, 466.16, 415.3, 392.0, 311.13, 392.0],
      [466.16, 523.25, 587.33, 622.25, 587.33, 523.25, 466.16, 415.3],
      [392.0, 493.88, 587.33, 493.88, 466.16, 392.0, 311.13, 392.0],
    ],
    leadRiff: [523.25, 622.25, 783.99, 987.77, 1046.5, 987.77, 783.99, 622.25],
    kickSteps: [0, 2, 8, 10, 14],
    snareSteps: [4, 12],
    swingRatio: 0,
  },
};

export const ALL_LIVE_PRESET_IDS: readonly LivePresetId[] = [
  'jrock',
  'citypop',
  'edm',
  'wafu_rock',
  'gothic_metal',
];

/** 2x 锁 BPM（1.0x~1.06x 原速防鬼畜），1x 原速，极速锁 1.06x 保持底衬平稳 */
export function resolveLiveBpm(presetId: LivePresetId, speed: SpeedMode): number {
  const base = LIVE_BGM_PRESETS[presetId].baseBpm;
  if (speed === 1) return base;
  if (speed === 2) return Math.round(base * 1.04);
  return Math.round(base * 1.06);
}

/** 按幕数/敌人层级/楼层解析对应风格预设（5 套风格均可达） */
export function resolveBattleBgmPreset(opts: {
  act?: number;
  enemyId?: string;
  enemyTier?: 'normal' | 'elite' | 'boss';
  floor?: number;
}): LivePresetId {
  if (opts.enemyTier === 'boss' || opts.enemyId === 'enemy_rigged_jury') return 'gothic_metal';
  if (opts.enemyTier === 'elite' || opts.enemyId === 'enemy_scout') return 'wafu_rock';
  const act = opts.act ?? 1;
  const floor = opts.floor ?? 1;
  if (act === 2) return floor % 2 === 0 ? 'citypop' : 'edm';
  if (act >= 3) return floor % 2 === 0 ? 'gothic_metal' : 'wafu_rock';
  if (floor >= 6) return 'edm';
  if (floor >= 4) return 'citypop';
  return 'jrock';
}

const BAND_FALLBACK_ORDER: readonly InstrumentTrackId[] = [
  'bass',
  'drums',
  'vocal',
  'rhythm_guitar',
  'lead_guitar',
];

export interface DeduplicatedTrackAssignment {
  memberId: string;
  preferredTrack: InstrumentTrackId;
  assignedTrack: InstrumentTrackId;
  voiceVariant: TrackVoiceVariant;
}

/** 同轨去重分流器：避免混编队伍多人挤在同一条音轨导致混音糊团 */
export function deduplicateMemberTracks(
  members: readonly { memberId: string; preferredTrack: InstrumentTrackId }[],
): DeduplicatedTrackAssignment[] {
  const used = new Set<InstrumentTrackId>();
  const trackCounts = new Map<InstrumentTrackId, number>();

  return members.map((m) => {
    let assigned = m.preferredTrack;
    let voiceVariant: TrackVoiceVariant = 'primary';

    if (!used.has(assigned)) {
      used.add(assigned);
      trackCounts.set(assigned, 1);
    } else {
      const free = BAND_FALLBACK_ORDER.find((t) => !used.has(t));
      if (free) {
        assigned = free;
        used.add(free);
        trackCounts.set(free, 1);
      } else {
        const count = trackCounts.get(assigned) ?? 1;
        trackCounts.set(assigned, count + 1);
        voiceVariant = count === 1 ? 'harmony_oct' : 'harmony_fifth';
      }
    }

    return {
      memberId: m.memberId,
      preferredTrack: m.preferredTrack,
      assignedTrack: assigned,
      voiceVariant,
    };
  });
}

/**
 * 老虎机滚字机械拨轮间隔曲线（D-022）：
 * 随滚动减速进度 progress ∈ [0, 1] 由密变疏，严格从 35ms 平滑拉长到 120ms。
 */
export function calcSlotTickIntervalMs(progress: number): number {
  const t = Math.min(1, Math.max(0, progress));
  // 二次减速：前半程密集咔哒，尾段清晰顿挫
  return Math.round(35 + (120 - 35) * t * t);
}

/** 老虎机滚字爬升音阶频率（清脆五声爬升，避免刺耳连续高频） */
export function calcSlotTickFreqHz(progress: number): number {
  const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
  const t = Math.min(1, Math.max(0, progress));
  const idx = Math.min(scale.length - 1, Math.floor(t * scale.length));
  return scale[idx]!;
}
