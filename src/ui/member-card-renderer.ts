/**
 * 新版磁带塑料盒角色卡通用渲染器（对齐 public/美术参考/角色卡设计.html）
 * 复用范围：战斗 5 人舞台（stage-members.ts）与开幕 Step 2（depart-view.ts），后续供角色包/开包舞台复用。
 */
import type { MemberRarity, MemberStar } from '../content/types';
import { getMemberPortraitUrl, renderMemberPortraitHtml } from './battle-art';
import { getMemberCassetteMeta } from './member-card-meta';
import { formatCompactNumber } from './num-format';
import { escapeHtml } from './tooltip';

export interface MemberCassetteRenderOptions {
  memberDefId: string;
  name: string;
  rarity: MemberRarity;
  star: MemberStar;
  score: number;
  baseScore?: number;
  locked?: boolean;
  flipBadgeHtml?: string;
  topBadgesHtml?: string;
}

const STAR_PATH = 'M12 1.5L14.9 9.1L22.5 12L14.9 14.9L12 22.5L9.1 14.9L1.5 12L9.1 9.1Z';

function renderStarBoxHtml(lit: boolean, isHolo: boolean): string {
  return `
    <div class="mc-star-box ${lit ? 'is-lit' : ''} ${lit && isHolo ? 'is-holo' : ''}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"/></svg>
    </div>
  `;
}

export function getStatScaleClass(formatted: string): string {
  if (formatted.length <= 2) return '';
  if (formatted.length <= 4) return 'is-compact len-mid';
  return 'is-compact len-high';
}

