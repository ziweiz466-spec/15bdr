/**
 * 角色立绘/占位图素、稀有度/星级徽章、9 色卡牌图标、敌人徽记与瞄准曲线
 * 优先加载 public/美术参考/人物插图/ 下的全部 25 名乐队成员正式立绘（透明 PNG），
 * N 卡路人或无立绘角色自动优雅回退至矢量剪影。
 */
import type { CardColor, EnemyDef, MemberRarity, MemberStar } from '../content/types';
import { escapeHtml } from './tooltip';

export const MEMBER_THEME_COLORS: Record<string, string> = {
  member_anon: '#ff77aa',
  member_tomori: '#58b4e3',
  member_soyo: '#e0a844',
  member_taki: '#7175b8',
  member_rana: '#54c488',
  member_bocchi: '#ff6ca8',
  member_kita: '#ef4444',
  member_nijika: '#facc15',
  member_ryo: '#3b82f6',
  member_kikuri: '#a855f7',
  member_yui: '#f97316',
  member_mugi: '#eab308',
  member_mio: '#4f46e5',
  member_ritsu: '#d97706',
  member_azusa: '#ec4899',
  member_nina: '#dc2626',
  member_momoka: '#2563eb',
  member_subaru: '#10b981',
  member_tomo: '#f43f5e',
  member_rupa: '#9f1239',
  member_sakiko: '#4338ca',
  member_mutsumi: '#15803d',
  member_uika: '#a16207',
  member_umiri: '#334155',
  member_nyamu: '#db2777',
  npc_no_pick_bass: '#64748b',
  npc_c_chord_newbie: '#f97316',
  npc_parttime_lighting: '#eab308',
  npc_thermos_drummer: '#14b8a6',
  npc_gear_photographer: '#3b82f6',
  npc_ac_roadie: '#8b5cf6',
};

const MEMBER_PORTRAIT_FILES: Readonly<Record<string, string>> = {
  // MyGO!!!!!
  member_anon: 'assets/portraits/member_anon.webp',
  member_tomori: 'assets/portraits/member_tomori.webp',
  member_soyo: 'assets/portraits/member_soyo.webp',
  member_taki: 'assets/portraits/member_taki.webp',
  member_rana: 'assets/portraits/member_rana.webp',
  // 结束乐队
  member_bocchi: 'assets/portraits/member_bocchi.webp',
  member_kita: 'assets/portraits/member_kita.webp',
  member_nijika: 'assets/portraits/member_nijika.webp',
  member_ryo: 'assets/portraits/member_ryo.webp',
  member_kikuri: 'assets/portraits/member_kikuri.webp',
  // 放课后茶会 (HTT)
  member_yui: 'assets/portraits/member_yui.webp',
  member_mugi: 'assets/portraits/member_mugi.webp',
  member_mio: 'assets/portraits/member_mio.webp',
  member_ritsu: 'assets/portraits/member_ritsu.webp',
  member_azusa: 'assets/portraits/member_azusa.webp',
  // TOGENASHI TOGEARI (GBC)
  member_nina: 'assets/portraits/member_nina.webp',
  member_momoka: 'assets/portraits/member_momoka.webp',
  member_subaru: 'assets/portraits/member_subaru.webp',
  member_tomo: 'assets/portraits/member_tomo.webp',
  member_rupa: 'assets/portraits/member_rupa.webp',
  // Ave Mujica
  member_sakiko: 'assets/portraits/member_sakiko.webp',
  member_mutsumi: 'assets/portraits/member_mutsumi.webp',
  member_uika: 'assets/portraits/member_uika.webp',
  member_umiri: 'assets/portraits/member_umiri.webp',
  member_nyamu: 'assets/portraits/member_nyamu.webp',
  // N 卡路人 / 外援 NPC
  npc_no_pick_bass: 'npc_no_pick_bass.png',
  npc_c_chord_newbie: 'npc_c_chord_newbie.png',
  npc_parttime_lighting: 'npc_parttime_lighting.png',
  npc_thermos_drummer: 'npc_thermos_drummer.png',
  npc_gear_photographer: 'npc_gear_photographer.png',
  npc_ac_roadie: 'npc_ac_roadie.png',
};

export function getMemberPortraitUrl(memberDefId: string): string | null {
  const rel = MEMBER_PORTRAIT_FILES[memberDefId];
  if (!rel) return null;
  const base =
    typeof import.meta !== 'undefined' && import.meta.env && typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : '/';
  return `${base.endsWith('/') ? base : `${base}/`}${encodeURI(rel)}`;
}

export function getMemberThemeColor(memberDefId: string): string {
  return MEMBER_THEME_COLORS[memberDefId] ?? '#64748b';
}

export function renderMemberStarsText(star: MemberStar, rarity?: MemberRarity): string {
  if (rarity === 'N') return 'N';
  return '★'.repeat(Math.max(1, Math.min(3, star)));
}

