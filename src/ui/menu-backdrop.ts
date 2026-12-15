/**
 * 主菜单动态背景：斜向滚动的角色立绘列（交替上下漂移）+ 聚光灯束 + 暗角
 * 纯表现层；动效由 CSS 驱动，尊重 prefers-reduced-motion。
 */
const PORTRAITS = [
  'bocchi', 'nijika', 'ryo', 'kita', 'anon', 'tomori', 'soyo', 'taki', 'rana', 'nina',
  'yui', 'mio', 'ritsu', 'mugi', 'azusa', 'sakiko', 'mutsumi', 'uika', 'umiri', 'nyamu',
  'tomo', 'subaru', 'rupa', 'kikuri', 'momoka',
];

function column(offset: number, count: number): string {
  const items = Array.from({ length: count }, (_, i) => PORTRAITS[(offset + i * 3) % PORTRAITS.length]);
  const html = items
    .map((id) => `<div class="mb-tile" style="background-image:url('/assets/portraits/member_${id}.webp')"></div>`)
    .join('');
  return html + html; // 复制一份实现无缝循环
}

export function renderMenuBackdrop(): string {
  const cols = Array.from({ length: 7 }, (_, c) => `
    <div class="mb-col ${c % 2 ? 'mb-up' : 'mb-down'}" style="--mb-speed:${46 + (c % 3) * 9}s">${column(c * 4, 6)}</div>
  `).join('');
  return `
    <div class="menu-backdrop" aria-hidden="true">
      <div class="mb-tilt">${cols}</div>
      <div class="mb-beam mb-beam-a"></div>
      <div class="mb-beam mb-beam-b"></div>
      <div class="mb-vignette"></div>
    </div>
  `;
}
