import { getStageHost } from './stage';
/**
 * Layer 1 正式事件待选交互 UI 渲染与事件绑定（稀有牌 3 选 1、二选一遗物、复制牌、贴膜并复制、筛选删牌）
 */
import { RELIC_BY_ID } from '../content/catalog';
import { isDeckCardEligibleForFilter } from '../game/event';
import type { EventPayload, RunState } from '../game/run-types';
import { escapeHtml, openRemoveCardModal } from './card-meta';
import { bindUnifiedCardTooltips, hideSharedCardTooltip, renderUnifiedCardHtml, toReadonlyCardInstance } from './card-renderer';

export interface EventPendingCallbacks {
  onRemoveCard: (deckIndex: number) => void;
  onCraftCard: (deckIndex: number) => void;
  onPickCardChoice?: (cardId: string) => void;
  onPickRelicChoice?: (relicId: string) => void;
  onCopyCard?: (deckIndex: number) => void;
  onCraftAndCopyCard?: (deckIndex: number) => void;
}

export function renderEventPendingHtml(state: RunState, payload: EventPayload): string {
  const blocks: string[] = [];

  if (payload.pendingCardChoice && payload.pendingCardChoice.length > 0) {
    const cardsHtml = payload.pendingCardChoice
      .map((cardId: string) => {
        const card = toReadonlyCardInstance(cardId);
        if (!card) return '';
        return renderUnifiedCardHtml(card, {
          variant: 'display',
          tagName: 'button',
          extraClasses: ['is-interactive'],
          attrs: {
            'data-event-pick-card': cardId,
            'data-testid': `event-pick-card-${cardId}`,
          },
          footerHtml: `<div class="pc-card-footer is-accent"><span>点击收入</span><span>★</span></div>`,
        });
      })
      .join('');
    blocks.push(`
      <div class="loot-tape" data-testid="event-pending-card-choice" style="flex-direction:column;align-items:stretch;gap:10px;">
        <div class="loot-tape-left">
          <span class="loot-tape-icon">✨</span>
          <div class="loot-tape-text">
            <span class="loot-tape-title">稀有卡牌 3 选 1</span>
            <span class="loot-tape-sub">点击任一卡牌加入主牌组</span>
          </div>
        </div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;justify-content:center;">${cardsHtml}</div>
      </div>
    `);
  }

  if (payload.pendingRelicChoice && payload.pendingRelicChoice.length > 0) {
    const relicBtns = payload.pendingRelicChoice
      .map((relicId: string) => {
        const relic = RELIC_BY_ID.get(relicId);
        const owned = state.relicIds.includes(relicId);
        return `
          <button type="button" class="choice-btn" data-event-pick-relic="${escapeHtml(relicId)}" data-event-relic-tip="${escapeHtml(relicId)}" data-testid="event-pick-relic-${escapeHtml(relicId)}">
            <span class="choice-label">${escapeHtml(relic?.name ?? relicId)}${owned ? '（已持有 → 替代奖励）' : ''}</span>
            <span class="choice-hint">${escapeHtml(relic?.text ?? '')}</span>
          </button>
        `;
      })
      .join('');
    blocks.push(`
      <div class="loot-tape" data-testid="event-pending-relic-choice" style="flex-direction:column;align-items:stretch;gap:8px;">
        <div class="loot-tape-left">
          <span class="loot-tape-icon">🏅</span>
          <div class="loot-tape-text">
            <span class="loot-tape-title">选择 1 件改造遗物</span>
            <span class="loot-tape-sub">二选一直接装备</span>
          </div>
        </div>
        <div class="choice-list">${relicBtns}</div>
      </div>
    `);
  }

  if (payload.pendingRemoveCount > 0) {
    const filterLabel = payload.pendingRemoveFilter === 'starter' ? '初始' : payload.pendingRemoveFilter === 'black' ? '黑牌' : '任意';
    blocks.push(`
      <div class="loot-tape" data-testid="event-pending-remove">
        <div class="loot-tape-left">
          <span class="loot-tape-icon is-dark">✂️</span>
          <div class="loot-tape-text">
            <span class="loot-tape-title">永久移除 ${payload.pendingRemoveCount} 张${filterLabel}卡牌</span>
            <span class="loot-tape-sub">点击打开选牌面板</span>
          </div>
        </div>
        <button type="button" class="shell-btn shell-btn-primary" id="btn-event-open-remove" data-testid="btn-event-open-remove">选牌移除</button>
      </div>
    `);
  }

  if (payload.pendingCraftPool && payload.pendingCraftPool.length > 0) {
    blocks.push(`
      <div class="loot-tape" data-testid="event-pending-craft">
        <div class="loot-tape-left">
          <span class="loot-tape-icon">💎</span>
          <div class="loot-tape-text">
            <span class="loot-tape-title">分配 1 次卡牌工艺贴膜</span>
            <span class="loot-tape-sub">跨战永久生效</span>
          </div>
        </div>
        <button type="button" class="shell-btn shell-btn-primary" id="btn-event-open-craft" data-testid="btn-event-open-craft">选牌贴膜</button>
      </div>
    `);
  }

  if ((payload.pendingCopyCount ?? 0) > 0) {
    blocks.push(`
      <div class="loot-tape" data-testid="event-pending-copy">
        <div class="loot-tape-left">
          <span class="loot-tape-icon">📑</span>
          <div class="loot-tape-text">
            <span class="loot-tape-title">选择 ${payload.pendingCopyCount} 张卡牌复制进牌库</span>
            <span class="loot-tape-sub">复制后保留全部工艺</span>
          </div>
        </div>
        <button type="button" class="shell-btn shell-btn-primary" id="btn-event-open-copy" data-testid="btn-event-open-copy">选牌复制</button>
      </div>
    `);
  }

  if (payload.pendingCraftAndCopyPool && payload.pendingCraftAndCopyPool.length > 0) {
    blocks.push(`
      <div class="loot-tape" data-testid="event-pending-craft-copy">
        <div class="loot-tape-left">
          <span class="loot-tape-icon">★</span>
          <div class="loot-tape-text">
            <span class="loot-tape-title">选 1 张牌贴工艺并复制进牌库</span>
            <span class="loot-tape-sub">贴膜后同时加入 1 张同名副本</span>
          </div>
        </div>
        <button type="button" class="shell-btn shell-btn-primary" id="btn-event-open-craft-copy" data-testid="btn-event-open-craft-copy">选牌贴膜并复制</button>
      </div>
    `);
  }

  return blocks.join('');
}

