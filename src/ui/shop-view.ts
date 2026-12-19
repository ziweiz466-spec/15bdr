/**
 * V2 乐器行商店视图（1:1 还原 public/美术参考/v2/商店场景.html）
 * - 左上：挂钉摇摆箔袋卡包（银/金/角色）+ 撕边打孔价签 + 补货弹入动画；
 * - 左下：挂钉摇摆钥匙扣扭蛋遗物 + 斜贴价签 + SOLD 挂牌；
 * - 右区：半身店长（/商人.png）+ 悬停气泡台词 + 墨绿切割垫删牌台 + 离开按钮。
 */
import { CARD_BY_ID, RELIC_BY_ID } from '../content/catalog';
import { MIXED_PACK_TIER_META } from '../game/mixed-pack';
import type { RunController } from '../game/run-state';
import type { RunState, ShopPackOffer, ShopPayload, ShopRelicOffer } from '../game/run-types';
import {
  abandonShopMixedPack, buyShopPack, buyShopRelic, confirmShopMixedPack, ensureShopRoom,
  getShopRemovePrice, isCardLockedForShopRemove, leaveShopRoom, MIN_DECK_SIZE_FOR_SHOP_REMOVE,
  recycleShopMixedPackSlot, removeCardAtShop,
} from '../game/shop';
import { escapeHtml, openRemoveCardModal } from './card-meta';
import { getSharedCardTooltip, hideSharedCardTooltip } from './card-renderer';
import { bindMixedPackStageEvents, markMixedPackPendingReveal, renderMixedPackStageHtml } from './mixed-pack-view';
import { playPackTearSfx } from './pack-audio';
import { createRunPackStageInspectActions } from './pack-stage-modal';
import { getStageHost } from './stage';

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

const RELIC_RARITY_LABELS: Record<string, string> = { common: '普通', uncommon: '进阶', rare: '稀有', boss: '首领' };
const CAP_COLORS: Record<string, string> = { common: '#CBD5E1', uncommon: '#93C5FD', rare: '#C4B5FD', boss: '#FDA4AF' };
let lastRestockedPackId: string | null = null;

function ticketInner(val: string | number, isNumeric = true): string {
  return `<div class="v2-et-perf-row"><span class="v2-et-hole"></span><span class="v2-et-price">${isNumeric ? '<svg><use href="#v2-i-coin"/></svg>' : ''}<strong style="${isNumeric ? '' : 'font-family:var(--font-body);font-size:15px;'}">${val}</strong></span><span class="v2-et-hole"></span></div>`;
}

function getPackArtSvg(tier: ShopPackOffer['tier']): string {
  if (tier === 'character') {
    return `<svg width="104" height="86" viewBox="0 0 96 80" fill="none"><path d="M48 6 L84 40 L48 74 L12 40 Z" fill="#111115" stroke="#111" stroke-width="3"/><circle cx="48" cy="31" r="10" fill="#7DE5D6" stroke="#111" stroke-width="2.5"/><path d="M32 56 C34 43, 62 43, 64 56" fill="#7DE5D6" stroke="#111" stroke-width="2.5"/><path d="M72 16 L76 24 L84 26 L76 28 L72 36 L68 28 L60 26 L68 24 Z" fill="#DDF916" stroke="#111" stroke-width="1.8"/></svg>`;
  }
  const tapeColor = tier === 'select' ? '#FF2A6D' : '#38BDF8';
  return `<svg width="114" height="78" viewBox="0 0 110 74" fill="none" style="transform:rotate(-8deg);"><rect x="8" y="10" width="94" height="54" rx="6" fill="#FFF" stroke="#111" stroke-width="4"/><rect x="18" y="18" width="74" height="26" fill="${tapeColor}" stroke="#111" stroke-width="3"/><circle cx="38" cy="31" r="7" fill="#FFF" stroke="#111" stroke-width="3"/><circle cx="38" cy="31" r="2.5" fill="#111"/><circle cx="72" cy="31" r="7" fill="#FFF" stroke="#111" stroke-width="3"/><circle cx="72" cy="31" r="2.5" fill="#111"/><path d="M26 64 L34 50 H76 L84 64" fill="#111"/><polygon points="88,48 104,54 90,64" fill="#DDF916" stroke="#111" stroke-width="2.5"/></svg>`;
}

