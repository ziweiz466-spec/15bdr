/**
 * 极简 5 要素扇形手牌组件（P2-3a：卡色 / 卡名 / 稀有度宝石 / 卡图 / 短正文；去除全部边角教学贴纸）
 */
import type { BattleState, CardInstance } from '../game/battle-types';
import {
  type DynamicTextToken,
  type EvictionPreview,
  getCardDisplayInfo,
  previewCardBackstageEviction,
} from '../game/card-preview';
import { canTargetMemberSlot } from '../game/enemy-traits';
import { clearAimLine, renderCardArtSvg, showAimLine } from './battle-art';
import { buildCardTooltipData } from './glossary';
import { escapeHtml, type TooltipController } from './tooltip';

export interface HandPanelCallbacks {
  onSelectCard: (cardUid: string | null) => void;
  onPlayCard: (cardUid: string, memberSlot?: number) => void;
  onInvalidPlay: (reason: string) => void;
  onPreviewEviction: (preview: EvictionPreview | null) => void;
  onHoverCard: (card: CardInstance | null) => void;
  onDragStateChange: (card: CardInstance | null) => void;
  tooltip: TooltipController;
}

export interface HandRenderOptions {
  selectedCardUid: string | null;
  activeStepCardUid?: string;
  activeStepText?: string;
  membersContainerEl: HTMLElement | null;
}

function renderDynamicTokens(tokens: DynamicTextToken[]): string {
  return tokens
    .map((t) => {
      const safe = escapeHtml(t.text);
      if (t.tone === 'buff') return `<span class="dyn-num is-buff">${safe}</span>`;
      if (t.tone === 'nerf') return `<span class="dyn-num is-nerf">${safe}</span>`;
      return safe;
    })
    .join('');
}

let activeAimCleanup: (() => void) | null = null;

