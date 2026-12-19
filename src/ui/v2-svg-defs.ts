/**
 * V2 统一美术滤镜、外包金属 L 型角码与公共 SVG 图标库
 * 对应 public/美术参考/v2/ 各场景共用的 defs 定义。
 */

const V2_DEFS_ID = 'v2-shared-svg-defs';

const V2_SVG_DEFS_MARKUP = `
  <defs>
    <filter id="lut-risograph-print" color-interpolation-filters="sRGB">
      <feColorMatrix type="matrix" values="
        0.95  0.04  0.00  0  0.020
        0.01  0.94  0.02  0  0.018
        0.00  0.03  0.90  0  0.022
        0     0     0     1  0
      "/>
    </filter>
    <filter id="lut-cool-film" color-interpolation-filters="sRGB">
      <feColorMatrix type="matrix" values="
        1.03 -0.02  0.00  0 -0.008
        0.00  1.01  0.01  0 -0.002
        0.00  0.03  1.04  0  0.014
        0     0     0     1  0
      "/>
    </filter>
    <linearGradient id="v2-steel-guard-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#4A4C57"/>
      <stop offset="45%" stop-color="#22242B"/>
      <stop offset="100%" stop-color="#111216"/>
    </linearGradient>
    <linearGradient id="v2-case-lid-grad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#2B2C34"/>
      <stop offset="100%" stop-color="#191A1F"/>
    </linearGradient>
  </defs>

  <symbol id="v2-i-corner-guard" viewBox="0 0 46 46">
    <path d="M1.5 44.5 V11 Q1.5 1.5 11 1.5 H44.5 V13.5 H16 Q13.5 13.5 13.5 16 V44.5 Z"
          fill="url(#v2-steel-guard-grad)" stroke="#070709" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M4.5 41 V11 Q4.5 4.5 11 4.5 H41" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.2"/>
    <circle cx="31" cy="7.5" r="3" fill="#A1A1AA" stroke="#09090B" stroke-width="1.3"/>
    <path d="M29.2 7.5 H32.8" stroke="#18181B" stroke-width="1.1"/>
    <circle cx="7.5" cy="31" r="3" fill="#A1A1AA" stroke="#09090B" stroke-width="1.3"/>
    <path d="M7.5 29.2 V32.8" stroke="#18181B" stroke-width="1.1"/>
  </symbol>

  <symbol id="v2-i-swords" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="square">
    <path d="M9 31L29 11M22 9h9v9M31 31L11 11M18 9H9v9"/>
    <path d="M13 23l4 4M27 23l-4 4"/>
  </symbol>
  <symbol id="v2-i-skull" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linejoin="round">
    <path d="M20 6C11.5 6 7 11.5 7 19c0 5 2.5 8 5 9.5V34h16v-5.5c2.5-1.5 5-4.5 5-9.5 0-7.5-4.5-13-13-13z"/>
    <circle cx="14.5" cy="19" r="3" fill="currentColor"/>
    <circle cx="25.5" cy="19" r="3" fill="currentColor"/>
    <path d="M17 34v-4M23 34v-4M19.5 24l.5-2 .5 2z"/>
  </symbol>
  <symbol id="v2-i-coin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
    <circle cx="12" cy="12" r="8"/><path d="M12 8v8M9.5 10.5h5M9.5 13.5h5"/>
  </symbol>
  <symbol id="v2-i-star" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.7-6.2 3.7 1.6-7-5.4-4.7 7.1-.6z"/>
  </symbol>
  <symbol id="v2-i-deck" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3">
    <rect x="6" y="4" width="13" height="16" rx="1"/><path d="M3 8v12h11"/>
  </symbol>
  <symbol id="v2-i-gear" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
    <circle cx="12" cy="12" r="3"/>
    <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>
  </symbol>
  <symbol id="v2-i-map" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
    <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>
  </symbol>
  <symbol id="v2-i-cart" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square">
    <path d="M4 9h6l4 18h18l4-13H11"/>
    <circle cx="16" cy="33" r="2.5" fill="currentColor"/>
    <circle cx="29" cy="33" r="2.5" fill="currentColor"/>
  </symbol>
  <symbol id="v2-i-bolt" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round">
    <path d="M22 4L9 23h9l-2 13 15-19h-9l0-13z"/>
  </symbol>
  <symbol id="v2-i-dice" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round">
    <rect x="6" y="6" width="28" height="28" rx="4"/>
    <circle cx="14" cy="14" r="2.4" fill="currentColor"/>
    <circle cx="26" cy="14" r="2.4" fill="currentColor"/>
    <circle cx="20" cy="20" r="2.4" fill="currentColor"/>
    <circle cx="14" cy="26" r="2.4" fill="currentColor"/>
    <circle cx="26" cy="26" r="2.4" fill="currentColor"/>
  </symbol>
  <symbol id="v2-i-gift" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linejoin="round">
    <rect x="7" y="16" width="26" height="17"/>
    <rect x="5" y="11" width="30" height="5"/>
    <path d="M20 11v22M20 11c-2.5-5-9-5-9 0M20 11c2.5-5 9-5 9 0"/>
  </symbol>
  <symbol id="v2-i-rehearsal" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round">
    <path d="M20 7l10 5v10c0 6-4.5 10-10 12-5.5-2-10-6-10-12V12l10-5z"/>
    <path d="M15 20h10M20 15v10"/>
  </symbol>
  <symbol id="v2-i-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="square">
    <path d="M4 12l5.5 5.5L20 6"/>
  </symbol>
  <symbol id="v2-i-arrow-right" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="square">
    <path d="M4 12h15M13 6l6 6-6 6"/>
  </symbol>
  <symbol id="v2-i-heart" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 21s-7.5-4.7-9.6-9.2C.9 8.4 3 4.8 6.8 4.8c2 0 3.7 1.1 5.2 2.9 1.5-1.8 3.2-2.9 5.2-2.9 3.8 0 5.9 3.6 4.4 7C19.5 16.3 12 21 12 21z"/>
  </symbol>
`;

/** 确保全局 V2 SVG defs 只挂载一次 */
export function ensureV2SvgDefs(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(V2_DEFS_ID)) return;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = V2_DEFS_ID;
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;';
  svg.innerHTML = V2_SVG_DEFS_MARKUP;
  document.body.prepend(svg);
}
