/**
 * P2-6b-2 结算视效 3.0 四层分层合成音效原语（小丑牌蓝红双域听觉分层）
 * 1. `+分`（蓝域筹码）：清脆拨弦泛音 + 高音区五声爬升
 * 2. `+倍`（红域加法）：温暖双音扫弦（根音+纯五度上滑）+ 中音区推进爬升
 * 3. `×倍`（红域乘算）：Sub-bass 30% 侧链重击 + 失真/FM 强力和弦 + 高频冲击噪声
 * 4. `合算碰撞`（蓝×红总分炸裂）：重低音压场 + 当前分幕预设大三/加九华丽和弦
 */
import { sound } from './audio';
import { LIVE_BGM_PRESETS, type LivePresetId } from './live-presets';
import type { CardHitCue, JudgementRank } from './live-rhythm';
import { playFmTone, playKick, playNoiseHit, playSynthNote, type SynthOutputRouter } from './live-voices';
import type { JuiceTier } from './perform-timeline';

export type ScoreSfxLayer = 'chips' | 'add_mult' | 'mul_mult';

const CHIPS_SCALE_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98];
const ADD_MULT_SCALE_HZ = [329.63, 369.99, 415.3, 440.0, 493.88, 554.37, 622.25, 659.25, 739.99];
const MUL_MULT_SCALE_HZ = [220.0, 246.94, 277.18, 293.66, 329.63, 369.99, 415.3, 440.0, 493.88];

/** 纯函数：计算各层结算音效按步索引单调爬升的基频（封顶防刺耳） */
export function calcScoreStepPitchHz(layer: ScoreSfxLayer, stepIdx: number): number {
  const safeIdx = Math.max(0, Math.floor(stepIdx));
  const table = layer === 'chips' ? CHIPS_SCALE_HZ : layer === 'add_mult' ? ADD_MULT_SCALE_HZ : MUL_MULT_SCALE_HZ;
  return table[Math.min(table.length - 1, safeIdx)]!;
}

/** 第 1 层：`+分`（电光蓝筹码入袋）— 清脆高透拨弦 + 高八度泛音 */
export function playScoreChipsSfx(ctx: AudioContext, router: SynthOutputRouter, stepIdx: number): void {
  const now = ctx.currentTime;
  const freq = calcScoreStepPitchHz('chips', stepIdx);
  playSynthNote(ctx, router, freq * 1.02, now, 0.08, 'triangle', 0.072, 4200, freq, true);
  playSynthNote(ctx, router, freq * 2, now + 0.012, 0.065, 'sine', 0.036, 6200, undefined, true);
}

/** 第 2 层：`+倍`（朱红倍率加法）— 饱满推进双音（根音 + 纯五度微上滑） */
export function playScoreAddMultSfx(ctx: AudioContext, router: SynthOutputRouter, stepIdx: number): void {
  const now = ctx.currentTime;
  const root = calcScoreStepPitchHz('add_mult', stepIdx);
  playSynthNote(ctx, router, root * 0.96, now, 0.13, 'sawtooth', 0.055, 2200, root, true);
  playSynthNote(ctx, router, root * 1.5, now + 0.022, 0.15, 'triangle', 0.068, 3200, undefined, true);
}

/** 第 3 层：`×倍`（深赤红独立乘区爆发）— Sub-bass 侧链重击 + 强力 FM 和弦 + 金属噪击 */
export function playScoreMulMultSfx(
  ctx: AudioContext,
  router: SynthOutputRouter,
  stepIdx: number,
  multValue = 1.5,
): void {
  const now = ctx.currentTime;
  const root = calcScoreStepPitchHz('mul_mult', stepIdx);
  const isHeavy = multValue >= 2;
  sound.playSubBassHit(isHeavy ? 'heavy' : 'medium', isHeavy ? 170 : 130);
  playNoiseHit(ctx, router, now, isHeavy ? 0.14 : 0.1, 4600, isHeavy ? 0.052 : 0.038, true);
  playSynthNote(ctx, router, root, now, 0.2, 'sawtooth', 0.065, 2800, undefined, true);
  playSynthNote(ctx, router, root * 1.5, now + 0.014, 0.22, 'sawtooth', 0.058, 3400, undefined, true);
  playFmTone(ctx, router, root * 2, now + 0.028, isHeavy ? 0.28 : 0.22, isHeavy ? 0.078 : 0.062, 2, true);
}

