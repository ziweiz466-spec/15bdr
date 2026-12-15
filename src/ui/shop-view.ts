import { getStageHost } from './stage';
/**
 * V5.2 100vh 单屏 3 栏货架乐器行商店视图（D-037 #6 & D-038 #4）
 * - 第 1 栏・卡包区：白银(1+3) / 黄金(1+3) / 角色卡包(1 枚 R+)，买后立即补货且递增涨价；
 * - 第 2 栏・遗物区：3 件器材徽章 + 悬停 Tooltip，买后斜盖 SOLD 不补货；
 * - 第 3 栏・删卡区：跨幕递增价票根，过滤/置灰角色绑定锁定牌，买后斜盖 SOLD；
 * - SL 保护：买包与包内回收不落盘，确认领取后才落盘存档。
 */
import { CARD_BY_ID, RELIC_BY_ID } from '../content/catalog';
import { MIXED_PACK_TIER_META } from '../game/mixed-pack';
import type { RunController } from '../game/run-state';
import type { RunState, ShopPackOffer, ShopPayload, ShopRelicOffer } from '../game/run-types';
import {
  abandonShopMixedPack, buyShopPack, buyShopRelic, confirmShopMixedPack, ensureShopRoom,
  getShopRemovePrice, isCardLockedForShopRemove, leaveShopRoom, MIN_DECK_SIZE_FOR_SHOP_REMOVE,
  recycleShopMixedPackSlot, removeCardAtShop, SHOP_PACK_PRICE_STEP,
} from '../game/shop';
import { escapeHtml, openRemoveCardModal } from './card-meta';
import { getSharedCardTooltip, hideSharedCardTooltip } from './card-renderer';
import { bindMixedPackStageEvents, markMixedPackPendingReveal, renderMixedPackStageHtml } from './mixed-pack-view';
import { playPackTearSfx } from './pack-audio';
import { type PackCoverTier, renderPackCoverHtml } from './pack-cover-renderer';
import { createRunPackStageInspectActions } from './pack-stage-modal';

export interface ShopViewCallbacks {
  onBuyRelic: (offerId: string) => void;
  onBuyPack: (offerId: string) => void;
  onRecycleMixedPackSlot: (slotIndex: number) => void;
  onConfirmMixedPack: (replaceSlotIndex?: number) => void;
  onAbandonMixedPack: () => void;
  onRemoveCard: (deckIndex: number) => void;
  onOpenDeck?: () => void;
  onOpenRoster?: () => void;
  onLeave: () => void;
}

const RELIC_RARITY_LABELS: Record<string, string> = {
  common: '普通',
  uncommon: '进阶',
  rare: '稀有',
  boss: '首领',
};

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