export function renderMemberCassetteInnerHtml(opts: MemberCassetteRenderOptions): string {
  const meta = getMemberCassetteMeta(opts.memberDefId, opts.name);
  const hasPortrait = Boolean(getMemberPortraitUrl(opts.memberDefId));
  const formattedScore = formatCompactNumber(opts.score);
  const scoreToneClass =
    typeof opts.baseScore === 'number'
      ? opts.score > opts.baseScore
        ? 'is-buffed'
        : opts.score < opts.baseScore
          ? 'is-nerfed'
          : ''
      : '';
  const statScaleClass = getStatScaleClass(formattedScore);
  const isNpc = opts.rarity === 'N';
  const isHolo = !isNpc && opts.star >= 3;

  const spineStarsHtml = isNpc
    ? `<span class="mc-npc-chip">NPC</span>`
    : `<div class="mc-star-column" aria-label="${opts.star}星">
        ${renderStarBoxHtml(opts.star >= 1, isHolo)}
        ${renderStarBoxHtml(opts.star >= 2, isHolo)}
        ${renderStarBoxHtml(opts.star >= 3, isHolo)}
      </div>`;

  const portraitHtml = renderMemberPortraitHtml(opts.memberDefId, opts.name);
  const bgEchoHtml = `<div class="mc-zoom-echo" aria-hidden="true">${portraitHtml}</div>`;

  return `
    <div class="mc-acrylic-shell">
      <div class="mc-inner-lip"></div>
      <div class="mc-plastic-glare"></div>
      <div class="mc-jcard ac-art ${hasPortrait ? 'has-portrait' : 'is-vector-art'}">
        <div class="mc-top-rings" aria-hidden="true">
          <span>#</span><span class="mc-ring-dot"></span><span class="mc-ring-dot"></span><span class="mc-ring-dot"></span>
        </div>

        <div class="mc-upper-diag">
          ${bgEchoHtml}
          <svg class="mc-hex-mesh" width="100%" height="100%" viewBox="0 0 180 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
            <defs>
              <pattern id="mcHexPat_${escapeHtml(opts.memberDefId)}" width="24" height="20.8" patternUnits="userSpaceOnUse">
                <polygon points="12,0 24,5.2 24,15.6 12,20.8 0,15.6 0,5.2" fill="none" stroke="#ffffff" stroke-width="1"/>
              </pattern>
            </defs>
            <rect width="180" height="180" fill="url(#mcHexPat_${escapeHtml(opts.memberDefId)})"/>
          </svg>
          <div class="mc-diag-title" aria-hidden="true">
            <div class="mc-diag-en">${escapeHtml(meta.en)}</div>
            <div class="mc-diag-cn">${escapeHtml(opts.name)}</div>
          </div>
        </div>

        <div class="mc-giant-typo" aria-hidden="true">${escapeHtml(meta.vertical)}</div>
        <div class="mc-spot-uv" aria-hidden="true"></div>
        <div class="mc-holo-foil" aria-hidden="true"></div>

        <div class="mc-left-spine">
          ${spineStarsHtml}
          <div class="mc-spine-divider"></div>
          <span class="mc-spine-band">${escapeHtml(meta.bandCode)}</span>
          <span class="mc-spine-serial">${escapeHtml(meta.serial)}</span>
        </div>

        <div class="mc-rarity-sticker">
          <div class="mc-sticker-ribbon">
            <span class="mc-seal-dot"></span>
            <span>${escapeHtml(opts.rarity)}</span>
          </div>
        </div>

        <div class="mc-fg-layer">
          ${portraitHtml}
        </div>

        ${opts.topBadgesHtml ?? ''}
        ${opts.flipBadgeHtml ?? ''}
        ${opts.locked ? '<span class="ac-lock">🔒</span>' : ''}

        <div class="mc-obi">
          <div class="mc-obi-left">
            <div class="mc-obi-sub">
              <span class="mc-obi-dot"></span>
              <span>${escapeHtml(meta.sub)}</span>
            </div>
            <div class="ac-poster-name">${escapeHtml(opts.name)}</div>
            <div class="mc-obi-micro" aria-hidden="true">
              <svg class="mc-barcode" viewBox="0 0 36 10">
                <rect x="0" y="0" width="2" height="10"/><rect x="3" y="0" width="1" height="10"/>
                <rect x="6" y="0" width="3" height="10"/><rect x="11" y="0" width="1" height="10"/>
                <rect x="14" y="0" width="2" height="10"/><rect x="18" y="0" width="4" height="10"/>
                <rect x="24" y="0" width="1" height="10"/><rect x="27" y="0" width="2" height="10"/>
                <rect x="31" y="0" width="3" height="10"/>
              </svg>
              <span>TAPE // ${escapeHtml(opts.rarity)}</span>
            </div>
          </div>
          <div class="mc-stat-block">
            <span class="mc-stat-kicker">PWR</span>
            <span class="ac-score ${scoreToneClass} ${statScaleClass}" data-member-score="${escapeHtml(opts.memberDefId)}" data-base-score="${opts.baseScore ?? opts.score}">${escapeHtml(formattedScore)}</span>
          </div>
        </div>
      </div>
    </div>
  `;
}

/** 绑定鼠标随动塑料壳高光（--mx / --my / --ang），缓存 rect 并按 rAF 节流减少布局读取与重绘 */
export function bindCassetteGlare(container: HTMLElement, selector: string): void {
  container.querySelectorAll<HTMLElement>(selector).forEach((el) => {
    if (el.dataset.glareBound === '1') return;
    el.dataset.glareBound = '1';
    let cachedRect: DOMRect | null = null;
    let rafId = 0;
    let lastX = 0;
    let lastY = 0;

    const flush = () => {
      rafId = 0;
      const r = cachedRect ?? el.getBoundingClientRect();
      cachedRect = r;
      if (r.width <= 0 || r.height <= 0) return;
      const px = Math.max(0, Math.min(1, (lastX - r.left) / r.width));
      const py = Math.max(0, Math.min(1, (lastY - r.top) / r.height));
      el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
      el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
      el.style.setProperty('--ang', `${(118 + (px - 0.5) * 55).toFixed(1)}deg`);
    };

    el.addEventListener('pointerenter', () => {
      cachedRect = el.getBoundingClientRect();
    });
    el.addEventListener('pointermove', (e) => {
      lastX = e.clientX;
      lastY = e.clientY;
      if (!rafId) rafId = window.requestAnimationFrame(flush);
    });
    el.addEventListener('pointerleave', () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      cachedRect = null;
      el.style.removeProperty('--mx');
      el.style.removeProperty('--my');
      el.style.removeProperty('--ang');
    });
  });
}