function renderPackSlot(offer: ShopPackOffer, gold: number, blocked: boolean): string {
  const meta = MIXED_PACK_TIER_META[offer.tier];
  const cantAfford = gold < offer.price;
  const theme = offer.tier === 'select' ? 'gold' : offer.tier === 'character' ? 'solo' : 'silver';
  const title = offer.tier === 'select' ? 'GOLD' : offer.tier === 'character' ? 'SOLO' : 'SILVER';
  const sub = offer.tier === 'select' ? 'FEVER!!' : offer.tier === 'character' ? '+1 UNIT' : 'MIX PACK';
  const spine = offer.tier === 'select' ? 'VOL.02 // GOLD RUSH' : offer.tier === 'character' ? 'SOLO // UNIT' : 'VOL.01 // SILVER';
  const quip = offer.tier === 'select' ? '「哟，盯上黄金包啦？今天手气很旺嘛！」' : offer.tier === 'character' ? '「队里缺人啦？这包里藏着狠货哦～」' : '「经典白银包，闭眼入不亏～」';
  const restock = lastRestockedPackId === offer.offerId ? 'restock-anim' : '';
  return `
    <div class="v2-pack-hanger-slot" data-testid="shop-pack-slot-${escapeHtml(offer.offerId)}">
      <span class="v2-front-peg-plate"></span>
      <span class="v2-front-peg-pin"></span>
      <button type="button" class="v2-pack-swing-wrap ${cantAfford ? 'cant-afford' : ''} ${restock}"
        data-buy-pack="${escapeHtml(offer.offerId)}" data-quip="${escapeHtml(quip)}"
        data-testid="btn-buy-pack-${escapeHtml(offer.offerId)}" ${blocked || cantAfford ? 'disabled' : ''}>
        <div class="v2-foil-pack ${theme}">
          <div class="v2-pack-hang-hole"></div>
          <div class="v2-pack-spine-bar">${spine}</div>
          <div class="v2-foil-sheen"></div>
          <div><div class="v2-pack-title-big">${title}</div><div class="v2-pack-title-sub">${sub}</div></div>
          <div class="v2-pack-art-center">${getPackArtSvg(offer.tier)}</div>
          <div class="v2-pack-cn-footer">${escapeHtml(meta.name)}</div>
        </div>
        <div class="v2-extending-ticket">${ticketInner(offer.price, true)}</div>
      </button>
    </div>
  `;
}