export function renderHandPanel(
  container: HTMLElement,
  state: BattleState,
  opts: HandRenderOptions,
  cb: HandPanelCallbacks,
): void {
  activeAimCleanup?.();
  activeAimCleanup = null;
  clearAimLine();

  const n = state.hand.length;
  if (n === 0) {
    container.innerHTML = '<div class="hand-empty">本回合手牌已打空，点击右侧【▶ LIVE!】开始演奏</div>';
    return;
  }

  const cardW = 152;
  const maxW = Math.max(460, (container.clientWidth || 760) - 24);
  const overlap = n <= 1 ? 0 : n * cardW > maxW ? -Math.ceil((n * cardW - maxW) / (n - 1)) : -8;

  const cardsHtml = state.hand
    .map((card, i) => {
      const info = getCardDisplayInfo(state, card);
      const isSelected = opts.selectedCardUid === card.uid;
      const isPop = opts.activeStepCardUid === card.uid;
      const offset = i - (n - 1) / 2;
      const rot = offset * (n > 6 ? 1.3 : 2.0);
      const y = Math.abs(offset) * Math.abs(offset) * (n > 6 ? 0.65 : 1.25);

      const classes = [
        'play-card',
        `c-${card.color}`,
        info.playable ? 'is-playable' : 'is-unplayable',
        info.conditionActive ? 'has-condition-glow' : '',
        isSelected ? 'is-selected' : '',
        isPop ? 'is-performing-pop' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const style = `margin-left:${i === 0 ? 0 : overlap}px; transform: translateY(${y}px) rotate(${rot}deg); z-index:${10 + i};`;

      return `
        <article class="${classes}" data-card-uid="${escapeHtml(card.uid)}" style="${style}">
          ${isPop && opts.activeStepText ? `<div class="step-float-pop">${escapeHtml(opts.activeStepText)}</div>` : ''}
          <div class="pc-band">
            <span>${escapeHtml(card.name)}</span>
            <span class="rarity-gem ${card.rarity}"></span>
          </div>
          <div class="pc-body">
            <div class="pc-art">${renderCardArtSvg(card.color)}</div>
            <p class="pc-text">${renderDynamicTokens(info.dynamicTokens)}</p>
          </div>
        </article>
      `;
    })
    .join('');

  container.innerHTML = `<div class="hand-fan">${cardsHtml}</div>`;

  container.querySelectorAll<HTMLElement>('.play-card').forEach((el) => {
    const uid = el.dataset.cardUid;
    const card = state.hand.find((c) => c.uid === uid);
    if (!card) return;
    const info = getCardDisplayInfo(state, card);
    const eviction = previewCardBackstageEviction(state, card);
    const tooltipPayload = buildCardTooltipData(state, card, info.dynamicText, {
      unplayableReason: info.unplayableReason,
      conditionBadge: info.conditionBadge,
      eviction,
      modifierNotes: info.modifierNotes,
    });

    el.addEventListener('pointerenter', (e) => {
      cb.tooltip.show(tooltipPayload, e.clientX, e.clientY);
      cb.onPreviewEviction(info.playable ? eviction : null);
      cb.onHoverCard(info.playable ? card : null);
    });
    el.addEventListener('pointermove', (e) => {
      cb.tooltip.show(tooltipPayload, e.clientX, e.clientY);
    });
    el.addEventListener('pointerleave', () => {
      cb.tooltip.hide();
      if (!opts.selectedCardUid) {
        cb.onPreviewEviction(null);
        cb.onHoverCard(null);
      }
    });

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || state.phase !== 'setup' || state.pendingChoice) return;
      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;
      let ghost: HTMLElement | null = null;
      let dropSlot: number | undefined;
      let blockedDropSlot: number | undefined;
      let overStage = false;

      const clearHighlights = () => {
        opts.membersContainerEl?.querySelectorAll('.is-drop-hover').forEach((n) => n.classList.remove('is-drop-hover'));
      };

      const onMove = (ev: PointerEvent) => {
        const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        if (!dragging && dist > 10) {
          if (!info.playable) return;
          dragging = true;
          cb.tooltip.setSuppressed(true);
          cb.onDragStateChange(card);
          cb.onPreviewEviction(eviction);
          el.classList.add('is-dragging-source');
          ghost = el.cloneNode(true) as HTMLElement;
          ghost.className = `play-card c-${card.color} drag-ghost`;
          ghost.style.marginLeft = '0';
          ghost.style.width = `${el.offsetWidth}px`;
          ghost.style.height = `${el.offsetHeight}px`;
          document.body.appendChild(ghost);
        }
        if (!dragging || !ghost) return;

        ghost.style.left = `${ev.clientX - el.offsetWidth / 2}px`;
        ghost.style.top = `${ev.clientY - el.offsetHeight / 2}px`;

        opts.membersContainerEl?.querySelectorAll('.is-drop-hover').forEach((n) => n.classList.remove('is-drop-hover'));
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

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        if (ghost) ghost.remove();
        clearAimLine();
        el.classList.remove('is-dragging-source');
        clearHighlights();
        cb.tooltip.setSuppressed(false);
        cb.onDragStateChange(null);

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
          if (!info.needsMemberTarget) {
            cb.onSelectCard(null);
            cb.onPlayCard(card.uid);
          } else {
            cb.onSelectCard(null);
          }
        } else {
          cb.onSelectCard(card.uid);
          cb.onPreviewEviction(eviction);
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  });

  if (opts.selectedCardUid && state.phase === 'setup' && !state.pendingChoice) {
    const selCard = state.hand.find((c) => c.uid === opts.selectedCardUid);
    const selEl = selCard ? container.querySelector<HTMLElement>(`[data-card-uid="${CSS.escape(selCard.uid)}"]`) : null;
    if (selCard && selEl && getCardDisplayInfo(state, selCard).needsMemberTarget) {
      const onAimMove = (ev: PointerEvent) => {
        const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('.album-card');
        const slot = under ? Number(under.dataset.slot) : NaN;
        const valid = Number.isNaN(slot) || canTargetMemberSlot(state.enemy, selCard, slot);
        showAimLine(selEl, ev.clientX, ev.clientY, valid);
      };
      window.addEventListener('pointermove', onAimMove);
      activeAimCleanup = () => window.removeEventListener('pointermove', onAimMove);
    }
  }
}
