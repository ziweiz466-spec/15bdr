/**
 * V6.2 Layer 2 小游戏轻量 WebAudio 合成音效（受静音偏好控制）
 */
import { loadUserPrefs } from './user-prefs';

export type MinigameSfxKind =
  | 'rhythm_perfect'
  | 'rhythm_miss'
  | 'scratch_foil'
  | 'scratch_good'
  | 'scratch_bust'
  | 'roulette_blank'
  | 'roulette_bang'
  | 'case_place'
  | 'case_zip';

let sharedCtx: AudioContext | null = null;

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined' || loadUserPrefs().muted) return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) sharedCtx = new Ctor();
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  endFreq: number,
  dur: number,
  type: OscillatorType,
  gainVal: number,
  delay = 0,
): void {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + dur);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainVal, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + dur + 0.02);
}

export function playMinigameSfx(kind: MinigameSfxKind): void {
  const ctx = getAudioCtx();
  if (!ctx) return;

  switch (kind) {
    case 'rhythm_perfect':
      playTone(ctx, 523.25, 783.99, 0.14, 'triangle', 0.14);
      playTone(ctx, 1046.5, 1046.5, 0.18, 'sine', 0.1, 0.04);
      break;
    case 'rhythm_miss':
      playTone(ctx, 180, 95, 0.18, 'sawtooth', 0.11);
      break;
    case 'scratch_foil':
      playTone(ctx, 900, 1400, 0.06, 'triangle', 0.08);
      break;
    case 'scratch_good':
      playTone(ctx, 659.25, 987.77, 0.12, 'triangle', 0.12);
      break;
    case 'scratch_bust':
      playTone(ctx, 210, 72, 0.34, 'sawtooth', 0.15);
      break;
    case 'roulette_blank':
      playTone(ctx, 1300, 520, 0.05, 'square', 0.11);
      playTone(ctx, 440, 660, 0.11, 'sine', 0.08, 0.07);
      break;
    case 'roulette_bang':
      playTone(ctx, 150, 38, 0.42, 'sawtooth', 0.22);
      playTone(ctx, 90, 32, 0.36, 'square', 0.16);
      break;
    case 'case_place':
      playTone(ctx, 360, 520, 0.08, 'triangle', 0.11);
      break;
    case 'case_zip':
      playTone(ctx, 440, 880, 0.14, 'triangle', 0.12);
      playTone(ctx, 660, 1180, 0.14, 'sine', 0.1, 0.08);
      break;
  }
}
