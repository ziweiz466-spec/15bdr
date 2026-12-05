/**
 * 乐器行商店纯逻辑（P2-1f）
 * - 进店按多种子流 `shop` 确定性生成 5 张通用卡 + 2 件未持有遗物，并立即写入存档防 SL 刷新
 * - 递增价删牌：50 + shopRemoveCount × 25 金币（每次进店限删 1 次）
 * - 所有购买与删牌操作均校验金币并自动落盘存档
 */
import { ACT1_RELICS, CARD_BY_ID, PHASE1_CARDS, RELIC_BY_ID } from '../content/catalog';
import type { CardDef, RelicDef } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import { rollRelicFromPool } from './relics';
import { getGeneralRewardPool } from './reward';
import { recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type { RunState, ShopCardOffer, ShopPayload, ShopRelicOffer } from './run-types';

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

export function getShopRemovePrice(shopRemoveCount: number): number {
  return SHOP_REMOVE_BASE_PRICE + Math.max(0, Math.floor(shopRemoveCount)) * SHOP_REMOVE_STEP_PRICE;
}

export function getActiveShop(state: RunState): ShopPayload | null {
  if (state.phase !== 'shop') return null;
  return state.currentRoom?.shop ?? null;
}

function pickWeightedShopCard(
  pool: readonly CardDef[],
  usedIds: ReadonlySet<string>,
  rng: SeededRngStream,
): CardDef | null {
  const available = pool.filter((card) => !usedIds.has(card.id));
  if (available.length === 0) return null;

  const buckets: Record<'common' | 'uncommon' | 'rare', CardDef[]> = {
    common: [],
    uncommon: [],
    rare: [],
  };
  for (const card of available) {
    if (card.rarity === 'common' || card.rarity === 'uncommon' || card.rarity === 'rare') {
      buckets[card.rarity].push(card);
    }
  }

  const active = (['common', 'uncommon', 'rare'] as const).filter((r) => buckets[r].length > 0);
  if (active.length === 0) return rng.pick(available);

  const totalWeight = active.reduce((sum, r) => sum + SHOP_CARD_WEIGHTS[r], 0);
  let roll = rng.next() * totalWeight;
  let chosen: 'common' | 'uncommon' | 'rare' = active[active.length - 1]!;
  for (const r of active) {
    roll -= SHOP_CARD_WEIGHTS[r];
    if (roll <= 0) {
      chosen = r;
      break;
    }
  }
  return rng.pick(buckets[chosen]);
}

function resolveCardPrice(card: CardDef): number {
  if (card.rarity === 'rare') return SHOP_CARD_PRICES.rare;
  if (card.rarity === 'uncommon') return SHOP_CARD_PRICES.uncommon;
  return SHOP_CARD_PRICES.common;
}

function resolveRelicPrice(relic: RelicDef): number {
  if (relic.rarity === 'rare') return SHOP_RELIC_PRICES.rare;
  if (relic.rarity === 'uncommon') return SHOP_RELIC_PRICES.uncommon;
  return SHOP_RELIC_PRICES.common;
}

/** 初始化或读取当前乐器行商品（首次进店时锁定货架并自动存档） */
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
    const picked = pickWeightedShopCard(generalPool, usedCardIds, rng);
    if (!picked) break;
    usedCardIds.add(picked.id);
    cards.push({
      offerId: `shop_card_${i}`,
      cardId: picked.id,
      price: resolveCardPrice(picked),
      sold: false,
    });
  }

  const pickedRelicIds = [...run.state.relicIds];
  const relics: ShopRelicOffer[] = [];
  for (let i = 0; i < SHOP_RELIC_OFFER_COUNT; i += 1) {
    const rolled = rollRelicFromPool(
      pickedRelicIds,
      { act: run.state.act, rarities: ['common', 'uncommon', 'rare'] },
      rng,
      relicPool,
    );
    if (!rolled) break;
    pickedRelicIds.push(rolled.id);
    relics.push({
      offerId: `shop_relic_${i}`,
      relicId: rolled.id,
      price: resolveRelicPrice(rolled),
      sold: false,
    });
  }

  const shop: ShopPayload = {
    nodeKind: run.state.currentRoom?.nodeKind ?? 'shop',
    cards,
    relics,
    removeUsed: false,
    removedCardId: null,
  };

  run.state.currentRoom = {
    ...(run.state.currentRoom ?? { nodeKind: 'shop' }),
    shop,
  };
  run.saveCheckpoint('INIT_SHOP');
  return shop;
}

