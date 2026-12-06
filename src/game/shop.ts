/**
 * V5.0 乐器行商店纯逻辑（普通演出包 50金 / 精选巡演包 85金 / 限购 1 包普通角色包 75金 + 涨价系数）
 */
import { ACT1_RELICS, CARD_BY_ID, PHASE1_CARDS, RELIC_BY_ID } from '../content/catalog';
import type { CardDef, RelicDef } from '../content/types';
import {
  confirmCardPackAllocation,
  generateCardPack,
  openCardPack,
  PACK_PRICES,
  PACK_TIER_META,
  recycleAllPackCards,
  setPackCardDecision,
} from './card-pack';
import {
  abandonCharPack,
  CHAR_PACK_SHOP_PRICE,
  generateCharPack,
  openCharPack,
  recruitMemberFromCharPack,
  type RecruitMemberResult,
} from './char-pack';
import { rollRelicFromPool } from './relics';
import { getGeneralRewardPool, pickWeightedUniqueCard } from './reward-pool';
import { recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type {
  RunState,
  ShopCardOffer,
  ShopCharPackOffer,
  ShopPackOffer,
  ShopPayload,
  ShopRelicOffer,
} from './run-types';

export const SHOP_CARD_OFFER_COUNT = 5;
export const SHOP_RELIC_OFFER_COUNT = 2;
export const SHOP_REMOVE_BASE_PRICE = 50;
export const SHOP_REMOVE_STEP_PRICE = 25;
export const MIN_DECK_SIZE_FOR_SHOP_REMOVE = 1;

export const SHOP_CARD_PRICES: Readonly<Record<'common' | 'uncommon' | 'rare', number>> = {
  common: 45,
  uncommon: 75,
  rare: 130,
};

export const SHOP_RELIC_PRICES: Readonly<Record<'common' | 'uncommon' | 'rare', number>> = {
  common: 140,
  uncommon: 180,
  rare: 220,
};

const SHOP_CARD_WEIGHTS: Readonly<Record<'common' | 'uncommon' | 'rare', number>> = {
  common: 60,
  uncommon: 32,
  rare: 8,
};

export function getShopRemovePrice(shopRemoveCount: number, priceMultiplier = 1): number {
  const base = SHOP_REMOVE_BASE_PRICE + Math.max(0, Math.floor(shopRemoveCount)) * SHOP_REMOVE_STEP_PRICE;
  return Math.round(base * (priceMultiplier > 0 ? priceMultiplier : 1));
}

export function getActiveShop(state: RunState): ShopPayload | null {
  if (state.phase !== 'shop') return null;
  return state.currentRoom?.shop ?? null;
}

function resolveCardPrice(card: CardDef, run: RunController): number {
  if (card.rarity === 'rare') return run.getShopPrice(SHOP_CARD_PRICES.rare);
  if (card.rarity === 'uncommon') return run.getShopPrice(SHOP_CARD_PRICES.uncommon);
  return run.getShopPrice(SHOP_CARD_PRICES.common);
}

function resolveRelicPrice(relic: RelicDef, run: RunController): number {
  if (relic.rarity === 'rare') return run.getShopPrice(SHOP_RELIC_PRICES.rare);
  if (relic.rarity === 'uncommon') return run.getShopPrice(SHOP_RELIC_PRICES.uncommon);
  return run.getShopPrice(SHOP_RELIC_PRICES.common);
}

export function ensureShopRoom(
  run: RunController,
  cardPool: readonly CardDef[] = PHASE1_CARDS,
  relicPool: readonly RelicDef[] = ACT1_RELICS,
): ShopPayload | null {
  if (run.state.phase !== 'shop') return null;
  const existing = run.state.currentRoom?.shop;
  if (existing) return existing;

  const rng = run.rng.stream('shop');
  const generalPool = getGeneralRewardPool(cardPool);
  const usedCardIds = new Set<string>();
  const cards: ShopCardOffer[] = [];
  for (let i = 0; i < SHOP_CARD_OFFER_COUNT; i += 1) {
    const picked = pickWeightedUniqueCard(generalPool, usedCardIds, SHOP_CARD_WEIGHTS, rng);
    if (!picked) break;
    usedCardIds.add(picked.id);
    cards.push({ offerId: `shop_card_${i}`, cardId: picked.id, price: resolveCardPrice(picked, run), sold: false });
  }

  const pickedRelicIds = [...run.state.relicIds];
  const relics: ShopRelicOffer[] = [];
  for (let i = 0; i < SHOP_RELIC_OFFER_COUNT; i += 1) {
    const tryElite = i === 1 && run.state.floor >= 6 && rng.next() < 0.15;
    const rolled =
      (tryElite ? rollRelicFromPool(pickedRelicIds, { act: run.state.act, pools: ['elite'] }, rng, relicPool) : null) ??
      rollRelicFromPool(pickedRelicIds, { act: run.state.act, pools: ['common'], rarities: ['common', 'uncommon', 'rare'] }, rng, relicPool);
    if (!rolled) break;
    pickedRelicIds.push(rolled.id);
    relics.push({ offerId: `shop_relic_${i}`, relicId: rolled.id, price: resolveRelicPrice(rolled, run), sold: false });
  }

  const packs: ShopPackOffer[] = [
    { offerId: 'shop_pack_common', tier: 'common', price: run.getShopPrice(PACK_PRICES.common), sold: false },
    { offerId: 'shop_pack_select', tier: 'select', price: run.getShopPrice(PACK_PRICES.select), sold: false },
  ];
  const charPack: ShopCharPackOffer = {
    offerId: 'shop_char_pack_normal',
    tier: 'normal',
    price: run.getShopPrice(CHAR_PACK_SHOP_PRICE),
    sold: false,
  };

  const shop: ShopPayload = {
    nodeKind: run.state.currentRoom?.nodeKind ?? 'shop',
    cards,
    relics,
    packs,
    activePack: null,
    charPack,
    activeCharPack: null,
    removeUsed: false,
    removedCardId: null,
  };

  run.state.currentRoom = { ...(run.state.currentRoom ?? { nodeKind: 'shop' }), shop };
  run.saveCheckpoint('INIT_SHOP');
  return shop;
}

export function buyShopCard(run: RunController, offerId: string): { ok: boolean; reason?: string; cardId?: string; price?: number } {
  const shop = ensureShopRoom(run);
  if (!shop) return { ok: false, reason: '当前不在乐器行商店' };
  const offer = shop.cards.find((c) => c.offerId === offerId);
  if (!offer) return { ok: false, reason: '商品不存在' };
  if (offer.sold) return { ok: false, reason: '该卡牌已售出' };
  if (!CARD_BY_ID.has(offer.cardId)) return { ok: false, reason: '未知卡牌配置' };
  if (!run.spendGold(offer.price)) return { ok: false, reason: `金币不足（需要 ${offer.price} 金币）` };

  offer.sold = true;
  run.addCardToDeck(offer.cardId, { origin: 'shop', acquiredFloor: run.state.floor });
  const cardName = CARD_BY_ID.get(offer.cardId)?.name ?? offer.cardId;
  recordHistoryNote(run.state, `购入卡牌【${cardName}】（-${offer.price} 金）`, shop.nodeKind);
  run.saveCheckpoint('SHOP_BUY_CARD');
  return { ok: true, cardId: offer.cardId, price: offer.price };
}

export function buyShopRelic(run: RunController, offerId: string): { ok: boolean; reason?: string; relicId?: string; price?: number } {
  const shop = ensureShopRoom(run);
  if (!shop) return { ok: false, reason: '当前不在乐器行商店' };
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

export function buyShopPack(run: RunController, offerId: string): { ok: boolean; reason?: string; price?: number } {
  const shop = ensureShopRoom(run);
  if (!shop) return { ok: false, reason: '当前不在乐器行商店' };
  if (shop.activePack && !shop.activePack.confirmed) return { ok: false, reason: '请先完成当前已购卡包的分配' };
  if (shop.activeCharPack && !shop.activeCharPack.resolved) return { ok: false, reason: '请先完成当前角色卡包的选择' };
  const offer = shop.packs?.find((p) => p.offerId === offerId);
  if (!offer) return { ok: false, reason: '卡包商品不存在' };
  if (offer.sold) return { ok: false, reason: '该卡包已售罄' };
  if (!run.spendGold(offer.price)) return { ok: false, reason: `金币不足（需要 ${offer.price} 金币）` };

  offer.sold = true;
  const pack = generateCardPack(run.state, offer.tier, run.rng.stream('shop'), { isBattleReward: false });
  openCardPack(pack);
  shop.activePack = pack;
  recordHistoryNote(run.state, `购入【${PACK_TIER_META[offer.tier].name}】（-${offer.price} 金）`, shop.nodeKind);
  run.saveCheckpoint('SHOP_BUY_PACK');
  return { ok: true, price: offer.price };
}

/** 购买商店限购 1 包普通角色包（基础 75 金 × 涨价系数） */
export function buyShopCharPack(run: RunController): { ok: boolean; reason?: string; price?: number } {
  const shop = ensureShopRoom(run);
  if (!shop?.charPack) return { ok: false, reason: '当前商店无角色卡包货源' };
  if (shop.activePack && !shop.activePack.confirmed) return { ok: false, reason: '请先完成当前通用卡包分配' };
  if (shop.activeCharPack && !shop.activeCharPack.resolved) return { ok: false, reason: '请先完成当前角色卡包选择' };
  if (shop.charPack.sold) return { ok: false, reason: '本店角色卡包已售罄（限购 1 包）' };
  if (!run.spendGold(shop.charPack.price)) return { ok: false, reason: `金币不足（需要 ${shop.charPack.price} 金币）` };

  shop.charPack.sold = true;
  const charPack = generateCharPack(run.state, 'normal', run.rng.stream('band'));
  openCharPack(charPack);
  shop.activeCharPack = charPack;
  recordHistoryNote(run.state, `购入【普通角色包】（-${shop.charPack.price} 金）`, shop.nodeKind);
  run.saveCheckpoint('SHOP_BUY_CHAR_PACK');
  return { ok: true, price: shop.charPack.price };
}

export function pickShopCharPackMember(
  run: RunController,
  memberDefId: string,
  replaceSlotIndex?: number,
): RecruitMemberResult {
  const shop = getActiveShop(run.state);
  if (!shop?.activeCharPack) return { ok: false, reason: '当前没有待选角色卡包', goldGained: 0 };
  const res = recruitMemberFromCharPack(run, shop.activeCharPack, memberDefId, replaceSlotIndex);
  if (res.ok) {
    shop.activeCharPack = null;
    run.saveCheckpoint('SHOP_PICK_CHAR_PACK');
  }
  return res;
}

export function abandonShopCharPack(run: RunController): { ok: boolean; reason?: string; goldGained: number } {
  const shop = getActiveShop(run.state);
  if (!shop?.activeCharPack) return { ok: false, reason: '当前没有待选角色卡包', goldGained: 0 };
  const res = abandonCharPack(run, shop.activeCharPack);
  if (res.ok) {
    shop.activeCharPack = null;
    run.saveCheckpoint('SHOP_ABANDON_CHAR_PACK');
  }
  return res;
}

export function decideShopPackCard(run: RunController, slotIndex: number, decision: 'keep' | 'recycle'): { ok: boolean } {
  const shop = getActiveShop(run.state);
  if (!shop?.activePack || !setPackCardDecision(shop.activePack, slotIndex, decision)) return { ok: false };
  run.saveCheckpoint('SHOP_DECIDE_PACK_CARD');
  return { ok: true };
}

export function recycleAllShopPackCards(run: RunController): { ok: boolean } {
  const shop = getActiveShop(run.state);
  if (!shop?.activePack || !recycleAllPackCards(shop.activePack)) return { ok: false };
  run.saveCheckpoint('SHOP_RECYCLE_ALL_PACK');
  return { ok: true };
}

export function confirmShopPack(run: RunController): { ok: boolean; reason?: string; keptCount: number; recycledGold: number } {
  const shop = getActiveShop(run.state);
  if (!shop?.activePack) return { ok: false, reason: '当前没有待分配卡包', keptCount: 0, recycledGold: 0 };
  const res = confirmCardPackAllocation(run, shop.activePack, 'shop', shop.nodeKind);
  if (!res.ok) return res;
  shop.activePack = null;
  run.saveCheckpoint('SHOP_CONFIRM_PACK');
  return res;
}

export function removeCardAtShop(run: RunController, deckIndex: number): { ok: boolean; reason?: string; removedCardId?: string; price?: number } {
  const shop = ensureShopRoom(run);
  if (!shop) return { ok: false, reason: '当前不在乐器行商店' };
  if (shop.removeUsed) return { ok: false, reason: '本店删牌服务已使用' };
  if (run.state.deck.length <= MIN_DECK_SIZE_FOR_SHOP_REMOVE) {
    return { ok: false, reason: `主牌组至少需保留 ${MIN_DECK_SIZE_FOR_SHOP_REMOVE} 张卡牌` };
  }
  if (deckIndex < 0 || deckIndex >= run.state.deck.length) return { ok: false, reason: '无效的卡牌位置' };

  const price = getShopRemovePrice(run.state.shopRemoveCount, run.state.shopPriceMultiplier);
  if (!run.spendGold(price)) return { ok: false, reason: `金币不足（当前删牌需 ${price} 金币）` };
  const removed = run.removeCardFromDeck(deckIndex);
  if (!removed) { run.addGold(price); return { ok: false, reason: '删牌失败' }; }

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
