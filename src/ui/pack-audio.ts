/**
 * P3-8d TCG 拆包分层 WebAudio 合成音效（撕封铝箔 → 聚能爆光 → 逐张翻卡 → 稀有闪音 → 收入确认）
 * 统一挂载 masterAudioBus，遵守全局静音设置。
 */
import { masterAudioBus } from './audio-bus';

export type PackGrade = 'normal' | 'high' | 'super';

function playTone(freq: number, dur: number, type: OscillatorType, peak: number, delay = 0, freqEnd?: number): void {
  const ctx = masterAudioBus.ensureContext();
  const dest = masterAudioBus.getSfxInput() ?? ctx?.destination;
  if (!ctx || !dest) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (freqEnd && freqEnd > 0) osc.frequency.exponentialRampToValueAtTime(freqEnd, now + dur);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), now + Math.min(0.015, dur * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(now);
  osc.stop(now + dur + 0.02);
}

/** 1. 撕开铝箔包装的“嘶啦”滤波噪扫频 + 封口弹开音 */
export function playPackTearSfx(grade: PackGrade = 'normal'): void {
  const ctx = masterAudioBus.ensureContext();
  const dest = masterAudioBus.getSfxInput() ?? ctx?.destination;
  if (!ctx || !dest) return;

  const now = ctx.currentTime;
  const dur = grade === 'super' ? 0.28 : 0.21;
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sampleRate * dur));

  if (typeof ctx.createBuffer === 'function' && typeof ctx.createBufferSource === 'function') {
    const buf = ctx.createBuffer(1, length, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      const env = Math.sin((i / length) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(grade === 'super' ? 0.16 : 0.12, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    if (typeof ctx.createBiquadFilter === 'function') {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.setValueAtTime(2.6, now);
      bp.frequency.setValueAtTime(900, now);
      bp.frequency.exponentialRampToValueAtTime(3800, now + dur);
      src.connect(bp);
      bp.connect(gain);
    } else {
      src.connect(gain);
    }
    gain.connect(dest);
    src.start(now);
  }

  // 聚能上行滑音 + 爆光冲击
  playTone(260, 0.2, 'triangle', 0.075, 0.06, grade === 'super' ? 920 : 660);
  playTone(grade === 'super' ? 110 : 95, 0.22, 'sine', 0.14, 0.22, 42);
  if (grade === 'super') {
    playTone(523.25, 0.24, 'triangle', 0.07, 0.22);
    playTone(783.99, 0.28, 'sine', 0.075, 0.26);
    playTone(1046.5, 0.34, 'sine', 0.08, 0.3);
  } else if (grade === 'high') {
    playTone(440, 0.2, 'triangle', 0.065, 0.22);
    playTone(659.25, 0.26, 'sine', 0.07, 0.26);
  }
}

/** 2. 逐张翻卡音效（高稀有/工艺卡叠加清亮和弦闪音） */
export function playPackCardFlipSfx(index: number, highlight: 'none' | 'high' | 'super' = 'none', delaySec = 0): void {
  const baseScale = [392, 493.88, 587.33, 659.25];
  const root = baseScale[index % baseScale.length] ?? 493.88;
  playTone(root * 0.85, 0.07, 'triangle', 0.06, delaySec, root * 1.15);

  if (highlight === 'super') {
    playTone(880, 0.2, 'sine', 0.08, delaySec + 0.04);
    playTone(1318.5, 0.28, 'triangle', 0.075, delaySec + 0.08);
    playTone(1760, 0.34, 'sine', 0.065, delaySec + 0.12);
  } else if (highlight === 'high') {
    playTone(783.99, 0.18, 'sine', 0.065, delaySec + 0.04);
    playTone(1174.66, 0.22, 'triangle', 0.055, delaySec + 0.07);
  }
}

/** 3. 招募或确认结算完成的清脆双音 */
export function playPackClaimSfx(): void {
  playTone(587.33, 0.09, 'triangle', 0.075, 0);
  playTone(880, 0.18, 'sine', 0.085, 0.055);
}
