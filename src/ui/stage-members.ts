/**
 * 5 人 TCG 拱形专辑角色卡组件（P2-3a：6层结构 / 拨片费用 / 星标 / 气泡技能 / 换位箭头与拖拽）
 */
import { MEMBER_BY_ID } from '../content/catalog';
import type { BattleState, CardInstance, MemberSlot } from '../game/battle-types';
import { canTargetMemberSlot, CENTER_SLOT_INDEX } from '../game/enemy-traits';
import { isDualCenterActive } from '../game/perform-members';
import { getMemberCurrentScore } from '../game/scoring';
import { getMemberThemeColor, renderMemberPortraitSvg } from './battle-art';
import { evaluateMemberVisualState } from './four-dim-fx';
import { buildMemberTooltipData } from './glossary';
import { formatCompactNumber } from './num-format';
import { escapeHtml, type TooltipController } from './tooltip';

export interface StageMembersCallbacks {
  onSwap: (slotA: number, slotB: number) => void;
  onSelectTargetMember: (slotIndex: number) => void;
  onToggleSkillDialog: (memberDefId: string | null) => void;
  tooltip: TooltipController;
}

export interface StageRenderOptions {
  targetingCard: CardInstance | null;
  lockedTargetSlot?: number | null;
  interactionDisabled?: boolean;
  swapOriginSlot: number | null;
  openSkillMemberId: string | null;
  onToggleSwapOrigin: (slot: number | null) => void;
  activeStepMemberId?: string;
  activeStepText?: string;
  memberScoreOverrides?: Map<string, number>;
  performingMemberId?: string | null;
  performingTier?: 1 | 2 | 3;
  soloMemberId?: string | null;
  drainedMemberIds?: Set<string>;
  isCountIn?: boolean;
}

function getSlotBadge(slotIndex: number, doubleCenter: boolean): string {
  if (slotIndex === CENTER_SLOT_INDEX || (doubleCenter && slotIndex === 1)) return 'C位';
  if (slotIndex === 0 || slotIndex === 4) return `${slotIndex + 1}·边`;
  return `${slotIndex + 1}号`;
}

function getSkillDialogBody(slot: MemberSlot): { title: string; body: string } {
  const def = MEMBER_BY_ID.get(slot.defId);
  if (!def) return { title: `${slot.name} · LV${slot.level}`, body: '暂无被动信息。' };
  if (slot.level === 0) {
    return {
      title: `${slot.name} · LV0`,
      body: 'LV0 暂未解锁被动（在排练室升至 LV1 解锁）',
    };
  }
  if (slot.level >= 3) {
    return {
      title: `${slot.name} · LV3 · ${def.lv3Title ?? '觉醒'}`,
      body: def.lv3Desc,
    };
  }
  return {
    title: `${slot.name} · LV${slot.level} · ${def.lv1Title ?? '被动'}`,
    body: def.lv1Desc,
  };
}