function renderRelicSlot(offer: ShopRelicOffer, gold: number, blocked: boolean): string {
  const relic = RELIC_BY_ID.get(offer.relicId);
  if (!relic) return '';
  if (offer.sold) {
    return `<div class="v2-gacha-hanger-slot sold" data-testid="shop-relic-slot-${escapeHtml(offer.offerId)}"><span class="v2-front-peg-plate"></span><span class="v2-front-peg-pin"></span><div class="v2-sold-hang-tag">SOLD</div></div>`;
  }
  const cantAfford = gold < offer.price;
  const quip = `「${relic.name}，${RELIC_RARITY_LABELS[relic.rarity] ?? relic.rarity}货色，演出用得上～」`;
  return `
    <div class="v2-gacha-hanger-slot" data-testid="shop-relic-slot-${escapeHtml(offer.offerId)}">
      <span class="v2-front-peg-plate"></span>
      <span class="v2-front-peg-pin"></span>
      <button type="button" class="v2-gacha-swing-wrap ${cantAfford ? 'cant-afford' : ''}"
        data-buy-relic="${escapeHtml(offer.offerId)}" data-shop-relic-tip="${escapeHtml(relic.id)}" data-quip="${escapeHtml(quip)}"
        data-testid="btn-buy-relic-${escapeHtml(offer.offerId)}" ${blocked || cantAfford ? 'disabled' : ''}>
        <svg class="v2-keychain-hardware" viewBox="0 0 38 40" fill="none" aria-hidden="true">
          <circle cx="19" cy="14" r="9.5" stroke="#09090B" stroke-width="5"/>
          <circle cx="19" cy="14" r="9.5" stroke="#D4D4D8" stroke-width="2.2"/>
          <circle cx="19" cy="27" r="2.7" fill="#D4D4D8" stroke="#09090B" stroke-width="1.6"/>
          <circle cx="19" cy="34" r="2.7" fill="#A1A1AA" stroke="#09090B" stroke-width="1.6"/>
        </svg>
        <div class="v2-capsule-charm">
          <div class="v2-cap-eyelet"></div>
          <div class="v2-cap-top"></div>
          <div class="v2-cap-relic-inside">${relic.icon ?? '🏅'}</div>
          <div class="v2-cap-bottom" style="--cap-color:${CAP_COLORS[relic.rarity] ?? '#CBD5E1'};"></div>
          <div class="v2-capsule-price-sticker"><svg><use href="#v2-i-coin"/></svg><strong>${offer.price}</strong></div>
        </div>
        <div class="v2-gacha-name-tag">${escapeHtml(relic.name)}</div>
      </button>
    </div>
  `;
}

const FROG_DECAL_HTML = `
  <div class="v2-decal-layer" aria-hidden="true">
    <div class="v2-decal-frog-sticker">
      <div class="v2-frog-vinyl">
        <svg width="42" height="34" viewBox="0 0 48 38" fill="none">
          <circle cx="14" cy="11" r="7" fill="#18181B"/><circle cx="34" cy="11" r="7" fill="#18181B"/>
          <ellipse cx="24" cy="23" rx="18" ry="12" fill="#18181B"/>
          <circle cx="14" cy="11" r="3.2" fill="#F6F4EC"/><circle cx="34" cy="11" r="3.2" fill="#F6F4EC"/>
          <circle cx="14" cy="11" r="1.4" fill="#18181B"/><circle cx="34" cy="11" r="1.4" fill="#18181B"/>
          <path d="M16 24 Q24 29 32 24" stroke="#F6F4EC" stroke-width="2.2" stroke-linecap="round"/>
        </svg>
      </div>
      <div class="v2-decal-barcode-box"><div class="v2-decal-bars"></div><span class="v2-decal-bars-txt">BAY // A-01</span></div>
    </div>
  </div>
`;

