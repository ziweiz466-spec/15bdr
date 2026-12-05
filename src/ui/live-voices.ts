/**
 * P2-5b 合奏音色合成原语与 6 轨分步渲染器
 * 涵盖 3 种新音色：FM 电钢/暖铃（City Pop）、Detuned SuperSaw/管风琴（EDM/Gothic）、和风拨弦（Wafu Rock）。
 */
import type { LiveBgmPreset, TrackVoiceVariant } from './live-presets';
import type { InstrumentTrackId, IntensityTier } from './live-rhythm';

export interface ActiveTrackEntry {
  tier: IntensityTier;
  variant: TrackVoiceVariant;
}

export interface SynthOutputRouter {
  getDest(ctx: AudioContext, isSfx: boolean): AudioNode;
  getNoiseBuffer(ctx: AudioContext): AudioBuffer;
}

export function playSynthNote(
  ctx: AudioContext,
  router: SynthOutputRouter,
  freq: number,
  time: number,
  dur: number,
  type: OscillatorType,
  peak: number,
  filterHz?: number,
  slideToHz?: number,
  isSfx = false,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, time);
  if (slideToHz) osc.frequency.exponentialRampToValueAtTime(slideToHz, time + dur * 0.85);
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), time + Math.min(0.012, dur * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
  if (filterHz && typeof ctx.createBiquadFilter === 'function') {
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(filterHz, time);
    osc.connect(flt);
    flt.connect(gain);
  } else {
    osc.connect(gain);
  }
  gain.connect(router.getDest(ctx, isSfx));
  osc.start(time);
  osc.stop(time + dur + 0.02);
}

/** 新音色 1：FM 电钢 / Rhodes 暖铃音 */
export function playFmTone(
  ctx: AudioContext,
  router: SynthOutputRouter,
  freq: number,
  time: number,
  dur: number,
  peak: number,
  modRatio = 2,
  isSfx = false,
): void {
  const car = ctx.createOscillator();
  const mod = ctx.createOscillator();
  const modGain = ctx.createGain();
  const out = ctx.createGain();
  car.type = 'sine';
  mod.type = 'sine';
  car.frequency.setValueAtTime(freq, time);
  mod.frequency.setValueAtTime(freq * modRatio, time);
  modGain.gain.setValueAtTime(freq * 0.8, time);
  modGain.gain.exponentialRampToValueAtTime(1, time + dur * 0.65);
  out.gain.setValueAtTime(0.0001, time);
  out.gain.linearRampToValueAtTime(peak, time + 0.008);
  out.gain.exponentialRampToValueAtTime(0.0001, time + dur);
  mod.connect(modGain);
  modGain.connect(car.frequency);
  car.connect(out);
  out.connect(router.getDest(ctx, isSfx));
  mod.start(time);
  car.start(time);
  mod.stop(time + dur + 0.02);
  car.stop(time + dur + 0.02);
}

/** 新音色 2：双失谐 SuperSaw / 厚重管风琴堆叠 */
export function playDetunedStack(
  ctx: AudioContext,
  router: SynthOutputRouter,
  freq: number,
  time: number,
  dur: number,
  peak: number,
  filterHz: number,
  type: OscillatorType = 'sawtooth',
): void {
  playSynthNote(ctx, router, freq * 0.996, time, dur, type, peak * 0.56, filterHz);
  playSynthNote(ctx, router, freq * 1.004, time, dur, type, peak * 0.56, filterHz);
}

/** 新音色 3：和风拨弦 Pluck（三味线 / 筝） */
export function playPluckedTone(
  ctx: AudioContext,
  router: SynthOutputRouter,
  freq: number,
  time: number,
  dur: number,
  peak: number,
): void {
  playSynthNote(ctx, router, freq * 1.03, time, Math.min(dur, 0.24), 'triangle', peak * 1.15, 2900, freq);
  playSynthNote(ctx, router, freq * 2, time, Math.min(dur * 0.45, 0.09), 'sine', peak * 0.45, 3600);
}

