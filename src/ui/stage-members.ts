/**
 * 5 人站位角色区组件（支持拖拽换位、点击换位、目标指定与演奏跳字高亮）
 */
import { MEMBER_BY_ID } from '../content/catalog';
import type { BattleState, CardInstance, MemberSlot } from '../game/battle-types';
import { canTargetMemberSlot, CENTER_SLOT_INDEX } from '../game/enemy-traits';
import { getAnonCenterMultBonus } from '../game/member-passives';
import { calcMemberSegment } from '../game/scoring';
import { buildMemberTooltipData } from './glossary';
import { escapeHtml, type TooltipController } from './tooltip';

export interface StageMembersCallbacks {
  onSwap: (slotA: number, slotB: number) => void;
  onSelectTargetMember: (slotIndex: number) => void;
  tooltip: TooltipController;
}

export interface StageRenderOptions {
  targetingCard: CardInstance | null;
  swapOriginSlot: number | null;
  onToggleSwapOrigin: (slot: number | null) => void;
  activeStepMemberId?: string;
  activeStepText?: string;
}

function getSlotLabel(slotIndex: number): string {
  if (slotIndex === CENTER_SLOT_INDEX) return '3 · C位';
  if (slotIndex === 0 || slotIndex === 4) return `${slotIndex + 1} · 边路`;
  return `${slotIndex + 1} 号位`;
}

function getPassiveLine(slot: MemberSlot): string {
  const def = MEMBER_BY_ID.get(slot.defId);
  if (!def) return '';
  if (slot.level === 0) return 'LV0 · 仅提供基础能力值';
  const title = slot.level >= 3 ? def.lv3Title ?? def.lv1Title : def.lv1Title;
  const activeHint =
    (slot.defId === 'member_anon' || (slot.defId === 'member_tomori' && slot.level >= 3)) && slot.slotIndex !== CENTER_SLOT_INDEX
      ? ' (需3号位)'
      : '';
  return `LV${slot.level} · ${title ?? ''}${activeHint}`;
}

