/**
 * P3-8e 100vh 单屏双层乐器行商店视图（D-031：上排 5 单卡 + 下排卡包竖立架 / 遗物托盘 / 删牌票根 + 实体贴纸 + 全局模态开包）
 */
import { CARD_BY_ID, RELIC_BY_ID } from '../content/catalog';
import { PACK_TIER_META } from '../game/card-pack';
import { CHAR_PACK_TIER_META } from '../game/char-pack';
import type { RunController } from '../game/run-state';
import type { RunState, ShopCardOffer, ShopCharPackOffer, ShopPackOffer, ShopPayload, ShopRelicOffer } from '../game/run-types';
import {
  abandonShopCharPack,
  buyShopCard,
  buyShopCharPack,
  buyShopPack,
  buyShopRelic,
  confirmShopPack,
  decideShopPackCard,
  ensureShopRoom,
  getShopRemovePrice,
  leaveShopRoom,
  MIN_DECK_SIZE_FOR_SHOP_REMOVE,
  pickShopCharPackMember,
  recycleAllShopPackCards,
  removeCardAtShop,
} from '../game/shop';
import { escapeHtml, openRemoveCardModal } from './card-meta';
import {
  bindUnifiedCardTooltips,
  getSharedCardTooltip,
  hideSharedCardTooltip,
  renderUnifiedCardHtml,
  toReadonlyCardInstance,
} from './card-renderer';
import { playPackTearSfx } from './pack-audio';
import {
  bindCardPackStageEvents,
  bindCharPackStageEvents,
  markPackPendingReveal,
  renderCardPackStageHtml,
  renderCharPackStageHtml,
} from './pack-stage-modal';

export interface ShopViewCallbacks {
  onBuyCard: (offerId: string) => void;
  onBuyRelic: (offerId: string) => void;
  onBuyPack: (offerId: string) => void;
  onBuyCharPack: () => void;
  onPickCharPackMember: (memberDefId: string, replaceSlotIndex?: number) => void;
  onAbandonCharPack: () => void;
  onDecidePackCard: (slotIndex: number, decision: 'keep' | 'recycle') => void;
  onRecycleAllPack: () => void;
  onConfirmPack: () => void;
  onRemoveCard: (deckIndex: number) => void;
  onLeave: () => void;
}

function renderPriceAction(opts: {
  sold: boolean;
  affordable: boolean;
  disabled: boolean;
  price: number;
  attrs: string;
  tone?: 'acid' | 'blue';
}): string {
  if (opts.sold) return '<span class="sold-stamp">SOLD</span>';
  const toneCls = !opts.affordable ? 'is-cant-afford' : opts.tone === 'blue' ? 'is-blue' : '';
  return `<button type="button" class="price-sticker ${toneCls}" ${opts.attrs} ${opts.disabled ? 'disabled' : ''}>💰 ${opts.price}</button>`;
}

function renderShopCardOffer(offer: ShopCardOffer, gold: number): string {
  const card = CARD_BY_ID.get(offer.cardId);
  if (!card) return '';
  const affordable = gold >= offer.price;
  const cardHtml = renderUnifiedCardHtml(card, {
    variant: 'display',
    extraClasses: ['shop-card-face', offer.sold ? 'is-dimmed' : ''],
    attrs: { 'data-card-id': card.id },
  });
  return `
    <article class="shop-card-slot ${offer.sold ? 'is-sold' : ''}" data-testid="shop-card-slot-${escapeHtml(offer.offerId)}">
      <div class="shop-card-wrap">
        ${cardHtml}
        ${offer.sold ? '<span class="sold-stamp shop-card-sold-overlay">SOLD</span>' : ''}
      </div>
      <div class="shop-slot-price-row">
        ${renderPriceAction({
          sold: offer.sold,
          affordable,
          disabled: offer.sold || !affordable,
          price: offer.price,
          attrs: `data-buy-card="${escapeHtml(offer.offerId)}" data-testid="btn-buy-card-${escapeHtml(offer.offerId)}"`,
        })}
      </div>
    </article>
  `;
}

