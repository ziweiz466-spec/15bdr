/**
 * V4.5 Live 视听 2.1 物理打击与 4 级爽快感视效引擎
 * 负责：分批弧线音符弹（连发后坐力 + 靶心受击闪白/火花 + 原地分段跳分）、
 *       +X 青蓝光束 / ×X 金紫重冲击波 + 45ms Hit-stop、巨型落地光柱 + 彩带音符碎片
 */
import type { ScoreStep } from '../game/battle-types';
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import { formatCompactNumber } from './num-format';
import type { JuiceTier, MultBurstKind } from './perform-timeline';

function getOrCreateFxLayer(): HTMLElement {
  let layer = document.getElementById('battle-fx-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'battle-fx-layer';
    layer.className = 'battle-fx-layer';
    document.body.appendChild(layer);
  }
  return layer;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, Math.max(0, Math.round(ms))));
}

function retriggerClass(el: HTMLElement | null, cls: string): void {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/** 同步舞台氛围模式（起拍微暗 / 正常演奏 / Solo 压暗 25% / Tier 4 破表霓虹边框） */
export function syncStageBackdropMode(
  root: HTMLElement,
  mode: 'idle' | 'countin' | 'perform' | 'solo' | 'overkill',
): void {
  const vp = root.querySelector<HTMLElement>('.battle-stage-viewport');
  if (!vp) return;
  vp.classList.toggle('is-live-countin', mode === 'countin');
  vp.classList.toggle('is-solo-dim', mode === 'solo');
  vp.classList.toggle('is-overkill-neon', mode === 'overkill');
}

/** 在指定坐标爆出一簇命中火花粒子 */
export function spawnImpactSparks(x: number, y: number, color: string, count = 6, spread = 42): void {
  const layer = getOrCreateFxLayer();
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
  memberScore: number;
  startBase: number;
  baseMult: number;
  indepMult: number;
  preTotalScore: number;
  targetScore: number;
  orbCount: number;
  fireMs: number;
  juiceTier: 1 | 2 | 3;
  isSolo: boolean;
  speed: SpeedMode;
}

/** 阶段 2：角色出列连发带拖尾弧线音符球，逐发后坐力 + 命中算分板 base 分段跳涨与爆火花 */
export async function playMemberVolleyFx(root: HTMLElement, opts: MemberVolleyOptions): Promise<void> {
  const cardEl = root.querySelector<HTMLElement>(`#stage-members .member-col[data-member-id="${CSS.escape(opts.memberId)}"] .album-card`);
  const memberScoreEl = root.querySelector<HTMLElement>(`[data-member-score="${CSS.escape(opts.memberId)}"]`);
  const basePill = root.querySelector<HTMLElement>('.fc-pill.base');
  const baseNumEl = root.querySelector<HTMLElement>('[data-num-key="base"]');
  const totalNumEl = root.querySelector<HTMLElement>('[data-num-key="total"]');
  const boardEl = root.querySelector<HTMLElement>('.formula-hanging');
  const previewBar = root.querySelector<HTMLElement>('.zzz-bar-preview');
  const bezelEl = root.querySelector<HTMLElement>('.zzz-bar-bezel');

  const count = Math.max(1, opts.orbCount);
  const flightMs = Math.max(85, Math.min(260, Math.round(opts.fireMs * (opts.isSolo ? 0.34 : 0.56))));
  const staggerMs = count > 1 ? Math.max(0, opts.fireMs - flightMs) / (count - 1) : 0;

  if (!cardEl || !basePill || typeof cardEl.animate !== 'function') {
    const finalBase = opts.startBase + opts.memberScore;
    if (memberScoreEl) memberScoreEl.textContent = '0';
    if (baseNumEl) baseNumEl.textContent = formatCompactNumber(finalBase);
    if (totalNumEl) totalNumEl.textContent = formatCompactNumber(Math.floor(finalBase * opts.baseMult * opts.indepMult));
    await waitMs(opts.fireMs);
    return;
  }

  const layer = getOrCreateFxLayer();
  const from = cardEl.getBoundingClientRect();
  const to = basePill.getBoundingClientRect();
  const sx = from.left + from.width / 2, sy = from.top + from.height * 0.42;
  const tx = to.left + to.width / 2, ty = to.top + to.height / 2;
  const dx = tx - sx, dy = ty - sy;
  const accent = getComputedStyle(cardEl).getPropertyValue('--m-color').trim() || '#ff335c';
  const noteGlyphs = ['♪', '♫', '♬'];

  let landed = 0;
  const promises: Promise<void>[] = [];

  for (let i = 0; i < count; i += 1) {
    promises.push(new Promise<void>((resolve) => {
      window.setTimeout(() => {
        retriggerClass(cardEl, opts.isSolo ? 'fx-card-recoil-heavy' : 'fx-card-recoil');
        const remain = Math.max(0, Math.round(opts.memberScore * (1 - (i + 1) / count)));
        if (memberScoreEl) memberScoreEl.textContent = formatCompactNumber(remain);

        const orb = document.createElement('div');
        orb.className = `fx-note-orb tier-${opts.juiceTier}${opts.isSolo ? ' is-solo' : ''}`;
        orb.textContent = noteGlyphs[i % noteGlyphs.length]!;
        orb.style.left = `${sx - 11}px`;
        orb.style.top = `${sy - 11}px`;
        orb.style.setProperty('--orb-color', opts.isSolo ? '#d9f926' : accent);
        layer.appendChild(orb);

        const fan = count <= 1 ? 0 : (i / (count - 1) - 0.5) * (opts.isSolo ? 96 : 64);
        const arcLift = -48 - (i % 3) * 18;
        const anim = orb.animate(
          [
            { transform: 'translate(0px, 0px) scale(0.6) rotate(-14deg)', opacity: 0.96 },
            { transform: `translate(${dx * 0.42 + fan}px, ${dy * 0.42 + arcLift}px) scale(${opts.isSolo ? 1.4 : 1.24}) rotate(12deg)`, opacity: 1, offset: 0.46 },
            { transform: `translate(${dx}px, ${dy}px) scale(0.72) rotate(24deg)`, opacity: 0.45 },
          ],
          { duration: flightMs, easing: 'cubic-bezier(0.22, 0.85, 0.3, 1)', fill: 'forwards' },
        );

        anim.onfinish = () => {
          orb.remove();
          landed += 1;
          const added = landed === count ? opts.memberScore : Math.round((opts.memberScore * landed) / count);
          const curBase = opts.startBase + added;
          const curTurn = Math.floor(curBase * opts.baseMult * opts.indepMult);
          const curPreview = opts.preTotalScore + curTurn;
          const previewPct = Math.min(100, Math.round((curPreview / Math.max(1, opts.targetScore)) * 100));

          if (baseNumEl) baseNumEl.textContent = formatCompactNumber(curBase);
          if (totalNumEl) totalNumEl.textContent = formatCompactNumber(curTurn);
          if (previewBar) previewBar.style.width = `${previewPct}%`;
          if (bezelEl && curPreview >= opts.targetScore) bezelEl.classList.add('is-lethal-preview', 'is-bar-neon-pulse');

          sound.playCoinPop(landed - 1, count, opts.isSolo, 0);
          retriggerClass(basePill, 'fx-pill-absorb');
          retriggerClass(boardEl, opts.isSolo ? 'fx-board-hit-heavy' : 'fx-board-hit');
          if (opts.speed < 5 && (landed === count || landed % (opts.isSolo ? 2 : 1) === 0)) {
            spawnImpactSparks(tx, ty, opts.isSolo ? '#d9f926' : '#ffdf2b', opts.isSolo ? 6 : 4, opts.isSolo ? 46 : 32);
          }
          resolve();
        };
      }, Math.round(i * staggerMs));
    }));
  }
  await Promise.all(promises);
}

/** 阶段 3：倍率轰炸光束（+X 青蓝光束 / ×X 金紫重冲击波 + 45ms Hit-stop 顿帧） */
export async function playMultBurstFx(
  root: HTMLElement,
  step: ScoreStep,
  kind: MultBurstKind,
  juiceTier: 1 | 2 | 3,
  hitStopMs: number,
  speed: SpeedMode,
  onImpact: () => void,
): Promise<void> {
  const fromEl = resolveStepSourceEl(root, step);
  const targetSel = kind === 'flat_bonus' || kind === 'enemy' ? '.fc-pill.base' : '.fc-pill.mult';
  const targetEl = root.querySelector<HTMLElement>(targetSel);
  const flightMs = speed >= 5 ? 36 : speed === 2 ? 95 : 145;

  if (fromEl && targetEl && typeof fromEl.animate === 'function') {
    const layer = getOrCreateFxLayer();
    const from = fromEl.getBoundingClientRect();
    const to = targetEl.getBoundingClientRect();
    const sx = from.left + from.width / 2, sy = from.top + from.height / 2;
    const tx = to.left + to.width / 2, ty = to.top + to.height / 2;
    const angle = (Math.atan2(ty - sy, tx - sx) * 180) / Math.PI;
    const dist = Math.hypot(tx - sx, ty - sy);

    const beam = document.createElement('div');
    beam.className = `fx-mult-beam is-${kind} tier-${juiceTier}`;
    beam.style.left = `${sx}px`;
    beam.style.top = `${sy}px`;
    beam.style.width = `${Math.max(40, dist)}px`;
    layer.appendChild(beam);

    const anim = beam.animate(
      [
        { transform: `translateY(-50%) rotate(${angle}deg) scaleX(0.12)`, opacity: 0.95 },
        { transform: `translateY(-50%) rotate(${angle}deg) scaleX(1.02)`, opacity: 1, offset: 0.72 },
        { transform: `translateY(-50%) rotate(${angle}deg) scaleX(1.06)`, opacity: 0 },
      ],
      { duration: flightMs, easing: 'cubic-bezier(0.18, 0.9, 0.25, 1)', fill: 'forwards' },
    );
    await new Promise<void>((r) => { anim.onfinish = () => { beam.remove(); r(); }; });
  } else {
    await waitMs(Math.round(flightMs * 0.5));
  }

  if (kind === 'mul_mult' && hitStopMs > 0) {
    sound.playSubBassHit(juiceTier >= 3 ? 'heavy' : 'medium', Math.max(130, hitStopMs + 100));
    const vp = root.querySelector<HTMLElement>('.battle-stage-viewport');
    vp?.classList.add('fx-hit-stop');
    spawnShockwaveRing(targetEl, juiceTier >= 3 ? '#e879f9' : '#ffdf2b');
    await waitMs(hitStopMs);
    vp?.classList.remove('fx-hit-stop');
  }

  onImpact();

  const freshTarget = root.querySelector<HTMLElement>(targetSel);
  const freshBoard = root.querySelector<HTMLElement>('.formula-hanging');
  retriggerClass(freshTarget, 'fx-pill-absorb');
  retriggerClass(freshBoard, kind === 'mul_mult' ? 'fx-board-hit-heavy' : 'fx-board-hit');
  if (freshTarget && speed < 5) {
    const r = freshTarget.getBoundingClientRect();
    const color = kind === 'mul_mult' ? (juiceTier >= 3 ? '#f43f5e' : '#ffdf2b') : '#38bdf8';
    spawnImpactSparks(r.left + r.width / 2, r.top + r.height / 2, color, kind === 'mul_mult' ? 8 : 5, kind === 'mul_mult' ? 56 : 36);
  }
}

/** 阶段 4：算分板 total 抽干化作巨型光柱轰击进度条 */
export function spawnFinalSurgeBeam(root: HTMLElement, durationMs: number, finalTier: JuiceTier): void {
  const fromEl = root.querySelector<HTMLElement>('.fc-total') ?? root.querySelector<HTMLElement>('.formula-hanging');
  const toEl = root.querySelector<HTMLElement>('.zzz-bar-bezel');
  if (!fromEl || !toEl || typeof fromEl.animate !== 'function') return;

  const layer = getOrCreateFxLayer();
  const from = fromEl.getBoundingClientRect(), to = toEl.getBoundingClientRect();
  const sx = from.left + from.width / 2, sy = from.top + from.height / 2;
  const tx = to.left + to.width * 0.55, ty = to.top + to.height / 2;
  const dist = Math.hypot(tx - sx, ty - sy);
  const angle = (Math.atan2(ty - sy, tx - sx) * 180) / Math.PI;

  const beam = document.createElement('div');
  beam.className = `fx-mega-beam tier-${finalTier}`;
  beam.style.left = `${sx}px`;
  beam.style.top = `${sy}px`;
  beam.style.width = `${Math.max(48, dist)}px`;
  layer.appendChild(beam);

  const anim = beam.animate(
    [
      { transform: `translateY(-50%) rotate(${angle}deg) scaleX(0.1) scaleY(0.5)`, opacity: 0.95 },
      { transform: `translateY(-50%) rotate(${angle}deg) scaleX(1.04) scaleY(1.35)`, opacity: 1, offset: 0.65 },
      { transform: `translateY(-50%) rotate(${angle}deg) scaleX(1.08) scaleY(0.2)`, opacity: 0 },
    ],
    { duration: Math.max(80, durationMs), easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' },
  );
  anim.onfinish = () => beam.remove();
}

/** Tier 4 破表斩杀：彩带/音符碎片喷溅 + 全队卡面齐跳 */
export function triggerOverkillCelebration(root: HTMLElement, speed: SpeedMode): void {
  const bezel = root.querySelector<HTMLElement>('.zzz-bar-bezel');
  if (bezel && speed < 5) {
    const r = bezel.getBoundingClientRect();
    const layer = getOrCreateFxLayer();
    const glyphs = ['♪', '♫', '★', '✦', ''];
    const colors = ['#d9f926', '#ff335c', '#38bdf8', '#ffdf2b', '#e879f9'];
    for (let i = 0; i < 18; i += 1) {
      const piece = document.createElement('span');
      piece.className = 'fx-confetti-piece';
      const glyph = glyphs[i % glyphs.length]!;
      piece.textContent = glyph;
      if (glyph) piece.classList.add('is-glyph');
      piece.style.left = `${r.left + r.width * (0.15 + ((i * 19) % 75) / 100)}px`;
      piece.style.top = `${r.top + r.height / 2}px`;
      piece.style.setProperty('--cf-color', colors[i % colors.length]!);
      piece.style.setProperty('--cf-x', `${((i % 7) - 3) * 42}px`);
      piece.style.setProperty('--cf-y', `${-55 - (i % 4) * 28}px`);
      piece.style.setProperty('--cf-rot', `${(i % 2 ? 1 : -1) * (140 + i * 18)}deg`);
      layer.appendChild(piece);
      window.setTimeout(() => piece.remove(), 820);
    }
  }
  root.querySelectorAll<HTMLElement>('#stage-members .album-card').forEach((card, idx) => {
    card.style.setProperty('--jump-delay', `${idx * 30}ms`);
    retriggerClass(card, 'fx-finale-jump');
  });
}

function spawnShockwaveRing(targetEl: HTMLElement | null, color: string): void {
  if (!targetEl) return;
  const r = targetEl.getBoundingClientRect();
  const ring = document.createElement('div');
  ring.className = 'fx-shockwave-ring';
  ring.style.left = `${r.left + r.width / 2}px`;
  ring.style.top = `${r.top + r.height / 2}px`;
  ring.style.setProperty('--ring-color', color);
  getOrCreateFxLayer().appendChild(ring);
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
