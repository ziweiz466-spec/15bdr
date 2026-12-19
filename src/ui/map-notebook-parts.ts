/**
 * V2 地图活页手账静态部件：左页模压卡带收纳板、7枚粗金属环、夹页书签图例
 */
import { ENEMY_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import { ACT_STAGE_THEMES } from '../game/battle-scaling';
import { MAP_FLOORS } from '../game/map-gen';
import type { RunMapState, RunMemberState } from '../game/run-types';
import { escapeHtml } from './tooltip';

export function renderCassetteTray(map: RunMapState, members: readonly RunMemberState[]): string {
  const boss = ENEMY_BY_ID.get(map.bossEnemyId);
  const bossName = boss?.name ?? map.bossEnemyId;
  const targetScore = boss?.targetScore ?? 1050;
  const traitTitle = boss?.traitTitle ?? '未知特质';
  const traitText = boss?.traitText ?? '进入第 10 层迎战本幕 Boss。';

  const slotsHtml = members.slice(0, 5).map((m, idx) => {
    const def = MEMBER_BY_ID.get(m.defId);
    const name = def?.name ?? m.defId;
    const rarity = (def?.rarity ?? 'N').toLowerCase();
    const isCenter = idx === 2;
    const portraitSrc = `/assets/portraits/${m.defId}.webp`;
    const initial = name.slice(0, 1);
    const powerVal = (def?.baseScore ?? 0) + (m.star ?? 1) * 2;
    return `
      <div class="v2-molded-slot">
        <div class="v2-tape-spine ${isCenter ? 'is-center' : ''}">
          <div class="v2-tape-inner">
            <div class="v2-spine-cap">
              <span>${isCenter ? 'C位' : `0${idx + 1}`}</span>
              <span class="v2-spine-rarity ${rarity}">${escapeHtml(def?.rarity ?? 'N')}</span>
            </div>
            <div class="v2-spine-photo">
              <img src="${portraitSrc}" alt="${escapeHtml(name)}" onerror="this.style.display='none';this.nextElementSibling.style.display='block';" />
              <span class="v2-spine-photo-fallback" style="display:none;">${escapeHtml(initial)}</span>
            </div>
            <div class="v2-spine-main">
              <div class="v2-spine-name">${escapeHtml(name)}</div>
              <div class="v2-spine-sub">${'★'.repeat(m.star)}${def?.passiveTitle ? ` · ${escapeHtml(def.passiveTitle)}` : ''}</div>
            </div>
            <div class="v2-spine-stat">
              <strong>${powerVal}</strong>
              <span>能级</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="v2-page-block left-block">
      <section class="v2-page-left-organizer">
        <span class="v2-rivet tl"></span>
        <span class="v2-rivet bl"></span>
        <div class="v2-left-header">
          <div class="v2-act-title-row">
            <span class="v2-act-badge">ACT 0${map.act}</span>
            <span class="v2-act-name">${escapeHtml(ACT_STAGE_THEMES[map.act] ?? '巡演舞台')}</span>
          </div>
        </div>
        <div class="v2-left-boss-card" data-testid="boss-banner">
          <div class="v2-left-boss-top">
            <span class="v2-left-boss-name">💀 ${escapeHtml(bossName)}</span>
            <span class="v2-left-boss-score">目标 ${targetScore}</span>
          </div>
          <div class="v2-left-boss-trait"><strong>${escapeHtml(traitTitle)}：</strong>${escapeHtml(traitText)}</div>
        </div>
        <div class="v2-cassette-rack">
          ${slotsHtml || '<div class="v2-left-footer">阵容载入中…</div>'}
        </div>
        <div class="v2-left-footer">
          <span>CASE // 5-BAY TRAY</span>
          <span>F${MAP_FLOORS} BOSS</span>
        </div>
      </section>
    </div>
  `;
}

export function renderSpiralRings(): string {
  const rings = Array.from({ length: 7 }, () => `
    <div class="v2-spiral-ring">
      <span class="v2-spiral-hole"></span>
      <span class="v2-spiral-wire"></span>
      <span class="v2-spiral-hole"></span>
    </div>
  `).join('');
  return `<div class="v2-spine-gutter"><div class="v2-spiral-binder">${rings}</div></div>`;
}

export function renderBookmarkLegend(): string {
  const items: { kind: string; label: string; svgId: string; cls?: string }[] = [
    { kind: 'battle_easy', label: '普通', svgId: 'v2-i-swords' },
    { kind: 'elite', label: '精英', svgId: 'v2-i-skull', cls: 'danger' },
    { kind: 'event', label: '事件', svgId: 'v2-i-dice', cls: 'note' },
    { kind: 'shop', label: '商店', svgId: 'v2-i-cart' },
    { kind: 'rehearsal', label: '排练', svgId: 'v2-i-rehearsal', cls: 'round' },
    { kind: 'chest', label: '宝箱', svgId: 'v2-i-gift' },
  ];
  return `
    <div class="v2-bookmark-wrap">
      <aside class="v2-bookmark-legend">
        <div class="v2-bookmark-head">
          <div class="v2-bookmark-hole"></div>
          <div>KEY</div>
        </div>
        ${items.map((it) => `
          <div class="v2-bm-item ${it.cls ?? ''}" data-bm-kind="${it.kind}">
            <svg><use href="#${it.svgId}"/></svg>
            <span>${it.label}</span>
          </div>
        `).join('')}
      </aside>
    </div>
  `;
}