export function renderShopView(mount: HTMLElement, state: RunState, shop: ShopPayload, callbacks: ShopViewCallbacks): void {
  const priceMult = state.shopPriceMultiplier > 0 ? state.shopPriceMultiplier : 1;
  const removePrice = getShopRemovePrice(state.shopRemoveCount, priceMult, state.act, state.relicIds);
  const nextRemovePrice = getShopRemovePrice(state.shopRemoveCount + 1, priceMult, state.act, state.relicIds);
  const hasActiveMixed = Boolean(shop.activeMixedPack && !shop.activeMixedPack.resolved);
  const removableCount = state.deck.filter((c) => !isCardLockedForShopRemove(c)).length;
  const canRemove = !shop.removeUsed && !hasActiveMixed && state.gold >= removePrice && removableCount > 0 && state.deck.length > MIN_DECK_SIZE_FOR_SHOP_REMOVE;

  const modalHtml = hasActiveMixed && shop.activeMixedPack
    ? `<div data-testid="shop-active-mixed-pack">${renderMixedPackStageHtml(shop.activeMixedPack, state.members, state.relicIds, {
        testPrefix: 'shop-mixed-pack', pity: state.charPity, hasDeckAction: Boolean(callbacks.onOpenDeck), hasRosterAction: Boolean(callbacks.onOpenRoster), deckCount: state.deck.length,
      })}</div>`
    : '';

  const inflationHint = priceMult > 1.001
    ? `「店里进货涨价 +${Math.round((priceMult - 1) * 100)}% 啦，看中早点下手～」`
    : priceMult < 0.999
      ? `「全场 ${Math.round(priceMult * 10)} 折优惠！随便挑～」`
      : '「哟！今晚准备演哪首？墙上挂着的随便挑～」';

  mount.innerHTML = `
    <section class="v2-shop-stage" data-testid="shop-view">
      <div class="v2-shop-shell" data-testid="shop-3col-grid">
        <div class="v2-pegboard-frame">
          <svg class="v2-corner-guard tl"><use href="#v2-i-corner-guard"/></svg>
          <svg class="v2-corner-guard tr"><use href="#v2-i-corner-guard"/></svg>
          <svg class="v2-corner-guard bl"><use href="#v2-i-corner-guard"/></svg>
          <svg class="v2-corner-guard br"><use href="#v2-i-corner-guard"/></svg>
          <section class="v2-unified-pegboard">
            <div class="v2-top-light-bar"></div>
            <div class="v2-spotlight-cones"><div class="v2-spot-cone"></div><div class="v2-spot-cone"></div><div class="v2-spot-cone"></div></div>
            ${FROG_DECAL_HTML}
            <div class="v2-packs-row" data-testid="shop-quad-packs">
              ${(shop.packs ?? []).map((p) => renderPackSlot(p, state.gold, hasActiveMixed)).join('')}
            </div>
            <div class="v2-metal-divider-rail">
              <span class="v2-rail-rivet"></span>
              <div class="v2-rail-center-meta"><span>▲ MIX PACKS</span><span class="v2-rail-tick-strip"></span><span>▼ CHARMS</span></div>
              <span class="v2-rail-rivet"></span>
            </div>
            <div class="v2-keychain-gacha-row" data-testid="shop-quad-relics">
              ${shop.relics.map((r) => renderRelicSlot(r, state.gold, hasActiveMixed)).join('')}
            </div>
          </section>
        </div>

        <aside class="v2-keeper-column">
          <div class="v2-keeper-bg-deco"><div class="v2-keeper-halftone"></div><div class="v2-keeper-neon-sign">15¥<br>GEAR</div></div>
          <div class="v2-shop-signboard">
            <div class="v2-shop-sign-title"><strong>地下乐器行</strong><small>VINYL // MIXTAPE // TOYS</small></div>
            <span class="v2-open-neon-pill">OPEN</span>
          </div>
          <div class="v2-speech-bubble" id="v2-keeper-speech">${inflationHint}</div>
          <div class="v2-keeper-portrait-stage">
            <img class="v2-keeper-real-img" src="/商人.png" alt="乐器行店长" onerror="this.style.display='none';" />
          </div>
          <div class="v2-counter-cutting-bench" data-testid="shop-remove-panel">
            <button type="button" class="v2-cutting-mat-unit ${shop.removeUsed ? 'used' : !canRemove ? 'cant-afford' : ''}"
              id="btn-shop-open-remove" data-testid="btn-shop-open-remove"
              data-quip="「想剪掉哪张废牌？放切割垫上来，下次 ${nextRemovePrice} 金～」" ${canRemove ? '' : 'disabled'}>
              <div class="v2-cutting-mat">
                <div class="v2-mat-left-group">
                  <svg class="v2-mat-scissors" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="16" cy="18" r="7"/><circle cx="16" cy="46" r="7"/>
                    <path d="M22 22 L54 44"/><path d="M22 42 L54 20"/><circle cx="33" cy="32" r="2.2" fill="currentColor"/>
                  </svg>
                  <div class="v2-mat-title-col"><span class="v2-mat-title">删牌</span><span class="v2-mat-en">CUTTING MAT</span></div>
                </div>
                <div class="v2-mat-ruler-deco"></div>
              </div>
              <div class="v2-extending-ticket v2-mat-ticket-wrap">${ticketInner(shop.removeUsed ? 'SOLD' : removePrice, !shop.removeUsed)}</div>
            </button>
          </div>
          <button type="button" class="v2-exit-door-btn" id="btn-shop-leave" data-testid="btn-shop-leave" ${hasActiveMixed ? 'disabled' : ''}>
            <span>离开商店 →</span><span class="en">EXIT // NEXT</span>
          </button>
        </aside>
      </div>
    </section>
    ${modalHtml}
  `;
  lastRestockedPackId = null;

  const speechEl = mount.querySelector<HTMLElement>('#v2-keeper-speech');
  mount.querySelectorAll<HTMLElement>('[data-quip]').forEach((el) => {
    el.addEventListener('pointerenter', () => { if (speechEl && el.dataset.quip) speechEl.textContent = el.dataset.quip; });
  });

  const tooltip = getSharedCardTooltip();
  mount.querySelectorAll<HTMLElement>('[data-shop-relic-tip]').forEach((el) => {
    const relic = RELIC_BY_ID.get(el.dataset.shopRelicTip ?? '');
    if (!relic) return;
    el.addEventListener('pointerenter', (e) =>
      tooltip.show({ title: `${relic.icon ?? '🏅'} ${relic.name}`, subtitle: `${RELIC_RARITY_LABELS[relic.rarity] ?? relic.rarity}遗物`, body: relic.text }, e.clientX, e.clientY, { anchorEl: el, preferSide: 'top', padAnchorX: 6 }),
    );
    el.addEventListener('pointerleave', () => tooltip.hide());
  });

  if (hasActiveMixed && shop.activeMixedPack) {
    const host = mount.querySelector<HTMLElement>('[data-testid="shop-active-mixed-pack"]');
    if (host) {
      bindMixedPackStageEvents(host, shop.activeMixedPack, state.members, {
        onRecycleSlot: callbacks.onRecycleMixedPackSlot, onConfirmPack: callbacks.onConfirmMixedPack,
        onAbandonPack: callbacks.onAbandonMixedPack, onOpenDeck: callbacks.onOpenDeck, onOpenRoster: callbacks.onOpenRoster,
      }, { testPrefix: 'shop-mixed-pack' });
    }
  }

  mount.querySelectorAll<HTMLButtonElement>('[data-buy-pack]').forEach((btn) => {
    btn.addEventListener('click', () => { hideSharedCardTooltip(); if (btn.dataset.buyPack) { lastRestockedPackId = btn.dataset.buyPack; callbacks.onBuyPack(btn.dataset.buyPack); } });
  });
  mount.querySelectorAll<HTMLButtonElement>('[data-buy-relic]').forEach((btn) => {
    btn.addEventListener('click', () => { tooltip.hide(); if (btn.dataset.buyRelic) callbacks.onBuyRelic(btn.dataset.buyRelic); });
  });
  mount.querySelector('#btn-shop-open-remove')?.addEventListener('click', () => {
    openRemoveCardModal(getStageHost(), state.deck, {
      title: `✂️ 删卡区（${removePrice} 金）`, subtitle: `选择 1 张非锁定卡牌永久移除（角色绑定牌不可删 · 下次 ${nextRemovePrice} 金）`,
      actionLabel: `💰 ${removePrice} 移除`, isLocked: (entry) => typeof entry !== 'string' && isCardLockedForShopRemove(entry),
      lockedLabel: '🔒 绑定不可删', onPickIndex: (idx) => callbacks.onRemoveCard(idx),
    });
  });
  mount.querySelector('#btn-shop-leave')?.addEventListener('click', () => { hideSharedCardTooltip(); callbacks.onLeave(); });
}

export function mountShopRoom(mount: HTMLElement, run: RunController, onChange: (toastMsg: string, clearRecovered?: boolean) => void): void {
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
    onRecycleMixedPackSlot: (slotIndex) => { const res = recycleShopMixedPackSlot(run, slotIndex); onChange(res.ok ? '' : (res.reason ?? '回收失败')); },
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
    onOpenDeck: inspect.onOpenDeck, onOpenRoster: inspect.onOpenRoster,
    onLeave: () => { leaveShopRoom(run); onChange('', true); },
  });
}
