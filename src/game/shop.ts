/**
 * V5.2 3 栏货架乐器行商店纯逻辑（D-037 / D-038 终版定稿）
 * ① 第 1 栏・卡包区：白银(1+3) / 黄金(1+3) / 角色卡包(1 枚)，买后立即补货且全区递增涨价（兼容高利贷系数）
 * ② 第 2 栏・遗物区：固定 3 件遗物，售出不补货
 * ③ 第 3 栏・删卡区：限删 1 张非锁定卡牌、不补货，价格随累计删牌次数与所在幕数(act)跨幕递增
 * SL 保护：buyShopPack / recycleShopMixedPackSlot 绝不落盘存档，仅在 confirmShopMixedPack 结算后落盘。
 */
import { ACT1_RELICS, CARD_BY_ID, PHASE1_CARDS, RELIC_BY_ID } from '../content/catalog';
import type { CardDef, RelicDef } from '../content/types';
import {
  abandonMixedPack,
  confirmMixedPack,
  generateMixedPack,
  MIXED_PACK_SHOP_PRICES,
  MIXED_PACK_TIER_META,
  openMixedPack,
  recycleMixedPackSlot,
  type ConfirmMixedPackOptions,
  type ConfirmMixedPackResult,
  type RecycleMixedPackSlotResult,
} from './mixed-pack';
import { rollRelicFromPool } from './relics';
import { getRelicShopRemoveDiscountFactor } from './relic-hooks-extra';
import { recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type {
  RunCardInstance,
  RunState,
  ShopPackOffer,
  ShopPayload,
  ShopRelicOffer,
} from './run-types';

export const SHOP_CARD_OFFER_COUNT = 0;
export const SHOP_PACK_OFFER_COUNT = 3;
export const SHOP_RELIC_OFFER_COUNT = 3;
export const SHOP_REMOVE_BASE_PRICE = 25;
export const SHOP_REMOVE_STEP_PRICE = 10;
export const SHOP_REMOVE_ACT_SURCHARGE = 10;
export const MIN_DECK_SIZE_FOR_SHOP_REMOVE = 1;

/** 每购买 1 个卡包后，卡包区各档位的递增涨价步长 */
export const SHOP_PACK_PRICE_STEP: Readonly<Record<'common' | 'select' | 'character', number>> = {
  common: 15,
  select: 20,
  character: 15,
};

export const SHOP_RELIC_PRICES: Readonly<Record<'common' | 'uncommon' | 'rare', number>> = {
  common: 125,
  uncommon: 155,
  rare: 155,
};

/** 计算第 1 栏卡包区当前售价（随本商店已购包数递增，并乘以 shopPriceMultiplier） */
export function getShopPackPrice(
  tier: 'common' | 'select' | 'character',
  packBuyCount: number,
  priceMultiplier = 1,
): number {
  const count = Math.max(0, Math.floor(packBuyCount));
  const base = MIXED_PACK_SHOP_PRICES[tier] + count * SHOP_PACK_PRICE_STEP[tier];
  const mult = priceMultiplier > 0 ? priceMultiplier : 1;
  return Math.round(base * mult);
}

/** 计算第 3 栏删卡区跨幕递增售价（随累计删牌次数、所在幕数、shopPriceMultiplier 与遗物折扣变化） */
export function getShopRemovePrice(
  shopRemoveCount: number,
  priceMultiplier = 1,
  act: 1 | 2 | 3 = 1,
  relicIds?: readonly string[],
): number {
  const count = Math.max(0, Math.floor(shopRemoveCount));
  const actBonus = Math.max(0, Math.floor(act) - 1) * SHOP_REMOVE_ACT_SURCHARGE;
  const base = SHOP_REMOVE_BASE_PRICE + count * SHOP_REMOVE_STEP_PRICE + actBonus;
  const mult = priceMultiplier > 0 ? priceMultiplier : 1;
  const discount = relicIds ? getRelicShopRemoveDiscountFactor(relicIds) : 1;
  return Math.round(base * mult * discount);
}

/** 判断牌组中某张卡是否为锁定卡（角色绑定招牌卡 / 路人随行工具牌不可在商店删除） */
export function isCardLockedForShopRemove(card: RunCardInstance): boolean {
  if (card.origin === 'member_signature' || card.origin === 'member_tool') return true;
  const def = CARD_BY_ID.get(card.defId);
  return def?.rarity === 'signature' || def?.rarity === 'npc_tool';
}

export function getActiveShop(state: RunState): ShopPayload | null {
  if (state.phase !== 'shop') return null;
  return state.currentRoom?.shop ?? null;
}

function resolveRelicPrice(relic: RelicDef, run: RunController): number {
  if (relic.rarity === 'rare') return run.getShopPrice(SHOP_RELIC_PRICES.rare);
  if (relic.rarity === 'uncommon') return run.getShopPrice(SHOP_RELIC_PRICES.uncommon);
  return run.getShopPrice(SHOP_RELIC_PRICES.common);
}

function buildShopPackOffers(packBuyCount: number, priceMultiplier: number): ShopPackOffer[] {
  return [
    {
      offerId: 'shop_pack_common',
      tier: 'common',
      price: getShopPackPrice('common', packBuyCount, priceMultiplier),
      sold: false,
      purchaseCount: 0,
    },
    {
      offerId: 'shop_pack_select',
      tier: 'select',
      price: getShopPackPrice('select', packBuyCount, priceMultiplier),
      sold: false,
      purchaseCount: 0,
    },
    {
      offerId: 'shop_pack_character',
      tier: 'character',
      price: getShopPackPrice('character', packBuyCount, priceMultiplier),
      sold: false,
      purchaseCount: 0,
    },
  ];
}

export function ensureShopRoom(
  run: RunController,
  _cardPool: readonly CardDef[] = PHASE1_CARDS,
  relicPool: readonly RelicDef[] = ACT1_RELICS,
): ShopPayload | null {
  if (run.state.phase !== 'shop') return null;
  const existing = run.state.currentRoom?.shop;
  if (existing) return existing;

  const rng = run.rng.stream('shop');
  const pickedRelicIds = [...run.state.relicIds];
  const relics: ShopRelicOffer[] = [];
  for (let i = 0; i < SHOP_RELIC_OFFER_COUNT; i += 1) {
    const tryElite = i === SHOP_RELIC_OFFER_COUNT - 1 && run.state.floor >= 6 && rng.next() < 0.2;
    const rolled =
      (tryElite ? rollRelicFromPool(pickedRelicIds, { act: run.state.act, pools: ['elite'] }, rng, relicPool) : null) ??
      rollRelicFromPool(
        pickedRelicIds,
        { act: run.state.act, pools: ['common'], rarities: ['common', 'uncommon', 'rare'] },
        rng,
        relicPool,
      );
    if (!rolled) break;
    pickedRelicIds.push(rolled.id);
    relics.push({ offerId: `shop_relic_${i}`, relicId: rolled.id, price: resolveRelicPrice(rolled, run), sold: false });
  }

  const shop: ShopPayload = {
    nodeKind: run.state.currentRoom?.nodeKind ?? 'shop',
    cards: [],
    relics,
    packs: buildShopPackOffers(0, run.state.shopPriceMultiplier),
    packBuyCount: 0,
    activePack: null,
    activeMixedPack: null,
    starUpUsed: false,
    starUpMemberId: null,
    charPack: null,
    activeCharPack: null,
    removeUsed: false,
    removedCardId: null,
  };

  run.state.currentRoom = { ...(run.state.currentRoom ?? { nodeKind: 'shop' }), shop };
  run.saveCheckpoint('INIT_SHOP');
  return shop;
}

/** 第 2 栏・购买遗物（售出不补货，立即落盘） */
export function buyShopRelic(
  run: RunController,
  offerId: string,
): { ok: boolean; reason?: string; relicId?: string; price?: number } {
  const shop = ensureShopRoom(run);
  if (!shop) return { ok: false, reason: '当前不在乐器行商店' };
  if (shop.activeMixedPack && !shop.activeMixedPack.resolved) {
    return { ok: false, reason: '请先完成当前卡包的领取结算' };
  }
  const offer = shop.relics.find((r) => r.offerId === offerId);
  if (!offer) return { ok: false, reason: '遗物商品不存在' };
  if (offer.sold) return { ok: false, reason: '该遗物已售出' };
  if (!RELIC_BY_ID.has(offer.relicId)) return { ok: false, reason: '未知遗物配置' };
  if (run.state.relicIds.includes(offer.relicId)) return { ok: false, reason: '你已持有该遗物' };
  if (!run.spendGold(offer.price)) return { ok: false, reason: `金币不足（需要 ${offer.price} 金币）` };

  offer.sold = true;
  run.addRelic(offer.relicId);
  const relicName = RELIC_BY_ID.get(offer.relicId)?.name ?? offer.relicId;
  recordHistoryNote(run.state, `购入遗物【${relicName}】（-${offer.price} 金）`, shop.nodeKind);
  run.saveCheckpoint('SHOP_BUY_RELIC');
  return { ok: true, relicId: offer.relicId, price: offer.price };
}

/**
 * 第 1 栏・购买卡包（白银 1+3 / 黄金 1+3 / 角色卡包 1 枚）：
 * - 购买后立即补货新包（offer.sold 保持 false）并上调卡包区售价；
 * - 严格遵守 D-038 SL 保护：买包打开期间绝不落盘存档，仅在 confirmShopMixedPack 完成后才落盘。
 */
export function buyShopPack(
  run: RunController,
  offerId: string,
): { ok: boolean; reason?: string; price?: number; nextPrice?: number } {
  const shop = ensureShopRoom(run);
  if (!shop) return { ok: false, reason: '当前不在乐器行商店' };
  if (shop.activeMixedPack && !shop.activeMixedPack.resolved) {
    return { ok: false, reason: '请先完成当前卡包的领取结算' };
  }
  const offer = shop.packs?.find((p) => p.offerId === offerId);
  if (!offer) return { ok: false, reason: '卡包商品不存在' };
  const paidPrice = offer.price;
  if (!run.spendGold(paidPrice)) return { ok: false, reason: `金币不足（需要 ${paidPrice} 金币）` };

  const nextCount = (shop.packBuyCount ?? 0) + 1;
  shop.packBuyCount = nextCount;
  offer.purchaseCount = (offer.purchaseCount ?? 0) + 1;
  offer.sold = false;
  for (const p of shop.packs ?? []) {
    p.price = getShopPackPrice(p.tier, nextCount, run.state.shopPriceMultiplier);
  }

  const pack = generateMixedPack(run.state, offer.tier, run.rng.stream('shop'), { isBattleReward: false });
  openMixedPack(pack);
  shop.activeMixedPack = pack;
  recordHistoryNote(run.state, `购入【${MIXED_PACK_TIER_META[offer.tier].name}】（-${paidPrice} 金）`, shop.nodeKind);
  return { ok: true, price: paidPrice, nextPrice: offer.price };
}

/** 商店开包内单向回收指定槽位（绝不落盘存档，支持刷新 SL 无损恢复至购包前） */
export function recycleShopMixedPackSlot(run: RunController, slotIndex: number): RecycleMixedPackSlotResult {
  const shop = getActiveShop(run.state);
  if (!shop?.activeMixedPack) return { ok: false, reason: '当前没有待结算卡包', recycleGold: 0 };
  return recycleMixedPackSlot(shop.activeMixedPack, slotIndex, run.state.relicIds);
}

/** 商店卡包最终确认领取并落盘房间存档 */
export function confirmShopMixedPack(
  run: RunController,
  replaceTarget?: string | ConfirmMixedPackOptions,
): ConfirmMixedPackResult {
  const shop = getActiveShop(run.state);
  if (!shop?.activeMixedPack) {
    return {
      ok: false,
      reason: '当前没有待结算卡包',
      keptCardIds: [],
      recycledGold: 0,
      replaceRecycleGold: 0,
      abandonBonusGold: 0,
      totalGoldGained: 0,
    };
  }
  const res = confirmMixedPack(run, shop.activeMixedPack, replaceTarget, {
    origin: 'shop',
    nodeKind: shop.nodeKind,
  });
  if (res.ok) {
    shop.activeMixedPack = null;
    run.saveCheckpoint('SHOP_CONFIRM_MIXED_PACK');
  }
  return res;
}

/** 商店卡包一键全回收并确认落盘 */
export function abandonShopMixedPack(run: RunController): { ok: boolean; reason?: string; goldGained: number } {
  const shop = getActiveShop(run.state);
  if (!shop?.activeMixedPack) return { ok: false, reason: '当前没有待结算卡包', goldGained: 0 };
  const res = abandonMixedPack(run, shop.activeMixedPack, shop.nodeKind);
  if (res.ok) {
    shop.activeMixedPack = null;
    run.saveCheckpoint('SHOP_CONFIRM_MIXED_PACK');
  }
  return res;
}

/** 第 3 栏・永久移除 1 张非锁定卡牌（不补货，跨幕累计递增涨价） */
export function removeCardAtShop(
  run: RunController,
  deckIndex: number,
): { ok: boolean; reason?: string; removedCardId?: string; price?: number } {
  const shop = ensureShopRoom(run);
  if (!shop) return { ok: false, reason: '当前不在乐器行商店' };
  if (shop.activeMixedPack && !shop.activeMixedPack.resolved) {
    return { ok: false, reason: '请先完成当前卡包的领取结算' };
  }
  if (shop.removeUsed) return { ok: false, reason: '本店删牌服务已使用' };
  if (run.state.deck.length <= MIN_DECK_SIZE_FOR_SHOP_REMOVE) {
    return { ok: false, reason: `主牌组至少需保留 ${MIN_DECK_SIZE_FOR_SHOP_REMOVE} 张卡牌` };
  }
  if (deckIndex < 0 || deckIndex >= run.state.deck.length) return { ok: false, reason: '无效的卡牌位置' };
  const targetCard = run.state.deck[deckIndex]!;
  if (isCardLockedForShopRemove(targetCard)) {
    return { ok: false, reason: '角色绑定牌为锁定卡牌，不可在商店删除' };
  }

  const price = getShopRemovePrice(run.state.shopRemoveCount, run.state.shopPriceMultiplier, run.state.act, run.state.relicIds);
  if (!run.spendGold(price)) return { ok: false, reason: `金币不足（当前删牌需 ${price} 金币）` };
  const removed = run.removeCardFromDeck(deckIndex);
  if (!removed) {
    run.addGold(price);
    return { ok: false, reason: '删牌失败' };
  }

  run.state.shopRemoveCount += 1;
  shop.removeUsed = true;
  shop.removedCardId = removed.defId;
  const cardName = CARD_BY_ID.get(removed.defId)?.name ?? removed.defId;
  recordHistoryNote(run.state, `乐器行删牌【${cardName}】（-${price} 金）`, shop.nodeKind);
  run.saveCheckpoint('SHOP_REMOVE_CARD');
  return { ok: true, removedCardId: removed.defId, price };
}

export function leaveShopRoom(run: RunController): void {
  run.transitionTo('map', { room: null, mutate: (state) => syncHistorySnapshot(state) });
}
