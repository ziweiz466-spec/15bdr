import { getStageHost } from './stage';
/**
 * P2-5c 终局光柱、破表彩带庆祝与一次性后台演出牌弹飞视效（从 perform-juice-fx.ts 拆分）
 */
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import type { JuiceTier } from './perform-timeline';

export function getOrCreatePerformFxLayer(): HTMLElement {
  let layer = document.getElementById('battle-fx-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'battle-fx-layer';
    layer.className = 'battle-fx-layer';
    getStageHost().appendChild(layer);
  }
  return layer;
}

export function retriggerPerformClass(el: HTMLElement | null, cls: string): void {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/** 一次性「后台演出」牌触发瞬间：直接从挂袋弹射抛物线飞向弃牌堆/消耗堆并置空原槽位 */
export function ejectBackstagePerformCardFx(
  root: HTMLElement,
  cardUid: string,
  toExhaust: boolean,
  speed: SpeedMode,
): void {
  const slotEl = root.querySelector<HTMLElement>(`#backstage-panel .pocket-slot[data-bs-uid="${CSS.escape(cardUid)}"]`);
  const cardEl = slotEl?.querySelector<HTMLElement>('.pocket-card');
  const pileEl = root.querySelector<HTMLElement>(toExhaust ? '[data-pile="exhaust"]' : '[data-pile="discard"]');
  if (!slotEl || !cardEl) return;

  slotEl.classList.add('is-bs-ejected');
  if (speed >= 5 || !pileEl || typeof cardEl.animate !== 'function') return;

  const from = cardEl.getBoundingClientRect();
  const to = pileEl.getBoundingClientRect();
  const clone = cardEl.cloneNode(true) as HTMLElement;
  clone.classList.add('fx-flight-clone', 'fx-bs-eject-clone');
  clone.style.position = 'fixed';
  clone.style.left = `${from.left}px`;
  clone.style.top = `${from.top}px`;
  clone.style.width = `${from.width}px`;
  clone.style.height = `${from.height}px`;
  clone.style.margin = '0';
  clone.style.pointerEvents = 'none';
  clone.style.zIndex = '8966';
  getOrCreatePerformFxLayer().appendChild(clone);

  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const dur = speed === 2 ? 260 : 420;
  sound.playBackstageMove(false);

  const anim = clone.animate(
    [
      { transform: 'translate(0px, 0px) scale(1) rotate(0deg)', opacity: 1 },
      { transform: `translate(${dx * 0.28}px, ${Math.min(-68, dy * 0.15 - 64)}px) scale(1.12) rotate(-10deg)`, opacity: 1, offset: 0.34 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.32) rotate(18deg)`, opacity: 0.15 },
    ],
    { duration: dur, easing: 'cubic-bezier(0.22, 0.85, 0.32, 1)', fill: 'forwards' },
  );
  anim.onfinish = () => {
    clone.remove();
    retriggerPerformClass(pileEl, 'fx-pile-bounce');
  };
  anim.oncancel = () => clone.remove();
}

/** 阶段 4：算分板 total 化作巨型光柱轰击进度条 */
export function spawnFinalSurgeBeam(root: HTMLElement, durationMs: number, finalTier: JuiceTier): void {
  const fromEl = root.querySelector<HTMLElement>('.fc-total') ?? root.querySelector<HTMLElement>('.formula-hanging');
  const toEl = root.querySelector<HTMLElement>('.zzz-bar-bezel');
  if (!fromEl || !toEl || typeof fromEl.animate !== 'function') return;

  const from = fromEl.getBoundingClientRect();
  const to = toEl.getBoundingClientRect();
  const sx = from.left + from.width / 2;
  const sy = from.top + from.height / 2;
  const tx = to.left + to.width * 0.55;
  const ty = to.top + to.height / 2;
  const dist = Math.hypot(tx - sx, ty - sy);
  const angle = (Math.atan2(ty - sy, tx - sx) * 180) / Math.PI;

  const beam = document.createElement('div');
  beam.className = `fx-mega-beam tier-${finalTier}`;
  beam.style.left = `${sx}px`;
  beam.style.top = `${sy}px`;
  beam.style.width = `${Math.max(48, dist)}px`;
  getOrCreatePerformFxLayer().appendChild(beam);

  const anim = beam.animate(
    [
      { transform: `translateY(-50%) rotate(${angle}deg) scaleX(0.1) scaleY(0.5)`, opacity: 0.95 },
      { transform: `translateY(-50%) rotate(${angle}deg) scaleX(1.04) scaleY(1.35)`, opacity: 1, offset: 0.65 },
      { transform: `translateY(-50%) rotate(${angle}deg) scaleX(1.08) scaleY(0.2)`, opacity: 0 },
    ],
    { duration: Math.max(80, durationMs), easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' },
  );
  const enemyEl = root.querySelector<HTMLElement>('#enemy-panel');
  if (enemyEl) {
    const er = enemyEl.getBoundingClientRect();
    const ex = er.left + er.width * 0.52;
    const ey = er.top + er.height * 0.46;
    const eDist = Math.hypot(ex - sx, ey - sy);
    const eAngle = (Math.atan2(ey - sy, ex - sx) * 180) / Math.PI;
    const sideBeam = document.createElement('div');
    sideBeam.className = `fx-mega-beam tier-${finalTier}`;
    sideBeam.style.left = `${sx}px`;
    sideBeam.style.top = `${sy}px`;
    sideBeam.style.width = `${Math.max(48, eDist)}px`;
    getOrCreatePerformFxLayer().appendChild(sideBeam);
    const sAnim = sideBeam.animate(
      [
        { transform: `translateY(-50%) rotate(${eAngle}deg) scaleX(0.08) scaleY(0.35)`, opacity: 0.9 },
        { transform: `translateY(-50%) rotate(${eAngle}deg) scaleX(1.02) scaleY(1.05)`, opacity: 0.95, offset: 0.62 },
        { transform: `translateY(-50%) rotate(${eAngle}deg) scaleX(1.04) scaleY(0.15)`, opacity: 0 },
      ],
      { duration: Math.max(80, durationMs), easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' },
    );
    sAnim.onfinish = () => {
      sideBeam.remove();
      retriggerPerformClass(enemyEl, 'is-enemy-hit');
    };
    sAnim.oncancel = () => sideBeam.remove();
  }
  anim.onfinish = () => beam.remove();
  anim.oncancel = () => beam.remove();
}

/** Tier 4 破表斩杀：彩带/音符碎片喷溅 + 全队卡面齐跳 */
export function triggerOverkillCelebration(root: HTMLElement, speed: SpeedMode): void {
  const bezel = root.querySelector<HTMLElement>('.zzz-bar-bezel');
  if (bezel && speed < 5) {
    const r = bezel.getBoundingClientRect();
    const layer = getOrCreatePerformFxLayer();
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
    retriggerPerformClass(card, 'fx-finale-jump');
  });
}
