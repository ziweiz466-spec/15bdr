/**
 * D-026 可复用 TCG 分档卡包拆封与极简分配组件
 * 拆出的卡牌默认直接加入卡组；下方仅保留单枚「回收」按钮，点击后卡面灰化且按钮隐藏。
 */
import { CARD_BY_ID } from '../content/catalog';
import { PACK_TIER_META } from '../game/card-pack';
import type { CardPackPayload } from '../game/run-types';
import { bindUnifiedCardTooltips, hideSharedCardTooltip, renderUnifiedCardHtml, toReadonlyCardInstance } from './card-renderer';
import { escapeHtml } from './tooltip';

export interface CardPackViewCallbacks {
  onOpenPack?: () => void;
  onDecideCard: (slotIndex: number, decision: 'keep' | 'recycle') => void;
  onRecycleAll: () => void;
  onConfirm: () => void;
}

export function renderCardPackHtml(pack: CardPackPayload, opts?: { testPrefix?: string }): string {
  const prefix = opts?.testPrefix ?? 'pack';
  const meta = PACK_TIER_META[pack.tier];

  if (!pack.opened) {
    return `
      <div class="tcg-pack-sealed tier-${pack.tier}" data-testid="${prefix}-sealed">
        <div class="tcg-pack-foil-strip">${escapeHtml(meta.english)}</div>
        <div class="tcg-pack-emblem">${pack.tier === 'master' ? '👑' : pack.tier === 'select' ? '⚡' : '🎸'}</div>
        <h4 class="tcg-pack-name">${escapeHtml(meta.name)}</h4>
        <div class="tcg-pack-meta">内含 ${pack.cards.length} 张通用牌</div>
        <button type="button" class="shell-btn shell-btn-primary tcg-tear-btn" data-pack-open="1" data-testid="btn-${prefix}-open">
          ✨ 撕开卡包
        </button>
      </div>
    `;
  }

  if (pack.confirmed) {
    return `
      <div class="tcg-pack-done" data-testid="${prefix}-confirmed">
        <strong>✓ ${escapeHtml(meta.name)} 已结算</strong>
        <span>收入 ${pack.keptCardIds.length} 张 · 回收 +${pack.recycledGoldTotal} 金</span>
      </div>
    `;
  }

  const totalRecycleAll = pack.cards.reduce((s, c) => s + (c.recycleGold ?? 8), 0);
  const currentRecycleGold = pack.cards.reduce((s, c) => s + (c.decision === 'recycle' ? (c.recycleGold ?? 8) : 0), 0);
  const keptCount = pack.cards.filter((c) => c.decision !== 'recycle').length;
  const allRecycled = keptCount === 0;

  const cardsHtml = pack.cards
    .map((opt) => {
      const card = CARD_BY_ID.get(opt.cardId);
      if (!card) return '';
      const isRecycled = opt.decision === 'recycle';
      const recycleGold = opt.recycleGold ?? 8;
      const inst = {
        uid: `${prefix}_${opt.slotIndex}_${card.id}`,
        defId: card.id,
        craft: opt.craft,
        permRetain: opt.craft === 'emboss' && !card.retain ? true : undefined,
      };
      const cardFace = renderUnifiedCardHtml(inst, {
        variant: 'display',
        extraClasses: [isRecycled ? 'is-dimmed' : ''],
        attrs: { 'data-pack-card-id': card.id, 'data-pack-craft': opt.craft ?? '' },
      });
      return `
        <div class="tcg-pack-slot ${isRecycled ? 'is-recycle' : 'is-keep'}" data-testid="${prefix}-slot-${opt.slotIndex}">
          <div class="tcg-card-stage">
            ${cardFace}
            ${isRecycled ? `<span class="tcg-recycled-stamp" data-testid="${prefix}-recycled-${opt.slotIndex}">已回收 +${recycleGold}金</span>` : ''}
          </div>
          <div class="tcg-slot-actions">
            ${
              isRecycled
                ? ''
                : `<button type="button" class="tcg-decide-btn is-recycle" data-pack-recycle="${opt.slotIndex}" data-testid="btn-${prefix}-recycle-${opt.slotIndex}">♻ 回收 +${recycleGold}金</button>`
            }
          </div>
        </div>
      `;
    })
    .join('');

  const confirmText = allRecycled
    ? `确认回收 (+${currentRecycleGold} 金) →`
    : currentRecycleGold > 0
      ? `收入 ${keptCount} 张 · 回收 +${currentRecycleGold} 金 →`
      : `全部收入卡组 (${keptCount} 张) →`;

  return `
    <div class="tcg-pack-opened tier-${pack.tier}" data-testid="${prefix}-opened">
      <div class="tcg-pack-bar">
        <span class="tcg-pack-summary">默认加入卡组 · 收入 <strong>${keptCount}</strong> 张${currentRecycleGold > 0 ? ` · 回收 <strong>+${currentRecycleGold} 金</strong>` : ''}</span>
        ${
          allRecycled
            ? ''
            : `<button type="button" class="shell-btn shell-btn-ghost tcg-recycle-all-btn" data-pack-recycle-all="1" data-testid="btn-${prefix}-recycle-all">♻ 全部回收 (+${totalRecycleAll} 金)</button>`
        }
      </div>
      <div class="tcg-pack-cards is-unified-grid">${cardsHtml}</div>
      <div class="tcg-pack-confirm-row">
        <button type="button" class="shell-btn shell-btn-primary tcg-confirm-btn" data-pack-confirm="1" data-testid="btn-${prefix}-confirm">
          ${confirmText}
        </button>
      </div>
    </div>
  `;
}

export function bindCardPackEvents(root: HTMLElement, cb: CardPackViewCallbacks): void {
  bindUnifiedCardTooltips(root, (el) => {
    const id = el.dataset.packCardId;
    if (!id) return null;
    const base = toReadonlyCardInstance(id);
    if (base && el.dataset.packCraft) base.craft = el.dataset.packCraft;
    return base;
  });

  root.querySelector('[data-pack-open]')?.addEventListener('click', () => {
    hideSharedCardTooltip();
    cb.onOpenPack?.();
  });
  root.querySelectorAll<HTMLButtonElement>('[data-pack-recycle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.packRecycle);
      if (!Number.isNaN(idx)) cb.onDecideCard(idx, 'recycle');
    });
  });
  root.querySelector('[data-pack-recycle-all]')?.addEventListener('click', () => cb.onRecycleAll());
  root.querySelector('[data-pack-confirm]')?.addEventListener('click', () => {
    hideSharedCardTooltip();
    cb.onConfirm();
  });
}
