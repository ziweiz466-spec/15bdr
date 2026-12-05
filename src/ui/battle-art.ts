/**
 * 战斗视图纯矢量占位图素（角色剪影、成员主题色、9色卡牌图标、敌人徽记）
 */
import type { CardColor, EnemyDef } from '../content/types';

export const MEMBER_THEME_COLORS: Record<string, string> = {
  member_anon: '#ff77aa',
  member_tomori: '#58b4e3',
  member_soyo: '#e0a844',
  member_taki: '#7175b8',
  member_rana: '#54c488',
};

export function getMemberThemeColor(memberDefId: string): string {
  return MEMBER_THEME_COLORS[memberDefId] ?? '#64748b';
}

export function renderMemberPortraitSvg(memberDefId: string): string {
  const accent = getMemberThemeColor(memberDefId);
  return `
    <svg viewBox="0 0 100 120" class="ac-portrait" aria-hidden="true">
      <ellipse cx="50" cy="40" rx="18" ry="20" fill="rgba(255,255,255,0.9)" stroke="#000" stroke-width="2.5"/>
      <path d="M22 120 C24 82 35 68 50 68 C65 68 76 82 78 120 Z" fill="rgba(20,22,30,0.88)" stroke="#000" stroke-width="2.5"/>
      <circle cx="50" cy="89" r="9.5" fill="${accent}" stroke="#000" stroke-width="2"/>
    </svg>
  `;
}

export function renderCardArtSvg(color: CardColor): string {
  if (color === 'red') {
    return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><polygon points="34,4 16,24 29,24 24,40 48,18 34,18" fill="#ff335c" stroke="#000" stroke-width="2.2"/></svg>`;
  }
  if (color === 'blue') {
    return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><rect x="14" y="8" width="20" height="26" rx="3" fill="#fff" stroke="#000" stroke-width="2.2"/><rect x="28" y="5" width="20" height="26" rx="3" fill="#1890ff" stroke="#000" stroke-width="2.2"/></svg>`;
  }
  if (color === 'yellow') {
    return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><polygon points="32,3 38,16 52,18 42,27 45,40 32,33 19,40 22,27 12,18 26,16" fill="#ffdf2b" stroke="#000" stroke-width="2.2"/></svg>`;
  }
  if (color === 'prism') {
    return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><polygon points="32,4 50,22 32,40 14,22" fill="url(#prismGrad)" stroke="#000" stroke-width="2.2"/><defs><linearGradient id="prismGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ff335c"/><stop offset="50%" stop-color="#ffdf2b"/><stop offset="100%" stop-color="#1890ff"/></linearGradient></defs></svg>`;
  }
  if (color === 'green') {
    return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><path d="M32 6 L46 18 L39 38 L25 38 L18 18 Z" fill="#12c978" stroke="#000" stroke-width="2.2"/></svg>`;
  }
  if (color === 'purple') {
    return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><circle cx="32" cy="22" r="14" fill="#9254ff" stroke="#000" stroke-width="2.2"/><path d="M25 18 L39 26 M39 18 L25 26" stroke="#fff" stroke-width="2.5"/></svg>`;
  }
  if (color === 'black' || color === 'gray') {
    return `<svg viewBox="0 0 64 44" width="44" height="32" aria-hidden="true"><rect x="18" y="8" width="28" height="28" rx="6" fill="#475569" stroke="#000" stroke-width="2.2"/><circle cx="32" cy="22" r="5" fill="#14161e"/></svg>`;
  }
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

/** 绘制手牌指向目标角色的二次贝塞尔瞄准曲线 */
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

/** 清除目标选择瞄准曲线 */
export function clearAimLine(): void {
  const svg = document.getElementById('battle-aim-svg');
  if (svg) svg.innerHTML = '';
}
