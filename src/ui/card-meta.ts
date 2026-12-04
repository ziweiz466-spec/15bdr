/**
 * 局内房间 UI 共用卡牌元信息与删牌选卡弹窗辅助
 */
import { CARD_BY_ID } from '../content/catalog';
import type { CardColor, CardDef, CardRarity } from '../content/types';

export const CARD_COLOR_LABELS: Record<CardColor, string> = {
  red: '红 · 表现',
  blue: '蓝 · 调度',
  yellow: '黄 · 演出',
  green: '绿 · 增益状态',
  purple: '紫 · 负面状态',
  black: '黑 · 诅咒',
  gray: '灰 · 杂音',
  white: '白 · 中立',
  prism: '彩 · 全色',
};

export const CARD_RARITY_LABELS: Record<CardRarity, string> = {
  starter: '初始',
  common: '普通',
  uncommon: '进阶',
  rare: '稀有',
  status: '状态',
  token: '衍生',
};

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderCardTagsHtml(card: CardDef, className = 'room-card-tags'): string {
  const tags: string[] = [];
  if (card.retain) tags.push('保留');
  if (card.exhaust) tags.push('消耗');
  if (card.backstageSupport) tags.push('后台支援');
  if (card.backstagePerform) tags.push('后台演出');
  if (tags.length === 0) return '';
  return `<div class="${className}">${tags.map((t) => `<span>${t}</span>`).join('')}</div>`;
}

/** 打开选择移除卡牌弹窗（供排练室免费删牌与乐器行付费删牌共用） */
export function openRemoveCardModal(
  hostRoot: HTMLElement,
  deckCardIds: readonly string[],
  options: {
    title: string;
    subtitle: string;
    actionLabel: string;
    onPickIndex: (deckIndex: number) => void;
  },
): void {
  hostRoot.querySelector('.remove-card-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay remove-card-overlay';
  overlay.dataset.testid = 'remove-card-modal';

  const close = () => {
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };

  const itemsHtml = deckCardIds
    .map((cardId, idx) => {
      const card = CARD_BY_ID.get(cardId);
      if (!card) return '';
      return `
        <button
          type="button"
          class="deck-card-item remove-card-choice color-${card.color}"
          data-remove-index="${idx}"
          data-testid="remove-deck-idx-${idx}"
        >
          <div class="deck-card-head">
            <strong>${escapeHtml(card.name)}</strong>
            <span class="deck-card-qty">#${idx + 1}</span>
          </div>
          <div class="deck-card-meta">
            <span>${CARD_COLOR_LABELS[card.color]}</span>
            <span>${CARD_RARITY_LABELS[card.rarity]}</span>
          </div>
          <p class="deck-card-text">${escapeHtml(card.text)}</p>
          ${renderCardTagsHtml(card, 'deck-card-tags')}
          <div class="remove-card-cta">${escapeHtml(options.actionLabel)}</div>
        </button>
      `;
    })
    .join('');

  overlay.innerHTML = `
    <div class="modal-card wide deck-viewer-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(options.title)}">
      <div class="modal-head">
        <div>
          <h3>${escapeHtml(options.title)}</h3>
          <p class="remove-modal-sub">${escapeHtml(options.subtitle)}</p>
        </div>
        <button type="button" class="shell-btn shell-btn-ghost" id="btn-cancel-remove">取消</button>
      </div>
      <div class="deck-card-grid">${itemsHtml}</div>
    </div>
  `;

  overlay.querySelector('#btn-cancel-remove')?.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelectorAll<HTMLButtonElement>('[data-remove-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.removeIndex);
      if (!Number.isNaN(idx)) {
        close();
        options.onPickIndex(idx);
      }
    });
  });

  window.addEventListener('keydown', onKeyDown);
  hostRoot.appendChild(overlay);
}
