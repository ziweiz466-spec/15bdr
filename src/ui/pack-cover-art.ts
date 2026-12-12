/**
 * UI-2 卡包封面 SVG 艺术模板（白银 / 黄金 / 黑金铝箔袋 & 单人珠光盲袋）
 */
import { escapeHtml } from './tooltip';

export type PackCoverTier = 'silver' | 'gold' | 'blackgold' | 'character' | 'starter';

export interface PackCoverRenderOptions {
  tier: PackCoverTier;
  compact?: boolean;
  openAttr?: string;
  testId?: string;
  brand?: string;
  countText?: string;
  cnSpec?: string;
  enSpec?: string;
  spineText?: string;
  pityText?: string;
}

export const BARCODE_SVG = `
  <svg class="pack-barcode" viewBox="0 0 36 14" aria-hidden="true">
    <rect x="0" y="0" width="2" height="14"/><rect x="4" y="0" width="1" height="14"/>
    <rect x="7" y="0" width="3" height="14"/><rect x="12" y="0" width="1" height="14"/>
    <rect x="15" y="0" width="2" height="14"/><rect x="19" y="0" width="4" height="14"/>
    <rect x="25" y="0" width="1" height="14"/><rect x="28" y="0" width="2" height="14"/>
    <rect x="32" y="0" width="3" height="14"/>
  </svg>
`;

function renderFoilEmblemSvg(emblemColor: string, emblemDark: string, isBlackGold: boolean): string {
  const stroke = isBlackGold ? '#ffd84d' : '#14151a';
  const bodyFill = isBlackGold ? '#191b22' : '#ffffff';
  return `
    <svg class="mid-emblem" viewBox="0 0 180 160" aria-hidden="true">
      <polygon points="90,12 162,48 148,136 28,128 18,52" fill="${emblemColor}" opacity="0.22"/>
      <polygon points="22,42 46,24 52,50" fill="${emblemColor}" stroke="${stroke}" stroke-width="2.5"/>
      <polygon points="154,104 166,128 134,124" fill="#ffe600" stroke="${stroke}" stroke-width="2.5"/>
      <g transform="rotate(-10 90 82)">
        <rect x="24" y="34" width="132" height="86" rx="8" fill="${bodyFill}" stroke="${stroke}" stroke-width="3.5"/>
        <rect x="34" y="44" width="112" height="50" rx="4" fill="${emblemColor}" stroke="${stroke}" stroke-width="2.5"/>
        <rect x="48" y="54" width="84" height="30" rx="14" fill="#14151a" stroke="${stroke}" stroke-width="2"/>
        <circle cx="66" cy="69" r="9" fill="#f5f5f2"/><circle cx="66" cy="69" r="4" fill="#14151a"/>
        <circle cx="114" cy="69" r="9" fill="#f5f5f2"/><circle cx="114" cy="69" r="4" fill="#14151a"/>
        <polygon points="48,120 56,104 124,104 132,120" fill="${emblemDark}" stroke="${stroke}" stroke-width="2.5"/>
      </g>
    </svg>
  `;
}

