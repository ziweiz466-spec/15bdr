/**
 * V5.0 乐器行商店视图（普通演出包 50金 / 精选巡演包 85金 / 限购 1 包普通角色包 75金 + 涨价系数标识）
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
import { bindCardPackEvents, renderCardPackHtml } from './card-pack-view';
import { bindUnifiedCardTooltips, hideSharedCardTooltip, renderUnifiedCardHtml, toReadonlyCardInstance } from './card-renderer';
import { bindCharPackEvents, renderCharPackHtml } from './char-pack-view';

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

const RELIC_RARITY_LABELS: Record<string, string> = {
  common: '普通遗物',
  uncommon: '进阶遗物',
  rare: '稀有遗物',
  boss: '首领遗物',
};

function renderShopCardOffer(offer: ShopCardOffer, gold: number): string {
  const card = CARD_BY_ID.get(offer.cardId);
  if (!card) return '';
  const affordable = gold >= offer.price;
  const disabled = offer.sold || !affordable;
  const cardHtml = renderUnifiedCardHtml(card, {
    variant: 'display',
    extraClasses: ['shop-card-face', offer.sold ? 'is-dimmed' : ''],
    attrs: { 'data-card-id': card.id },
  });
  return `
    <article class="shop-card-slot ${offer.sold ? 'is-sold' : ''}" data-testid="shop-card-slot-${escapeHtml(offer.offerId)}">
      ${cardHtml}
      <button type="button" class="shell-btn ${offer.sold ? 'shell-btn-ghost' : affordable ? 'shell-btn-primary' : 'shell-btn-ghost'} shop-buy-btn"
        data-buy-card="${escapeHtml(offer.offerId)}" data-testid="btn-buy-card-${escapeHtml(offer.offerId)}" ${disabled ? 'disabled' : ''}>
        ${offer.sold ? '✓ 已售出' : affordable ? `💰 ${offer.price} 金币购买` : `💰 ${offer.price}（金币不足）`}
      </button>
    </article>
  `;
}

function renderShopPackOffer(offer: ShopPackOffer, gold: number, blockedByActive: boolean): string {
  const meta = PACK_TIER_META[offer.tier];
  const affordable = gold >= offer.price;
  const disabled = offer.sold || !affordable || blockedByActive;
  return `
    <article class="shop-pack-slot tier-${offer.tier} ${offer.sold ? 'is-sold' : ''}" data-testid="shop-pack-slot-${escapeHtml(offer.offerId)}">
      <div class="tcg-pack-mini tier-${offer.tier}">
        <span class="tcg-pack-foil-strip">${escapeHtml(meta.english)}</span>
        <strong>${offer.tier === 'select' ? '⚡' : '🎸'} ${escapeHtml(meta.name)}</strong>
        <p>${escapeHtml(meta.desc)}</p>
      </div>
      <button type="button" class="shell-btn ${offer.sold ? 'shell-btn-ghost' : affordable ? 'shell-btn-primary' : 'shell-btn-ghost'} shop-buy-btn"
        data-buy-pack="${escapeHtml(offer.offerId)}" data-testid="btn-buy-pack-${escapeHtml(offer.offerId)}" ${disabled ? 'disabled' : ''}>
        ${offer.sold ? '✓ 已售罄' : affordable ? `💰 ${offer.price} 金币拆包` : `💰 ${offer.price}（金币不足）`}
      </button>
    </article>
  `;
}

function renderShopCharPackOffer(offer: ShopCharPackOffer, gold: number, blockedByActive: boolean): string {
  const meta = CHAR_PACK_TIER_META.normal;
  const affordable = gold >= offer.price;
  const disabled = offer.sold || !affordable || blockedByActive;
  return `
    <article class="shop-pack-slot tier-select ${offer.sold ? 'is-sold' : ''}" data-testid="shop-char-pack-slot">
      <div class="tcg-pack-mini tier-select">
        <span class="tcg-pack-foil-strip">${escapeHtml(meta.english)} · 限购 1 包</span>
        <strong>🎤 ${escapeHtml(meta.name)}</strong>
        <p>${escapeHtml(meta.desc)}</p>
      </div>
      <button type="button" class="shell-btn ${offer.sold ? 'shell-btn-ghost' : affordable ? 'shell-btn-primary' : 'shell-btn-ghost'} shop-buy-btn"
        id="btn-buy-char-pack" data-testid="btn-buy-char-pack" ${disabled ? 'disabled' : ''}>
        ${offer.sold ? '✓ 已售罄' : affordable ? `💰 ${offer.price} 金币招募` : `💰 ${offer.price}（金币不足）`}
      </button>
    </article>
  `;
}

function renderShopRelicOffer(offer: ShopRelicOffer, gold: number): string {
  const relic = RELIC_BY_ID.get(offer.relicId);
  if (!relic) return '';
  const affordable = gold >= offer.price;
  const disabled = offer.sold || !affordable;
  return `
    <article class="shop-relic-slot ${offer.sold ? 'is-sold' : ''}" data-testid="shop-relic-slot-${escapeHtml(offer.offerId)}">
      <div class="chest-relic-card rarity-${relic.rarity}">
        <div class="chest-relic-icon">${relic.icon ?? '🏅'}</div>
        <div class="chest-relic-body">
          <div class="chest-relic-head">
            <strong>${escapeHtml(relic.name)}</strong>
            <span class="chest-relic-rarity">${RELIC_RARITY_LABELS[relic.rarity] ?? relic.rarity}</span>
          </div>
          <p class="chest-relic-text">${escapeHtml(relic.text)}</p>
        </div>
      </div>
      <button type="button" class="shell-btn ${offer.sold ? 'shell-btn-ghost' : affordable ? 'shell-btn-primary' : 'shell-btn-ghost'} shop-buy-btn"
        data-buy-relic="${escapeHtml(offer.offerId)}" data-testid="btn-buy-relic-${escapeHtml(offer.offerId)}" ${disabled ? 'disabled' : ''}>
        ${offer.sold ? '✓ 已售出' : affordable ? `💰 ${offer.price} 金币购买` : `💰 ${offer.price}（金币不足）`}
      </button>
    </article>
  `;
}

export function renderShopView(mount: HTMLElement, state: RunState, shop: ShopPayload, callbacks: ShopViewCallbacks): void {
  const priceMult = state.shopPriceMultiplier > 0 ? state.shopPriceMultiplier : 1;
  const removePrice = getShopRemovePrice(state.shopRemoveCount, priceMult);
  const nextRemovePrice = getShopRemovePrice(state.shopRemoveCount + 1, priceMult);
  const canAffordRemove = state.gold >= removePrice;
  const canRemove = !shop.removeUsed && canAffordRemove && state.deck.length > MIN_DECK_SIZE_FOR_SHOP_REMOVE;
  const removedName = shop.removedCardId ? (CARD_BY_ID.get(shop.removedCardId)?.name ?? shop.removedCardId) : '';
  const hasActivePack = Boolean(shop.activePack && !shop.activePack.confirmed);
  const hasActiveCharPack = Boolean(shop.activeCharPack && !shop.activeCharPack.resolved);
  const blockedByAnyPack = hasActivePack || hasActiveCharPack;

  const activePackHtml = hasActivePack && shop.activePack
    ? `<section class="shop-section shop-active-pack" data-testid="shop-active-pack">${renderCardPackHtml(shop.activePack, { testPrefix: 'shop-pack' })}</section>`
    : '';
  const activeCharPackHtml = hasActiveCharPack && shop.activeCharPack
    ? `<section class="shop-section shop-active-pack" data-testid="shop-active-char-pack">${renderCharPackHtml(shop.activeCharPack, state.members, { testPrefix: 'shop-char-pack', pity: state.charPity })}</section>`
    : '';
  const inflationTag =
    priceMult > 1.001
      ? `<span class="cp-dup-badge is-gold" style="margin-left:8px">⚠ 全场涨价 +${Math.round((priceMult - 1) * 100)}%</span>`
      : '';

  mount.innerHTML = `
    <section class="shop-view" data-testid="shop-view">
      <header class="shop-header">
        <div>
          <div class="shop-eyebrow">INSTRUMENT SHOP · V5.0 乐器行补给站</div>
          <h2 class="shop-title">🎸 乐器行商店${inflationTag}</h2>
          <p class="shop-subtitle">挑选通用单卡、拆封分档卡牌包或限购角色包、选购遗物，或付费删牌精简循环。</p>
        </div>
        <div class="shop-gold-pill" data-testid="shop-gold-pill">
          <span>当前持有金币</span>
          <strong>💰 ${state.gold}</strong>
        </div>
      </header>

      ${activeCharPackHtml}
      ${activePackHtml}

      <section class="shop-section">
        <div class="shop-section-head">
          <h3>📦 盲盒卡包与角色招募专柜</h3>
          <span>通用卡包逐张收入/回收 · 角色包每店限购 1 包</span>
        </div>
        <div class="shop-packs-grid" data-testid="shop-packs-grid">
          ${(shop.packs ?? []).map((p) => renderShopPackOffer(p, state.gold, blockedByAnyPack)).join('')}
          ${shop.charPack ? renderShopCharPackOffer(shop.charPack, state.gold, blockedByAnyPack) : ''}
        </div>
      </section>

      <section class="shop-section">
        <div class="shop-section-head">
          <h3>🃏 精选乐谱货架（28 张通用卡池）</h3>
          <span>共 ${shop.cards.length} 张 · 明码标价</span>
        </div>
        <div class="shop-cards-grid is-unified-grid" data-testid="shop-cards-grid">
          ${shop.cards.map((offer) => renderShopCardOffer(offer, state.gold)).join('')}
        </div>
      </section>

      <div class="shop-bottom-split">
        <section class="shop-section">
          <div class="shop-section-head"><h3>🏅 器材与遗物专柜</h3><span>通用池为主</span></div>
          <div class="shop-relics-list" data-testid="shop-relics-list">
            ${shop.relics.length > 0 ? shop.relics.map((offer) => renderShopRelicOffer(offer, state.gold)).join('') : '<div class="shop-empty-tip">本店遗物已全数售罄！</div>'}
          </div>
        </section>

        <section class="shop-section shop-remove-panel" data-testid="shop-remove-panel">
          <div class="shop-section-head"><h3>✂️ 调音修整（删牌服务）</h3><span>每次进店限 1 次</span></div>
          <p class="shop-remove-desc">永久移除 1 张卡牌。当前价格 <strong>${removePrice} 金币</strong>。</p>
          <div class="shop-remove-status"><span>下次删牌将涨至 <strong>${nextRemovePrice}</strong> 金币</span></div>
          <button type="button" class="shell-btn ${canRemove ? 'shell-btn-secondary' : 'shell-btn-ghost'}"
            id="btn-shop-open-remove" data-testid="btn-shop-open-remove" ${canRemove ? '' : 'disabled'}>
            ${shop.removeUsed ? `✓ 本店已移除「${escapeHtml(removedName)}」` : state.deck.length <= MIN_DECK_SIZE_FOR_SHOP_REMOVE ? '牌组已达下限' : canAffordRemove ? `💰 ${removePrice} 金币 · 选择卡牌移除` : `💰 ${removePrice}（金币不足）`}
          </button>
        </section>
      </div>

      <footer class="shop-footer">
        <span class="reward-footer-tip">${blockedByAnyPack ? '请先完成当前已购卡包的结算或招募选择。' : '所有操作已实时保存；随时可离开返回路线图。'}</span>
        <button type="button" class="shell-btn shell-btn-primary" id="btn-shop-leave" data-testid="btn-shop-leave" ${blockedByAnyPack ? 'disabled' : ''}>离开乐器行 → 返回路线图</button>
      </footer>
    </section>
  `;

  bindUnifiedCardTooltips(mount, (el) => toReadonlyCardInstance(el.dataset.cardId ?? ''));
  if (hasActivePack) {
    const packHost = mount.querySelector<HTMLElement>('[data-testid="shop-active-pack"]');
    if (packHost) {
      bindCardPackEvents(packHost, {
        onDecideCard: callbacks.onDecidePackCard,
        onRecycleAll: callbacks.onRecycleAllPack,
        onConfirm: callbacks.onConfirmPack,
      });
    }
  }
  if (hasActiveCharPack && shop.activeCharPack) {
    const charHost = mount.querySelector<HTMLElement>('[data-testid="shop-active-char-pack"]');
    if (charHost) {
      bindCharPackEvents(
        charHost,
        shop.activeCharPack,
        state.members,
        {
          onPickMember: callbacks.onPickCharPackMember,
          onAbandonPack: callbacks.onAbandonCharPack,
        },
        { testPrefix: 'shop-char-pack', pity: state.charPity },
      );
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
    btn.addEventListener('click', () => { if (btn.dataset.buyRelic) callbacks.onBuyRelic(btn.dataset.buyRelic); });
  });
  mount.querySelector('#btn-shop-open-remove')?.addEventListener('click', () => {
    openRemoveCardModal(mount, state.deck, {
      title: `✂️ 乐器行调音修整（花费 ${removePrice} 金币）`,
      subtitle: `选择 1 张卡牌永久移除；本次完成后商店删牌将递增至 ${nextRemovePrice} 金币。`,
      actionLabel: `花费 ${removePrice} 金币移除`,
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
      onChange(res.ok ? `花费 ${res.price} 金币购入「${name}」` : (res.reason ?? '购买失败'));
    },
    onBuyRelic: (offerId) => {
      const res = buyShopRelic(run, offerId);
      const name = res.relicId ? (RELIC_BY_ID.get(res.relicId)?.name ?? res.relicId) : '遗物';
      onChange(res.ok ? `花费 ${res.price} 金币购入遗物「${name}」` : (res.reason ?? '购买失败'));
    },
    onBuyPack: (offerId) => {
      const res = buyShopPack(run, offerId);
      onChange(res.ok ? `花费 ${res.price} 金币撕开卡包！请逐张决定收入或回收` : (res.reason ?? '买包失败'));
    },
    onBuyCharPack: () => {
      const res = buyShopCharPack(run);
      onChange(res.ok ? `花费 ${res.price} 金币拆开普通角色包！请选 1 位成员或全弃回收` : (res.reason ?? '购买失败'));
    },
    onPickCharPackMember: (memberDefId, replaceSlotIndex) => {
      const res = pickShopCharPackMember(run, memberDefId, replaceSlotIndex);
      onChange(res.ok ? (res.summary ?? '招募完成') : (res.reason ?? '招募失败'));
    },
    onAbandonCharPack: () => {
      const res = abandonShopCharPack(run);
      onChange(res.ok ? `已放弃全部候选并回收 +${res.goldGained} 金币` : (res.reason ?? '回收失败'));
    },
    onDecidePackCard: (slotIndex, decision) => {
      decideShopPackCard(run, slotIndex, decision);
      onChange(decision === 'keep' ? '已标记收入卡组' : '已标记回收换金');
    },
    onRecycleAllPack: () => {
      recycleAllShopPackCards(run);
      onChange('已全部标记回收换金');
    },
    onConfirmPack: () => {
      const res = confirmShopPack(run);
      onChange(res.ok ? `卡包结算完成：收入 ${res.keptCount} 张卡，回收 +${res.recycledGold} 金币` : (res.reason ?? '结算失败'));
    },
    onRemoveCard: (deckIndex) => {
      const res = removeCardAtShop(run, deckIndex);
      const name = res.removedCardId ? (CARD_BY_ID.get(res.removedCardId)?.name ?? res.removedCardId) : '卡牌';
      onChange(res.ok ? `花费 ${res.price} 金币永久移除「${name}」` : (res.reason ?? '删牌失败'));
    },
    onLeave: () => {
      leaveShopRoom(run);
      onChange('已离开乐器行，返回巡演路线图', true);
    },
  });
}