export function renderStageMembers(
  container: HTMLElement,
  state: BattleState,
  opts: StageRenderOptions,
  cb: StageMembersCallbacks,
): void {
  const ordered = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const doubleCenter = isDualCenterActive(state);

  container.innerHTML = ordered
    .map((m) => {
      const def = MEMBER_BY_ID.get(m.defId);
      const currentScore = opts.memberScoreOverrides?.get(m.defId) ?? getMemberCurrentScore(m);
      const formattedScore = formatCompactNumber(currentScore);
      const stars = m.level > 0 ? '★'.repeat(m.level) : '';
      const targeting = opts.targetingCard;
      const canTarget = targeting ? canTargetMemberSlot(state.enemy, targeting, m.slotIndex) && !m.absent : false;
      const blockedTarget = targeting ? !canTarget : false;
      const isSwapOrigin = opts.swapOriginSlot === m.slotIndex;
      const isLockedTarget = opts.lockedTargetSlot === m.slotIndex;
      const isPop = opts.activeStepMemberId === m.defId;
      const isPerforming = opts.performingMemberId === m.defId;
      const isSolo = opts.soloMemberId === m.defId;
      const isDrained = Boolean(opts.drainedMemberIds?.has(m.defId));
      const isSkillOpen = opts.openSkillMemberId === m.defId;
      const memberFx = evaluateMemberVisualState(state, m);
      const skillInfo = getSkillDialogBody(m);

      const cardClasses = [
        'album-card',
        m.locked ? 'is-locked' : '',
        memberFx.readyGlow ? 'has-member-ready' : '',
        targeting && canTarget ? 'is-valid-target' : '',
        blockedTarget ? 'is-blocked-target' : '',
        isLockedTarget ? 'is-drop-hover' : '',
        isSwapOrigin ? 'is-swap-origin' : '',
        isPop ? 'is-performing-pop' : '',
        isPerforming ? `is-member-performing is-perf-tier-${opts.performingTier ?? 1}` : '',
        isSolo ? 'is-solo-spotlight' : '',
        opts.soloMemberId && !isSolo ? 'is-solo-bystander' : '',
        isDrained && !isPerforming ? 'is-member-drained' : '',
        opts.isCountIn ? 'is-countin-ready' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const colClasses = [
        'member-col',
        doubleCenter && m.slotIndex === 1 ? 'is-double-center' : '',
        isSolo ? 'is-solo-beam' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const leftPartner = ordered.find((o) => o.slotIndex === m.slotIndex - 1);
      const rightPartner = ordered.find((o) => o.slotIndex === m.slotIndex + 1);
      const disableLeft =
        m.slotIndex === 0 || m.locked || Boolean(leftPartner?.locked) || Boolean(targeting) || Boolean(opts.interactionDisabled);
      const disableRight =
        m.slotIndex === 4 || m.locked || Boolean(rightPartner?.locked) || Boolean(targeting) || Boolean(opts.interactionDisabled);

      return `
        <div class="${colClasses}" data-slot="${m.slotIndex}" data-member-id="${escapeHtml(m.defId)}">
          <div class="skill-dialog ${isSkillOpen ? 'open' : ''}">
            <div class="sd-head">
              <span>${escapeHtml(skillInfo.title)}</span>
              <button type="button" class="sd-close" data-close-skill="${escapeHtml(m.defId)}">✕</button>
            </div>
            <div>${escapeHtml(skillInfo.body).replace(/\n/g, '<br/>')}</div>
          </div>
          <div class="${cardClasses}" data-slot="${m.slotIndex}" style="--m-color: ${getMemberThemeColor(m.defId)}; --slot-idx: ${m.slotIndex}">
            ${isPop && opts.activeStepText ? `<div class="step-float-pop">${escapeHtml(opts.activeStepText)}</div>` : ''}
            ${isPerforming ? '<span class="member-eq-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' : ''}
            <div class="ac-art">
              <span class="ac-pick-cost">${def?.cost ?? 3}</span>
              ${stars ? `<span class="ac-stars-top">${stars}</span>` : ''}
              ${m.locked ? '<span class="ac-lock">🔒</span>' : ''}
              ${renderMemberPortraitSvg(m.defId)}
              <div class="ac-poster-name">${escapeHtml(m.name)}</div>
              <button
                type="button"
                class="skill-bubble-btn ${m.level === 0 ? 'is-spent' : memberFx.readyGlow ? 'is-ready-passive' : ''}"
                data-skill-id="${escapeHtml(m.defId)}"
                title="${escapeHtml(memberFx.hint ? `查看角色技能（${memberFx.hint}）` : '查看角色技能')}"
              >💬<span class="skill-red-dot"></span></button>
            </div>
            <div class="ac-footer">
              <span class="ac-role">${getSlotBadge(m.slotIndex, doubleCenter)}</span>
              <span class="ac-score ${formattedScore.length >= 4 ? 'is-compact' : ''}" data-member-score="${escapeHtml(m.defId)}">${formattedScore}</span>
            </div>
          </div>
          <div class="arch-swap-bar">
            <button type="button" class="swap-mini" data-swap-slot="${m.slotIndex}" data-dir="-1" ${disableLeft ? 'disabled' : ''}>◀</button>
            <button type="button" class="swap-mini" data-swap-slot="${m.slotIndex}" data-dir="1" ${disableRight ? 'disabled' : ''}>▶</button>
          </div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll<HTMLButtonElement>('[data-skill-id]').forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.skillId ?? null;
      cb.tooltip.hide();
      cb.onToggleSkillDialog(opts.openSkillMemberId === id ? null : id);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-close-skill]').forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      cb.onToggleSkillDialog(null);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('.swap-mini').forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const slot = Number(btn.dataset.swapSlot);
      const dir = Number(btn.dataset.dir);
      if (!Number.isNaN(slot) && !Number.isNaN(dir)) {
        cb.onSwap(slot, slot + dir);
      }
    });
  });

  container.querySelectorAll<HTMLElement>('.album-card').forEach((el) => {
    const slot = Number(el.dataset.slot);
    const member = ordered.find((m) => m.slotIndex === slot);
    if (!member) return;
    const def = MEMBER_BY_ID.get(member.defId);

    el.addEventListener('pointerenter', (e) => {
      if (opts.openSkillMemberId) return;
      cb.tooltip.show(buildMemberTooltipData(member, def), e.clientX, e.clientY);
    });
    el.addEventListener('pointermove', (e) => {
      if (opts.openSkillMemberId) return;
      cb.tooltip.show(buildMemberTooltipData(member, def), e.clientX, e.clientY);
    });
    el.addEventListener('pointerleave', () => cb.tooltip.hide());

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || state.phase !== 'setup' || state.pendingChoice || opts.interactionDisabled) return;
      if (opts.targetingCard || member.locked) return;

      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;
      let cancelled = false;
      let ghost: HTMLElement | null = null;
      let hoveredSlot: number | null = null;

      const cleanupDragVisuals = () => {
        if (ghost) {
          ghost.remove();
          ghost = null;
        }
        el.classList.remove('is-dragging-source');
        container.querySelectorAll('.is-swap-target').forEach((n) => n.classList.remove('is-swap-target'));
        cb.tooltip.setSuppressed(false);
      };

      const cancelSwapDrag = () => {
        if (cancelled) return;
        cancelled = true;
        cleanupDragVisuals();
        if (opts.swapOriginSlot !== null) opts.onToggleSwapOrigin(null);
      };

      const onMove = (ev: PointerEvent) => {
        if (cancelled) return;
        if ((ev.buttons & 2) !== 0) {
          cancelSwapDrag();
          return;
        }
        const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        if (!dragging && dist > 8) {
          dragging = true;
          cb.tooltip.setSuppressed(true);
          el.classList.add('is-dragging-source');
          ghost = el.cloneNode(true) as HTMLElement;
          ghost.className = 'album-card drag-ghost';
          ghost.style.width = `${el.offsetWidth}px`;
          ghost.style.height = `${el.offsetHeight}px`;
          document.body.appendChild(ghost);
        }
        if (dragging && ghost) {
          ghost.style.left = `${ev.clientX - el.offsetWidth / 2}px`;
          ghost.style.top = `${ev.clientY - el.offsetHeight / 2}px`;
          container.querySelectorAll('.is-swap-target').forEach((n) => n.classList.remove('is-swap-target'));
          const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('.album-card');
          const targetSlot = under ? Number(under.dataset.slot) : NaN;
          if (!Number.isNaN(targetSlot) && targetSlot !== slot) {
            hoveredSlot = targetSlot;
            under?.classList.add('is-swap-target');
          } else {
            hoveredSlot = null;
          }
        }
      };

      const onRightCancel = (ev: MouseEvent) => {
        if (ev.button !== 2) return;
        ev.preventDefault();
        cancelSwapDrag();
      };

      const onContextSuppress = (ev: MouseEvent) => {
        ev.preventDefault();
        cancelSwapDrag();
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('mousedown', onRightCancel, true);
        window.removeEventListener('contextmenu', onContextSuppress, true);
        cleanupDragVisuals();
        if (cancelled) return;

        if (dragging) {
          if (hoveredSlot !== null && hoveredSlot !== slot) {
            opts.onToggleSwapOrigin(null);
            cb.onSwap(slot, hoveredSlot);
          }
          return;
        }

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
      window.addEventListener('mousedown', onRightCancel, true);
      window.addEventListener('contextmenu', onContextSuppress, true);
    });

    el.addEventListener('click', () => {
      if (opts.targetingCard) {
        cb.onSelectTargetMember(slot);
      }
    });
  });
}
