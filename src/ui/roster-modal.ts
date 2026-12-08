/**
 * V5.3 电池电量体力组件 + 技能点式排练与阵容弹窗（P3-11b）
 * - 电池体力组件供 run-hud / battle-hud / rehearsal-view 统一复用；
 * - 阵容弹窗采用图形化 5 节点技能树轨道，精简冗余文字并支持点节点或底部按钮原地加点。
 */
import {
  CARD_BY_ID, getMemberBaseScore, getMemberBoundCardId, getMemberPassive, MEMBER_BY_ID,
} from '../content/catalog';
import { getMemberCraftBaseBonus, MEMBER_CRAFT_META } from '../game/crafts';
import {
  allocateRehearsalPointInRun, getMemberRunPermScoreBonus, getRehearsalPointGain,
  getRequiredPointsForNextStar,
} from '../game/member-roster';
import type { RunController } from '../game/run-state';
import type { RunMemberState } from '../game/run-types';
import {
  getMemberPortraitUrl, getMemberThemeColor, renderMemberPortraitHtml, renderMemberStarsText,
} from './battle-art';
import { getSharedCardTooltip, hideSharedCardTooltip, toReadonlyCardInstance } from './card-renderer';
import { buildCardTooltipData } from './glossary';
import { bindSkillMilestoneTooltips, renderMemberSkillTrackHtml } from './roster-skill-track';
import { escapeHtml } from './tooltip';

export interface BatteryRenderOptions {
  size?: 'compact' | 'normal' | 'large';
  testId?: string;
  draining?: boolean;
}

/** 渲染电池电量样式的局外体力组件（3 格亮绿 / 2 格金黄 / 1 格告警红 / 0 格空电） */
export function renderBatteryStaminaHtml(
  stamina: number,
  maxStamina = 3,
  opts?: BatteryRenderOptions,
): string {
  const max = Math.max(1, Math.floor(maxStamina));
  const cur = Math.max(0, Math.min(max, Math.floor(stamina)));
  const toneCls = cur >= max ? 'is-full' : cur === 2 ? 'is-mid' : cur === 1 ? 'is-low' : 'is-empty';
  const sizeCls = opts?.size === 'compact' ? 'is-compact' : opts?.size === 'large' ? 'is-large' : '';
  const drainCls = opts?.draining ? 'is-draining' : '';
  const testId = opts?.testId ?? 'hud-stamina';

  const cells = Array.from({ length: max }, (_, idx) => {
    const lit = idx < cur;
    return `<span class="bat-cell ${lit ? 'is-lit' : 'is-off'}"></span>`;
  }).join('');

  const tip =
    cur > 0
      ? `局外电池体力 ${cur}/${max}：战斗第 6 回合超时自动消耗 1 格体力续打 1 回合（排练室可免费恢复 1 格）`
      : `局外电池体力已耗尽（0/${max}）：战斗超时将直接判负！请尽快前往排练室休息回体`;

  return `
    <div
      class="hud-battery ${toneCls} ${sizeCls} ${drainCls}"
      data-testid="${escapeHtml(testId)}"
      data-stamina="${cur}"
      data-max-stamina="${max}"
      title="${escapeHtml(tip)}"
    >
      <span class="bat-shell" aria-hidden="true">
        <span class="bat-cells">${cells}</span>
        <span class="bat-cap"></span>
      </span>
      <strong class="bat-num">${cur}/${max}</strong>
    </div>
  `;
}

export interface RosterModalAllocateOutcome {
  ok: boolean;
  gain?: number;
  promoted?: boolean;
  newStar?: 1 | 2 | 3;
  starPoints?: number;
  reason?: string;
  members?: readonly RunMemberState[];
  rehearsalPoints?: number;
  relicIds?: readonly string[];
}

export interface RosterModalOptions {
  members: readonly RunMemberState[];
  rehearsalPoints: number;
  relicIds: readonly string[];
  readOnly?: boolean;
  bannerText?: string;
  onAllocate?: (memberDefId: string) => RosterModalAllocateOutcome;
  onClose?: () => void;
}

let activeOverlay: HTMLElement | null = null;
let activeKeyHandler: ((e: KeyboardEvent) => void) | null = null;

export function closeRosterModal(): void {
  hideSharedCardTooltip();
  if (activeKeyHandler) {
    window.removeEventListener('keydown', activeKeyHandler);
    activeKeyHandler = null;
  }
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
  }
}

export function isRosterModalOpen(): boolean {
  return Boolean(activeOverlay && activeOverlay.isConnected);
}