export function renderFoilPackArt(tier: 'silver' | 'gold' | 'blackgold'): {
  brand: string;
  count: string;
  cnSpec: string;
  enSpec: string;
  spine: string;
  bgSvg: string;
  emblemSvg: string;
  fgSvg: string;
} {
  if (tier === 'gold') {
    return {
      brand: 'MIXTAPE.02',
      count: '04 CARDS',
      cnSpec: '黄金精选 // SR+',
      enSpec: 'HIGH VOLTAGE // GOLD',
      spine: 'VOL.02 // GOLD RUSH',
      bgSvg: `
        <svg class="bg-giant-type" viewBox="0 0 226 320" aria-hidden="true">
          <polygon points="113,150 0,30 45,0" fill="rgba(255,46,99,0.22)"/>
          <polygon points="113,150 226,10 226,80" fill="rgba(20,21,26,0.1)"/>
          <polygon points="113,150 180,320 226,280" fill="rgba(255,46,99,0.2)"/>
          <text x="-10" y="255" transform="rotate(-14 110 240)" font-family="'Impact','Arial Black',sans-serif" font-size="78" font-weight="900" fill="none" stroke="rgba(20,21,26,0.22)" stroke-width="2">RUSH!!</text>
        </svg>`,
      emblemSvg: renderFoilEmblemSvg('#ff2e63', '#24181b', false),
      fgSvg: `
        <svg class="fg-wordmark" viewBox="0 0 226 320" aria-hidden="true">
          <g transform="translate(6, 48) rotate(-11) skewX(-14)">
            <text x="7" y="48" font-family="'Impact','Arial Black',sans-serif" font-size="62" font-weight="900" fill="#14151a">GOLD</text>
            <text x="0" y="42" font-family="'Impact','Arial Black',sans-serif" font-size="62" font-weight="900" fill="#ff2e63" stroke="#14151a" stroke-width="6" paint-order="stroke">GOLD</text>
            <line x1="-10" y1="20" x2="190" y2="12" stroke="#ffffff" stroke-width="3.5"/>
          </g>
          <g transform="translate(30, 212) rotate(5) skewX(-10)">
            <text x="4" y="34" font-family="'Impact','Arial Black',sans-serif" font-size="34" font-weight="900" fill="#14151a">FEVER!!</text>
            <text x="0" y="30" font-family="'Impact','Arial Black',sans-serif" font-size="34" font-weight="900" fill="#ffffff" stroke="#14151a" stroke-width="5" paint-order="stroke">FEVER!!</text>
          </g>
        </svg>`,
    };
  }
  if (tier === 'blackgold') {
    const uid = Math.random().toString(36).slice(2, 7);
    return {
      brand: 'LTD.MASTER',
      count: '04 CARDS',
      cnSpec: '黑金母带 // SSR',
      enSpec: 'OBSIDIAN × GOLD FOIL',
      spine: 'MASTER // BLACK GOLD',
      bgSvg: `
        <svg class="bg-giant-type" viewBox="0 0 226 320" aria-hidden="true">
          <line x1="0" y1="95" x2="226" y2="45" stroke="rgba(255,216,77,0.22)" stroke-width="1.5"/>
          <line x1="0" y1="235" x2="226" y2="185" stroke="rgba(255,216,77,0.22)" stroke-width="1.5"/>
          <text x="12" y="190" font-family="'Impact','Arial Black',sans-serif" font-size="96" font-weight="900" fill="none" stroke="rgba(255,216,77,0.16)" stroke-width="1.5">SSR</text>
        </svg>`,
      emblemSvg: renderFoilEmblemSvg('#ffd84d', '#242632', true),
      fgSvg: `
        <svg class="fg-wordmark" viewBox="0 0 226 320" aria-hidden="true">
          <defs>
            <linearGradient id="goldFoil_${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#fff4b8"/><stop offset="35%" stop-color="#ffd23f"/>
              <stop offset="60%" stop-color="#fff8d6"/><stop offset="85%" stop-color="#c98e14"/>
              <stop offset="100%" stop-color="#ffe57f"/>
            </linearGradient>
            <clipPath id="upperCut_${uid}"><polygon points="0,0 226,0 226,64 0,92"/></clipPath>
            <clipPath id="lowerCut_${uid}"><polygon points="0,95 226,67 226,150 0,150"/></clipPath>
          </defs>
          <g clip-path="url(#upperCut_${uid})" transform="translate(-3, 0)">
            <text x="14" y="96" font-family="'Impact','Arial Black',sans-serif" font-size="56" font-weight="900" letter-spacing="1" fill="url(#goldFoil_${uid})" stroke="#000" stroke-width="3" paint-order="stroke">MASTER</text>
          </g>
          <g clip-path="url(#lowerCut_${uid})" transform="translate(4, 2)">
            <text x="14" y="96" font-family="'Impact','Arial Black',sans-serif" font-size="56" font-weight="900" letter-spacing="1" fill="url(#goldFoil_${uid})" stroke="#000" stroke-width="3" paint-order="stroke">MASTER</text>
          </g>
          <line x1="6" y1="92" x2="218" y2="65" stroke="#ffffff" stroke-width="1.5" opacity="0.85"/>
          <path d="M196 34 L199 44 L209 47 L199 50 L196 60 L193 50 L183 47 L193 44 Z" fill="#ffd84d"/>
          <path d="M24 218 L26 225 L33 227 L26 229 L24 236 L22 229 L15 227 L22 225 Z" fill="#ffffff"/>
          <g transform="translate(22, 218) rotate(-5)">
            <text x="0" y="24" font-family="'Impact','Arial Black',sans-serif" font-size="30" font-weight="900" letter-spacing="2" fill="#ffffff" stroke="#111217" stroke-width="5" paint-order="stroke">OBSIDIAN</text>
            <rect x="92" y="28" width="94" height="15" fill="url(#goldFoil_${uid})" stroke="#111217" stroke-width="1.5"/>
            <text x="98" y="39" font-family="'Consolas',monospace" font-size="9" font-weight="900" fill="#111217">EDITION // ★3</text>
          </g>
        </svg>`,
    };
  }
  return {
    brand: 'MIXTAPE.01',
    count: '04 CARDS',
    cnSpec: '白银收录 // STD',
    enSpec: 'RAW SILVER FOIL // R+',
    spine: 'VOL.01 // SILVER SERIES',
    bgSvg: `
      <svg class="bg-giant-type" viewBox="0 0 226 320" aria-hidden="true">
        <g transform="scale(0.82, 1.55)">
          <text x="8" y="88" font-family="'Impact','Arial Black',sans-serif" font-size="86" font-weight="900" letter-spacing="-3" fill="rgba(20,21,26,0.12)">SILVER</text>
          <text x="10" y="168" font-family="'Impact','Arial Black',sans-serif" font-size="86" font-weight="900" letter-spacing="-3" fill="none" stroke="rgba(20,21,26,0.22)" stroke-width="2.5">TAPE</text>
        </g>
      </svg>`,
    emblemSvg: renderFoilEmblemSvg('#00a6ff', '#1c2333', false),
    fgSvg: `
      <svg class="fg-wordmark" viewBox="0 0 226 320" aria-hidden="true">
        <g transform="translate(8, 36) skewX(-10)">
          <text x="0" y="44" font-family="'Impact','Arial Black',sans-serif" font-size="48" font-weight="900" letter-spacing="-1" fill="#14151a" stroke="#ffffff" stroke-width="5" paint-order="stroke">SILVER</text>
          <text x="2" y="72" font-family="'Impact','Arial Black',sans-serif" font-size="25" font-weight="900" letter-spacing="2" fill="#00a6ff" stroke="#14151a" stroke-width="4" paint-order="stroke">MIX PACK</text>
        </g>
        <g transform="translate(106, 224) rotate(-8)">
          <rect x="0" y="0" width="116" height="26" fill="#14151a"/>
          <text x="10" y="18" font-family="'Consolas',monospace" font-size="13" font-weight="900" fill="#00d4ff" letter-spacing="1">SIDE-A // 01</text>
        </g>
      </svg>`,
  };
}