/** 优先渲染正式角色立绘（public/美术参考/人物插图/*.png），无立绘时回退为乐器矢量图标 */
export function renderMemberPortraitHtml(
  memberDefId: string,
  name?: string,
  imgClass = 'ac-portrait-img',
): string {
  const url = getMemberPortraitUrl(memberDefId);
  if (url) {
    return `<img class="${imgClass}" src="${escapeHtml(url)}" alt="${escapeHtml(name ?? memberDefId)}" draggable="false" />`;
  }
  return renderMemberPortraitSvg(memberDefId);
}

export function renderMemberPortraitSvg(memberDefId: string): string {
  const stroke = 'rgba(20,22,30,0.92)';
  const fill = 'rgba(255,255,255,0.9)';
  if (memberDefId === 'member_tomori') {
    return `
      <svg viewBox="0 0 100 100" class="ac-portrait" aria-hidden="true">
        <circle cx="50" cy="30" r="13" fill="${fill}" stroke="${stroke}" stroke-width="3.2"/>
        <line x1="39" y1="30" x2="61" y2="30" stroke="${stroke}" stroke-width="2.6"/>
        <path d="M44 43 L44 76 M56 43 L56 76 M36 78 L64 78" stroke="${fill}" stroke-width="4" stroke-linecap="round"/>
        <path d="M50 43 L50 78" stroke="${fill}" stroke-width="4" stroke-linecap="round"/>
        <path d="M27 22 A 25 25 0 0 0 27 40 M73 22 A 25 25 0 0 1 73 40" fill="none" stroke="${fill}" stroke-width="2.8" stroke-linecap="round"/>
      </svg>
    `;
  }
  if (memberDefId === 'member_taki' || memberDefId === 'npc_thermos_drummer') {
    return `
      <svg viewBox="0 0 100 100" class="ac-portrait" aria-hidden="true">
        <circle cx="50" cy="58" r="22" fill="${fill}" stroke="${stroke}" stroke-width="3.2"/>
        <circle cx="50" cy="58" r="11" fill="none" stroke="${stroke}" stroke-width="2.6" stroke-dasharray="5 3"/>
        <ellipse cx="26" cy="34" rx="14" ry="4.5" fill="${fill}" stroke="${stroke}" stroke-width="2.6"/>
        <ellipse cx="74" cy="34" rx="14" ry="4.5" fill="${fill}" stroke="${stroke}" stroke-width="2.6"/>
        <line x1="28" y1="14" x2="66" y2="44" stroke="${fill}" stroke-width="4.2" stroke-linecap="round"/>
        <line x1="72" y1="14" x2="34" y2="44" stroke="${fill}" stroke-width="4.2" stroke-linecap="round"/>
      </svg>
    `;
  }
  if (memberDefId === 'member_soyo' || memberDefId === 'npc_no_pick_bass') {
    return `
      <svg viewBox="0 0 100 100" class="ac-portrait" aria-hidden="true">
        <g transform="rotate(-28 50 52)">
          <path d="M36 52 C28 56 26 74 36 82 C44 88 58 88 64 80 C70 72 68 56 58 52 L54 46 L42 46 Z" fill="${fill}" stroke="${stroke}" stroke-width="3"/>
          <rect x="46" y="14" width="8" height="36" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="2.6"/>
          <circle cx="50" cy="68" r="5.5" fill="${stroke}"/>
        </g>
      </svg>
    `;
  }
  if (memberDefId === 'member_rana' || memberDefId === 'npc_c_chord_newbie') {
    return `
      <svg viewBox="0 0 100 100" class="ac-portrait" aria-hidden="true">
        <g transform="rotate(24 50 52)">
          <path d="M34 48 L28 60 L34 82 L50 86 L66 82 L72 60 L66 48 L56 52 L56 44 L44 44 L44 52 Z" fill="${fill}" stroke="${stroke}" stroke-width="3" stroke-linejoin="round"/>
          <rect x="46" y="12" width="8" height="36" rx="2.5" fill="${fill}" stroke="${stroke}" stroke-width="2.6"/>
          <rect x="42" y="61" width="16" height="6" rx="2" fill="${stroke}"/>
        </g>
      </svg>
    `;
  }
  if (memberDefId === 'npc_parttime_lighting') {
    return `
      <svg viewBox="0 0 100 100" class="ac-portrait" aria-hidden="true">
        <polygon points="50,14 78,66 22,66" fill="${fill}" stroke="${stroke}" stroke-width="3" stroke-linejoin="round"/>
        <circle cx="50" cy="48" r="10" fill="${stroke}"/>
        <rect x="34" y="72" width="32" height="10" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="2.6"/>
      </svg>
    `;
  }
  if (memberDefId === 'npc_gear_photographer') {
    return `
      <svg viewBox="0 0 100 100" class="ac-portrait" aria-hidden="true">
        <rect x="18" y="30" width="64" height="44" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="3"/>
        <rect x="36" y="20" width="22" height="10" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="2.6"/>
        <circle cx="50" cy="52" r="14" fill="${stroke}"/>
        <circle cx="50" cy="52" r="7" fill="${fill}"/>
      </svg>
    `;
  }
  if (memberDefId === 'npc_ac_roadie') {
    return `
      <svg viewBox="0 0 100 100" class="ac-portrait" aria-hidden="true">
        <rect x="20" y="26" width="60" height="48" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="3"/>
        <line x1="20" y1="42" x2="80" y2="42" stroke="${stroke}" stroke-width="2.8"/>
        <rect x="42" y="36" width="16" height="12" rx="2" fill="${stroke}"/>
      </svg>
    `;
  }
  return `
    <svg viewBox="0 0 100 100" class="ac-portrait" aria-hidden="true">
      <path d="M50 18 C72 18 82 36 74 56 C67 74 56 84 50 86 C44 84 33 74 26 56 C18 36 28 18 50 18 Z" fill="${fill}" stroke="${stroke}" stroke-width="3.2"/>
      <circle cx="50" cy="48" r="10" fill="${stroke}"/>
    </svg>
  `;
}

