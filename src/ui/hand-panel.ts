/**
 * 手牌区组件（支持 10 张上限、动态卡面、条件亮边、前置代价置灰、拖拽出牌与点击出牌）
 */
import type { BattleState, CardInstance } from '../game/battle-types';
import {
  type DynamicTextToken,
  type EvictionPreview,
  getCardDisplayInfo,
  previewCardBackstageEviction,
} from '../game/card-preview';
import { canTargetMemberSlot } from '../game/enemy-traits';
import { buildCardTooltipData } from './glossary';
import { escapeHtml, type TooltipController } from './tooltip';

export interface HandPanelCallbacks {
  onSelectCard: (cardUid: string | null) => void;
  onPlayCard: (cardUid: string, memberSlot?: number) => void;
  onInvalidPlay: (reason: string) => void;
  onPreviewEviction: (preview: EvictionPreview | null) => void;
  onDragStateChange: (card: CardInstance | null) => void;
  tooltip: TooltipController;
}

export interface HandRenderOptions {
  selectedCardUid: string | null;
  activeStepCardUid?: string;
  activeStepText?: string;
  stageDropEl: HTMLElement | null;
  membersContainerEl: HTMLElement | null;
}

const COLOR_LABEL: Record<string, string> = {
  red: '红 · 角色',
  blue: '蓝 · 调度',
  yellow: '黄 · 倍率',
  green: '绿 · 增益状态',
  purple: '紫 · 负面状态',
  black: '黑 · 诅咒',
  gray: '灰 · 杂音',
  white: '白 · 中立',
  prism: '彩 · 全色',
};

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

export function renderHandPanel(
  container: HTMLElement,
  state: BattleState,
  opts: HandRenderOptions,
  cb: HandPanelCallbacks,
): void {
  const cardsHtml = state.hand
    .map((card) => {
      const info = getCardDisplayInfo(state, card);
      const isSelected = opts.selectedCardUid === card.uid;
      const isPop = opts.activeStepCardUid === card.uid;
      const classes = [
        'hand-card',
        `color-${card.color}`,
        info.playable ? 'is-playable' : 'is-unplayable',
        info.conditionActive ? 'has-condition-glow' : '',
        isSelected ? 'is-selected' : '',
        isPop ? 'is-performing-pop' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const costClass = info.costBadgeTone ? ` is-${info.costBadgeTone}` : '';
      const tags = [
        info.costBadge ? `<span class="card-pill cost${costClass}">${escapeHtml(info.costBadge)}</span>` : '',
        card.retain ? '<span class="card-pill retain">保留</span>' : '',
        card.exhaust ? '<span class="card-pill exhaust">消耗</span>' : '',
        card.backstageSupport ? '<span class="card-pill support">后台支援</span>' : '',
        card.backstagePerform ? '<span class="card-pill perform">后台演出</span>' : '',
      ]
        .filter(Boolean)
        .join('');

      return `
        <article class="${classes}" data-card-uid="${escapeHtml(card.uid)}">
          <div class="card-top">
            <span class="card-color-tag">${COLOR_LABEL[card.color] ?? card.color}</span>
            ${info.needsMemberTarget ? '<span class="card-target-dot">🎯 指定</span>' : ''}
          </div>
          <div class="card-name">${escapeHtml(card.name)}</div>
          ${info.conditionBadge ? `<div class="card-cond-badge">${escapeHtml(info.conditionBadge)}</div>` : ''}
          <p class="card-text">${renderDynamicTokens(info.dynamicTokens)}</p>
          ${tags ? `<div class="card-tags">${tags}</div>` : ''}
          ${!info.playable && info.unplayableReason ? `<div class="card-lock-reason">${escapeHtml(info.unplayableReason)}</div>` : ''}
          ${isPop && opts.activeStepText ? `<div class="step-float-pop">${escapeHtml(opts.activeStepText)}</div>` : ''}
        </article>
      `;
    })
    .join('');

  container.innerHTML = state.hand.length
    ? `<div class="hand-fan">${cardsHtml}</div>`
    : '<div class="hand-empty">本回合手牌已打空，点击【演奏】结算本回合演出！</div>';

  container.querySelectorAll<HTMLElement>('.hand-card').forEach((el) => {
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
    });
    el.addEventListener('pointermove', (e) => {
      cb.tooltip.show(tooltipPayload, e.clientX, e.clientY);
    });
    el.addEventListener('pointerleave', () => {
      cb.tooltip.hide();
      if (!opts.selectedCardUid) cb.onPreviewEviction(null);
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
        opts.stageDropEl?.classList.remove('is-active', 'is-hover');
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
          ghost.className = `hand-card color-${card.color} drag-ghost card-ghost`;
          ghost.style.width = `${el.offsetWidth}px`;
          document.body.appendChild(ghost);
          if (!info.needsMemberTarget) {
            opts.stageDropEl?.classList.add('is-active');
          }
        }
        if (!dragging || !ghost) return;

        ghost.style.left = `${ev.clientX - el.offsetWidth / 2}px`;
        ghost.style.top = `${ev.clientY - el.offsetHeight / 2}px`;

        opts.membersContainerEl?.querySelectorAll('.is-drop-hover').forEach((n) => n.classList.remove('is-drop-hover'));
        if (info.needsMemberTarget) {
          const underMember = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('.member-card');
          const slot = underMember ? Number(underMember.dataset.slot) : NaN;
          if (!Number.isNaN(slot) && canTargetMemberSlot(state.enemy, card, slot)) {
            dropSlot = slot;
            blockedDropSlot = undefined;
            underMember?.classList.add('is-drop-hover');
          } else {
            dropSlot = undefined;
            blockedDropSlot = !Number.isNaN(slot) ? slot : undefined;
          }
        } else {
          const handRect = container.getBoundingClientRect();
          overStage = ev.clientY < handRect.top + 12;
          opts.stageDropEl?.classList.toggle('is-hover', overStage);
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        if (ghost) ghost.remove();
        el.classList.remove('is-dragging-source');
        clearHighlights();
        cb.tooltip.setSuppressed(false);
        cb.onDragStateChange(null);

        if (dragging) {
          cb.onPreviewEviction(null);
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
}
