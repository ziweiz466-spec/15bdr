import { getStageHost } from './stage';
/**
 * 极简 5 要素扇形手牌组件（P2-3a-sts：指向牌原地/上浮仅箭头瞄准 + 右键取消拖拽 + 原地选牌）
 */
import type { ScryAction } from '../game/battle-scry';
import type { BattleState, CardInstance } from '../game/battle-types';
import {
  type EvictionPreview,
  getCardDisplayInfo,
  previewCardBackstageEviction,
} from '../game/card-preview';
import { canTargetMemberSlot } from '../game/enemy-traits';
import { clearAimLine, showAimLine } from './battle-art';
import { renderUnifiedCardHtml } from './card-renderer';
import { bindCassetteGlare } from './member-card-renderer';
import type { HandChoiceMode, ScryChoiceMode } from './in-place-choice';
import { renderScryInPlacePanel } from './in-place-scry';
import { buildCardTooltipData } from './glossary';
import { computeHandFanLayout } from './layout-math';
import { escapeHtml, type TooltipController } from './tooltip';

export interface HandPanelCallbacks {
  onSelectCard: (cardUid: string | null) => void;
  onPlayCard: (cardUid: string, memberSlot?: number) => void;
  onInvalidPlay: (reason: string) => void;
  onPreviewEviction: (preview: EvictionPreview | null) => void;
  onHoverCard: (card: CardInstance | null) => void;
  onDragStateChange: (card: CardInstance | null) => void;
  onPickChoiceCard?: (cardUid: string) => void;
  onSetScryAction?: (cardUid: string, action: ScryAction) => void;
  onCancelSelection?: () => void;
  tooltip: TooltipController;
}

export interface HandRenderOptions {
  selectedCardUid: string | null;
  choiceMode?: HandChoiceMode;
  scryChoice?: ScryChoiceMode;
  activeStepCardUid?: string;
  activeStepText?: string;
  membersContainerEl: HTMLElement | null;
}

let activeAimCleanup: (() => void) | null = null;
let activeDragCleanup: (() => void) | null = null;
let activeResizeObs: ResizeObserver | null = null;
let lastPointer: { x: number; y: number } | null = null;

function resolveCardWidth(): number {
  return Math.min(182, Math.max(148, Math.round(window.innerWidth * 0.095)));
}