function renderRosterMemberCard(
  m: RunMemberState,
  rehearsalPoints: number,
  relicIds: readonly string[],
  readOnly: boolean,
  justTrainedId: string | null,
): string {
  const def = MEMBER_BY_ID.get(m.defId);
  if (!def) return '';
  const isN = def.rarity === 'N';
  const base1 = getMemberBaseScore(def, 1);
  const craftBonus = getMemberCraftBaseBonus(m.craft);
  const rehearsalBonus = m.rehearsalScoreBonus ?? 0;
  const otherPerm = (m.permBaseScoreBonus ?? 0) + craftBonus;
  const totalBase = base1 + getMemberRunPermScoreBonus(m) + craftBonus;
  const spent = m.rehearsalPointsSpent ?? 0;
  const gain = getRehearsalPointGain(m.star, relicIds);
  const passive = getMemberPassive(def, m.star);
  const boundCard = CARD_BY_ID.get(getMemberBoundCardId(def, m.star));
  const craftMeta = m.craft ? MEMBER_CRAFT_META[m.craft] : null;
  const hasPortrait = Boolean(getMemberPortraitUrl(def.id));
  const posLabel = m.slotIndex === 2 ? 'C位' : `${m.slotIndex + 1}号`;
  const needNext = getRequiredPointsForNextStar(m.star);
  const canAllocate = !isN && !readOnly && rehearsalPoints > 0;

  const breakdownParts = [`基础 ${base1}`];
  if (rehearsalBonus > 0) breakdownParts.push(`排练 +${rehearsalBonus}`);
  if (otherPerm > 0) breakdownParts.push(`其他 +${otherPerm}`);

  let footerHtml = '';
  if (isN) {
    footerHtml = '<div class="rm-foot-muted">不可加点</div>';
  } else if (canAllocate) {
    const willPromote = m.star < 3 && m.starPoints + 1 >= needNext;
    const label = m.star >= 3
      ? `∞ 强化 +${gain}`
      : willPromote
        ? `★ 突破 ${m.star + 1}★ (+${gain})`
        : `+ 加点 (+${gain})`;
    footerHtml = `
      <button
        type="button"
        class="shell-btn ${willPromote ? 'shell-btn-primary is-promote' : m.star >= 3 ? 'shell-btn-secondary' : 'shell-btn-primary'} rm-alloc-btn"
        data-roster-allocate="${escapeHtml(def.id)}"
        data-testid="roster-allocate-${escapeHtml(def.id)}"
      >${label}</button>
    `;
  } else {
    footerHtml = `<div class="rm-foot-muted">${spent > 0 ? `已加 ${spent} 点` : '待排练'}</div>`;
  }

  return `
    <article
      class="rm-member-card rarity-${def.rarity} ${m.slotIndex === 2 ? 'is-center-slot' : ''} ${justTrainedId === def.id ? 'is-just-trained' : ''}"
      style="--m-color:${getMemberThemeColor(def.id)}"
      data-testid="roster-member-card-${escapeHtml(def.id)}"
    >
      <div class="rm-card-top">
        <span class="rm-pos-chip ${m.slotIndex === 2 ? 'is-center' : ''}">${posLabel}</span>
        <span class="cp-rarity-tag rarity-${def.rarity} rm-rarity-pill">${def.rarity}${isN ? '' : ` ${renderMemberStarsText(m.star, def.rarity)}`}</span>
        <span class="rm-score-pill" title="${escapeHtml(breakdownParts.join(' · '))}">${totalBase}</span>
      </div>
      <div class="rm-portrait-box ${hasPortrait ? 'has-portrait' : ''}">
        ${renderMemberPortraitHtml(def.id, def.name, 'rm-portrait-img')}
        ${craftMeta ? `<span class="rm-craft-badge">${escapeHtml(craftMeta.badge)}</span>` : ''}
        <div class="rm-name-plate">${escapeHtml(def.name)}</div>
      </div>
      ${renderMemberSkillTrackHtml(m, def, canAllocate, gain)}
      <div class="rm-ability-box">
        <div class="rm-passive-title">【${escapeHtml(passive.title)}】</div>
        <p class="rm-passive-desc">${escapeHtml(passive.desc)}</p>
        ${
          boundCard
            ? `<div class="rm-sig-chip" data-rm-card-tip="${escapeHtml(boundCard.id)}">${isN ? '🛠' : '✨'} 《${escapeHtml(boundCard.name)}》</div>`
            : ''
        }
      </div>
      <div class="rm-card-foot">${footerHtml}</div>
    </article>
  `;
}