export function playKick(ctx: AudioContext, router: SynthOutputRouter, time: number, gainPeak: number, isSfx = false): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(140, time);
  osc.frequency.exponentialRampToValueAtTime(42, time + 0.11);
  gain.gain.setValueAtTime(gainPeak, time);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
  osc.connect(gain);
  gain.connect(router.getDest(ctx, isSfx));
  osc.start(time);
  osc.stop(time + 0.16);
}

export function playNoiseHit(
  ctx: AudioContext,
  router: SynthOutputRouter,
  time: number,
  dur: number,
  hpHz: number,
  gainPeak: number,
  isSfx = false,
): void {
  const src = ctx.createBufferSource();
  src.buffer = router.getNoiseBuffer(ctx);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainPeak, time);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
  if (typeof ctx.createBiquadFilter === 'function') {
    const flt = ctx.createBiquadFilter();
    flt.type = 'highpass';
    flt.frequency.setValueAtTime(hpHz, time);
    src.connect(flt);
    flt.connect(gain);
  } else {
    src.connect(gain);
  }
  gain.connect(router.getDest(ctx, isSfx));
  src.start(time);
  src.stop(time + dur + 0.02);
}

function variantMult(variant?: TrackVoiceVariant): number {
  return variant === 'harmony_oct' ? 2 : variant === 'harmony_fifth' ? 1.5 : 1;
}

function renderMelodicVoice(ctx: AudioContext, router: SynthOutputRouter, preset: LiveBgmPreset, freq: number, t: number, dur: number, peak: number): void {
  if (preset.timbre === 'rhodes_fm') playFmTone(ctx, router, freq, t, dur, peak);
  else if (preset.timbre === 'koto_pluck') playPluckedTone(ctx, router, freq, t, dur, peak);
  else if (preset.timbre === 'supersaw' || preset.timbre === 'gothic_organ') {
    playDetunedStack(ctx, router, freq, t, dur, peak * 0.82, 3000, preset.timbre === 'gothic_organ' ? 'triangle' : 'sawtooth');
  } else {
    playSynthNote(ctx, router, freq, t, dur, 'triangle', peak, 2800);
  }
}