function renderShopPackOffer(offer: ShopPackOffer, gold: number, blockedByActive: boolean): string {
  const meta = PACK_TIER_META[offer.tier];
  const affordable = gold >= offer.price;
  return `
    <article class="shop-stand-pack tier-${offer.tier} ${offer.sold ? 'is-sold' : ''}" data-testid="shop-pack-slot-${escapeHtml(offer.offerId)}" title="${escapeHtml(meta.desc)}">
      <span class="shop-stand-icon">${offer.tier === 'select' ? '⚡' : '🎸'}</span>
      <strong class="shop-stand-name">${escapeHtml(meta.name)}</strong>
      <small class="shop-stand-sub">${offer.tier === 'select' ? '25%工艺·保进阶' : '3张通用卡'}</small>
      ${renderPriceAction({
        sold: offer.sold,
        affordable,
        disabled: offer.sold || !affordable || blockedByActive,
        price: offer.price,
        attrs: `data-buy-pack="${escapeHtml(offer.offerId)}" data-testid="btn-buy-pack-${escapeHtml(offer.offerId)}"`,
      })}
    </article>
  `;
}

function renderShopCharPackOffer(offer: ShopCharPackOffer, gold: number, blockedByActive: boolean): string {
  const meta = CHAR_PACK_TIER_META.normal;
  const affordable = gold >= offer.price;
  return `
    <article class="shop-stand-pack tier-char ${offer.sold ? 'is-sold' : ''}" data-testid="shop-char-pack-slot" title="${escapeHtml(meta.desc)}">
      <span class="shop-stand-icon">🎤</span>
      <strong class="shop-stand-name">${escapeHtml(meta.name)}</strong>
      <small class="shop-stand-sub">限购1 · 3选1乐手</small>
      ${renderPriceAction({
        sold: offer.sold,
        affordable,
        disabled: offer.sold || !affordable || blockedByActive,
        price: offer.price,
        attrs: 'id="btn-buy-char-pack" data-testid="btn-buy-char-pack"',
      })}
    </article>
  `;
}

function renderShopRelicOffer(offer: ShopRelicOffer, gold: number): string {
  const relic = RELIC_BY_ID.get(offer.relicId);
  if (!relic) return '';
  const affordable = gold >= offer.price;
  return `
    <article class="shop-relic-badge ${offer.sold ? 'is-sold' : ''}" data-shop-relic-tip="${escapeHtml(relic.id)}" data-testid="shop-relic-slot-${escapeHtml(offer.offerId)}">
      <div class="shop-relic-badge-left">
        <span class="shop-relic-badge-icon">${relic.icon ?? '🏅'}</span>
        <div class="shop-relic-badge-meta">
          <strong>${escapeHtml(relic.name)}</strong>
          <span>悬停看效果</span>
        </div>
      </div>
      ${renderPriceAction({
        sold: offer.sold,
        affordable,
        disabled: offer.sold || !affordable,
        price: offer.price,
        attrs: `data-buy-relic="${escapeHtml(offer.offerId)}" data-testid="btn-buy-relic-${escapeHtml(offer.offerId)}"`,
      })}
    </article>
  `;
}

