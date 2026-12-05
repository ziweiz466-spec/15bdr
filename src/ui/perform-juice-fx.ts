/**
 * V4.5 Live 视听 2.2 物理打击、夜场压暗与倍率冲击波视效引擎
 * 负责：夜场压暗 40%、分批弧线音符弹（不归零角色分 + 280–320ms 弧线飞行 + 靶心火花）、
 *       +X 青蓝光束 / ×X 金紫冲击波 + 45ms Hit-stop / 慢热锁罩弹开
 */
import type { ScoreStep } from '../game/battle-types';
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import { getOrCreatePerformFxLayer, retriggerPerformClass } from './perform-finale-fx';
import type { MultBurstKind } from './perform-timeline';

export { ejectBackstagePerformCardFx, spawnFinalSurgeBeam, triggerOverkillCelebration } from './perform-finale-fx';

function waitMs(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, Math.max(0, Math.round(ms))));
}

/** 同步舞台氛围模式（起拍进入夜场压暗 40% / Solo 叠加压暗 / Tier 4 霓虹边框 / 演完回亮） */
export function syncStageBackdropMode(
  root: HTMLElement,
  mode: 'idle' | 'countin' | 'perform' | 'solo' | 'overkill',
): void {
  const vp = root.querySelector<HTMLElement>('.battle-stage-viewport');
  if (!vp) return;
  vp.classList.toggle('is-live-night', mode !== 'idle');
  vp.classList.toggle('is-live-countin', mode === 'countin');
  vp.classList.toggle('is-solo-dim', mode === 'solo');
  vp.classList.toggle('is-overkill-neon', mode === 'overkill');
}

/** 在指定坐标爆出一簇命中火花粒子 */
export function spawnImpactSparks(x: number, y: number, color: string, count = 6, spread = 42): void {
  const layer = getOrCreatePerformFxLayer();
  for (let i = 0; i < count; i += 1) {
    const sp = document.createElement('span');
    sp.className = 'fx-hit-spark';
    const angle = (360 / count) * i + (i % 2 ? 17 : -11);
    const dist = spread * (0.65 + (i % 3) * 0.25);
    sp.style.left = `${x}px`;
    sp.style.top = `${y}px`;
    sp.style.setProperty('--sp-color', color);
    sp.style.setProperty('--sp-rot', `${angle}deg`);
    sp.style.setProperty('--sp-dist', `${Math.round(dist)}px`);
    layer.appendChild(sp);
    window.setTimeout(() => sp.remove(), 340);
  }
}

export interface MemberVolleyOptions {
  memberId: string;
  orbCount: number;
  fireMs: number;
  orbFlightMs: number;
  juiceTier: 1 | 2 | 3;
  isSolo: boolean;
  speed: SpeedMode;
  isSkipped?: () => boolean;
  onFirstHit?: () => void;
}

