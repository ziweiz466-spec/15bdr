/**
 * 乐器行商店视图（P2-1f）
 * - 展示 5 张通用商品卡牌 + 2 件未持有遗物 + 递增价删牌服务（50 + 25×已删次数）
 * - 自动校验金币余额与已售罄状态，全部操作即时写入房间存档
 */
import { CARD_BY_ID, RELIC_BY_ID } from '../content/catalog';
import type { RunController } from '../game/run-state';
import type { RunState, ShopCardOffer, ShopPayload, ShopRelicOffer } from '../game/run-types';
import {
  buyShopCard,
  buyShopRelic,
  ensureShopRoom,
  getShopRemovePrice,
  leaveShopRoom,
  MIN_DECK_SIZE_FOR_SHOP_REMOVE,
  removeCardAtShop,
} from '../game/shop';
import {
  CARD_COLOR_LABELS,
  CARD_RARITY_LABELS,
  escapeHtml,
  openRemoveCardModal,
  renderCardTagsHtml,
} from './card-meta';

export interface ShopViewCallbacks {
  onBuyCard: (offerId: string) => void;
  onBuyRelic: (offerId: string) => void;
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

  return `
    <article class="shop-card-slot ${offer.sold ? 'is-sold' : ''}" data-testid="shop-card-slot-${escapeHtml(offer.offerId)}">
      <div class="reward-card-btn shop-card-face color-${card.color} rarity-${card.rarity}">
        <div class="reward-card-head">
          <strong>${escapeHtml(card.name)}</strong>
          <span class="reward-rarity-tag rarity-${card.rarity}">${CARD_RARITY_LABELS[card.rarity]}</span>
        </div>
        <div class="reward-card-color">${CARD_COLOR_LABELS[card.color]}</div>
        <p class="reward-card-text">${escapeHtml(card.text)}</p>
        ${renderCardTagsHtml(card)}
      </div>
      <button
        type="button"
        class="shell-btn ${offer.sold ? 'shell-btn-ghost' : affordable ? 'shell-btn-primary' : 'shell-btn-ghost'} shop-buy-btn"
        data-buy-card="${escapeHtml(offer.offerId)}"
        data-testid="btn-buy-card-${escapeHtml(offer.offerId)}"
        ${disabled ? 'disabled' : ''}
      >${offer.sold ? '✓ 已售出' : affordable ? `💰 ${offer.price} 金币购买` : `💰 ${offer.price}（金币不足）`}</button>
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
      <button
        type="button"
        class="shell-btn ${offer.sold ? 'shell-btn-ghost' : affordable ? 'shell-btn-primary' : 'shell-btn-ghost'} shop-buy-btn"
        data-buy-relic="${escapeHtml(offer.offerId)}"
        data-testid="btn-buy-relic-${escapeHtml(offer.offerId)}"
        ${disabled ? 'disabled' : ''}
      >${offer.sold ? '✓ 已售出' : affordable ? `💰 ${offer.price} 金币购买` : `💰 ${offer.price}（金币不足）`}</button>
    </article>
  `;
}

