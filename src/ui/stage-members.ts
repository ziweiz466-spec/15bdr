/**
 * 5 人全画幅 TCG 角色卡组件（D-023R：全画幅 5 件套 / 左下斜置海报名 / 右下毛玻璃分值 / 悬停 Tooltip）
 */
import { MEMBER_BY_ID } from '../content/catalog';
import type { BattleState, CardInstance } from '../game/battle-types';
import { MEMBER_CRAFT_META } from '../game/crafts';
import { canTargetMemberSlot } from '../game/enemy-traits';
import { isDualCenterActive } from '../game/perform-members';
import { getMemberCurrentScore } from '../game/scoring';
import { getMemberPortraitUrl, getMemberThemeColor, renderMemberPortraitHtml, renderMemberStarsText } from './battle-art';
import { evaluateMemberVisualState } from './four-dim-fx';
import { buildMemberTooltipData } from './glossary';
import { formatCompactNumber } from './num-format';
import { escapeHtml, type TooltipController } from './tooltip';

export interface StageMembersCallbacks {
  onSwap: (slotA: number, slotB: number) => void;
  onSelectTargetMember: (slotIndex: number) => void;
  tooltip: TooltipController;
}

export interface StageRenderOptions {
  targetingCard: CardInstance | null;
  lockedTargetSlot?: number | null;
  interactionDisabled?: boolean;
  swapOriginSlot: number | null;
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

const prevFlippedMap = new WeakMap<HTMLElement, Set<string>>();

export function renderStageMembers(
  container: HTMLElement,
  state: BattleState,
  opts: StageRenderOptions,
  cb: StageMembersCallbacks,
): void {
  const ordered = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const doubleCenter = isDualCenterActive(state);
  const prevFlipped = prevFlippedMap.get(container) ?? new Set<string>();
  const nextFlipped = new Set<string>();

  container.innerHTML = ordered
    .map((m) => {
      const currentScore = opts.memberScoreOverrides?.get(m.defId) ?? getMemberCurrentScore(m);
      const formattedScore = formatCompactNumber(currentScore);
      const scoreToneClass = currentScore > m.baseScore ? 'is-buffed' : currentScore < m.baseScore ? 'is-nerfed' : '';
      const targeting = opts.targetingCard;
      const canTarget = targeting ? canTargetMemberSlot(state.enemy, targeting, m.slotIndex) && !m.absent : false;
      const blockedTarget = targeting ? !canTarget : false;
      const isSwapOrigin = opts.swapOriginSlot === m.slotIndex;
      const isLockedTarget = opts.lockedTargetSlot === m.slotIndex;
      const isPop = opts.activeStepMemberId === m.defId;
      const isPerforming = opts.performingMemberId === m.defId;
      const isSolo = opts.soloMemberId === m.defId;
      const isDrained = Boolean(opts.drainedMemberIds?.has(m.defId));
      const memberFx = evaluateMemberVisualState(state, m);

      const def = MEMBER_BY_ID.get(m.defId);
      const hasFlip = Boolean(def?.maskAlias);
      const isFlipped = Boolean(m.flipped);
      if (isFlipped) nextFlipped.add(m.defId);
      const justFlipped = isFlipped && !prevFlipped.has(m.defId);

      const cardClasses = [
        'album-card',
        hasFlip ? 'has-flip-mechanic' : '',
        isFlipped ? 'is-flipped' : '',
        justFlipped ? 'is-just-flipped' : '',
        m.craft ? `member-craft-${m.craft}` : '',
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

      const rarity = m.rarity ?? def?.rarity ?? 'R';
      const star = m.star ?? 1;
      const hasPortrait = Boolean(getMemberPortraitUrl(m.defId));
      const starLabel = rarity === 'N' ? 'N' : `${rarity} ${renderMemberStarsText(star, rarity)}`;
      const flipBadgeHtml = hasFlip
        ? isFlipped
          ? `<span class="ac-mask-alias" data-testid="member-mask-alias">🎭 ${escapeHtml(def!.maskAlias!)}</span>`
          : `<span class="ac-flip-progress" data-testid="member-flip-progress">🎭 ${m.flipProgress ?? 0}/${m.flipTarget ?? 3}</span>`
        : '';

      return `
        <div class="${colClasses}" data-slot="${m.slotIndex}" data-member-id="${escapeHtml(m.defId)}">
          <div class="${cardClasses}" data-slot="${m.slotIndex}" data-flipped="${isFlipped ? '1' : '0'}" style="--m-color: ${getMemberThemeColor(m.defId)}; --slot-idx: ${m.slotIndex}">
            ${isPop && opts.activeStepText ? `<div class="step-float-pop">${escapeHtml(opts.activeStepText)}</div>` : ''}
            ${isPerforming ? '<span class="member-eq-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' : ''}
            <div class="ac-art ${hasPortrait ? 'has-portrait' : ''}">
              <span class="ac-star-pill rarity-${rarity}">${escapeHtml(starLabel)}</span>
              ${flipBadgeHtml}
              ${m.locked ? '<span class="ac-lock">🔒</span>' : ''}
              ${m.craft ? `<span class="ac-craft-badge is-${m.craft}">${escapeHtml(MEMBER_CRAFT_META[m.craft].badge)}</span>` : ''}
              ${renderMemberPortraitHtml(m.defId, m.name)}
              <div class="ac-poster-name">${escapeHtml(m.name)}</div>
              <span class="ac-score ${scoreToneClass} ${formattedScore.length >= 4 ? 'is-compact' : ''}" data-member-score="${escapeHtml(m.defId)}">${formattedScore}</span>
            </div>
          </div>
          <div class="arch-swap-bar ${targeting || opts.interactionDisabled ? 'is-disabled' : ''}">
            <button type="button" class="swap-mini" data-swap-slot="${m.slotIndex}" data-dir="-1" ${disableLeft ? 'disabled' : ''}>◀</button>
            <button type="button" class="swap-mini" data-swap-slot="${m.slotIndex}" data-dir="1" ${disableRight ? 'disabled' : ''}>▶</button>
          </div>
        </div>
      `;
    })
    .join('');
  prevFlippedMap.set(container, nextFlipped);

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
      cb.tooltip.show(buildMemberTooltipData(member, def), e.clientX, e.clientY, {
        anchorEl: el,
        preferSide: slot <= 2 ? 'right' : 'left',
        padAnchorX: 6,
      });
    });
    el.addEventListener('pointerleave', () => cb.tooltip.hide());

    let suppressNextClick = false;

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
          suppressNextClick = true;
          if (hoveredSlot !== null && hoveredSlot !== slot) {
            opts.onToggleSwapOrigin(null);
            cb.onSwap(slot, hoveredSlot);
          }
          return;
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('mousedown', onRightCancel, true);
      window.addEventListener('contextmenu', onContextSuppress, true);
    });

    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (suppressNextClick) {
        suppressNextClick = false;
        return;
      }
      if (opts.targetingCard) {
        cb.onSelectTargetMember(slot);
      }
    });
  });
}