export function renderSoloCharPackHtml(opts: PackCoverRenderOptions): string {
  const isStarter = opts.tier === 'starter';
  const word = isStarter ? 'STARTER' : 'SOLO';
  const unitTag = isStarter ? 'SR 3选1' : '×1 UNIT';
  const cnSpec = opts.cnSpec ?? (isStarter ? '新手首发 // SR 3选1' : '角色卡包 // 每次1枚');
  const enSpec = opts.enSpec ?? (isStarter ? 'STARTER RECRUIT // SR' : '100% CHARACTER DROP');
  const spineText = opts.spineText ?? (isStarter ? 'STARTER // SR SCOUT' : 'CHARACTER // SINGLE');
  const tearHint = isStarter ? '▶ SLIDE TO SCOUT' : '▶ SLIDE TO RECRUIT';
  const openAttr = opts.openAttr ?? '';
  const testIdAttr = opts.testId ? `data-testid="${escapeHtml(opts.testId)}"` : '';

  return `
    <div class="char-pack ${opts.compact ? 'is-compact' : ''}" data-pack-tier="${opts.tier}" ${!opts.compact ? openAttr : ''} ${testIdAttr}>
      <div class="char-pack-tilt">
        <div class="char-pocket-wall"></div>
        <div class="char-open-flash"></div>
        <div class="char-pack-body">
          <div class="pearl-holo-sheen"></div>
          <div class="char-spine">
            <span class="spine-text">${escapeHtml(spineText)}</span>
            <span class="spine-text is-accent">${isStarter ? 'SR' : '01'}</span>
          </div>
          <div class="char-pack-canvas">
            <svg class="char-bg-svg" viewBox="0 0 222 266" aria-hidden="true">
              <text x="18" y="232" transform="rotate(-90 18 232)" font-family="'Impact','Arial Black',sans-serif" font-size="88" font-weight="900" fill="none" stroke="rgba(20,21,26,0.12)" stroke-width="2">CAST</text>
              <polygon points="0,42 222,0 222,88 0,130" fill="${isStarter ? 'rgba(18, 201, 120, 0.16)' : 'rgba(0, 212, 255, 0.16)'}"/>
            </svg>
            <svg class="char-mid-emblem" viewBox="0 0 160 160" aria-hidden="true">
              <polygon points="80,8 148,80 80,152 12,80" fill="#14151a" stroke="#00d4ff" stroke-width="3"/>
              <polygon points="80,16 140,80 80,144 20,80" fill="none" stroke="#ff2e7e" stroke-width="2" stroke-dasharray="6 4"/>
              <path d="M46,126 L54,88 Q80,76 106,88 L114,126 L80,144 Z" fill="#2b2e3b"/>
              <circle cx="80" cy="58" r="21" fill="#ffffff" stroke="#14151a" stroke-width="2.5"/>
              <path d="M56,58 A24,24 0 0 1 104,58" fill="none" stroke="#00d4ff" stroke-width="5" stroke-linecap="round"/>
              <rect x="52" y="50" width="8" height="18" rx="3" fill="#ff2e7e" stroke="#14151a" stroke-width="2"/>
              <rect x="100" y="50" width="8" height="18" rx="3" fill="#ff2e7e" stroke="#14151a" stroke-width="2"/>
              <text x="80" y="67" text-anchor="middle" font-family="'Impact','Arial Black',sans-serif" font-size="26" font-weight="900" fill="#14151a">?</text>
            </svg>
            <svg class="char-fg-svg" viewBox="0 0 222 266" aria-hidden="true">
              <g transform="translate(8, 22) skewX(-12)">
                <text x="4" y="42" font-family="'Impact','Arial Black',sans-serif" font-size="${isStarter ? '38' : '46'}" font-weight="900" fill="#14151a">${word}</text>
                <text x="0" y="38" font-family="'Impact','Arial Black',sans-serif" font-size="${isStarter ? '38' : '46'}" font-weight="900" fill="${isStarter ? '#00b4d8' : '#ff2e7e'}" stroke="#14151a" stroke-width="4.5" paint-order="stroke">${word}</text>
              </g>
              <g transform="translate(126, 166) rotate(-7)">
                <rect x="0" y="0" width="82" height="26" fill="#14151a"/>
                <text x="8" y="18" font-family="'Impact','Arial Black',sans-serif" font-size="15" fill="#00ffd5" letter-spacing="1">${unitTag}</text>
              </g>
            </svg>
            <div class="char-corner-spec">
              <div>
                <div class="char-spec-cn">${escapeHtml(cnSpec)}</div>
                <div class="char-spec-en">${escapeHtml(enSpec)}</div>
              </div>
              ${BARCODE_SVG}
            </div>
          </div>
          <div class="char-bottom-crimp"></div>
        </div>
        <div class="char-top-cap" data-pack-tear-cap>
          <div class="char-top-crimp"></div>
          <div class="tear-strip">
            <span class="tear-hint">${tearHint}</span>
            <span class="tear-hint">01 // ✂</span>
            <div class="tear-progress"></div>
          </div>
        </div>
      </div>
    </div>
  `;
}