function renderMixedPackOffer(
  offer: ShopPackOffer,
  gold: number,
  priceMult: number,
  blocked: boolean,
): string {
  const meta = MIXED_PACK_TIER_META[offer.tier];
  const affordable = gold >= offer.price;
  const coverTier: PackCoverTier =
    offer.tier === 'select' ? 'gold' : offer.tier === 'character' ? 'character' : 'silver';
  const step = Math.round(SHOP_PACK_PRICE_STEP[offer.tier] * priceMult);
  const tag =
    offer.tier === 'character'
      ? '1 枚 R+ 乐手'
      : offer.tier === 'select'
        ? '1+3 · 保进阶'
        : '1+3 · 标准包';
  const boughtChip =
    (offer.purchaseCount ?? 0) > 0
      ? `<span class="shop-pack-bought">已购 ×${offer.purchaseCount}</span>`
      : `<span class="shop-pack-step">买后涨 +${step}金</span>`;

  return `
    <article class="shop-stand-pack tier-${offer.tier}" data-testid="shop-pack-slot-${escapeHtml(offer.offerId)}" title="${escapeHtml(meta.desc)}">
      <div class="shop-pack-top-strip">
        <span class="shop-pack-tag">${tag}</span>
      </div>
      <div class="shop-pack-center">
        <div class="shop-pack-cover-mini">${renderPackCoverHtml({ tier: coverTier, compact: true })}</div>
        <strong class="shop-stand-name">${escapeHtml(meta.name)}</strong>
        ${boughtChip}
      </div>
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
    <article class="shop-relic-badge rarity-${relic.rarity} ${offer.sold ? 'is-sold' : ''}" data-shop-relic-tip="${escapeHtml(relic.id)}" data-testid="shop-relic-slot-${escapeHtml(offer.offerId)}">
      <div class="shop-relic-badge-left">
        <span class="shop-relic-badge-icon">${relic.icon ?? '🏅'}</span>
        <div class="shop-relic-badge-meta">
          <strong>${escapeHtml(relic.name)}</strong>
          <span>${RELIC_RARITY_LABELS[relic.rarity] ?? relic.rarity}遗物 · 悬停看效果</span>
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

export function renderShopView(
  mount: HTMLElement,
  state: RunState,
  shop: ShopPayload,
  callbacks: ShopViewCallbacks,
): void {
  const priceMult = state.shopPriceMultiplier > 0 ? state.shopPriceMultiplier : 1;
  const removePrice = getShopRemovePrice(state.shopRemoveCount, priceMult, state.act, state.relicIds);
  const nextRemovePrice = getShopRemovePrice(state.shopRemoveCount + 1, priceMult, state.act, state.relicIds);
  const canAffordRemove = state.gold >= removePrice;
  const hasActiveMixed = Boolean(shop.activeMixedPack && !shop.activeMixedPack.resolved);
  const removableCount = state.deck.filter((c) => !isCardLockedForShopRemove(c)).length;
  const canRemove =
    !shop.removeUsed &&
    !hasActiveMixed &&
    canAffordRemove &&
    removableCount > 0 &&
    state.deck.length > MIN_DECK_SIZE_FOR_SHOP_REMOVE;

  const inflationTag =
    priceMult > 1.001
      ? `<span class="d031-tag is-risk">⚠ 全场涨价 +${Math.round((priceMult - 1) * 100)}%</span>`
      : priceMult < 0.999 ? `<span class="d031-tag is-acid">🏷 全场 ${Math.round(priceMult * 10)} 折</span>` : '';
  const packBuyBadge =
    (shop.packBuyCount ?? 0) > 0
      ? `<span class="d031-tag is-acid">本店已购 ${shop.packBuyCount} 包 · 补货涨价中</span>`
      : `<span class="d031-tag is-info">买后补货 · 全区涨价</span>`;

  const modalHtml =
    hasActiveMixed && shop.activeMixedPack
      ? `<div data-testid="shop-active-mixed-pack">${renderMixedPackStageHtml(
          shop.activeMixedPack, state.members, state.relicIds,
          {
            testPrefix: 'shop-mixed-pack',
            pity: state.charPity,
            hasDeckAction: Boolean(callbacks.onOpenDeck),
            hasRosterAction: Boolean(callbacks.onOpenRoster),
            deckCount: state.deck.length,
          },
        )}</div>`
      : '';

  mount.innerHTML = `
    <section class="shop-view shop-single-screen shop-3col-shell" data-testid="shop-view">
      <header class="shop-topbar">
        <div class="shop-topbar-left">
          <h2 class="shop-title">🎸 乐器行商店</h2>
          ${inflationTag}
        </div>
        <button type="button" class="shell-btn shell-btn-primary shop-leave-btn" id="btn-shop-leave" data-testid="btn-shop-leave" ${hasActiveMixed ? 'disabled' : ''}>
          离开 →
        </button>
      </header>

      <div class="shop-3col-grid" data-testid="shop-3col-grid">
        <section class="shop-shelf-col shop-col-packs" data-testid="shop-quad-packs">
          <div class="shop-col-head">
            <span class="shop-counter-label">📦 卡包货架</span>
            ${packBuyBadge}
          </div>
          <div class="shop-packs-row" data-testid="shop-packs-grid">
            ${(shop.packs ?? []).map((p) => renderMixedPackOffer(p, state.gold, priceMult, hasActiveMixed)).join('')}
          </div>
        </section>

        <section class="shop-shelf-col shop-col-relics" data-testid="shop-quad-relics">
          <div class="shop-col-head">
            <span class="shop-counter-label">🏅 器材遗物</span>
            <span class="d031-tag is-info">3 件 · 不补货</span>
          </div>
          <div class="shop-relic-tray" data-testid="shop-relics-list">
            ${shop.relics.length > 0 ? shop.relics.map((offer) => renderShopRelicOffer(offer, state.gold, hasActiveMixed)).join('') : '<div class="shop-empty-tip">遗物货架已空</div>'}
          </div>
        </section>

        <section class="shop-shelf-col shop-remove-ticket" data-testid="shop-remove-panel">
          <div class="shop-col-head">
            <span class="shop-counter-label">✂️ 删卡区</span>
            <span class="d031-tag is-ink">限 1 次</span>
          </div>
          <div class="shop-ticket-body">
            <div class="shop-ticket-icon">✂️</div>
            <strong>永久移除 1 张卡</strong>
            <small>不含角色绑定锁定牌</small>
            <div class="shop-ticket-prices">
              <span>第 ${state.act} 幕现价 <b>${removePrice} 金</b></span>
              <span>下次 <b>${nextRemovePrice} 金</b></span>
            </div>
            ${
              shop.removeUsed
                ? '<span class="sold-stamp shop-remove-sold">SOLD</span>'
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
      tooltip.show(
        {
          title: `${relic.icon ?? '🏅'} ${relic.name}`,
          subtitle: `${RELIC_RARITY_LABELS[relic.rarity] ?? relic.rarity}遗物`,
          body: relic.text,
        },
        e.clientX,
        e.clientY,
        { anchorEl: el, preferSide: 'top', padAnchorX: 6 },
      ),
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
        onOpenDeck: callbacks.onOpenDeck,
        onOpenRoster: callbacks.onOpenRoster,
      }, { testPrefix: 'shop-mixed-pack' });
    }
  }

  mount.querySelectorAll<HTMLButtonElement>('[data-buy-pack]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hideSharedCardTooltip();
      if (btn.dataset.buyPack) callbacks.onBuyPack(btn.dataset.buyPack);
    });
  });
  mount.querySelectorAll<HTMLButtonElement>('[data-buy-relic]').forEach((btn) => {
    btn.addEventListener('click', () => {
      tooltip.hide();
      if (btn.dataset.buyRelic) callbacks.onBuyRelic(btn.dataset.buyRelic);
    });
  });
  mount.querySelector('#btn-shop-open-remove')?.addEventListener('click', () => {
    openRemoveCardModal(getStageHost(), state.deck, {
      title: `✂️ 删卡区（${removePrice} 金）`,
      subtitle: `选择 1 张非锁定卡牌永久移除（角色绑定牌不可删 · 下次 ${nextRemovePrice} 金）`,
      actionLabel: `💰 ${removePrice} 移除`,
      isLocked: (entry) => typeof entry !== 'string' && isCardLockedForShopRemove(entry),
      lockedLabel: '🔒 绑定不可删',
      onPickIndex: (idx) => callbacks.onRemoveCard(idx),
    });
  });
  mount.querySelector('#btn-shop-leave')?.addEventListener('click', () => {
    hideSharedCardTooltip();
    callbacks.onLeave();
  });
}

export function mountShopRoom(
  mount: HTMLElement,
  run: RunController,
  onChange: (toastMsg: string, clearRecovered?: boolean) => void,
): void {
  const shop = ensureShopRoom(run);
  if (!shop) return;
  const inspect = createRunPackStageInspectActions(run, () => onChange(''));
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
    onOpenDeck: inspect.onOpenDeck,
    onOpenRoster: inspect.onOpenRoster,
    onLeave: () => { leaveShopRoom(run); onChange('', true); },
  });
}