export function renderHandPanel(
  container: HTMLElement,
  state: BattleState,
  opts: HandRenderOptions,
  cb: HandPanelCallbacks,
): void {
  activeAimCleanup?.();
  activeAimCleanup = null;
  activeDragCleanup?.();
  activeDragCleanup = null;
  activeResizeObs?.disconnect();
  activeResizeObs = null;
  clearAimLine();

  if (opts.scryChoice && cb.onSetScryAction) {
    renderScryInPlacePanel(container, state, opts.scryChoice, cb.tooltip, cb.onSetScryAction);
    return;
  }

  const n = state.hand.length;
  if (n === 0) {
    container.innerHTML = '<div class="hand-empty">本回合手牌已打空，点击右侧【▶ LIVE!】开始演奏</div>';
    return;
  }

  let layout = computeHandFanLayout(n, container.clientWidth || 720, resolveCardWidth());
  const choice = opts.choiceMode;

  const cardsHtml = state.hand
    .map((card, i) => {
      const info = getCardDisplayInfo(state, card);
      const isSelected = !choice && opts.selectedCardUid === card.uid;
      const isPop = opts.activeStepCardUid === card.uid;
      const isChoiceSource = Boolean(choice && choice.sourceCardUid === card.uid);
      const isChoiceCandidate = Boolean(choice && choice.candidateUids.has(card.uid));
      const isChoicePicked = Boolean(choice && choice.pickedUids.has(card.uid));
      const isChoiceDimmed = Boolean(choice && !isChoiceSource && !isChoiceCandidate);
      const slotGeo = layout.cards[i]!;

      const extraClasses = [
        !choice ? (info.playable ? 'is-playable' : 'is-unplayable') : '',
        isSelected ? 'is-selected' : '',
        isPop ? 'is-performing-pop' : '',
        isChoiceSource ? 'is-choice-source' : '',
        isChoiceCandidate ? 'is-choice-candidate' : '',
        isChoicePicked ? 'is-choice-picked' : '',
        isChoiceDimmed ? 'is-choice-dimmed' : '',
      ].filter(Boolean);

      const overlayTopHtml = [
        isPop && opts.activeStepText ? `<div class="step-float-pop">${escapeHtml(opts.activeStepText)}</div>` : '',
        isChoicePicked ? '<div class="choice-pick-tag">✓ 已选</div>' : '',
        isChoiceSource ? '<div class="choice-source-tag">打出中</div>' : '',
      ].filter(Boolean).join('');

      return renderUnifiedCardHtml(card, {
        variant: 'hand',
        battleState: state,
        extraClasses,
        attrs: { 'data-card-uid': card.uid, 'data-hand-idx': i },
        style: `margin-left:${slotGeo.marginLeft}px; --fan-y:${slotGeo.offsetY}px; --fan-rot:${slotGeo.rotDeg}deg; --fan-shift:0px; z-index:${10 + i};`,
        overlayTopHtml,
      });
    })
    .join('');

  container.innerHTML = `<div class="hand-fan">${cardsHtml}</div>`;
  bindCassetteGlare(container, '.play-card');
  const cardEls = [...container.querySelectorAll<HTMLElement>('.play-card')];

  const applyFanSpread = (hoverIdx: number | null) => {
    const spread = layout.neighborSpreadPx;
    cardEls.forEach((node, idx) => {
      if (hoverIdx === null || spread <= 0 || idx === hoverIdx) {
        node.style.setProperty('--fan-shift', '0px');
        return;
      }
      const dist = Math.abs(idx - hoverIdx);
      const shift = Math.round(spread / Math.sqrt(dist)) * (idx < hoverIdx ? -1 : 1);
      node.style.setProperty('--fan-shift', `${shift}px`);
    });
  };

  if (typeof ResizeObserver !== 'undefined') {
    activeResizeObs = new ResizeObserver(() => {
      layout = computeHandFanLayout(n, container.clientWidth || 720, resolveCardWidth());
      cardEls.forEach((node, idx) => {
        node.style.marginLeft = `${layout.cards[idx]?.marginLeft ?? 0}px`;
      });
    });
    activeResizeObs.observe(container);
  }

  cardEls.forEach((el, idx) => {
    const uid = el.dataset.cardUid;
    const card = state.hand.find((c) => c.uid === uid);
    if (!card) return;
    const info = getCardDisplayInfo(state, card);
    const eviction = previewCardBackstageEviction(state, card);
    const tooltipPayload = buildCardTooltipData(state, card, info.dynamicText, {
      unplayableReason: choice ? undefined : info.unplayableReason,
      conditionBadge: info.conditionBadge,
      eviction: choice ? null : eviction,
      modifierNotes: info.modifierNotes,
    });
    const preferSide = idx < n / 2 ? 'right' : 'left';

    el.addEventListener('pointerenter', (e) => {
      lastPointer = { x: e.clientX, y: e.clientY };
      applyFanSpread(idx);
      cb.tooltip.show(tooltipPayload, e.clientX, e.clientY, { anchorEl: el, preferSide, padAnchorX: 10, padAnchorTop: 28 });
      if (!choice) {
        cb.onPreviewEviction(info.playable ? eviction : null);
        cb.onHoverCard(info.playable ? card : null);
      }
    });
    el.addEventListener('pointerleave', () => {
      applyFanSpread(null);
      cb.tooltip.hide();
      if (!choice && !opts.selectedCardUid) {
        cb.onPreviewEviction(null);
        cb.onHoverCard(null);
      }
    });

    if (choice) {
      if (choice.candidateUids.has(card.uid)) {
        el.addEventListener('click', (e) => {
          if (e.button !== 0) return;
          cb.tooltip.hide();
          cb.onPickChoiceCard?.(card.uid);
        });
      }
      return;
    }

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || state.phase !== 'setup' || state.pendingChoice) return;
      lastPointer = { x: e.clientX, y: e.clientY };
      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;
      let cancelled = false;
      let ghost: HTMLElement | null = null;
      let dropSlot: number | undefined;
      let blockedDropSlot: number | undefined;
      let overStage = false;

      const clearHighlights = () => {
        opts.membersContainerEl?.querySelectorAll('.is-drop-hover').forEach((n) => n.classList.remove('is-drop-hover'));
      };
      const cleanupVisuals = () => {
        if (ghost) { ghost.remove(); ghost = null; }
        clearAimLine();
        el.classList.remove('is-dragging-source', 'is-aiming');
        clearHighlights();
        applyFanSpread(null);
        cb.tooltip.setSuppressed(false);
        cb.onDragStateChange(null);
      };
      const detachListeners = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('mousedown', onRightCancel, true);
        window.removeEventListener('contextmenu', onContextSuppress, true);
        activeDragCleanup = null;
      };
      const cancelActiveDrag = () => {
        if (cancelled) return;
        cancelled = true;
        cleanupVisuals();
        cb.onPreviewEviction(null);
        cb.onHoverCard(null);
        cb.onCancelSelection?.();
      };

      const onMove = (ev: PointerEvent) => {
        if (cancelled) return;
        if ((ev.buttons & 2) !== 0) {
          cancelActiveDrag();
          return;
        }
        lastPointer = { x: ev.clientX, y: ev.clientY };
        const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        if (!dragging && dist > 10) {
          if (!info.playable) return;
          dragging = true;
          cb.tooltip.setSuppressed(true);
          cb.onDragStateChange(card);
          cb.onPreviewEviction(eviction);
          if (info.needsMemberTarget) {
            el.classList.add('is-aiming');
          } else {
            el.classList.add('is-dragging-source');
            ghost = el.cloneNode(true) as HTMLElement;
            ghost.className = `play-card c-${card.color} drag-ghost`;
            ghost.style.marginLeft = '0';
            ghost.style.width = `${el.offsetWidth}px`;
            ghost.style.height = `${el.offsetHeight}px`;
            getStageHost().appendChild(ghost);
          }
        }
        if (!dragging) return;

        if (ghost) {
          ghost.style.left = `${ev.clientX - el.offsetWidth / 2}px`;
          ghost.style.top = `${ev.clientY - el.offsetHeight / 2}px`;
        }

        clearHighlights();
        if (info.needsMemberTarget) {
          const underMember = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('.album-card');
          const slot = underMember ? Number(underMember.dataset.slot) : NaN;
          if (!Number.isNaN(slot) && canTargetMemberSlot(state.enemy, card, slot)) {
            dropSlot = slot;
            blockedDropSlot = undefined;
            underMember?.classList.add('is-drop-hover');
          } else {
            dropSlot = undefined;
            blockedDropSlot = !Number.isNaN(slot) ? slot : undefined;
          }
          showAimLine(el, ev.clientX, ev.clientY, blockedDropSlot === undefined);
        } else {
          const handRect = container.getBoundingClientRect();
          overStage = ev.clientY < handRect.top + 12;
        }
      };

      const onRightCancel = (ev: MouseEvent) => { if (ev.button === 2) { ev.preventDefault(); cancelActiveDrag(); } };
      const onContextSuppress = (ev: MouseEvent) => { ev.preventDefault(); cancelActiveDrag(); };

      const onUp = () => {
        detachListeners();
        cleanupVisuals();
        if (cancelled) return;

        if (dragging) {
          cb.onPreviewEviction(null);
          cb.onHoverCard(null);
          if (info.needsMemberTarget) {
            if (dropSlot !== undefined) cb.onPlayCard(card.uid, dropSlot);
            else if (blockedDropSlot !== undefined) cb.onInvalidPlay('星探禁止指定 C 位红牌，请选择其他角色');
          } else if (overStage) {
            cb.onPlayCard(card.uid);
          }
          return;
        }

        if (!info.playable) {
          el.classList.remove('shake-anim');
          void el.offsetWidth;
          el.classList.add('shake-anim');
          cb.onInvalidPlay(info.unplayableReason ?? '当前无法打出此牌');
          return;
        }

        if (opts.selectedCardUid === card.uid) {
          cb.onSelectCard(null);
          if (!info.needsMemberTarget) cb.onPlayCard(card.uid);
        } else {
          cb.onSelectCard(card.uid);
          cb.onPreviewEviction(eviction);
        }
      };

      activeDragCleanup = () => {
        detachListeners();
        cleanupVisuals();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('mousedown', onRightCancel, true);
      window.addEventListener('contextmenu', onContextSuppress, true);
    });
  });

  if (!choice && opts.selectedCardUid && state.phase === 'setup' && !state.pendingChoice) {
    const selCard = state.hand.find((c) => c.uid === opts.selectedCardUid);
    const selEl = selCard ? container.querySelector<HTMLElement>(`[data-card-uid="${CSS.escape(selCard.uid)}"]`) : null;
    if (selCard && selEl && getCardDisplayInfo(state, selCard).needsMemberTarget) {
      const updateAim = (x: number, y: number) => {
        const under = document.elementFromPoint(x, y)?.closest<HTMLElement>('.album-card');
        const slot = under ? Number(under.dataset.slot) : NaN;
        const valid = Number.isNaN(slot) || canTargetMemberSlot(state.enemy, selCard, slot);
        showAimLine(selEl, x, y, valid);
      };
      if (lastPointer) updateAim(lastPointer.x, lastPointer.y);
      const onAimMove = (ev: PointerEvent) => {
        lastPointer = { x: ev.clientX, y: ev.clientY };
        updateAim(ev.clientX, ev.clientY);
      };
      window.addEventListener('pointermove', onAimMove);
      activeAimCleanup = () => window.removeEventListener('pointermove', onAimMove);
    }
  }
}
