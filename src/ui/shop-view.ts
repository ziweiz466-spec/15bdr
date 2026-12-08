/**
 * V5.2 3 栏货架乐器行商店视图（最小编译适配：卡包区 3 档补货涨价 / 3 遗物不补货 / 跨幕删牌不补货；完整视觉重构留给 P3-9i）
 */
import { CARD_BY_ID, RELIC_BY_ID } from '../content/catalog';
import { MIXED_PACK_TIER_META } from '../game/mixed-pack';
import type { RunController } from '../game/run-state';
import type { RunState, ShopPackOffer, ShopPayload, ShopRelicOffer } from '../game/run-types';
import {
  abandonShopMixedPack,
  buyShopPack,
  buyShopRelic,
  confirmShopMixedPack,
  ensureShopRoom,
  getShopRemovePrice,
  leaveShopRoom,
  MIN_DECK_SIZE_FOR_SHOP_REMOVE,
  recycleShopMixedPackSlot,
  removeCardAtShop,
} from '../game/shop';
import { escapeHtml, openRemoveCardModal } from './card-meta';
import { getSharedCardTooltip, hideSharedCardTooltip } from './card-renderer';
import {
  bindMixedPackStageEvents,
  markMixedPackPendingReveal,
  renderMixedPackStageHtml,
} from './mixed-pack-view';
import { playPackTearSfx } from './pack-audio';

export interface ShopViewCallbacks {
  onBuyRelic: (offerId: string) => void;
  onBuyPack: (offerId: string) => void;
  onRecycleMixedPackSlot: (slotIndex: number) => void;
  onConfirmMixedPack: (replaceSlotIndex?: number) => void;
  onAbandonMixedPack: () => void;
  onRemoveCard: (deckIndex: number) => void;
  onLeave: () => void;
}

function renderPriceAction(opts: {
  sold: boolean;
  affordable: boolean;
  disabled: boolean;
  price: number;
  attrs: string;
  label?: string;
  tone?: 'acid' | 'blue';
}): string {
  if (opts.sold) return '<span class="sold-stamp">SOLD</span>';
  const toneCls = !opts.affordable ? 'is-cant-afford' : opts.tone === 'blue' ? 'is-blue' : '';
  return `<button type="button" class="price-sticker ${toneCls}" ${opts.attrs} ${opts.disabled ? 'disabled' : ''}>💰 ${opts.price}${opts.label ? ` ${opts.label}` : ''}</button>`;
}

function renderMixedPackOffer(offer: ShopPackOffer, gold: number, blocked: boolean): string {
  const meta = MIXED_PACK_TIER_META[offer.tier];
  const affordable = gold >= offer.price;
  const icon = offer.tier === 'select' ? '⚡' : offer.tier === 'character' ? '🎤' : '🎸';
  const sub =
    offer.tier === 'character'
      ? '固定 1 名 R+ 乐手 · 买后补货涨价'
      : offer.tier === 'select'
        ? '1+3 精选 · 保进阶 · 买后补货涨价'
        : '1+3 普通 · 可回收 · 买后补货涨价';
  return `
    <article class="shop-stand-pack tier-${offer.tier}" data-testid="shop-pack-slot-${escapeHtml(offer.offerId)}" title="${escapeHtml(meta.desc)}">
      <span class="shop-stand-icon">${icon}</span>
      <strong class="shop-stand-name">${escapeHtml(meta.name)}</strong>
      <small class="shop-stand-sub">${sub}</small>
      ${renderPriceAction({
        sold: false,
        affordable,
        disabled: !affordable || blocked,
        price: offer.price,
        attrs: `data-buy-pack="${escapeHtml(offer.offerId)}" data-testid="btn-buy-pack-${escapeHtml(offer.offerId)}"`,
      })}
    </article>
  `;
}

