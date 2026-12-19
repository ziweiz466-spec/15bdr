/**
 * V2 地图活页手账静态部件：左页模压卡带收纳板（含完整加点轨道 & 成员浮卡）、7枚粗金属环、夹页书签图例
 */
import {
  CARD_BY_ID, ENEMY_BY_ID, getMemberBaseScore, getMemberBoundCardId, getMemberPassive, MEMBER_BY_ID,
} from '../content/catalog';
import { ACT_STAGE_THEMES } from '../game/battle-scaling';
import { getMemberRunPermScoreBonus, getRehearsalPointGain } from '../game/member-roster';
import type { RunMapState, RunMemberState } from '../game/run-types';
import { escapeHtml } from './tooltip';

const PROG_COLORS = ['#94A3B8', '#818CF8', '#60A5FA', '#34D399', '#FBBF24'];

function getCumulativeStarSteps(m: RunMemberState): number {
  if (m.star >= 3) return 5;
  if (m.star === 2) return Math.min(4, 2 + (m.starPoints ?? 0));
  return Math.min(1, m.starPoints ?? 0);
}

export interface CassetteTrayRenderOptions {
  rehearsalPoints?: number;
  relicIds?: readonly string[];
  canAllocate?: boolean;
  canReorder?: boolean;
}

export function renderCassetteTray(
  map: RunMapState,
  members: readonly RunMemberState[],
  opts: CassetteTrayRenderOptions = {},
): string {
  const boss = ENEMY_BY_ID.get(map.bossEnemyId);
  const bossName = boss?.name ?? map.bossEnemyId;
  const targetScore = boss?.targetScore ?? 1050;
  const traitTitle = boss?.traitTitle ?? '未知特质';
  const traitText = boss?.traitText ?? '进入第 10 层迎战本幕 Boss。';
  const pts = opts.rehearsalPoints ?? 0;
  const relicIds = opts.relicIds ?? [];
  const canAllocate = Boolean(opts.canAllocate);

  let totalPower = 0;

  const slotsHtml = members.slice(0, 5).map((m, idx) => {
    const def = MEMBER_BY_ID.get(m.defId);
    const name = def?.name ?? m.defId;
    const rarity = def?.rarity ?? 'N';
    const isCore = rarity !== 'N';
    const isMax = isCore && m.star >= 3;
    const isCenter = idx === 2;
    const step = isCore ? getCumulativeStarSteps(m) : 0;
    const progPct = isCore ? (step / 5) * 100 : 0;
    const powerVal = (def ? getMemberBaseScore(def, m.star) : 0) + getMemberRunPermScoreBonus(m);
    totalPower += powerVal;

    const codePrefix = def?.bandId ? def.bandId.slice(0, 2).toUpperCase() : 'MB';
    const slotCode = `${codePrefix}-0${idx + 1}`;
    const portraitSrc = `/assets/portraits/${m.defId}.webp`;
    const initial = name.slice(0, 1);

    let trackHtml = `<div class="v2-staff-tape-code">TAPE // ${slotCode} · 1★</div>`;
    if (isCore) {
      const labels = ['+2', '2★', '', '', '3★'];
      const nodes = labels.map((lb, nIdx) => {
        const filled = step > nIdx;
        const isNext = step === nIdx && pts > 0 && canAllocate;
        const cls = filled ? 'filled' : isNext ? 'next' : '';
        const line = nIdx < 4 ? `<span class="v2-sp-line ${step > nIdx + 1 ? 'filled' : ''}"></span>` : '';
        return `<span class="v2-sp-node ${cls}">${lb}</span>${line}`;
      }).join('');
      trackHtml = `<div class="v2-star-path">${nodes}</div>`;
    }

    const gain = getRehearsalPointGain(m.star, relicIds);
    let btnHtml = `<button type="button" class="v2-spine-add-btn" disabled><small>固定</small>1★</button>`;
    if (isCore && canAllocate) {
      if (isMax) {
        btnHtml = `<button type="button" class="v2-spine-add-btn is-max" data-allocate-member="${escapeHtml(m.defId)}" ${pts <= 0 ? 'disabled' : ''} title="3★ 满星双倍排练收益 +${gain}"><small>MAX</small>+${gain}</button>`;
      } else {
        btnHtml = `<button type="button" class="v2-spine-add-btn" data-allocate-member="${escapeHtml(m.defId)}" ${pts <= 0 ? 'disabled' : ''} title="消耗 1 排练点：能力 +${gain} 并推进升星点"><span>+${gain}</span><small>加点</small></button>`;
      }
    } else if (isCore) {
      btnHtml = `<button type="button" class="v2-spine-add-btn ${isMax ? 'is-max' : ''}" disabled><small>${isMax ? 'MAX' : '星级'}</small>${m.star}★</button>`;
    }

    return `
      <div class="v2-molded-slot ${opts.canReorder ? 'is-draggable' : ''}" data-slot-index="${idx}" ${opts.canReorder ? 'draggable="true"' : ''}>
        <div class="v2-tape-spine ${isCenter ? 'is-center' : ''} ${isMax ? 'is-max' : ''}" data-member-tip="${escapeHtml(m.defId)}" data-member-star="${m.star}" data-slot-label="${isCenter ? 'C位' : `0${idx + 1}`}">
          <div class="v2-tape-inner">
            <div class="v2-tape-acrylic-sheen"></div>
            <div class="v2-spine-cap">
              <span class="v2-spine-slot">${isCenter ? 'C位' : `0${idx + 1}`}</span>
              <span class="v2-spine-rarity ${rarity.toLowerCase()}">${escapeHtml(rarity)}</span>
            </div>
            <div class="v2-spine-photo">
              <img src="${portraitSrc}" alt="${escapeHtml(name)}" onerror="this.style.display='none';this.nextElementSibling.style.display='block';" />
              <span class="v2-spine-photo-fallback" style="display:none;">${escapeHtml(initial)}</span>
            </div>
            <div class="v2-spine-main">
              <div class="v2-spine-progress-fill" style="--prog:${progPct}%;--prog-color:${PROG_COLORS[idx % PROG_COLORS.length]};"></div>
              <div class="v2-spine-top-line">
                <span class="v2-spine-name">${escapeHtml(name)}</span>
                <span class="v2-spine-code">${slotCode}</span>
              </div>
              ${trackHtml}
            </div>
            <div class="v2-spine-pwr">
              <small>PWR</small>
              <strong>${powerVal}</strong>
            </div>
            ${btnHtml}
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
          <div class="v2-pts-badge ${pts <= 0 ? 'is-empty' : ''}" data-testid="map-rehearsal-pts">
            <span>⚡ 排练点</span>
            <strong>${pts}</strong>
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
          ${slotsHtml || '<div class="v2-case-serial">阵容载入中…</div>'}
        </div>
        <div class="v2-left-footer">
          <div class="v2-band-total-pill">
            <span>乐队总能</span>
            <strong>${totalPower}</strong>
          </div>
          <span class="v2-case-serial">CASE // 5-BAY TRAY</span>
        </div>
      </section>
    </div>
  `;
}

export function bindCassetteTrayInteractions(
  container: HTMLElement,
  onAllocatePoint?: (memberDefId: string) => void,
  onSwapSlots?: (fromIdx: number, toIdx: number) => void,
): void {
  if (onAllocatePoint) {
    container.querySelectorAll<HTMLButtonElement>('[data-allocate-member]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.allocateMember;
        if (id) onAllocatePoint(id);
      });
    });
  }

  if (onSwapSlots) {
    let dragFrom: number | null = null;
    const slots = container.querySelectorAll<HTMLElement>('.v2-molded-slot[data-slot-index]');
    slots.forEach((slot) => {
      const idx = Number(slot.dataset.slotIndex);
      slot.addEventListener('dragstart', (e) => {
        dragFrom = idx;
        slot.classList.add('is-dragging');
        e.dataTransfer?.setData('text/plain', String(idx));
        document.querySelector('.v2-member-tooltip')?.classList.remove('is-show');
      });
      slot.addEventListener('dragend', () => {
        dragFrom = null;
        slots.forEach((s) => s.classList.remove('is-dragging', 'is-drop-target'));
      });
      slot.addEventListener('dragover', (e) => {
        if (dragFrom === null || dragFrom === idx) return;
        e.preventDefault();
        slot.classList.add('is-drop-target');
      });
      slot.addEventListener('dragleave', () => slot.classList.remove('is-drop-target'));
      slot.addEventListener('drop', (e) => {
        e.preventDefault();
        slot.classList.remove('is-drop-target');
        const from = dragFrom ?? Number(e.dataTransfer?.getData('text/plain'));
        if (!Number.isNaN(from) && from !== idx) onSwapSlots(from, idx);
      });
    });
  }

  let tip = document.querySelector<HTMLElement>('.v2-member-tooltip');
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'v2-member-tooltip';
    document.body.appendChild(tip);
  }

  container.querySelectorAll<HTMLElement>('[data-member-tip]').forEach((el) => {
    const defId = el.dataset.memberTip ?? '';
    const star = Number(el.dataset.memberStar ?? '1') as 1 | 2 | 3;
    const slotLabel = el.dataset.slotLabel ?? '';
    const def = MEMBER_BY_ID.get(defId);
    if (!def) return;
    const passive = getMemberPassive(def, star);
    const boundCardId = getMemberBoundCardId(def, star);
    const boundCard = boundCardId ? CARD_BY_ID.get(boundCardId) : undefined;

    el.addEventListener('mouseenter', () => {
      const r = el.getBoundingClientRect();
      tip!.innerHTML = `
        <div class="v2-tt-head">
          <span class="v2-tt-name">${escapeHtml(def.name)}</span>
          <span class="v2-tt-slot">${escapeHtml(slotLabel)} // ${star}★</span>
        </div>
        <div class="v2-tt-trait-name">【${escapeHtml(def.passiveTitle)}】</div>
        <div class="v2-tt-trait-desc">${escapeHtml(passive.desc)}</div>
        ${boundCard ? `<div class="v2-tt-card-tag">★ 专属牌《${escapeHtml(boundCard.name)}》</div>` : ''}
      `;
      tip!.style.left = `${Math.min(window.innerWidth - 276, r.right + 14)}px`;
      tip!.style.top = `${Math.min(window.innerHeight - 170, Math.max(20, r.top - 8))}px`;
      tip!.classList.add('is-show');
    });
    el.addEventListener('mouseleave', () => tip!.classList.remove('is-show'));
  });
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
