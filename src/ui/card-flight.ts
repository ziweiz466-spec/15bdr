/**
 * 卡牌飞行轨迹、炉石式居中展示与后台进出角标生成
 */
import type { CardInstance } from '../game/battle-types';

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

export function clearFxLayer(): void {
  const layer = document.getElementById('battle-fx-layer');
  if (layer) layer.innerHTML = '';
}

export function shouldShowcaseCenter(card: CardInstance, targetSlot?: number): boolean {
  if (targetSlot === undefined) return true;
  if (card.rarity === 'rare' || card.exhaust || card.color !== 'red') return true;
  return Boolean(
    card.playEffects?.some(
      (e) =>
        e.type === 'multiply_member_score' ||
        e.type === 'conditional_multiply_member_score' ||
        (e.type === 'consume_all_backstage_by_id' && e.perCardMode === 'member_multiply'),
    ),
  );
}

export function spawnBackstageBadge(slotEl: HTMLElement | null, text: string, kind: 'enter' | 'leave'): void {
  if (!slotEl) return;
  const badge = document.createElement('div');
  badge.className = `bs-fx-badge is-${kind}`;
  badge.textContent = text;
  slotEl.appendChild(badge);
  window.setTimeout(() => badge.remove(), 750);
}

export function spawnFlyingClone(
  clone: HTMLElement,
  from: DOMRect,
  to: DOMRect,
  durationMs: number,
  delayMs = 0,
  opts?: { endScale?: number; endOpacity?: number; rotateDeg?: number; onFinish?: () => void },
): void {
  const layer = getOrCreateFxLayer();
  Object.assign(clone.style, {
    position: 'fixed', left: `${from.left}px`, top: `${from.top}px`,
    width: `${from.width}px`, height: `${from.height}px`,
    margin: '0', transform: 'none', pointerEvents: 'none',
  });
  clone.classList.add('fx-flight-clone');
  layer.appendChild(clone);

  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const endScale = opts?.endScale ?? Math.min(1, to.width / Math.max(1, from.width));
  const endOpacity = opts?.endOpacity ?? 0.2;
  const rot = opts?.rotateDeg ?? 0;

  if (typeof clone.animate === 'function') {
    const anim = clone.animate(
      [
        { transform: 'translate(0px, 0px) scale(0.86) rotate(-4deg)', opacity: 0.92 },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 26}px) scale(1.04) rotate(${rot * 0.5}deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx}px, ${dy}px) scale(${endScale}) rotate(${rot}deg)`, opacity: endOpacity },
      ],
      { duration: durationMs, delay: delayMs, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    );
    anim.onfinish = () => { clone.remove(); opts?.onFinish?.(); };
  } else {
    clone.remove();
    opts?.onFinish?.();
  }
}

export function spawnPlayedCardShowcase(
  clone: HTMLElement,
  from: DOMRect,
  destRect: DOMRect,
  durationMs: number,
  destKind: 'backstage' | 'discard' | 'exhaust',
  onArrive?: () => void,
): void {
  const layer = getOrCreateFxLayer();
  Object.assign(clone.style, {
    position: 'fixed', left: `${from.left}px`, top: `${from.top}px`,
    width: `${from.width}px`, height: `${from.height}px`,
    margin: '0', transform: 'none', pointerEvents: 'none',
  });
  clone.classList.add('fx-flight-clone', 'fx-showcase-clone');
  layer.appendChild(clone);

  const cx = window.innerWidth / 2 - (from.left + from.width / 2);
  const cy = window.innerHeight * 0.42 - (from.top + from.height / 2);
  const tx = destRect.left + destRect.width / 2 - (from.left + from.width / 2);
  const ty = destRect.top + destRect.height / 2 - (from.top + from.height / 2);
  const endScale = destKind === 'backstage' ? 0.56 : 0.28;

  if (typeof clone.animate === 'function') {
    const anim = clone.animate(
      [
        { transform: 'translate(0px, 0px) scale(1) rotate(0deg)', opacity: 1 },
        { transform: `translate(${cx}px, ${cy}px) scale(1.22) rotate(0deg)`, opacity: 1, offset: 0.3 },
        { transform: `translate(${cx}px, ${cy - 4}px) scale(1.22) rotate(0deg)`, opacity: 1, offset: 0.72 },
        { transform: `translate(${tx}px, ${ty}px) scale(${endScale}) rotate(${destKind === 'backstage' ? -3 : 10}deg)`, opacity: 0.12 },
      ],
      { duration: durationMs, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    );
    anim.onfinish = () => { clone.remove(); onArrive?.(); };
  } else {
    clone.remove();
    onArrive?.();
  }
}

export function spawnScoreOrbs(
  fromEl: HTMLElement | null,
  toEl: HTMLElement | null,
  kind: 'base' | 'mult',
  count: number,
  durationMs: number,
): void {
  if (!fromEl || !toEl || typeof fromEl.animate !== 'function') return;
  const layer = getOrCreateFxLayer();
  const from = fromEl.getBoundingClientRect();
  const to = toEl.getBoundingClientRect();
  const sx = from.left + from.width / 2;
  const sy = from.top + from.height / 2;
  const tx = to.left + to.width / 2;
  const ty = to.top + to.height / 2;
  const orbs = Math.max(2, Math.min(6, count));

  for (let i = 0; i < orbs; i += 1) {
    const orb = document.createElement('div');
    orb.className = `fx-score-orb is-${kind}`;
    const spreadX = (i - (orbs - 1) / 2) * 14;
    const spreadY = ((i % 2) * 2 - 1) * 10;
    orb.style.left = `${sx - 7}px`;
    orb.style.top = `${sy - 7}px`;
    layer.appendChild(orb);

    const dx = tx - sx;
    const dy = ty - sy;
    const anim = orb.animate(
      [
        { transform: 'translate(0px, 0px) scale(0.5)', opacity: 0.95 },
        { transform: `translate(${dx * 0.36 + spreadX}px, ${dy * 0.36 - 38 + spreadY}px) scale(1.25)`, opacity: 1, offset: 0.42 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.7)`, opacity: 0.25 },
      ],
      { duration: durationMs, delay: i * 32, easing: 'cubic-bezier(0.2, 0.85, 0.3, 1)', fill: 'forwards' },
    );
    anim.onfinish = () => {
      orb.remove();
      if (i === orbs - 1) {
        toEl.classList.remove('fx-pill-absorb');
        void toEl.offsetWidth;
        toEl.classList.add('fx-pill-absorb');
      }
    };
  }
}