export function renderShopView(mount: HTMLElement, state: RunState, shop: ShopPayload, callbacks: ShopViewCallbacks): void {
  const priceMult = state.shopPriceMultiplier > 0 ? state.shopPriceMultiplier : 1;
  const removePrice = getShopRemovePrice(state.shopRemoveCount, priceMult);
  const nextRemovePrice = getShopRemovePrice(state.shopRemoveCount + 1, priceMult);
  const canAffordRemove = state.gold >= removePrice;
  const canRemove = !shop.removeUsed && canAffordRemove && state.deck.length > MIN_DECK_SIZE_FOR_SHOP_REMOVE;
  const hasActivePack = Boolean(shop.activePack && !shop.activePack.confirmed);
  const hasActiveCharPack = Boolean(shop.activeCharPack && !shop.activeCharPack.resolved);
  const blockedByAnyPack = hasActivePack || hasActiveCharPack;

  const inflationTag =
    priceMult > 1.001
      ? `<span class="d031-tag is-risk">⚠ 全场涨价 +${Math.round((priceMult - 1) * 100)}%</span>`
      : '';

  const modalPacksHtml = [
    hasActiveCharPack && shop.activeCharPack
      ? `<div data-testid="shop-active-char-pack">${renderCharPackStageHtml(shop.activeCharPack, state.members, { testPrefix: 'shop-char-pack', pity: state.charPity })}</div>`
      : '',
    hasActivePack && shop.activePack
      ? `<div data-testid="shop-active-pack">${renderCardPackStageHtml(shop.activePack, { testPrefix: 'shop-pack' })}</div>`
      : '',
  ].filter(Boolean).join('');

  mount.innerHTML = `
    <section class="shop-view shop-single-screen" data-testid="shop-view">
      <header class="shop-topbar">
        <div class="shop-topbar-left">
          <h2 class="shop-title">🎸 乐器行</h2>
          ${inflationTag}
        </div>
        <button type="button" class="shell-btn shell-btn-primary shop-leave-btn" id="btn-shop-leave" data-testid="btn-shop-leave" ${blockedByAnyPack ? 'disabled' : ''}>
          离开 →
        </button>
      </header>

      <div class="shop-top-shelf" data-testid="shop-cards-grid">
        ${shop.cards.map((offer) => renderShopCardOffer(offer, state.gold)).join('')}
      </div>

      <div class="shop-counter-row">
        <section class="shop-counter-box">
          <div class="shop-counter-label">📦 卡包立架</div>
          <div class="shop-stand-grid" data-testid="shop-packs-grid">
            ${(shop.packs ?? []).map((p) => renderShopPackOffer(p, state.gold, blockedByAnyPack)).join('')}
            ${shop.charPack ? renderShopCharPackOffer(shop.charPack, state.gold, blockedByAnyPack) : ''}
          </div>
        </section>

        <section class="shop-counter-box">
          <div class="shop-counter-label">🏅 遗物托盘</div>
          <div class="shop-relic-tray" data-testid="shop-relics-list">
            ${shop.relics.length > 0 ? shop.relics.map((offer) => renderShopRelicOffer(offer, state.gold)).join('') : '<div class="shop-empty-tip">已售罄</div>'}
          </div>
        </section>

        <section class="shop-counter-box shop-remove-ticket" data-testid="shop-remove-panel">
          <div class="shop-counter-label">✂️ 调音删牌</div>
          <div class="shop-ticket-body">
            <strong>永久删 1 张牌</strong>
            <small>下次 ${nextRemovePrice} 金 · 限 1 次</small>
            ${
              shop.removeUsed
                ? '<span class="sold-stamp">SOLD</span>'
                : `<button type="button" class="price-sticker ${canRemove ? 'is-blue' : 'is-cant-afford'}" id="btn-shop-open-remove" data-testid="btn-shop-open-remove" ${canRemove ? '' : 'disabled'}>💰 ${removePrice} 删牌</button>`
            }
          </div>
        </section>
      </div>
    </section>
    ${modalPacksHtml}
  `;

  const tooltip = getSharedCardTooltip();
  bindUnifiedCardTooltips(mount, (el) => toReadonlyCardInstance(el.dataset.cardId ?? ''));

  mount.querySelectorAll<HTMLElement>('[data-shop-relic-tip]').forEach((el) => {
    const relic = RELIC_BY_ID.get(el.dataset.shopRelicTip ?? '');
    if (!relic) return;
    el.addEventListener('pointerenter', (e) =>
      tooltip.show({ title: `${relic.icon ?? '🏅'} ${relic.name}`, subtitle: `遗物 · ${relic.rarity}`, body: relic.text }, e.clientX, e.clientY, { anchorEl: el, preferSide: 'top', padAnchorX: 6 }),
    );
    el.addEventListener('pointerleave', () => tooltip.hide());
  });

  if (hasActivePack && shop.activePack) {
    const packHost = mount.querySelector<HTMLElement>('[data-testid="shop-active-pack"]');
    if (packHost) {
      bindCardPackStageEvents(packHost, shop.activePack, {
        onDecideCard: callbacks.onDecidePackCard,
        onRecycleAll: callbacks.onRecycleAllPack,
        onConfirm: callbacks.onConfirmPack,
      }, { testPrefix: 'shop-pack' });
    }
  }
  if (hasActiveCharPack && shop.activeCharPack) {
    const charHost = mount.querySelector<HTMLElement>('[data-testid="shop-active-char-pack"]');
    if (charHost) {
      bindCharPackStageEvents(charHost, shop.activeCharPack, state.members, {
        onPickMember: callbacks.onPickCharPackMember,
        onAbandonPack: callbacks.onAbandonCharPack,
      }, { testPrefix: 'shop-char-pack', pity: state.charPity });
    }
  }

  mount.querySelectorAll<HTMLButtonElement>('[data-buy-card]').forEach((btn) => {
    btn.addEventListener('click', () => { hideSharedCardTooltip(); if (btn.dataset.buyCard) callbacks.onBuyCard(btn.dataset.buyCard); });
  });
  mount.querySelectorAll<HTMLButtonElement>('[data-buy-pack]').forEach((btn) => {
    btn.addEventListener('click', () => { hideSharedCardTooltip(); if (btn.dataset.buyPack) callbacks.onBuyPack(btn.dataset.buyPack); });
  });
  mount.querySelector('#btn-buy-char-pack')?.addEventListener('click', () => { hideSharedCardTooltip(); callbacks.onBuyCharPack(); });
  mount.querySelectorAll<HTMLButtonElement>('[data-buy-relic]').forEach((btn) => {
    btn.addEventListener('click', () => { tooltip.hide(); if (btn.dataset.buyRelic) callbacks.onBuyRelic(btn.dataset.buyRelic); });
  });
  mount.querySelector('#btn-shop-open-remove')?.addEventListener('click', () => {
    openRemoveCardModal(mount, state.deck, {
      title: `✂️ 删牌（${removePrice} 金）`,
      subtitle: `选择 1 张卡牌永久移出主牌组（下次 ${nextRemovePrice} 金）`,
      actionLabel: `💰 ${removePrice} 移除`,
      onPickIndex: (idx) => callbacks.onRemoveCard(idx),
    });
  });
  mount.querySelector('#btn-shop-leave')?.addEventListener('click', () => { hideSharedCardTooltip(); callbacks.onLeave(); });
}