/** 第 4 层：`蓝×红合算碰撞和弦` — 决定性重低音 + 分幕调性大三/加九收束和弦 */
export function playScoreCollideChordSfx(
  ctx: AudioContext,
  router: SynthOutputRouter,
  presetId: LivePresetId,
  tier: JuiceTier = 2,
): void {
  const now = ctx.currentTime;
  const chord = LIVE_BGM_PRESETS[presetId].synthChords[0]!;
  const isBig = tier >= 3;
  sound.playSubBassHit(isBig ? 'heavy' : 'medium', isBig ? 220 : 160);
  playKick(ctx, router, now, isBig ? 0.13 : 0.1, true);
  playNoiseHit(ctx, router, now, isBig ? 0.26 : 0.16, 4800, isBig ? 0.058 : 0.038, true);

  const notes = isBig
    ? [chord[0], chord[1], chord[2], chord[0] * 2, chord[1] * 2]
    : [chord[0], chord[1], chord[2], chord[0] * 2];
  notes.forEach((freq, i) => {
    const offset = i * 0.022;
    if (isBig && i >= 3) {
      playFmTone(ctx, router, freq, now + offset, 0.42, 0.062, 2, true);
    } else {
      playSynthNote(ctx, router, freq, now + offset, isBig ? 0.38 : 0.28, 'triangle', 0.065, 4400, undefined, true);
    }
  });
}

export function playCardHitCueSfx(ctx: AudioContext, router: SynthOutputRouter, cue: CardHitCue): void {
  const now = ctx.currentTime;
  if (cue.kind === 'critical') {
    playKick(ctx, router, now, 0.12, true);
    playSynthNote(ctx, router, 293.66, now, 0.14, 'sawtooth', 0.06, 2600, undefined, true);
    playSynthNote(ctx, router, 880.0, now + 0.04, 0.18, 'triangle', 0.06, undefined, undefined, true);
    playNoiseHit(ctx, router, now, 0.09, 4500, 0.038, true);
  } else if (cue.kind === 'max') {
    playNoiseHit(ctx, router, now, 0.11, 5200, 0.038, true);
    playFmTone(ctx, router, 523.25, now, 0.12, 0.065, 2, true);
    playFmTone(ctx, router, 1046.5, now + 0.06, 0.2, 0.07, 2, true);
  } else if (cue.kind === 'sync') {
    playNoiseHit(ctx, router, now, 0.04, 6500, 0.025, true);
    playSynthNote(ctx, router, 523.25, now, 0.08, 'sine', 0.06, undefined, undefined, true);
    playSynthNote(ctx, router, 783.99, now + 0.03, 0.11, 'triangle', 0.055, undefined, undefined, true);
  } else if (cue.kind === 'boost') {
    playSynthNote(ctx, router, 440.0, now, 0.09, 'triangle', 0.06, undefined, undefined, true);
    playSynthNote(ctx, router, 659.25, now + 0.03, 0.12, 'triangle', 0.06, undefined, undefined, true);
  } else {
    playKick(ctx, router, now, 0.075, true);
    playSynthNote(ctx, router, 329.63, now, 0.09, 'triangle', 0.065, undefined, undefined, true);
  }
}

export function playEnemyGlitchSfx(ctx: AudioContext, router: SynthOutputRouter): void {
  const now = ctx.currentTime;
  playSynthNote(ctx, router, 210, now, 0.16, 'sawtooth', 0.06, 900, 95, true);
  playNoiseHit(ctx, router, now + 0.02, 0.12, 2200, 0.045, true);
}

export function playJudgementStingerSfx(
  ctx: AudioContext,
  router: SynthOutputRouter,
  presetId: LivePresetId,
  rank: JudgementRank,
): void {
  const now = ctx.currentTime;
  const chord = LIVE_BGM_PRESETS[presetId].synthChords[0]!;
  if (rank === 'ALL PERFECT!!') {
    playNoiseHit(ctx, router, now, 0.34, 4200, 0.065, true);
    [chord[0], chord[1], chord[2], chord[0] * 2, chord[2] * 2].forEach((f, idx) =>
      playFmTone(ctx, router, f, now + idx * 0.028, 0.46, 0.06, 2, true),
    );
  } else if (rank === 'PERFECT!') {
    playNoiseHit(ctx, router, now, 0.22, 4600, 0.05, true);
    [chord[0], chord[1], chord[2], chord[0] * 2].forEach((f, idx) =>
      playSynthNote(ctx, router, f, now + idx * 0.024, 0.34, 'triangle', 0.06, undefined, undefined, true),
    );
  } else if (rank === 'GREAT') {
    playSynthNote(ctx, router, chord[1], now, 0.2, 'triangle', 0.06, undefined, undefined, true);
    playSynthNote(ctx, router, chord[2], now + 0.03, 0.24, 'sine', 0.06, undefined, undefined, true);
  } else {
    playSynthNote(ctx, router, chord[0], now, 0.16, 'triangle', 0.055, undefined, undefined, true);
    playSynthNote(ctx, router, chord[2], now + 0.04, 0.2, 'sine', 0.05, undefined, undefined, true);
  }
}
