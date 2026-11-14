/** 手牌布局引擎：绝对定位 + 弧形 + 悬停推开邻牌，避免 CSS 角度互相覆盖。 */

export interface HandLayoutConfig {
  maxRotationDeg: number;
  maxArcY: number;
  pushDistance: number;
  hoverLift: number;
  baseGap: number;
  minSpacing: number;
}

const CONFIG: HandLayoutConfig = {
  maxRotationDeg: 9,
  maxArcY: 18,
  pushDistance: 26,
  hoverLift: 44,
  baseGap: 6,
  minSpacing: 58,
};

interface HandBase {
  x: number;
  y: number;
  rot: number;
  z: number;
}

const bases = new WeakMap<HTMLElement, HandBase>();

function handCards(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('.card-instance')].filter(
    (node) => !node.classList.contains('floating'),
  );
}

export function layoutHand(container: HTMLElement): void {
  const cards = handCards(container);
  if (cards.length === 0) return;
  const width = container.clientWidth || 900;
  const cardWidth = cards[0]!.offsetWidth || 118;
  const total = cards.length;
  const natural = total * cardWidth;
  const spacing =
    total <= 3
      ? cardWidth + 10
      : natural > width
        ? Math.max(CONFIG.minSpacing, (width - cardWidth) / Math.max(1, total - 1))
        : cardWidth - CONFIG.baseGap;
  const center = (total - 1) / 2;

  cards.forEach((node, index) => {
    const offset = index - center;
    const norm = center === 0 ? 0 : offset / center;
    const x = offset * spacing;
    const y = norm * norm * CONFIG.maxArcY;
    const rot = total >= 4 ? norm * CONFIG.maxRotationDeg : 0;
    const z = index + 10;
    bases.set(node, { x, y, rot, z });
    node.style.position = 'absolute';
    node.style.left = '50%';
    node.style.bottom = '10px';
    node.style.zIndex = String(z);
    node.style.transformOrigin = 'center bottom';
    node.style.transform = `translate(calc(-50% + ${x}px), ${y}px) rotate(${rot}deg)`;
  });
}

export function hoverHandCard(container: HTMLElement, hovered: HTMLElement): void {
  const cards = handCards(container);
  const base = bases.get(hovered);
  if (!base) return;
  for (const node of cards) {
    const item = bases.get(node);
    if (!item) continue;
    if (node === hovered) {
      node.style.zIndex = '1000';
      node.style.transform = `translate(calc(-50% + ${item.x}px), ${item.y - CONFIG.hoverLift}px) rotate(0deg) scale(1.1)`;
    } else {
      const push = item.x < base.x ? -CONFIG.pushDistance : item.x > base.x ? CONFIG.pushDistance : 0;
      node.style.transform = `translate(calc(-50% + ${item.x + push}px), ${item.y}px) rotate(${item.rot}deg)`;
    }
  }
}

export function clearHandHover(container: HTMLElement): void {
  for (const node of handCards(container)) {
    const item = bases.get(node);
    if (!item) continue;
    node.style.zIndex = String(item.z);
    node.style.transform = `translate(calc(-50% + ${item.x}px), ${item.y}px) rotate(${item.rot}deg)`;
  }
}
