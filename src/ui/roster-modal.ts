/**
 * V5.2 电池电量体力组件 + 独立阵容详情与排练点分配弹窗（D-037 #4/#8 & D-038 #1/#2）
 * - 电池体力组件供 run-hud / battle-hud / rehearsal-view 统一复用；
 * - 阵容详情弹窗支持随时查看 5 名成员立绘/站位/星级/基础+排练能力/被动/绑定招牌卡，并原地连续分配排练点。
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
  const posLabel = m.slotIndex === 2 ? '3号 · C位' : `${m.slotIndex + 1}号位`;
  const needNext = getRequiredPointsForNextStar(m.star);
  const starProgressText = isN
    ? '路人锁 1★'
    : m.star >= 3
      ? '满星 3★ · 双倍成长'
      : `升星 ${m.starPoints}/${needNext}`;

  const breakdownParts = [`基础 ${base1}`];
  if (rehearsalBonus > 0) breakdownParts.push(`排练 +${rehearsalBonus}`);
  if (otherPerm > 0) breakdownParts.push(`其他 +${otherPerm}`);

  let footerHtml = '';
  if (isN) {
    footerHtml = `<div class="rm-foot-muted">N 卡路人 · 不可分配排练点</div>`;
  } else if (readOnly) {
    footerHtml = `<div class="rm-foot-muted">已排练 ${spent} 点 · ${starProgressText}</div>`;
  } else if (rehearsalPoints > 0) {
    const willPromote = m.star < 3 && m.starPoints + 1 >= needNext;
    const label = m.star >= 3
      ? `⚡ 3★双倍排练 +${gain}`
      : willPromote
        ? `⚡ 排练 +${gain} · 突破 ${m.star + 1}★!`
        : `⚡ 排练 +${gain} · 升星 (${m.starPoints + 1}/${needNext})`;
    footerHtml = `
      <button
        type="button"
        class="shell-btn ${m.star >= 3 ? 'shell-btn-secondary' : 'shell-btn-primary'} rm-alloc-btn"
        data-roster-allocate="${escapeHtml(def.id)}"
        data-testid="roster-allocate-${escapeHtml(def.id)}"
      >${label}</button>
    `;
  } else {
    footerHtml = `<div class="rm-foot-muted">已排练 ${spent} 点 · 无剩余排练点</div>`;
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
      </div>
      <div class="rm-portrait-box ${hasPortrait ? 'has-portrait' : ''}">
        ${renderMemberPortraitHtml(def.id, def.name, 'rm-portrait-img')}
        <span class="rm-score-badge" title="${escapeHtml(breakdownParts.join(' · '))}">能力 ${totalBase}</span>
        ${craftMeta ? `<span class="rm-craft-badge">${escapeHtml(craftMeta.badge)}</span>` : ''}
        <div class="rm-name-plate">${escapeHtml(def.name)}</div>
      </div>
      <div class="rm-stat-strip">
        <span>${escapeHtml(breakdownParts.join(' · '))}</span>
        <strong>${isN ? '1★' : `排练 ${spent}点`}</strong>
      </div>
      <div class="rm-ability-box">
        <div class="rm-passive-title">【${escapeHtml(passive.title)}】<small>${escapeHtml(starProgressText)}</small></div>
        <p class="rm-passive-desc">${escapeHtml(passive.desc)}</p>
        ${
          boundCard
            ? `<div class="rm-sig-chip" data-rm-card-tip="${escapeHtml(boundCard.id)}">${isN ? '🛠 工具牌' : '✨ 招牌卡'}：《${escapeHtml(boundCard.name)}》</div>`
            : ''
        }
      </div>
      <div class="rm-card-foot">${footerHtml}</div>
    </article>
  `;
}

/** 打开独立顶层「阵容详情与排练点分配」弹窗（挂载于 document.body） */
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
      <div class="roster-modal-dialog" role="dialog" aria-modal="true" aria-label="乐队阵容与排练点分配">
        <header class="rm-header">
          <div class="rm-header-left">
            <h3 class="rm-title">🎸 乐队阵容详情</h3>
            <span class="d031-tag is-info">${coreCount} 核 · ${totalStars}★</span>
            <span class="rm-points-pill ${currentPoints > 0 ? 'has-points' : ''}" data-testid="roster-modal-points">
              ⚡ 待分配排练点 <strong>${currentPoints}</strong>
            </span>
          </div>
          <button type="button" class="shell-btn shell-btn-ghost rm-close-btn" id="btn-close-roster" data-testid="btn-close-roster">
            ✕ 关闭
          </button>
        </header>

        ${
          feedbackText
            ? `<div class="rm-banner ${currentPoints > 0 ? 'is-accent' : ''}" data-testid="roster-modal-banner">${escapeHtml(feedbackText)}</div>`
            : currentPoints > 0 && !options.readOnly
              ? `<div class="rm-banner is-accent" data-testid="roster-modal-banner">点击任意非 N 成员分配排练点：1★/2★ 同时获得 +2 能力与 +1 升星进度（与同名卡双线并进），3★ 满星双倍 +4 能力</div>`
              : ''
        }

        <div class="rm-roster-grid" data-testid="roster-modal-grid">
          ${ordered.map((m) => renderRosterMemberCard(m, currentPoints, currentRelics, Boolean(options.readOnly), justTrainedId)).join('')}
        </div>
      </div>
    `;

    const tooltip = getSharedCardTooltip();
    overlay.querySelector('#btn-close-roster')?.addEventListener('click', close);

    overlay.querySelectorAll<HTMLButtonElement>('[data-roster-allocate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const defId = btn.dataset.rosterAllocate;
        if (!defId || !options.onAllocate) return;
        hideSharedCardTooltip();
        const res = options.onAllocate(defId);
        if (res.ok) {
          if (res.members) currentMembers = [...res.members];
          if (typeof res.rehearsalPoints === 'number') currentPoints = res.rehearsalPoints;
          if (res.relicIds) currentRelics = [...res.relicIds];
          const mName = MEMBER_BY_ID.get(defId)?.name ?? defId;
          const starMsg = res.promoted && res.newStar
            ? `，突破至 ${res.newStar}★！`
            : typeof res.starPoints === 'number' && (res.newStar ?? 1) < 3
              ? `，升星 ${res.starPoints}/${getRequiredPointsForNextStar(res.newStar ?? 1)}`
              : '';
          feedbackText = `✨ ${mName} 能力值 +${res.gain ?? 2}${starMsg}（剩余排练点：${currentPoints}）`;
          justTrainedId = defId;
          renderInner();
        } else if (res.reason) {
          feedbackText = res.reason;
          justTrainedId = null;
          renderInner();
        }
      });
    });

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