/** 渲染单个 16 分音符步进：支持 35% 常驻底衬 + 6 轨渐进叠轨 */
export function renderLiveStep(
  ctx: AudioContext,
  router: SynthOutputRouter,
  preset: LiveBgmPreset,
  isBackingOnly: boolean,
  activeTracks: ReadonlyMap<InstrumentTrackId, ActiveTrackEntry>,
  step: number,
  t: number,
  d: number,
): void {
  const bar = Math.floor(step / 16) % 4;
  const inBar = step % 16;
  const root = preset.bassRoots[bar]!;
  const power = preset.guitarPower[bar]!;
  const chord = preset.synthChords[bar]!;

  // 0 轨常驻底衬（温润底鼓 + 轻闭镲 + 贝斯底铺）
  if (preset.kickSteps.includes(inBar) && (inBar === 0 || inBar === 8 || !isBackingOnly)) {
    playKick(ctx, router, t, isBackingOnly ? 0.075 : 0.085);
  }
  if (inBar % 4 === 2) playNoiseHit(ctx, router, t, 0.03, 6400, 0.018);
  if (isBackingOnly && (inBar === 0 || inBar === 8)) {
    playSynthNote(ctx, router, root, t, d * 3.4, 'triangle', 0.09, 320);
    if (preset.timbre === 'rhodes_fm' && inBar === 0) playFmTone(ctx, router, chord[0], t, d * 5.2, 0.03);
  }

  const bass = activeTracks.get('bass');
  if (bass) {
    const m = variantMult(bass.variant);
    if (bass.tier === 1 && inBar % 4 === 0) playSynthNote(ctx, router, root * m, t, d * 2.6, 'triangle', 0.1, 380);
    else if (bass.tier === 2 && inBar % 2 === 0) playSynthNote(ctx, router, (inBar % 4 === 2 ? root * 2 : root) * m, t, d * 1.5, 'sawtooth', 0.08, 500);
    else if (bass.tier === 3) playSynthNote(ctx, router, (inBar % 4 === 3 ? root * 1.5 : inBar % 2 === 1 ? root * 2 : root) * m, t, d * 0.9, 'sawtooth', 0.085, 650);
  }

  const drum = activeTracks.get('drums');
  if (drum) {
    if (preset.kickSteps.includes(inBar) || (drum.tier === 3 && inBar === 14)) playKick(ctx, router, t, drum.tier === 3 ? 0.13 : 0.105);
    if (preset.snareSteps.includes(inBar) || (drum.tier === 3 && (inBar === 14 || inBar === 15))) {
      playNoiseHit(ctx, router, t, 0.085, 1600, drum.tier === 3 ? 0.07 : 0.055);
      playSynthNote(ctx, router, 190, t, 0.06, 'triangle', 0.06, undefined, 110);
    }
    if (drum.tier >= 2 && inBar % 2 === 0) playNoiseHit(ctx, router, t, 0.038, 7200, 0.025);
  }

  const vocal = activeTracks.get('vocal');
  if (vocal) {
    const f = preset.vocalLine[bar]![Math.floor(inBar / 2)]! * variantMult(vocal.variant);
    if (vocal.tier === 1 && inBar % 4 === 0) renderMelodicVoice(ctx, router, preset, f, t, d * 3.0, 0.068);
    else if (vocal.tier >= 2 && inBar % 2 === 0) renderMelodicVoice(ctx, router, preset, vocal.tier === 3 ? f * 1.5 : f, t, d * 1.65, 0.065);
  }

  const rg = activeTracks.get('rhythm_guitar');
  if (rg && ((rg.tier === 1 && (inBar === 0 || inBar === 8)) || (rg.tier === 2 && inBar % 2 === 0) || rg.tier === 3)) {
    const len = rg.tier === 1 ? d * 3.2 : rg.tier === 2 ? d * 1.2 : d * 0.85;
    const cut = rg.tier === 3 ? 2800 : 1900;
    const vol = rg.tier === 3 ? 0.05 : 0.042;
    if (preset.timbre === 'rhodes_fm') playFmTone(ctx, router, power[0], t, len * 1.4, vol * 1.1);
    else if (preset.timbre === 'supersaw' || preset.timbre === 'gothic_organ') playDetunedStack(ctx, router, power[0], t, len, vol, cut);
    else {
      playSynthNote(ctx, router, power[0], t, len, 'sawtooth', vol, cut);
      playSynthNote(ctx, router, power[1], t, len, 'sawtooth', vol * 0.85, cut);
    }
  }

  const lg = activeTracks.get('lead_guitar');
  if (lg) {
    const idx = lg.tier === 3 ? (step + bar * 2) % preset.leadRiff.length : Math.floor(inBar / 2) % preset.leadRiff.length;
    const freq = preset.leadRiff[idx]! * variantMult(lg.variant);
    if ((lg.tier === 1 && (inBar === 2 || inBar === 10)) || (lg.tier === 2 && inBar % 2 === 0) || lg.tier === 3) {
      if (preset.timbre === 'koto_pluck') playPluckedTone(ctx, router, freq, t, d * 1.2, 0.055);
      else if (preset.timbre === 'supersaw') playDetunedStack(ctx, router, freq, t, d * 1.1, 0.045, 3600);
      else playSynthNote(ctx, router, freq, t, d * 1.05, 'sawtooth', 0.046, 3600, lg.tier === 3 ? freq * 1.015 : undefined);
    }
  }

  const synth = activeTracks.get('backstage_synth');
  if (synth && (inBar === 0 || (synth.tier >= 2 && inBar === 8))) {
    for (const f of chord) {
      if (preset.timbre === 'rhodes_fm') playFmTone(ctx, router, synth.tier === 3 ? f * 2 : f, t, d * 4.4, 0.03);
      else playSynthNote(ctx, router, synth.tier === 3 ? f * 2 : f, t, d * (synth.tier === 3 ? 5.2 : 4.0), 'sine', 0.032);
    }
    if (synth.tier >= 2 && inBar === 0) playNoiseHit(ctx, router, t, 0.24, 5200, synth.tier === 3 ? 0.055 : 0.035);
  }
}