export function bindEventPendingActions(
  mount: HTMLElement,
  eventTitle: string,
  state: RunState,
  payload: EventPayload,
  callbacks: EventPendingCallbacks,
): void {
  const cardChoiceHost = mount.querySelector<HTMLElement>('[data-testid="event-pending-card-choice"]');
  if (cardChoiceHost && payload.pendingCardChoice) {
    bindUnifiedCardTooltips(cardChoiceHost, (el) => {
      const id = el.getAttribute('data-event-pick-card');
      return id ? toReadonlyCardInstance(id) : null;
    });
    cardChoiceHost.querySelectorAll<HTMLButtonElement>('[data-event-pick-card]').forEach((btn) => {
      btn.addEventListener('click', () => {
        hideSharedCardTooltip();
        const cardId = btn.dataset.eventPickCard;
        if (cardId) callbacks.onPickCardChoice?.(cardId);
      });
    });
  }

  mount.querySelectorAll<HTMLButtonElement>('[data-event-pick-relic]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hideSharedCardTooltip();
      const relicId = btn.dataset.eventPickRelic;
      if (relicId) callbacks.onPickRelicChoice?.(relicId);
    });
  });

  mount.querySelector('#btn-event-open-remove')?.addEventListener('click', () => {
    const filter = payload.pendingRemoveFilter;
    openRemoveCardModal(getStageHost(), state.deck, {
      title: `${eventTitle} · 移除 1 张卡牌`,
      subtitle: filter === 'starter' ? '仅可选初始牌永久移出' : filter === 'black' ? '仅可选黑牌永久移出' : '永久移出主牌组',
      actionLabel: '永久移除',
      lockedLabel: '🔒 不符合本次移除条件',
      isLocked: (entry) => {
        if (typeof entry === 'string') return !isDeckCardEligibleForFilter(entry, undefined, filter);
        return !isDeckCardEligibleForFilter(entry.defId, entry.origin, filter);
      },
      onPickIndex: (idx) => callbacks.onRemoveCard(idx),
    });
  });

  mount.querySelector('#btn-event-open-craft')?.addEventListener('click', () => {
    openRemoveCardModal(getStageHost(), state.deck, {
      title: `${eventTitle} · 选择卡牌贴工艺`,
      subtitle: '跨战永久生效',
      actionLabel: '贴上工艺',
      onPickIndex: (idx) => callbacks.onCraftCard(idx),
    });
  });

  mount.querySelector('#btn-event-open-copy')?.addEventListener('click', () => {
    openRemoveCardModal(getStageHost(), state.deck, {
      title: `${eventTitle} · 选择卡牌复制`,
      subtitle: '复制 1 张相同卡牌加入主牌组',
      actionLabel: '复制此牌',
      onPickIndex: (idx) => callbacks.onCopyCard?.(idx),
    });
  });

  mount.querySelector('#btn-event-open-craft-copy')?.addEventListener('click', () => {
    openRemoveCardModal(getStageHost(), state.deck, {
      title: `${eventTitle} · 贴膜并复制卡牌`,
      subtitle: '为选中卡牌贴膜并复制 1 张进主牌组',
      actionLabel: '贴膜并复制',
      onPickIndex: (idx) => callbacks.onCraftAndCopyCard?.(idx),
    });
  });
}