function renderShopRelicOffer(offer: ShopRelicOffer, gold: number, blocked: boolean): string {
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
        disabled: offer.sold || !affordable || blocked,
        price: offer.price,
        attrs: `data-buy-relic="${escapeHtml(offer.offerId)}" data-testid="btn-buy-relic-${escapeHtml(offer.offerId)}"`,
      })}
    </article>
  `;
}

export function renderShopView(mount: HTMLElement, state: RunState, shop: ShopPayload, callbacks: ShopViewCallbacks): void {
  const priceMult = state.shopPriceMultiplier > 0 ? state.shopPriceMultiplier : 1;
  const removePrice = getShopRemovePrice(state.shopRemoveCount, priceMult, state.act);
  const nextRemovePrice = getShopRemovePrice(state.shopRemoveCount + 1, priceMult, state.act);
  const canAffordRemove = state.gold >= removePrice;
  const hasActiveMixed = Boolean(shop.activeMixedPack && !shop.activeMixedPack.resolved);
  const canRemove = !shop.removeUsed && !hasActiveMixed && canAffordRemove && state.deck.length > MIN_DECK_SIZE_FOR_SHOP_REMOVE;

  const inflationTag =
    priceMult > 1.001
      ? `<span class="d031-tag is-risk">⚠ 全场涨价 +${Math.round((priceMult - 1) * 100)}%</span>`
      : '';

  const modalHtml =
    hasActiveMixed && shop.activeMixedPack
      ? `<div data-testid="shop-active-mixed-pack">${renderMixedPackStageHtml(
          shop.activeMixedPack,
          state.members,
          state.relicIds,
          { testPrefix: 'shop-mixed-pack', pity: state.charPity },
        )}</div>`
      : '';

  mount.innerHTML = `
    <section class="shop-view shop-single-screen shop-grid-2x2-shell" data-testid="shop-view">
      <header class="shop-topbar">
        <div class="shop-topbar-left">
          <h2 class="shop-title">🎸 乐器行商店</h2>
          ${inflationTag}
        </div>
        <button type="button" class="shell-btn shell-btn-primary shop-leave-btn" id="btn-shop-leave" data-testid="btn-shop-leave" ${hasActiveMixed ? 'disabled' : ''}>
          离开 →
        </button>
      </header>

      <div class="shop-2x2-grid">
        <section class="shop-counter-box" data-testid="shop-quad-packs">
          <div class="shop-counter-label">📦 ① 卡包区（白银 / 黄金 / 角色卡包 · 买后补货涨价）</div>
          <div class="shop-stand-grid" data-testid="shop-packs-grid">
            ${(shop.packs ?? []).map((p) => renderMixedPackOffer(p, state.gold, hasActiveMixed)).join('')}
          </div>
        </section>

        <section class="shop-counter-box" data-testid="shop-quad-relics">
          <div class="shop-counter-label">🏅 ② 遗物区（3 件 · 售出不补货）</div>
          <div class="shop-relic-tray" data-testid="shop-relics-list">
            ${shop.relics.length > 0 ? shop.relics.map((offer) => renderShopRelicOffer(offer, state.gold, hasActiveMixed)).join('') : '<div class="shop-empty-tip">已售罄</div>'}
          </div>
        </section>

        <section class="shop-counter-box shop-remove-ticket" data-testid="shop-remove-panel">
          <div class="shop-counter-label">✂️ ③ 删卡区（限删 1 张非锁定卡 · 跨幕递增）</div>
          <div class="shop-ticket-body">
            <strong>永久移除 1 张非锁定卡牌</strong>
            <small>本幕当前 ${removePrice} 金 · 下次 ${nextRemovePrice} 金</small>
            ${
              shop.removeUsed
                ? '<span class="sold-stamp">SOLD</span>'
                : `<button type="button" class="price-sticker ${canRemove ? 'is-blue' : 'is-cant-afford'}" id="btn-shop-open-remove" data-testid="btn-shop-open-remove" ${canRemove ? '' : 'disabled'}>💰 ${removePrice} 删牌</button>`
            }
          </div>
        </section>
      </div>
    </section>
    ${modalHtml}
  `;

  const tooltip = getSharedCardTooltip();
  mount.querySelectorAll<HTMLElement>('[data-shop-relic-tip]').forEach((el) => {
    const relic = RELIC_BY_ID.get(el.dataset.shopRelicTip ?? '');
    if (!relic) return;
    el.addEventListener('pointerenter', (e) =>
      tooltip.show({ title: `${relic.icon ?? '🏅'} ${relic.name}`, subtitle: `遗物 · ${relic.rarity}`, body: relic.text }, e.clientX, e.clientY, { anchorEl: el, preferSide: 'top', padAnchorX: 6 }),
    );
    el.addEventListener('pointerleave', () => tooltip.hide());
  });

  if (hasActiveMixed && shop.activeMixedPack) {
    const host = mount.querySelector<HTMLElement>('[data-testid="shop-active-mixed-pack"]');
    if (host) {
      bindMixedPackStageEvents(host, shop.activeMixedPack, state.members, {
        onRecycleSlot: callbacks.onRecycleMixedPackSlot,
        onConfirmPack: callbacks.onConfirmMixedPack,
        onAbandonPack: callbacks.onAbandonMixedPack,
      }, { testPrefix: 'shop-mixed-pack' });
    }
  }

  mount.querySelectorAll<HTMLButtonElement>('[data-buy-pack]').forEach((btn) => {
    btn.addEventListener('click', () => { hideSharedCardTooltip(); if (btn.dataset.buyPack) callbacks.onBuyPack(btn.dataset.buyPack); });
  });
  mount.querySelectorAll<HTMLButtonElement>('[data-buy-relic]').forEach((btn) => {
    btn.addEventListener('click', () => { tooltip.hide(); if (btn.dataset.buyRelic) callbacks.onBuyRelic(btn.dataset.buyRelic); });
  });
  mount.querySelector('#btn-shop-open-remove')?.addEventListener('click', () => {
    openRemoveCardModal(mount, state.deck, {
      title: `✂️ 删卡区（${removePrice} 金）`,
      subtitle: `选择 1 张非锁定卡牌永久移除（下次 ${nextRemovePrice} 金）`,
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
    onBuyRelic: (offerId) => {
      const res = buyShopRelic(run, offerId);
      const name = res.relicId ? (RELIC_BY_ID.get(res.relicId)?.name ?? res.relicId) : '遗物';
      onChange(res.ok ? `购入遗物「${name}」` : (res.reason ?? '购买失败'));
    },
    onBuyPack: (offerId) => {
      const res = buyShopPack(run, offerId);
      if (res.ok && shop.activeMixedPack) {
        playPackTearSfx(shop.activeMixedPack.tier === 'select' || shop.activeMixedPack.tier === 'character' ? 'high' : 'normal');
        markMixedPackPendingReveal(shop.activeMixedPack, 'shop-mixed-pack');
      }
      onChange(res.ok ? '' : (res.reason ?? '买包失败'));
    },
    onRecycleMixedPackSlot: (slotIndex) => {
      const res = recycleShopMixedPackSlot(run, slotIndex);
      onChange(res.ok ? '' : (res.reason ?? '回收失败'));
    },
    onConfirmMixedPack: (replaceSlotIndex) => {
      const res = confirmShopMixedPack(run, typeof replaceSlotIndex === 'number' ? { replaceSlotIndex } : undefined);
      onChange(res.ok ? (res.summary ?? '已完成领取') : (res.reason ?? '结算失败'));
    },
    onAbandonMixedPack: () => {
      const res = abandonShopMixedPack(run);
      onChange(res.ok ? (res.goldGained > 0 ? `已全回收 +${res.goldGained} 金` : '已全回收') : (res.reason ?? '操作失败'));
    },
    onRemoveCard: (idx) => {
      const res = removeCardAtShop(run, idx);
      const name = res.removedCardId ? (CARD_BY_ID.get(res.removedCardId)?.name ?? res.removedCardId) : '卡牌';
      onChange(res.ok ? `永久移除「${name}」` : (res.reason ?? '删牌失败'));
    },
    onLeave: () => {
      leaveShopRoom(run);
      onChange('', true);
    },
  });
}
