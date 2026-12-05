/**
 * D-026 可复用 TCG 分档卡包拆封与逐张「收入卡组 / 回收换金」分配组件
 * 供战后单页战利品、乐器行商店买包、突发事件赠包统一复用。
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import { isPackReadyToConfirm, PACK_TIER_META } from '../game/card-pack';
import { getCardCraftMeta } from '../game/crafts';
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
        <p class="tcg-pack-desc">${escapeHtml(meta.desc)}</p>
        <div class="tcg-pack-meta">内含 ${pack.cards.length} 张牌 · 逐张自由收入或回收换金</div>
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
        <span>收入 ${pack.keptCardIds.length} 张卡牌 · 回收获得 +${pack.recycledGoldTotal} 金币</span>
      </div>
    `;
  }

  const totalRecycleAll = pack.cards.reduce((s, c) => s + (c.recycleGold ?? 8), 0);
  const currentRecycleGold = pack.cards.reduce((s, c) => s + (c.decision === 'recycle' ? (c.recycleGold ?? 8) : 0), 0);
  const keptCount = pack.cards.filter((c) => c.decision === 'keep').length;
  const ready = isPackReadyToConfirm(pack);

  const cardsHtml = pack.cards
    .map((opt) => {
      const card = CARD_BY_ID.get(opt.cardId);
      if (!card) return '';
      const craftMeta = getCardCraftMeta(opt.craft);
      const slotTag =
        opt.slotKind === 'exclusive' && opt.ownerMemberId
          ? `★ ${MEMBER_BY_ID.get(opt.ownerMemberId)?.name ?? '专属'}专属`
          : '通用卡池';
      const inst = {
        uid: `${prefix}_${opt.slotIndex}_${card.id}`,
        defId: card.id,
        craft: opt.craft,
        permRetain: opt.craft === 'emboss' && !card.retain ? true : undefined,
      };
      const cardFace = renderUnifiedCardHtml(inst, {
        variant: 'display',
        extraClasses: [opt.decision === 'recycle' ? 'is-dimmed' : '', opt.decision === 'keep' ? 'is-selected-keep' : ''],
        attrs: { 'data-pack-card-id': card.id, 'data-pack-craft': opt.craft ?? '' },
      });
      return `
        <div class="tcg-pack-slot ${opt.decision ? `is-${opt.decision}` : ''}" data-testid="${prefix}-slot-${opt.slotIndex}">
          <div class="pc-slot-tag">${escapeHtml(slotTag)}${craftMeta ? ` · ${escapeHtml(craftMeta.badge)}` : ''}</div>
          ${cardFace}
          <div class="tcg-slot-actions">
            <button type="button" class="tcg-decide-btn is-keep ${opt.decision === 'keep' ? 'is-active' : ''}"
              data-pack-keep="${opt.slotIndex}" data-testid="btn-${prefix}-keep-${opt.slotIndex}">
              ＋ 收入卡组
            </button>
            <button type="button" class="tcg-decide-btn is-recycle ${opt.decision === 'recycle' ? 'is-active' : ''}"
              data-pack-recycle="${opt.slotIndex}" data-testid="btn-${prefix}-recycle-${opt.slotIndex}">
              ♻ 回收 +${opt.recycleGold ?? 8}金
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <div class="tcg-pack-opened tier-${pack.tier}" data-testid="${prefix}-opened">
      <div class="tcg-pack-bar">
        <div class="tcg-pack-bar-title">
          <span class="tcg-tier-chip tier-${pack.tier}">${escapeHtml(meta.name)}</span>
          <span class="tcg-pack-summary">已选收入 ${keptCount} 张 · 预计回收 +${currentRecycleGold} 金</span>
        </div>
        <button type="button" class="shell-btn shell-btn-ghost tcg-recycle-all-btn" data-pack-recycle-all="1" data-testid="btn-${prefix}-recycle-all">
          ♻ 全部回收 (+${totalRecycleAll} 金)
        </button>
      </div>
      <div class="tcg-pack-cards is-unified-grid">${cardsHtml}</div>
      <div class="tcg-pack-confirm-row">
        <span class="tcg-pack-hint">${ready ? '全部分配完毕，点击确认结算。' : '请为每张牌选择「收入卡组」或「回收换金」。'}</span>
        <button type="button" class="shell-btn ${ready ? 'shell-btn-primary' : 'shell-btn-ghost'}"
          data-pack-confirm="1" data-testid="btn-${prefix}-confirm" ${ready ? '' : 'disabled'}>
          确认分配并结算 →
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
  root.querySelectorAll<HTMLButtonElement>('[data-pack-keep]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.packKeep);
      if (!Number.isNaN(idx)) cb.onDecideCard(idx, 'keep');
    });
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