export function renderCardArtSvg(color: CardColor): string {
  if (color === 'red') return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><polygon points="34,4 16,24 29,24 24,40 48,18 34,18" fill="#ff335c" stroke="#000" stroke-width="2.2"/></svg>`;
  if (color === 'blue') return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><rect x="14" y="8" width="20" height="26" rx="3" fill="#fff" stroke="#000" stroke-width="2.2"/><rect x="28" y="5" width="20" height="26" rx="3" fill="#1890ff" stroke="#000" stroke-width="2.2"/></svg>`;
  if (color === 'yellow') return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><polygon points="32,3 38,16 52,18 42,27 45,40 32,33 19,40 22,27 12,18 26,16" fill="#ffdf2b" stroke="#000" stroke-width="2.2"/></svg>`;
  if (color === 'prism') return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><polygon points="32,4 50,22 32,40 14,22" fill="url(#prismGrad)" stroke="#000" stroke-width="2.2"/><defs><linearGradient id="prismGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ff335c"/><stop offset="50%" stop-color="#ffdf2b"/><stop offset="100%" stop-color="#1890ff"/></linearGradient></defs></svg>`;
  if (color === 'green') return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><path d="M32 6 L46 18 L39 38 L25 38 L18 18 Z" fill="#12c978" stroke="#000" stroke-width="2.2"/></svg>`;
  if (color === 'purple') return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><circle cx="32" cy="22" r="14" fill="#9254ff" stroke="#000" stroke-width="2.2"/><path d="M25 18 L39 26 M39 18 L25 26" stroke="#fff" stroke-width="2.5"/></svg>`;
  if (color === 'black') return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><rect x="18" y="8" width="28" height="28" rx="6" fill="#475569" stroke="#000" stroke-width="2.2"/><circle cx="32" cy="22" r="5" fill="#14161e"/></svg>`;
  return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><circle cx="32" cy="22" r="13" fill="#e2e8f0" stroke="#000" stroke-width="2.2"/><circle cx="32" cy="22" r="5" fill="#14161e"/></svg>`;
}

export function renderEnemyEmblemSvg(tier: EnemyDef['tier']): string {
  const fill = tier === 'boss' ? '#ff335c' : tier === 'elite' ? '#ffdf2b' : '#1890ff';
  const ring = tier === 'boss' ? '#d9f926' : '#ffffff';
  return `
    <svg viewBox="0 0 120 72" width="112" height="68" aria-hidden="true">
      <circle cx="60" cy="36" r="24" fill="${fill}" stroke="#000" stroke-width="3"/>
      <circle cx="60" cy="36" r="14" fill="none" stroke="${ring}" stroke-width="2.5" stroke-dasharray="6 4"/>
      <polygon points="60,18 65,31 79,31 68,39 72,52 60,44 48,52 52,39 41,31 55,31" fill="#14161e" stroke="#fff" stroke-width="1.5"/>
    </svg>
  `;
}

export function showAimLine(fromEl: HTMLElement, toX: number, toY: number, valid = true): void {
  const svg = document.getElementById('battle-aim-svg');
  if (!svg) return;
  const r = fromEl.getBoundingClientRect();
  const sx = r.left + r.width / 2;
  const sy = r.top + 18;
  const cx = (sx + toX) / 2;
  const cy = Math.min(sy, toY) - 90;
  const stroke = valid ? '#ff335c' : '#94a3b8';
  svg.innerHTML = `
    <defs>
      <marker id="aim-arrow" markerWidth="10" markerHeight="10" refX="7" refY="3.5" orient="auto">
        <polygon points="0 0, 8 3.5, 0 7" fill="${stroke}" />
      </marker>
    </defs>
    <path d="M ${sx} ${sy} Q ${cx} ${cy} ${toX} ${toY}" fill="none" stroke="${stroke}" stroke-width="5" stroke-dasharray="10 7" stroke-linecap="round" marker-end="url(#aim-arrow)" />
    <circle cx="${sx}" cy="${sy}" r="5.5" fill="${stroke}" stroke="#000" stroke-width="2" />
  `;
}

export function clearAimLine(): void {
  const svg = document.getElementById('battle-aim-svg');
  if (svg) svg.innerHTML = '';
}