/** 打开独立顶层「阵容与排练技能加点」弹窗（挂载于 document.body） */
export function openRosterModal(options: RosterModalOptions): void {
  closeRosterModal();

  let currentMembers = [...options.members];
  let currentPoints = options.rehearsalPoints;
  let currentRelics = [...options.relicIds];
  let feedbackText = options.bannerText ?? '';
  let justTrainedId: string | null = null;

  const overlay = document.createElement('div');
  overlay.className = 'roster-modal-overlay';
  overlay.dataset.testid = 'roster-modal';

  const close = () => {
    closeRosterModal();
    options.onClose?.();
  };

  const renderInner = () => {
    const ordered = [...currentMembers].sort((a, b) => a.slotIndex - b.slotIndex);
    const coreCount = ordered.filter((m) => MEMBER_BY_ID.get(m.defId)?.rarity !== 'N').length;
    const totalStars = ordered.reduce(
      (sum, m) => sum + (MEMBER_BY_ID.get(m.defId)?.rarity === 'N' ? 0 : m.star),
      0,
    );

    overlay.innerHTML = `
      <div class="roster-modal-dialog" role="dialog" aria-modal="true" aria-label="乐队阵容与排练加点">
        <header class="rm-header">
          <div class="rm-header-left">
            <h3 class="rm-title">🎸 阵容与排练</h3>
            <span class="d031-tag is-info">${coreCount} 核 · ${totalStars}★</span>
            <span class="rm-points-pill ${currentPoints > 0 ? 'has-points' : ''}" data-testid="roster-modal-points">
              ⚡ 排练点 <strong>${currentPoints}</strong>
            </span>
          </div>
          <button type="button" class="shell-btn shell-btn-ghost rm-close-btn" id="btn-close-roster" data-testid="btn-close-roster">
            ✕ 关闭
          </button>
        </header>

        ${
          feedbackText
            ? `<div class="rm-banner ${currentPoints > 0 ? 'is-accent' : ''}" data-testid="roster-modal-banner">${escapeHtml(feedbackText)}</div>`
            : ''
        }

        <div class="rm-roster-grid" data-testid="roster-modal-grid">
          ${ordered.map((m) => renderRosterMemberCard(m, currentPoints, currentRelics, Boolean(options.readOnly), justTrainedId)).join('')}
        </div>
      </div>
    `;

    const tooltip = getSharedCardTooltip();
    overlay.querySelector('#btn-close-roster')?.addEventListener('click', close);

    const handleAllocate = (defId: string | undefined) => {
      if (!defId || !options.onAllocate) return;
      hideSharedCardTooltip();
      const res = options.onAllocate(defId);
      if (res.ok) {
        if (res.members) currentMembers = [...res.members];
        if (typeof res.rehearsalPoints === 'number') currentPoints = res.rehearsalPoints;
        if (res.relicIds) currentRelics = [...res.relicIds];
        const mName = MEMBER_BY_ID.get(defId)?.name ?? defId;
        const starMsg = res.promoted && res.newStar ? ` · 突破 ${res.newStar}★!` : '';
        feedbackText = `✨ ${mName} 能力 +${res.gain ?? 2}${starMsg}`;
        justTrainedId = defId;
        renderInner();
      } else if (res.reason) {
        feedbackText = res.reason;
        justTrainedId = null;
        renderInner();
      }
    };

    overlay.querySelectorAll<HTMLButtonElement>('[data-roster-allocate]').forEach((btn) => {
      btn.addEventListener('click', () => handleAllocate(btn.dataset.rosterAllocate));
    });
    overlay.querySelectorAll<HTMLButtonElement>('[data-roster-node-allocate]').forEach((btn) => {
      btn.addEventListener('click', () => handleAllocate(btn.dataset.rosterNodeAllocate));
    });

    bindSkillMilestoneTooltips(overlay);

    overlay.querySelectorAll<HTMLElement>('[data-rm-card-tip]').forEach((chip) => {
      const cardId = chip.dataset.rmCardTip;
      const inst = cardId ? toReadonlyCardInstance(cardId) : null;
      if (!inst) return;
      const tipData = buildCardTooltipData(null, inst, inst.text, {});
      chip.addEventListener('pointerenter', (e) => {
        e.stopPropagation();
        tooltip.show(tipData, e.clientX, e.clientY, { anchorEl: chip, preferSide: 'top', padAnchorX: 8 });
      });
      chip.addEventListener('pointerleave', () => tooltip.hide());
    });
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  activeKeyHandler = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  window.addEventListener('keydown', activeKeyHandler);

  renderInner();
  document.body.appendChild(overlay);
  activeOverlay = overlay;
}

/** 快捷打开与 RunController 绑定的阵容详情与排练点分配弹窗 */
export function openRunRosterModal(
  run: RunController,
  opts?: {
    bannerText?: string;
    onAllocated?: (memberDefId: string, gain: number) => void;
    onClose?: () => void;
  },
): void {
  openRosterModal({
    members: run.state.members,
    rehearsalPoints: run.state.rehearsalPoints ?? 0,
    relicIds: run.state.relicIds,
    bannerText: opts?.bannerText,
    onAllocate: (memberDefId) => {
      const res = allocateRehearsalPointInRun(run, memberDefId);
      if (res.ok && res.gain) {
        opts?.onAllocated?.(memberDefId, res.gain);
      }
      return {
        ok: res.ok,
        gain: res.gain,
        promoted: res.promoted,
        newStar: res.newStar,
        starPoints: res.starPoints,
        reason: res.reason,
        members: run.state.members,
        rehearsalPoints: run.state.rehearsalPoints ?? 0,
        relicIds: run.state.relicIds,
      };
    },
    onClose: opts?.onClose,
  });
}