/** 阶段 2：角色出列连发弧线音符球（保持角色数值常亮不归零），首球命中触发单焦点 base 滚字 */
export async function playMemberVolleyFx(root: HTMLElement, opts: MemberVolleyOptions): Promise<void> {
  const cardEl = root.querySelector<HTMLElement>(
    `#stage-members .member-col[data-member-id="${CSS.escape(opts.memberId)}"] .album-card`,
  );
  const basePill = root.querySelector<HTMLElement>('.fc-pill.base');
  const boardEl = root.querySelector<HTMLElement>('.formula-hanging');

  if (opts.isSkipped?.() || !cardEl || !basePill || typeof cardEl.animate !== 'function') {
    opts.onFirstHit?.();
    return;
  }

  const count = Math.max(1, opts.orbCount);
  const flightMs = Math.max(45, opts.orbFlightMs);
  const staggerMs = count > 1 ? Math.max(0, opts.fireMs - flightMs) / (count - 1) : 0;

  const layer = getOrCreatePerformFxLayer();
  const from = cardEl.getBoundingClientRect();
  const to = basePill.getBoundingClientRect();
  const sx = from.left + from.width / 2, sy = from.top + from.height * 0.42;
  const tx = to.left + to.width / 2, ty = to.top + to.height / 2;
  const dx = tx - sx, dy = ty - sy;
  const accent = getComputedStyle(cardEl).getPropertyValue('--m-color').trim() || '#ff335c';
  const noteGlyphs = ['♪', '♫', '♬'];

  let landed = 0;
  let firstHitFired = false;
  const triggerFirstHit = () => {
    if (firstHitFired) return;
    firstHitFired = true;
    opts.onFirstHit?.();
  };

  const promises: Promise<void>[] = [];
  for (let i = 0; i < count; i += 1) {
    promises.push(new Promise<void>((resolve) => {
      window.setTimeout(() => {
        if (opts.isSkipped?.()) { triggerFirstHit(); resolve(); return; }
        retriggerPerformClass(cardEl, opts.isSolo ? 'fx-card-recoil-heavy' : 'fx-card-recoil');

        const orb = document.createElement('div');
        orb.className = `fx-note-orb tier-${opts.juiceTier}${opts.isSolo ? ' is-solo' : ''}`;
        orb.textContent = noteGlyphs[i % noteGlyphs.length]!;
        orb.style.left = `${sx - 11}px`;
        orb.style.top = `${sy - 11}px`;
        orb.style.setProperty('--orb-color', opts.isSolo ? '#d9f926' : accent);
        layer.appendChild(orb);

        const fan = count <= 1 ? 0 : (i / (count - 1) - 0.5) * (opts.isSolo ? 104 : 68);
        const arcLift = -54 - (i % 3) * 18;
        const anim = orb.animate(
          [
            { transform: 'translate(0px, 0px) scale(0.62) rotate(-14deg)', opacity: 0.96 },
            { transform: `translate(${dx * 0.44 + fan}px, ${dy * 0.44 + arcLift}px) scale(${opts.isSolo ? 1.4 : 1.24}) rotate(12deg)`, opacity: 1, offset: 0.46 },
            { transform: `translate(${dx}px, ${dy}px) scale(0.76) rotate(24deg)`, opacity: 0.5 },
          ],
          { duration: flightMs, easing: 'cubic-bezier(0.22, 0.85, 0.3, 1)', fill: 'forwards' },
        );

        const finishOrb = () => {
          orb.remove();
          landed += 1;
          triggerFirstHit();
          if (!opts.isSkipped?.()) {
            sound.playCoinPop(landed - 1, count, opts.isSolo, 0);
            retriggerPerformClass(basePill, 'fx-pill-absorb');
            retriggerPerformClass(boardEl, opts.isSolo ? 'fx-board-hit-heavy' : 'fx-board-hit');
            if (opts.speed < 5 && (landed === count || landed % (opts.isSolo ? 2 : 1) === 0)) {
              spawnImpactSparks(tx, ty, opts.isSolo ? '#d9f926' : '#38bdf8', opts.isSolo ? 6 : 4, opts.isSolo ? 48 : 34);
            }
          }
          resolve();
        };
        anim.onfinish = finishOrb;
        anim.oncancel = finishOrb;
      }, Math.round(i * staggerMs));
    }));
  }
  await Promise.all(promises);
  triggerFirstHit();
}

