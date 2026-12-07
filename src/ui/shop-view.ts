/**
 * V5.1 100vh 严格 2×2 四区块乐器行商店视图（D-033：取消明牌单卡，承接全金币消费）
 * ① 卡包货架（普通混搭 45 金 + 精选混搭 80 金）
 * ② 遗物展柜（2 件遗物，125 / 155 金）
 * ③ 声乐排练台（限购 1 次，非 N 未满 3★ 成员 +1 点：R 45 / SR 65 / SSR 95 / UR 140）
 * ④ 歌单精简台（限购 1 次，全局递增删牌 40 / 65 / 90 金封顶）
 */
import { CARD_BY_ID, MEMBER_BY_ID, RELIC_BY_ID } from '../content/catalog';
import { getMemberMaxStars, getMemberStarUpCost, getRequiredPointsForNextStar } from '../game/member-roster';
import { MIXED_PACK_TIER_META } from '../game/mixed-pack';
import type { RunController } from '../game/run-state';
import type { RunMemberState, RunState, ShopPackOffer, ShopPayload, ShopRelicOffer } from '../game/run-types';
import {
  abandonShopMixedPack,
  buyShopPack,
  buyShopRelic,
  buyShopStarPoint,
  ensureShopRoom,
  getShopRemovePrice,
  leaveShopRoom,
  MIN_DECK_SIZE_FOR_SHOP_REMOVE,
  pickShopMixedPackSlot,
  removeCardAtShop,
} from '../game/shop';
import { renderMemberStarsText } from './battle-art';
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
  onPickMixedPackSlot: (slotIndex: number, replaceSlotIndex?: number) => void;
  onAbandonMixedPack: () => void;
  onBuyStarPoint: (memberDefId: string) => void;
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
  return `
    <article class="shop-stand-pack tier-${offer.tier} ${offer.sold ? 'is-sold' : ''}" data-testid="shop-pack-slot-${escapeHtml(offer.offerId)}" title="${escapeHtml(meta.desc)}">
      <span class="shop-stand-icon">${offer.tier === 'select' ? '⚡' : '🎸'}</span>
      <strong class="shop-stand-name">${escapeHtml(meta.name)}</strong>
      <small class="shop-stand-sub">${offer.tier === 'select' ? '5选1 · 60%双乐手 · 保进阶' : '5选1 · 乐手+通用卡'}</small>
      ${renderPriceAction({
        sold: offer.sold,
        affordable,
        disabled: offer.sold || !affordable || blocked,
        price: offer.price,
        attrs: `data-buy-pack="${escapeHtml(offer.offerId)}" data-testid="btn-buy-pack-${escapeHtml(offer.offerId)}"`,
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

function renderVocalBoothRow(
  member: RunMemberState,
  gold: number,
  priceMult: number,
  boothUsed: boolean,
  blocked: boolean,
): string {
  const def = MEMBER_BY_ID.get(member.defId);
  if (!def) return '';
  const isN = def.rarity === 'N';
  const maxStars = getMemberMaxStars(def.rarity);
  const isMax = member.star >= maxStars;
  const baseCost = getMemberStarUpCost(def.rarity);
  const price = baseCost !== null ? Math.round(baseCost * priceMult) : null;
  const need = getRequiredPointsForNextStar(member.star);
  const prog = isN ? 'N卡锁1★' : isMax ? 'MAX 3★' : `${member.starPoints}/${need}点`;

  let actionHtml = '<span class="shop-booth-lock">不可升星</span>';
  if (boothUsed) {
    actionHtml = '<span class="sold-stamp">SOLD</span>';
  } else if (!isN && isMax) {
    actionHtml = '<span class="shop-booth-lock">已满 3★</span>';
  } else if (!isN && price !== null) {
    const affordable = gold >= price;
    actionHtml = renderPriceAction({
      sold: false,
      affordable,
      disabled: !affordable || blocked,
      price,
      label: '+1点',
      tone: 'blue',
      attrs: `data-shop-star-up="${escapeHtml(def.id)}" data-testid="btn-shop-star-up-${escapeHtml(def.id)}"`,
    });
  }

  return `
    <div class="shop-booth-row ${isN || isMax ? 'is-muted' : ''}" data-testid="shop-booth-member-${escapeHtml(def.id)}">
      <div class="shop-booth-meta">
        <span class="cp-rarity-tag rarity-${def.rarity}" style="position:static">${def.rarity}</span>
        <strong>${escapeHtml(def.name)}</strong>
        <small>${renderMemberStarsText(member.star, def.rarity)} · ${prog}</small>
      </div>
      ${actionHtml}
    </div>
  `;
}

export function renderShopView(mount: HTMLElement, state: RunState, shop: ShopPayload, callbacks: ShopViewCallbacks): void {
  const priceMult = state.shopPriceMultiplier > 0 ? state.shopPriceMultiplier : 1;
  const removePrice = getShopRemovePrice(state.shopRemoveCount, priceMult);
  const nextRemovePrice = getShopRemovePrice(state.shopRemoveCount + 1, priceMult);
  const canAffordRemove = state.gold >= removePrice;
  const hasActiveMixed = Boolean(shop.activeMixedPack && !shop.activeMixedPack.resolved);
  const canRemove = !shop.removeUsed && !hasActiveMixed && canAffordRemove && state.deck.length > MIN_DECK_SIZE_FOR_SHOP_REMOVE;
  const orderedMembers = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);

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
          <div class="shop-counter-label">📦 ① 卡包货架（5 选 1 混搭 · 0 回收金）</div>
          <div class="shop-stand-grid is-two" data-testid="shop-packs-grid">
            ${(shop.packs ?? []).map((p) => renderMixedPackOffer(p, state.gold, hasActiveMixed)).join('')}
          </div>
        </section>

        <section class="shop-counter-box" data-testid="shop-quad-relics">
          <div class="shop-counter-label">🏅 ② 遗物展柜</div>
          <div class="shop-relic-tray" data-testid="shop-relics-list">
            ${shop.relics.length > 0 ? shop.relics.map((offer) => renderShopRelicOffer(offer, state.gold)).join('') : '<div class="shop-empty-tip">已售罄</div>'}
          </div>
        </section>

        <section class="shop-counter-box" data-testid="shop-quad-vocal">
          <div class="shop-counter-label">🎤 ③ 声乐排练台（限购 1 次 · 1★→2★ 需 2 点 / 2★→3★ 需 3 点）</div>
          <div class="shop-booth-list">
            ${orderedMembers.map((m) => renderVocalBoothRow(m, state.gold, priceMult, Boolean(shop.starUpUsed), hasActiveMixed)).join('')}
          </div>
        </section>

        <section class="shop-counter-box shop-remove-ticket" data-testid="shop-remove-panel">
          <div class="shop-counter-label">✂️ ④ 歌单精简台（限购 1 次）</div>
          <div class="shop-ticket-body">
            <strong>永久移除 1 张卡牌</strong>
            <small>全局递增 40 / 65 / 90 金封顶 · 下次 ${nextRemovePrice} 金</small>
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
        onPickSlot: callbacks.onPickMixedPackSlot,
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
  mount.querySelectorAll<HTMLButtonElement>('[data-shop-star-up]').forEach((btn) => {
    btn.addEventListener('click', () => { hideSharedCardTooltip(); if (btn.dataset.shopStarUp) callbacks.onBuyStarPoint(btn.dataset.shopStarUp); });
  });
  mount.querySelector('#btn-shop-open-remove')?.addEventListener('click', () => {
    openRemoveCardModal(mount, state.deck, {
      title: `✂️ 歌单精简（${removePrice} 金）`,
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
    onBuyRelic: (offerId) => {
      const res = buyShopRelic(run, offerId);
      const name = res.relicId ? (RELIC_BY_ID.get(res.relicId)?.name ?? res.relicId) : '遗物';
      onChange(res.ok ? `购入遗物「${name}」` : (res.reason ?? '购买失败'));
    },
    onBuyPack: (offerId) => {
      const res = buyShopPack(run, offerId);
      if (res.ok && shop.activeMixedPack) {
        playPackTearSfx(shop.activeMixedPack.tier === 'select' ? 'high' : 'normal');
        markMixedPackPendingReveal(shop.activeMixedPack, 'shop-mixed-pack');
      }
      onChange(res.ok ? '' : (res.reason ?? '买包失败'));
    },
    onPickMixedPackSlot: (slotIndex, replaceSlotIndex) => {
      const res = pickShopMixedPackSlot(run, slotIndex, replaceSlotIndex);
      onChange(res.ok ? (res.summary ?? '已收下') : (res.reason ?? '选择失败'));
    },
    onAbandonMixedPack: () => {
      const res = abandonShopMixedPack(run);
      onChange(res.ok ? (res.goldGained > 0 ? `已放弃整包（盲盒指南 +${res.goldGained} 金）` : '已放弃整包') : (res.reason ?? '操作失败'));
    },
    onBuyStarPoint: (memberDefId) => {
      const res = buyShopStarPoint(run, memberDefId);
      const name = MEMBER_BY_ID.get(memberDefId)?.name ?? memberDefId;
      onChange(
        res.ok
          ? res.promoted ? `✨ ${name} 突破至 ${res.newStar}★！` : `${name} 排练进度 +1`
          : (res.reason ?? '特训失败'),
      );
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