export function renderShopView(
  mount: HTMLElement,
  state: RunState,
  shop: ShopPayload,
  callbacks: ShopViewCallbacks,
): void {
  const removePrice = getShopRemovePrice(state.shopRemoveCount);
  const canAffordRemove = state.gold >= removePrice;
  const canRemove = !shop.removeUsed && canAffordRemove && state.deckCardIds.length > MIN_DECK_SIZE_FOR_SHOP_REMOVE;
  const removedName = shop.removedCardId ? (CARD_BY_ID.get(shop.removedCardId)?.name ?? shop.removedCardId) : '';

  mount.innerHTML = `
    <section class="shop-view" data-testid="shop-view">
      <header class="shop-header">
        <div>
          <div class="shop-eyebrow">INSTRUMENT SHOP · 乐器行补给站</div>
          <h2 class="shop-title">🎸 乐器行商店</h2>
          <p class="shop-subtitle">挑选通用卡组零件与实用遗物，或付费修整卡组厚度（货架在进店时已锁定于当前种子）。</p>
        </div>
        <div class="shop-gold-pill" data-testid="shop-gold-pill">
          <span>当前持有金币</span>
          <strong>💰 ${state.gold}</strong>
        </div>
      </header>

      <section class="shop-section">
        <div class="shop-section-head">
          <h3>🃏 精选乐谱货架（通用卡池）</h3>
          <span>共 ${shop.cards.length} 张 · 按稀有度明码标价</span>
        </div>
        <div class="shop-cards-grid" data-testid="shop-cards-grid">
          ${shop.cards.map((offer) => renderShopCardOffer(offer, state.gold)).join('')}
        </div>
      </section>

      <div class="shop-bottom-split">
        <section class="shop-section">
          <div class="shop-section-head">
            <h3>🏅 器材与遗物专柜</h3>
            <span>最多 2 件未持有遗物</span>
          </div>
          <div class="shop-relics-list" data-testid="shop-relics-list">
            ${
              shop.relics.length > 0
                ? shop.relics.map((offer) => renderShopRelicOffer(offer, state.gold)).join('')
                : '<div class="shop-empty-tip">本店非 Boss 遗物已全数售罄！</div>'
            }
          </div>
        </section>

        <section class="shop-section shop-remove-panel" data-testid="shop-remove-panel">
          <div class="shop-section-head">
            <h3>✂️ 调音修整（删牌服务）</h3>
            <span>每次进店限用 1 次</span>
          </div>
          <p class="shop-remove-desc">
            从主牌组中永久移除 1 张卡牌。当前删牌价格为 <strong>${removePrice} 金币</strong>
            （基础 50 + 商店已删 ${state.shopRemoveCount} 次 × 25）。
          </p>
          <div class="shop-remove-status">
            <span>下次删牌将涨至 <strong>${getShopRemovePrice(state.shopRemoveCount + 1)}</strong> 金币</span>
          </div>
          <button
            type="button"
            class="shell-btn ${canRemove ? 'shell-btn-secondary' : 'shell-btn-ghost'}"
            id="btn-shop-open-remove"
            data-testid="btn-shop-open-remove"
            ${canRemove ? '' : 'disabled'}
          >${
            shop.removeUsed
              ? `✓ 本店已移除「${escapeHtml(removedName)}」`
              : state.deckCardIds.length <= MIN_DECK_SIZE_FOR_SHOP_REMOVE
                ? '牌组已达下限'
                : canAffordRemove
                  ? `💰 ${removePrice} 金币 · 选择卡牌移除`
                  : `💰 ${removePrice}（金币不足）`
          }</button>
        </section>
      </div>

      <footer class="shop-footer">
        <span class="reward-footer-tip">所有购买与删牌操作已实时保存；随时可离开返回巡演路线图。</span>
        <button
          type="button"
          class="shell-btn shell-btn-primary"
          id="btn-shop-leave"
          data-testid="btn-shop-leave"
        >离开乐器行 → 返回巡演路线图</button>
      </footer>
    </section>
  `;

  mount.querySelectorAll<HTMLButtonElement>('[data-buy-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const offerId = btn.dataset.buyCard;
      if (offerId) callbacks.onBuyCard(offerId);
    });
  });

  mount.querySelectorAll<HTMLButtonElement>('[data-buy-relic]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const offerId = btn.dataset.buyRelic;
      if (offerId) callbacks.onBuyRelic(offerId);
    });
  });

  mount.querySelector('#btn-shop-open-remove')?.addEventListener('click', () => {
    openRemoveCardModal(mount, state.deckCardIds, {
      title: `✂️ 乐器行调音修整（花费 ${removePrice} 金币）`,
      subtitle: `选择 1 张卡牌永久移除；本次完成后商店删牌将递增至 ${getShopRemovePrice(state.shopRemoveCount + 1)} 金币。`,
      actionLabel: `花费 ${removePrice} 金币移除`,
      onPickIndex: (idx) => callbacks.onRemoveCard(idx),
    });
  });

  mount.querySelector('#btn-shop-leave')?.addEventListener('click', () => callbacks.onLeave());
}

/** 绑定 RunController 到乐器行商店视图 */
export function mountShopRoom(
  mount: HTMLElement,
  run: RunController,
  onChange: (toastMsg: string, clearRecovered?: boolean) => void,
): void {
  const shop = ensureShopRoom(run);
  if (!shop) return;

  renderShopView(mount, run.state, shop, {
    onBuyCard: (offerId) => {
      const res = buyShopCard(run, offerId);
      const name = res.cardId ? (CARD_BY_ID.get(res.cardId)?.name ?? res.cardId) : '卡牌';
      onChange(res.ok ? `花费 ${res.price} 金币购入「${name}」并自动存档` : (res.reason ?? '购买失败'));
    },
    onBuyRelic: (offerId) => {
      const res = buyShopRelic(run, offerId);
      const name = res.relicId ? (RELIC_BY_ID.get(res.relicId)?.name ?? res.relicId) : '遗物';
      onChange(res.ok ? `花费 ${res.price} 金币购入遗物「${name}」并自动存档` : (res.reason ?? '购买失败'));
    },
    onRemoveCard: (deckIndex) => {
      const res = removeCardAtShop(run, deckIndex);
      const name = res.removedCardId ? (CARD_BY_ID.get(res.removedCardId)?.name ?? res.removedCardId) : '卡牌';
      onChange(res.ok ? `花费 ${res.price} 金币永久移除「${name}」并自动存档` : (res.reason ?? '删牌失败'));
    },
    onLeave: () => {
      leaveShopRoom(run);
      onChange('已离开乐器行，返回巡演路线图', true);
    },
  });
}