export function renderStageMembers(
  container: HTMLElement,
  state: BattleState,
  opts: StageRenderOptions,
  cb: StageMembersCallbacks,
): void {
  const ordered = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  container.innerHTML = ordered
    .map((m) => {
      const def = MEMBER_BY_ID.get(m.defId);
      const effectiveMult = m.personalMult + getAnonCenterMultBonus(m);
      const rawScore = m.baseScore + m.permBonus + m.tempBonus;
      const seg = calcMemberSegment(m);
      const isCenter = m.slotIndex === CENTER_SLOT_INDEX;
      const isEdge = m.slotIndex === 0 || m.slotIndex === 4;

      const targeting = opts.targetingCard;
      const canTarget = targeting ? canTargetMemberSlot(state.enemy, targeting, m.slotIndex) && !m.absent : false;
      const blockedTarget = targeting ? !canTarget : false;
      const isSwapOrigin = opts.swapOriginSlot === m.slotIndex;
      const isPop = opts.activeStepMemberId === m.defId;

      const classes = [
        'member-card',
        isCenter ? 'is-center' : '',
        isEdge ? 'is-edge' : '',
        targeting && canTarget ? 'is-valid-target' : '',
        blockedTarget ? 'is-blocked-target' : '',
        isSwapOrigin ? 'is-swap-origin' : '',
        isPop ? 'is-performing-pop' : '',
      ]
        .filter(Boolean)
        .join(' ');

      return `
        <div class="${classes}" data-slot="${m.slotIndex}" data-member-id="${escapeHtml(m.defId)}">
          <div class="member-slot-tag">${getSlotLabel(m.slotIndex)}</div>
          <div class="member-head">
            <span class="member-name">${escapeHtml(m.name)}</span>
            <span class="member-lv lv-${m.level}">LV${m.level}</span>
          </div>
          <div class="member-stats">
            <div class="stat-chip" title="基础 ${m.baseScore} + 永久 ${m.permBonus} + 临时 ${m.tempBonus}">
              <span>能力</span>
              <strong>${rawScore}</strong>
              ${m.permBonus > 0 || m.tempBonus !== 0 ? `<small>(+${m.permBonus + m.tempBonus})</small>` : ''}
            </div>
            <div class="stat-chip mult">
              <span>倍率</span>
              <strong>×${effectiveMult.toFixed(2)}</strong>
            </div>
          </div>
          <div class="member-segment">预计段分 <strong>${seg}</strong></div>
          <div class="member-passive">${escapeHtml(getPassiveLine(m))}</div>
          ${def ? `<div class="member-cost-dot">${def.cost}块</div>` : ''}
          ${blockedTarget ? '<div class="member-blocked-mask">星探禁止指定C位红牌</div>' : ''}
          ${isPop && opts.activeStepText ? `<div class="step-float-pop">${escapeHtml(opts.activeStepText)}</div>` : ''}
        </div>
      `;
    })
    .join('');

  const cards = container.querySelectorAll<HTMLElement>('.member-card');
  cards.forEach((el) => {
    const slot = Number(el.dataset.slot);
    const member = ordered.find((m) => m.slotIndex === slot);
    if (!member) return;
    const def = MEMBER_BY_ID.get(member.defId);

    el.addEventListener('pointerenter', (e) => {
      cb.tooltip.show(buildMemberTooltipData(member, def), e.clientX, e.clientY);
    });
    el.addEventListener('pointermove', (e) => {
      cb.tooltip.show(buildMemberTooltipData(member, def), e.clientX, e.clientY);
    });
    el.addEventListener('pointerleave', () => cb.tooltip.hide());

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || state.phase !== 'setup' || state.pendingChoice) return;
      if (opts.targetingCard) return; // targeting handled on click

      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;
      let ghost: HTMLElement | null = null;
      let hoveredSlot: number | null = null;

      const onMove = (ev: PointerEvent) => {
        const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        if (!dragging && dist > 8) {
          dragging = true;
          cb.tooltip.setSuppressed(true);
          el.classList.add('is-dragging-source');
          ghost = el.cloneNode(true) as HTMLElement;
          ghost.className = 'member-card drag-ghost member-ghost';
          ghost.style.width = `${el.offsetWidth}px`;
          document.body.appendChild(ghost);
        }
        if (dragging && ghost) {
          ghost.style.left = `${ev.clientX - el.offsetWidth / 2}px`;
          ghost.style.top = `${ev.clientY - el.offsetHeight / 2}px`;
          container.querySelectorAll('.is-swap-target').forEach((n) => n.classList.remove('is-swap-target'));
          const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('.member-card');
          const targetSlot = under ? Number(under.dataset.slot) : NaN;
          if (!Number.isNaN(targetSlot) && targetSlot !== slot) {
            hoveredSlot = targetSlot;
            under?.classList.add('is-swap-target');
          } else {
            hoveredSlot = null;
          }
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        if (ghost) ghost.remove();
        el.classList.remove('is-dragging-source');
        container.querySelectorAll('.is-swap-target').forEach((n) => n.classList.remove('is-swap-target'));
        cb.tooltip.setSuppressed(false);

        if (dragging) {
          if (hoveredSlot !== null && hoveredSlot !== slot) {
            opts.onToggleSwapOrigin(null);
            cb.onSwap(slot, hoveredSlot);
          }
          return;
        }

        // Click fallback: swap two members by click
        if (opts.swapOriginSlot === null) {
          opts.onToggleSwapOrigin(slot);
        } else if (opts.swapOriginSlot === slot) {
          opts.onToggleSwapOrigin(null);
        } else {
          const from = opts.swapOriginSlot;
          opts.onToggleSwapOrigin(null);
          cb.onSwap(from, slot);
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    el.addEventListener('click', () => {
      if (opts.targetingCard) {
        cb.onSelectTargetMember(slot);
      }
    });
  });
}