/** 在乐器行购买卡牌 */
export function buyShopCard(
  run: RunController,
  offerId: string,
): { ok: boolean; reason?: string; cardId?: string; price?: number } {
  const shop = ensureShopRoom(run);
  if (!shop) return { ok: false, reason: '当前不在乐器行商店' };

  const offer = shop.cards.find((c) => c.offerId === offerId);
  if (!offer) return { ok: false, reason: '商品不存在' };
  if (offer.sold) return { ok: false, reason: '该卡牌已售出' };
  if (!CARD_BY_ID.has(offer.cardId)) return { ok: false, reason: '未知卡牌配置' };
  if (!run.spendGold(offer.price)) {
    return { ok: false, reason: `金币不足（需要 ${offer.price} 金币）` };
  }

  offer.sold = true;
  run.addCardToDeck(offer.cardId, { origin: 'shop', acquiredFloor: run.state.floor });
  const cardName = CARD_BY_ID.get(offer.cardId)?.name ?? offer.cardId;
  recordHistoryNote(run.state, `购入卡牌【${cardName}】（-${offer.price} 金）`, shop.nodeKind);
  run.saveCheckpoint('SHOP_BUY_CARD');
  return { ok: true, cardId: offer.cardId, price: offer.price };
}

/** 在乐器行购买遗物 */
export function buyShopRelic(
  run: RunController,
  offerId: string,
): { ok: boolean; reason?: string; relicId?: string; price?: number } {
  const shop = ensureShopRoom(run);
  if (!shop) return { ok: false, reason: '当前不在乐器行商店' };

  const offer = shop.relics.find((r) => r.offerId === offerId);
  if (!offer) return { ok: false, reason: '遗物商品不存在' };
  if (offer.sold) return { ok: false, reason: '该遗物已售出' };
  if (!RELIC_BY_ID.has(offer.relicId)) return { ok: false, reason: '未知遗物配置' };
  if (run.state.relicIds.includes(offer.relicId)) {
    return { ok: false, reason: '你已持有该遗物' };
  }
  if (!run.spendGold(offer.price)) {
    return { ok: false, reason: `金币不足（需要 ${offer.price} 金币）` };
  }

  offer.sold = true;
  run.addRelic(offer.relicId);
  const relicName = RELIC_BY_ID.get(offer.relicId)?.name ?? offer.relicId;
  recordHistoryNote(run.state, `购入遗物【${relicName}】（-${offer.price} 金）`, shop.nodeKind);
  run.saveCheckpoint('SHOP_BUY_RELIC');
  return { ok: true, relicId: offer.relicId, price: offer.price };
}

/** 在乐器行购买递增价删牌服务（每次进店限 1 次） */
export function removeCardAtShop(
  run: RunController,
  deckIndex: number,
): { ok: boolean; reason?: string; removedCardId?: string; price?: number } {
  const shop = ensureShopRoom(run);
  if (!shop) return { ok: false, reason: '当前不在乐器行商店' };
  if (shop.removeUsed) return { ok: false, reason: '本店删牌服务已使用' };
  if (run.state.deck.length <= MIN_DECK_SIZE_FOR_SHOP_REMOVE) {
    return { ok: false, reason: `主牌组至少需保留 ${MIN_DECK_SIZE_FOR_SHOP_REMOVE} 张卡牌` };
  }
  if (deckIndex < 0 || deckIndex >= run.state.deck.length) {
    return { ok: false, reason: '无效的卡牌位置' };
  }

  const price = getShopRemovePrice(run.state.shopRemoveCount);
  if (!run.spendGold(price)) {
    return { ok: false, reason: `金币不足（当前删牌需 ${price} 金币）` };
  }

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

/** 离开乐器行商店并返回路线图 */
export function leaveShopRoom(run: RunController): void {
  run.transitionTo('map', { room: null, mutate: (state) => syncHistorySnapshot(state) });
}
