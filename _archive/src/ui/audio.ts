import type { CardColor } from '../game/data/types';

const STORAGE_KEY = 'fifteen-yuan-band.muted';
const PENTATONIC = [261.63, 293.66, 329.63, 392.0, 440.0];

let context: AudioContext | null = null;
let muted = readMuted();

function readMuted(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(value: boolean): void {
  muted = value;
  try {
    window.localStorage.setItem(STORAGE_KEY, value ? '1' : '0');
  } catch {
    // 忽略隐私模式下不可写的存储。
  }
}

function audio(): AudioContext | null {
  if (muted || navigator.webdriver) return null;
  if (!context) {
    const Ctor = window.AudioContext;
    if (!Ctor) return null;
    context = new Ctor();
  }
  if (context.state === 'suspended') void context.resume();
  return context;
}

function tone(freq: number, duration: number, type: OscillatorType, volume: number, delay = 0, detune = 0): void {
  const ctx = audio();
  if (!ctx) return;
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  osc.detune.setValueAtTime(detune, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

/** 出牌：红=低沉拨弦，蓝=清脆风铃，黄=明亮琴键，无色=短促气声。 */
export function playCardSound(color: CardColor): void {
  if (color === 'red') {
    tone(164.81, 0.12, 'triangle', 0.035);
    tone(220, 0.08, 'sine', 0.018, 0.01);
  } else if (color === 'blue') {
    tone(880, 0.14, 'sine', 0.025);
    tone(1318.5, 0.1, 'sine', 0.014, 0.012);
  } else if (color === 'yellow') {
    tone(659.25, 0.11, 'triangle', 0.03);
    tone(987.77, 0.08, 'sine', 0.012, 0.008);
  } else {
    tone(392, 0.07, 'sine', 0.018);
  }
}

/** 1→5 顺位：五声音阶逐级上行；高倍率时叠加明亮和弦。 */
export function playSettleStep(index: number, multiplier: number): void {
  const note = PENTATONIC[index % PENTATONIC.length]!;
  tone(note, 0.15, 'triangle', 0.026);
  if (multiplier >= 1.2) {
    tone(note * 1.5, 0.18, 'sine', 0.012, 0.01);
    tone(note * 2, 0.18, 'sine', 0.008, 0.02);
  }
}

export function playEnemySound(): void {
  tone(82.41, 0.16, 'sawtooth', 0.025);
  tone(61.74, 0.2, 'triangle', 0.018, 0.02);
}

/** 计分数字滚动的极轻滴答，约为出牌音的一半音量。 */
export function playTickSound(): void {
  tone(1046.5, 0.035, 'square', 0.005);
  tone(1318.5, 0.025, 'sine', 0.003, 0.006);
}

/** 倍率生效：独立的上扬和弦/风铃，不与得分 Tick 混用。 */
export function playMultiplierSound(): void {
  [659.25, 830.61, 987.77].forEach((freq, index) => {
    tone(freq, 0.32, 'sine', 0.022, index * 0.055);
    tone(freq * 2, 0.2, 'triangle', 0.007, index * 0.055);
  });
}

/** 不可出牌：短促低闷响，不刺耳。 */
export function playBlockedSound(): void {
  tone(100, 0.1, 'sine', 0.03);
  tone(72, 0.13, 'triangle', 0.016, 0.01);
}

export function playClearSound(): void {
  [523.25, 659.25, 783.99, 1046.5].forEach((freq, index) => {
    tone(freq, 0.28, 'sine', 0.025, index * 0.09);
    tone(freq * 2, 0.18, 'triangle', 0.008, index * 0.09);
  });
}

/** 选人翻牌揭晓：短促、明亮的上行三和弦。 */
export function playRevealSound(): void {
  [523.25, 659.25, 783.99].forEach((freq, index) => {
    tone(freq, 0.24, 'triangle', 0.022, index * 0.055);
    tone(freq * 2, 0.16, 'sine', 0.008, index * 0.055);
  });
}

export function createAudioToggle(): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'audio-toggle';
  button.title = '音效开关';
  button.setAttribute('aria-label', '音效开关');
  const paint = (): void => {
    button.textContent = muted ? '静' : '♪';
    button.classList.toggle('is-muted', muted);
    button.setAttribute('aria-pressed', muted ? 'true' : 'false');
  };
  paint();
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    setMuted(!muted);
    paint();
    if (!muted) playCardSound('blue');
  });
  return button;
}

export function installAudioToggle(): void {
  if (document.querySelector('.audio-toggle')) return;
  document.body.append(createAudioToggle());
}

