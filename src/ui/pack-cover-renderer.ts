/**
 * UI-2 新版卡包封面渲染器与撕包交互绑定
 */
import {
  BARCODE_SVG,
  type PackCoverRenderOptions,
  type PackCoverTier,
  renderFoilPackArt,
  renderSoloCharPackHtml,
} from './pack-cover-art';
import { escapeHtml } from './tooltip';

export type { PackCoverRenderOptions, PackCoverTier };

export function renderPackCoverHtml(opts: PackCoverRenderOptions): string {
  if (opts.tier === 'character' || opts.tier === 'starter') {
    return renderSoloCharPackHtml(opts);
  }
  const art = renderFoilPackArt(opts.tier);
  const openAttr = opts.openAttr ?? '';
  const testIdAttr = opts.testId ? `data-testid="${escapeHtml(opts.testId)}"` : '';
  return `
    <div class="pack-wrapper ${opts.compact ? 'is-compact' : ''}" data-tier="${opts.tier}" ${!opts.compact ? openAttr : ''} ${testIdAttr}>
      <div class="pack-tilt">
        <div class="inner-pocket-wall"></div>
        <div class="open-flash"></div>
        <div class="pack-body">
          <div class="pouch-volume"></div>
          <div class="pack-spine">
            <span class="spine-text">${escapeHtml(opts.spineText ?? art.spine)}</span>
            <span class="spine-text">04</span>
          </div>
          <div class="pack-canvas">
            <div class="top-micro-row">
              <span class="brand-stamp">${escapeHtml(opts.brand ?? art.brand)}</span>
              <span class="cards-badge">${escapeHtml(opts.countText ?? art.count)}</span>
            </div>
            ${art.bgSvg}
            ${art.emblemSvg}
            ${art.fgSvg}
            <div class="corner-micro-spec">
              <div class="spec-stack">
                <span class="spec-cn">${escapeHtml(opts.cnSpec ?? art.cnSpec)}</span>
                <span class="spec-en">${escapeHtml(opts.enSpec ?? art.enSpec)}</span>
              </div>
              ${BARCODE_SVG}
            </div>
          </div>
          <div class="bottom-crimp"></div>
        </div>
        <div class="pack-top-cap" data-pack-tear-cap>
          <div class="top-crimp"></div>
          <div class="tear-strip">
            <span class="tear-hint">▶ SLIDE TO TEAR</span>
            <span class="tear-hint">OPEN // ✂</span>
            <div class="tear-progress"></div>
          </div>
          <div class="pouch-volume"></div>
        </div>
      </div>
    </div>
  `;
}

/** 绑定新版卡包悬停 3D 反光 + 划开/点击虚线撕包交互 */
export function bindPackTearEvents(host: HTMLElement, onTear: () => void): void {
  const pack = host.querySelector<HTMLElement>('.pack-wrapper:not(.is-compact), .char-pack:not(.is-compact)');
  if (!pack) return;
  const tilt = pack.querySelector<HTMLElement>('.pack-tilt, .char-pack-tilt');
  const cap = pack.querySelector<HTMLElement>('[data-pack-tear-cap]');
  const bar = pack.querySelector<HTMLElement>('.tear-progress');
  let torn = false;

  const fireOpen = () => {
    if (torn) return;
    torn = true;
    pack.classList.add('opened');
    if (tilt) tilt.style.transform = '';
    onTear();
  };

  pack.addEventListener('pointermove', (e) => {
    if (torn) return;
    const r = pack.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    pack.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    pack.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    pack.style.setProperty('--ang', `${(122 + (px - 0.5) * 60).toFixed(1)}deg`);
    if (tilt) {
      tilt.style.transform = `rotateY(${((px - 0.5) * 14).toFixed(2)}deg) rotateX(${(-(py - 0.5) * 12).toFixed(2)}deg) translateY(-6px)`;
    }
  });
  pack.addEventListener('pointerleave', () => {
    if (tilt) tilt.style.transform = '';
  });

  const target = cap ?? pack;
  target.addEventListener('pointerdown', (e) => {
    if (torn) return;
    const startX = e.clientX;
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      const dx = Math.max(0, ev.clientX - startX);
      if (dx > 6) moved = true;
      const pct = Math.min(100, (dx / 130) * 100);
      if (bar) bar.style.width = `${pct}%`;
      if (pct >= 72) {
        cleanup();
        fireOpen();
      }
    };
    const onUp = () => {
      cleanup();
      if (!torn && bar && !moved) {
        bar.style.transition = 'width 0.16s ease-out';
        bar.style.width = '100%';
        window.setTimeout(fireOpen, 160);
      } else if (!torn && bar) {
        bar.style.width = '0%';
      }
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  pack.addEventListener('click', (e) => {
    if (torn) return;
    if (cap && cap.contains(e.target as Node)) return;
    if (bar) {
      bar.style.transition = 'width 0.16s ease-out';
      bar.style.width = '100%';
    }
    window.setTimeout(fireOpen, 160);
  });
}
