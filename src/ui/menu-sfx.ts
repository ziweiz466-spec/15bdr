/**
 * 通用菜单按钮音效与绑定（悬停轻刻 / 按下“出牌”拍击 / 确认上扬）
 * 挂载 masterAudioBus，遵守全局静音。用法：bindMenuButtons(root) 自动处理 `.menu-btn`。
 */
import { masterAudioBus } from './audio-bus';

function tone(freq: number, dur: number, type: OscillatorType, peak: number, delay = 0, freqEnd?: number): void {
  const ctx = masterAudioBus.ensureContext();
  const dest = masterAudioBus.getSfxInput() ?? ctx?.destination;
  if (!ctx || !dest) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + Math.min(0.012, dur * 0.3));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g);
  g.connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function noiseBurst(dur: number, peak: number, hz: number): void {
  const ctx = masterAudioBus.ensureContext();
  const dest = masterAudioBus.getSfxInput() ?? ctx?.destination;
  if (!ctx || !dest || typeof ctx.createBuffer !== 'function') return;
  const rate = ctx.sampleRate || 44100;
  const len = Math.max(1, Math.floor(rate * dur));
  const buf = ctx.createBuffer(1, len, rate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = peak;
  if (typeof ctx.createBiquadFilter === 'function') {
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hz;
    src.connect(f);
    f.connect(g);
  } else {
    src.connect(g);
  }
  g.connect(dest);
  src.start();
}

export function playMenuHoverSfx(): void {
  tone(1320, 0.04, 'triangle', 0.025, 0, 1760);
}

/** 按下：类出牌的“啪”——纸牌拍击噪声 + 低频重击 + 上扬确认音 */
export function playMenuPressSfx(): void {
  noiseBurst(0.09, 0.14, 1800);
  tone(160, 0.14, 'sine', 0.16, 0, 60);
  tone(587.33, 0.09, 'triangle', 0.06, 0.04);
  tone(880, 0.16, 'sine', 0.07, 0.09);
}

export function playMenuBackSfx(): void {
  noiseBurst(0.06, 0.08, 1400);
  tone(330, 0.12, 'triangle', 0.07, 0, 200);
}

/** 为容器内所有 `.menu-btn` 绑定悬停/按下音效与按下动画（`data-sfx="back"` 使用返回音） */
export function bindMenuButtons(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('.menu-btn').forEach((btn) => {
    btn.addEventListener('pointerenter', () => { if (!(btn as HTMLButtonElement).disabled) playMenuHoverSfx(); });
    btn.addEventListener('focus', () => playMenuHoverSfx());
    btn.addEventListener('pointerdown', () => {
      if ((btn as HTMLButtonElement).disabled) return;
      if (btn.dataset.sfx === 'back') playMenuBackSfx(); else playMenuPressSfx();
      btn.classList.remove('is-pressed');
      void btn.offsetWidth;
      btn.classList.add('is-pressed');
    });
  });
}