export function mountShopRoom(mount: HTMLElement, run: RunController, onChange: (toastMsg: string, clearRecovered?: boolean) => void): void {
  const shop = ensureShopRoom(run);
  if (!shop) return;
  renderShopView(mount, run.state, shop, {
    onBuyCard: (offerId) => {
      const res = buyShopCard(run, offerId);
      const name = res.cardId ? (CARD_BY_ID.get(res.cardId)?.name ?? res.cardId) : '卡牌';
      onChange(res.ok ? `购入「${name}」` : (res.reason ?? '购买失败'));
    },
    onBuyRelic: (offerId) => {
      const res = buyShopRelic(run, offerId);
      const name = res.relicId ? (RELIC_BY_ID.get(res.relicId)?.name ?? res.relicId) : '遗物';
      onChange(res.ok ? `购入遗物「${name}」` : (res.reason ?? '购买失败'));
    },
    onBuyPack: (offerId) => {
      const res = buyShopPack(run, offerId);
      if (res.ok && shop.activePack) {
        playPackTearSfx(shop.activePack.tier === 'select' ? 'high' : 'normal');
        markPackPendingReveal('card', shop.activePack, 'shop-pack');
      }
      onChange(res.ok ? '' : (res.reason ?? '买包失败'));
    },
    onBuyCharPack: () => {
      const res = buyShopCharPack(run);
      if (res.ok && shop.activeCharPack) {
        playPackTearSfx('high');
        markPackPendingReveal('char', shop.activeCharPack, 'shop-char-pack');
      }
      onChange(res.ok ? '' : (res.reason ?? '购买失败'));
    },
    onPickCharPackMember: (id, slot) => {
      const res = pickShopCharPackMember(run, id, slot);
      onChange(res.ok ? (res.summary ?? '招募完成') : (res.reason ?? '招募失败'));
    },
    onAbandonCharPack: () => {
      const res = abandonShopCharPack(run);
      onChange(res.ok ? `已回收 +${res.goldGained} 金` : (res.reason ?? '回收失败'));
    },
    onDecidePackCard: (s, d) => { decideShopPackCard(run, s, d); onChange(''); },
    onRecycleAllPack: () => { recycleAllShopPackCards(run); onChange(''); },
    onConfirmPack: () => {
      const res = confirmShopPack(run);
      onChange(res.ok ? `收入 ${res.keptCount} 张牌，回收 +${res.recycledGold} 金` : (res.reason ?? '结算失败'));
    },
    onRemoveCard: (idx) => {
      const res = removeCardAtShop(run, idx);
      const name = res.removedCardId ? (CARD_BY_ID.get(res.removedCardId)?.name ?? res.removedCardId) : '卡牌';
      onChange(res.ok ? `永久移除「${name}」` : (res.reason ?? '删牌失败'));
    },
    onLeave: () => {
      leaveShopRoom(run);
      onChange('返回巡演路线图', true);
    },
  });
}
