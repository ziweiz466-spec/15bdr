/**
 * V6.2 独立互动小游戏 1：街头突击快闪路演（3 拍音游 QTE 弹窗视图）
 */
import type { EventMinigameState } from '../game/run-types';
import { playMinigameSfx } from './minigame-audio';

export type RhythmMgState = Extract<EventMinigameState, { kind: 'rhythm' }>;

export function renderRhythmModalBodyHtml(mg: RhythmMgState, resolved: boolean): string {
  if (resolved || mg.completed) {
    return `
      <div class="mg-panel mg-rhythm-panel" data-testid="mg-rhythm-panel">
        <div class="mg-status-row">
          <span>快闪路演完成 · 命中 <strong>${mg.hits} / 3</strong> 拍</span>
        </div>
      </div>
    `;
  }
  return `
    <div class="mg-panel mg-rhythm-panel" data-testid="mg-rhythm-panel">
      <div class="mg-rhythm-leds">
        <span class="mg-beat-led" data-led="0">BEAT 1</span>
        <span class="mg-beat-led" data-led="1">BEAT 2</span>
        <span class="mg-beat-led" data-led="2">BEAT 3</span>
      </div>
      <div class="mg-rhythm-hud">
        <span id="mg-rhythm-beat-label">准备就绪 · 点击开始或按空格踩准绿区！</span>
        <span id="mg-rhythm-score-label">命中：0 / 3</span>
      </div>
      <div class="mg-rhythm-track" id="mg-rhythm-track">
        <div class="mg-rhythm-zone" style="left:36%;width:28%">
          <span>PERFECT</span>
        </div>
        <div class="mg-rhythm-cursor" id="mg-rhythm-cursor" style="left:0%"></div>
        <div class="mg-rhythm-judge" id="mg-rhythm-judge"></div>
      </div>
      <div class="mg-rhythm-tiers">
        <div class="mg-tier-pill is-top"><b>3/3 完美</b><span>高阶镀膜 + 精选混搭包</span></div>
        <div class="mg-tier-pill"><b>2/3 稳健</b><span>+15 金 + 普通混搭包</span></div>
        <div class="mg-tier-pill is-warn"><b>0–1/3 失误</b><span>下战后台 +1「紧张」</span></div>
      </div>
      <div class="mg-actions">
        <button type="button" class="shell-btn shell-btn-primary mg-cta-lg" id="btn-mg-rhythm-start" data-testid="btn-mg-rhythm-start">
          🥁 开始快闪路演（点击 / 空格踩拍）
        </button>
        <button type="button" class="shell-btn shell-btn-ghost" id="btn-mg-rhythm-leave" data-testid="btn-mg-rhythm-leave">
          婉拒离开（+0 金）
        </button>
      </div>
    </div>
  `;
}

export function bindRhythmModalEvents(
  mount: HTMLElement,
  onResolve: (hits: number, leaveDirectly: boolean) => void,
): () => void {
  const startBtn = mount.querySelector<HTMLButtonElement>('#btn-mg-rhythm-start');
  const leaveBtn = mount.querySelector<HTMLButtonElement>('#btn-mg-rhythm-leave');
  const cursor = mount.querySelector<HTMLElement>('#mg-rhythm-cursor');
  const beatLabel = mount.querySelector<HTMLElement>('#mg-rhythm-beat-label');
  const scoreLabel = mount.querySelector<HTMLElement>('#mg-rhythm-score-label');
  const judgeEl = mount.querySelector<HTMLElement>('#mg-rhythm-judge');
  const leds = Array.from(mount.querySelectorAll<HTMLElement>('[data-led]'));

  let running = false;
  let beatIdx = 0;
  let hits = 0;
  let pos = 0;
  let rafId = 0;
  let lastTs = 0;
  const speeds = [70, 88, 108];

  const showJudge = (text: string, ok: boolean) => {
    if (!judgeEl) return;
    judgeEl.textContent = text;
    judgeEl.className = `mg-rhythm-judge is-show ${ok ? 'is-hit' : 'is-miss'}`;
  };

  const cleanup = () => {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    window.removeEventListener('keydown', onKey);
  };

  const finish = () => {
    cleanup();
    onResolve(hits, false);
  };

  const advanceBeat = (hitOk: boolean) => {
    const led = leds[beatIdx];
    if (led) led.classList.add(hitOk ? 'is-hit' : 'is-miss');
    if (hitOk) {
      hits += 1;
      playMinigameSfx('rhythm_perfect');
      showJudge('PERFECT!', true);
    } else {
      playMinigameSfx('rhythm_miss');
      showJudge('MISS!', false);
    }
    beatIdx += 1;
    if (scoreLabel) scoreLabel.textContent = `命中：${hits} / 3`;
    if (beatIdx >= 3) {
      window.setTimeout(finish, 180);
      running = false;
      return;
    }
    pos = 0;
    if (beatLabel) beatLabel.textContent = `第 ${beatIdx + 1} / 3 拍 · 踩中绿区！`;
    leds[beatIdx]?.classList.add('is-active');
  };

  const registerHit = () => {
    if (!running) return;
    const isHit = pos >= 34 && pos <= 66;
    advanceBeat(isHit);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'Space' || e.key === 'j' || e.key === 'J') {
      e.preventDefault();
      registerHit();
    }
  };

  const tick = (ts: number) => {
    if (!running || !mount.isConnected) {
      cleanup();
      return;
    }
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    pos += (speeds[beatIdx] ?? 90) * dt;
    if (pos >= 100) {
      advanceBeat(false);
      if (!running) return;
    }
    if (cursor) cursor.style.left = `${Math.min(97, pos).toFixed(1)}%`;
    rafId = requestAnimationFrame(tick);
  };

  leaveBtn?.addEventListener('click', () => {
    cleanup();
    onResolve(0, true);
  });

  startBtn?.addEventListener('click', () => {
    if (!running && beatIdx === 0) {
      running = true;
      pos = 0;
      lastTs = 0;
      if (leaveBtn) leaveBtn.disabled = true;
      startBtn.textContent = '⚡ 踩拍！（点击此键 / 按空格）';
      if (beatLabel) beatLabel.textContent = '第 1 / 3 拍 · 踩中绿区！';
      leds[0]?.classList.add('is-active');
      window.addEventListener('keydown', onKey);
      rafId = requestAnimationFrame(tick);
    } else if (running) {
      registerHit();
    }
  });

  return cleanup;
}
