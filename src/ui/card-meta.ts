/**
 * 局内房间 UI 共用卡牌元信息与删牌选卡弹窗辅助（P2-3d：复用统一 5 要素卡面组件）
 */
import type { CardColor, CardDef, CardRarity } from '../content/types';
import type { CardInstance } from '../game/battle-types';
import type { RunCardInstance } from '../game/run-types';
import {
  bindUnifiedCardTooltips,
  hideSharedCardTooltip,
  renderUnifiedCardHtml,
  toReadonlyCardInstance,
} from './card-renderer';
import { escapeHtml } from './tooltip';

export { escapeHtml };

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
  signature: '招牌',
  npc_tool: '路人',
};

export function renderCardTagsHtml(card: CardDef, className = 'room-card-tags'): string {
  const tags: string[] = [];
  if (card.retain) tags.push('保留');
  if (card.exhaust) tags.push('消耗');
  if (card.backstageSupport) tags.push('后台支援');
  if (card.backstagePerform) tags.push('后台演出');
  if (tags.length === 0) return '';
  return `<div class="${className}">${tags.map((t) => `<span>${t}</span>`).join('')}</div>`;
}

/** 打开选择移除卡牌弹窗（供排练室、乐器行与突发事件共用，采用统一 5 要素卡面） */
export function openRemoveCardModal(
  hostRoot: HTMLElement,
  deck: readonly (RunCardInstance | string)[],
  options: {
    title: string;
    subtitle: string;
    actionLabel: string;
    isLocked?: (entry: RunCardInstance | string, idx: number) => boolean;
    lockedLabel?: string;
    onPickIndex: (deckIndex: number) => void;
  },
): void {
  hostRoot.querySelector('.remove-card-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay remove-card-overlay';
  overlay.dataset.testid = 'remove-card-modal';

  const close = () => {
    hideSharedCardTooltip();
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };

  const instanceByIdx = new Map<number, CardInstance>();
  const lockedLabel = options.lockedLabel ?? '🔒 角色绑定不可删';
  const itemsHtml = deck
    .map((entry, idx) => {
      const card = toReadonlyCardInstance(entry);
      if (!card) return '';
      const locked = Boolean(options.isLocked?.(entry, idx));
      instanceByIdx.set(idx, card);
      return renderUnifiedCardHtml(card, {
        variant: 'display',
        tagName: 'button',
        extraClasses: ['is-interactive', 'remove-card-choice', ...(locked ? ['is-locked-remove'] : [])],
        attrs: {
          'data-remove-index': idx,
          'data-testid': `remove-deck-idx-${idx}`,
          ...(locked ? { 'data-remove-locked': '1', disabled: 'true' } : {}),
        },
        footerHtml: `
          <div class="pc-card-footer ${locked ? 'is-muted' : 'is-danger'}">
            <span>${escapeHtml(locked ? lockedLabel : options.actionLabel)}</span>
            <span class="pc-card-index">#${idx + 1}</span>
          </div>
        `,
      });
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
      <div class="deck-card-grid is-unified-grid">${itemsHtml}</div>
    </div>
  `;

  bindUnifiedCardTooltips(overlay, (el) => {
    const idx = Number(el.dataset.removeIndex);
    return Number.isNaN(idx) ? null : instanceByIdx.get(idx) ?? null;
  });

  overlay.querySelector('#btn-cancel-remove')?.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelectorAll<HTMLButtonElement>('[data-remove-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled || btn.dataset.removeLocked === '1') return;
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