/** 阶段 3：倍率/固定分/敌人干扰光束（支持 ×X 45ms Hit-stop 与慢热锁罩弹开） */
export async function playMultBurstFx(
  root: HTMLElement,
  step: ScoreStep,
  kind: MultBurstKind,
  juiceTier: 1 | 2 | 3,
  hitStopMs: number,
  speed: SpeedMode,
  onImpact: () => void,
  opts?: {
    blockedBySlowStart?: boolean;
    isSkipped?: () => boolean;
    sourceElOverride?: HTMLElement | null;
    flightMsOverride?: number;
  },
): Promise<void> {
  if (opts?.isSkipped?.()) { onImpact(); return; }

  const fromEl = opts?.sourceElOverride ?? resolveStepSourceEl(root, step);
  const targetSel = kind === 'flat_bonus' || kind === 'enemy' ? '.fc-pill.base' : '.fc-pill.mult';
  const targetEl = root.querySelector<HTMLElement>(targetSel);
  const defaultFlightMs = speed >= 5 ? 36 : speed === 2 ? 110 : 175;
  const flightMs = Math.max(24, Math.round(opts?.flightMsOverride ?? defaultFlightMs));

  if (fromEl && targetEl && typeof fromEl.animate === 'function') {
    const from = fromEl.getBoundingClientRect();
    const to = targetEl.getBoundingClientRect();
    const sx = from.left + from.width / 2, sy = from.top + from.height / 2;
    const tx = to.left + to.width / 2, ty = to.top + to.height / 2;
    const angle = (Math.atan2(ty - sy, tx - sx) * 180) / Math.PI;
    const dist = Math.hypot(tx - sx, ty - sy);

    const beam = document.createElement('div');
    beam.className = `fx-mult-beam is-${kind} tier-${juiceTier}${opts?.blockedBySlowStart ? ' is-blocked' : ''}`;
    beam.style.left = `${sx}px`;
    beam.style.top = `${sy}px`;
    beam.style.width = `${Math.max(40, dist)}px`;
    getOrCreatePerformFxLayer().appendChild(beam);

    const anim = beam.animate(
      [
        { transform: `translateY(-50%) rotate(${angle}deg) scaleX(0.12)`, opacity: 0.95 },
        { transform: `translateY(-50%) rotate(${angle}deg) scaleX(1.02)`, opacity: 1, offset: 0.72 },
        { transform: `translateY(-50%) rotate(${angle}deg) scaleX(1.06)`, opacity: 0 },
      ],
      { duration: flightMs, easing: 'cubic-bezier(0.18, 0.9, 0.25, 1)', fill: 'forwards' },
    );
    await new Promise<void>((r) => {
      const done = () => { beam.remove(); r(); };
      anim.onfinish = done;
      anim.oncancel = done;
    });
  } else {
    await waitMs(Math.round(flightMs * 0.5));
  }

  if (opts?.blockedBySlowStart) {
    if (targetEl && speed < 5) {
      const r = targetEl.getBoundingClientRect();
      spawnImpactSparks(r.left + r.width / 2, r.top + r.height / 2, '#94a3b8', 7, 46);
    }
    onImpact();
    return;
  }

  if (kind === 'mul_mult' && hitStopMs > 0 && !opts?.isSkipped?.()) {
    sound.playSubBassHit(juiceTier >= 3 ? 'heavy' : 'medium', Math.max(130, hitStopMs + 100));
    const vp = root.querySelector<HTMLElement>('.battle-stage-viewport');
    vp?.classList.add('fx-hit-stop');
    spawnShockwaveRing(targetEl, juiceTier >= 3 ? '#d9f926' : '#ff335c');
    await waitMs(hitStopMs);
    vp?.classList.remove('fx-hit-stop');
  }

  onImpact();

  const freshTarget = root.querySelector<HTMLElement>(targetSel);
  const freshBoard = root.querySelector<HTMLElement>('.formula-hanging');
  retriggerPerformClass(freshTarget, 'fx-pill-absorb');
  retriggerPerformClass(freshBoard, kind === 'mul_mult' ? 'fx-board-hit-heavy' : 'fx-board-hit');
  if (freshTarget && speed < 5 && !opts?.isSkipped?.()) {
    const r = freshTarget.getBoundingClientRect();
    const color =
      kind === 'mul_mult'
        ? '#d9f926'
        : kind === 'add_mult'
          ? '#ff335c'
          : kind === 'enemy'
            ? '#a855f7'
            : '#1890ff';
    spawnImpactSparks(r.left + r.width / 2, r.top + r.height / 2, color, kind === 'mul_mult' ? 8 : 5, kind === 'mul_mult' ? 56 : 36);
  }
}

function spawnShockwaveRing(targetEl: HTMLElement | null, color: string): void {
  if (!targetEl) return;
  const r = targetEl.getBoundingClientRect();
  const ring = document.createElement('div');
  ring.className = 'fx-shockwave-ring';
  ring.style.left = `${r.left + r.width / 2}px`;
  ring.style.top = `${r.top + r.height / 2}px`;
  ring.style.setProperty('--ring-color', color);
  getOrCreatePerformFxLayer().appendChild(ring);
  window.setTimeout(() => ring.remove(), 340);
}

function resolveStepSourceEl(root: HTMLElement, step: ScoreStep): HTMLElement | null {
  if (step.block === 'backstage') {
    return root.querySelector<HTMLElement>(`#backstage-panel [data-bs-uid="${CSS.escape(step.sourceId)}"] .pocket-card`)
      ?? root.querySelector<HTMLElement>('#backstage-panel');
  }
  if (step.block === 'hand') {
    return root.querySelector<HTMLElement>(`#hand-panel [data-card-uid="${CSS.escape(step.sourceId)}"]`)
      ?? root.querySelector<HTMLElement>('#hand-panel');
  }
  if (step.block === 'members') {
    return root.querySelector<HTMLElement>(`#stage-members .member-col[data-member-id="${CSS.escape(step.sourceId)}"] .album-card`);
  }
  if (step.block === 'enemy') return root.querySelector<HTMLElement>('#enemy-panel');
  return root.querySelector<HTMLElement>(`#battle-relic-bar [data-relic-id="${CSS.escape(step.sourceId)}"]`);
}
