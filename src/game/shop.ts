/**
 * V5.1 乐器行商店纯逻辑（D-033 2×2 四区块，承接全金币消费，取消明牌单卡）
 * ① 卡包货架：普通混搭包(45金) + 精选混搭包(80金)，买后当场 5 选 1（0 回收金）
 * ② 遗物展柜：2 件遗物（125 / 155 金）
 * ③ 声乐排练台：限购 1 次，非 N 未满星成员 +1 点（R 45 / SR 65 / SSR 95 / UR 140 金）
 * ④ 歌单精简台：限购 1 次，全局递增删牌（40 / 65 / 90 金封顶）
 */
import { ACT1_RELICS, CARD_BY_ID, MEMBER_BY_ID, PHASE1_CARDS, RELIC_BY_ID } from '../content/catalog';
import type { CardDef, RelicDef } from '../content/types';
import {
  addMemberStarPoints,
  getMemberMaxStars,
  getMemberStarUpCost,
  type AddStarPointsResult,
} from './member-roster';
import {
  abandonMixedPack,
  generateMixedPack,
  MIXED_PACK_SHOP_PRICES,
  MIXED_PACK_TIER_META,
  openMixedPack,
  pickMixedPackSlot,
  type PickMixedPackResult,
} from './mixed-pack';
import { rollRelicFromPool } from './relics';
import { recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type {
  RunState,
  ShopPackOffer,
  ShopPayload,
  ShopRelicOffer,
} from './run-types';

export const SHOP_CARD_OFFER_COUNT = 0;
export const SHOP_RELIC_OFFER_COUNT = 2;
export const SHOP_REMOVE_BASE_PRICE = 40;
export const SHOP_REMOVE_STEP_PRICE = 25;
export const SHOP_REMOVE_MAX_PRICE = 90;
export const MIN_DECK_SIZE_FOR_SHOP_REMOVE = 1;

export const SHOP_RELIC_PRICES: Readonly<Record<'common' | 'uncommon' | 'rare', number>> = {
  common: 125,
  uncommon: 155,
  rare: 155,
};

/** 全局递增删牌价格：40 / 65 / 90（第 4 次起封顶 90 金），再乘商店涨价倍率 */
export function getShopRemovePrice(shopRemoveCount: number, priceMultiplier = 1): number {
  const base = Math.min(
    SHOP_REMOVE_MAX_PRICE,
    SHOP_REMOVE_BASE_PRICE + Math.max(0, Math.floor(shopRemoveCount)) * SHOP_REMOVE_STEP_PRICE,
  );
  return Math.round(base * (priceMultiplier > 0 ? priceMultiplier : 1));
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
    const tryElite = i === 1 && run.state.floor >= 6 && rng.next() < 0.15;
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

  const packs: ShopPackOffer[] = [
    { offerId: 'shop_pack_common', tier: 'common', price: run.getShopPrice(MIXED_PACK_SHOP_PRICES.common), sold: false },
    { offerId: 'shop_pack_select', tier: 'select', price: run.getShopPrice(MIXED_PACK_SHOP_PRICES.select), sold: false },
  ];

  const shop: ShopPayload = {
    nodeKind: run.state.currentRoom?.nodeKind ?? 'shop',
    cards: [],
    relics,
    packs,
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
  if (run.state.relicIds.includes(offer.relicId)) return { ok: false, reason: '你已持有该遗物' };
  if (!run.spendGold(offer.price)) return { ok: false, reason: `金币不足（需要 ${offer.price} 金币）` };

  offer.sold = true;
  run.addRelic(offer.relicId);
  const relicName = RELIC_BY_ID.get(offer.relicId)?.name ?? offer.relicId;
  recordHistoryNote(run.state, `购入遗物【${relicName}】（-${offer.price} 金）`, shop.nodeKind);
  run.saveCheckpoint('SHOP_BUY_RELIC');
  return { ok: true, relicId: offer.relicId, price: offer.price };
}

/** 购买 5 选 1 混搭卡包（普通 45 金 / 精选 80 金 × 涨价系数）并立即打开 */
export function buyShopPack(
  run: RunController,
  offerId: string,
): { ok: boolean; reason?: string; price?: number } {
  const shop = ensureShopRoom(run);
  if (!shop) return { ok: false, reason: '当前不在乐器行商店' };
  if (shop.activeMixedPack && !shop.activeMixedPack.resolved) {
    return { ok: false, reason: '请先完成当前混搭卡包的选择' };
  }
  const offer = shop.packs?.find((p) => p.offerId === offerId);
  if (!offer) return { ok: false, reason: '卡包商品不存在' };
  if (offer.sold) return { ok: false, reason: '该卡包已售罄' };
  if (!run.spendGold(offer.price)) return { ok: false, reason: `金币不足（需要 ${offer.price} 金币）` };

  offer.sold = true;
  const pack = generateMixedPack(run.state, offer.tier, run.rng.stream('shop'), { isBattleReward: false });
  openMixedPack(pack);
  shop.activeMixedPack = pack;
  recordHistoryNote(run.state, `购入【${MIXED_PACK_TIER_META[offer.tier].name}】（-${offer.price} 金）`, shop.nodeKind);
  run.saveCheckpoint('SHOP_BUY_MIXED_PACK');
  return { ok: true, price: offer.price };
}

export function pickShopMixedPackSlot(
  run: RunController,
  slotIndex: number,
  replaceSlotIndex?: number,
): PickMixedPackResult {
  const shop = getActiveShop(run.state);
  if (!shop?.activeMixedPack) return { ok: false, reason: '当前没有待选混搭卡包' };
  const res = pickMixedPackSlot(run, shop.activeMixedPack, slotIndex, {
    replaceSlotIndex,
    origin: 'shop',
    nodeKind: shop.nodeKind,
  });
  if (res.ok) {
    shop.activeMixedPack = null;
    run.saveCheckpoint('SHOP_PICK_MIXED_PACK');
  }
  return res;
}

export function abandonShopMixedPack(run: RunController): { ok: boolean; reason?: string; goldGained: number } {
  const shop = getActiveShop(run.state);
  if (!shop?.activeMixedPack) return { ok: false, reason: '当前没有待选混搭卡包', goldGained: 0 };
  const res = abandonMixedPack(run, shop.activeMixedPack, shop.nodeKind);
  if (res.ok) {
    shop.activeMixedPack = null;
    run.saveCheckpoint('SHOP_ABANDON_MIXED_PACK');
  }
  return res;
}

/** V5.1 商店声乐排练台：限购 1 次，选 1 名非 N 成员 +1 排练点（R 45 / SR 65 / SSR 95 / UR 140 金） */
export function buyShopStarPoint(
  run: RunController,
  memberDefId: string,
): AddStarPointsResult & { price?: number } {
  const shop = ensureShopRoom(run);
  if (!shop) return { ok: false, reason: '当前不在乐器行商店' };
  if (shop.starUpUsed) return { ok: false, reason: '本店声乐排练台已使用（限购 1 次）' };
  const member = run.state.members.find((m) => m.defId === memberDefId);
  const def = MEMBER_BY_ID.get(memberDefId);
  if (!member || !def) return { ok: false, reason: '未找到该成员' };
  if (def.rarity === 'N') return { ok: false, reason: 'N 卡路人锁死 1★，不可升星' };
  if (member.star >= getMemberMaxStars(def.rarity)) return { ok: false, reason: `${def.name} 已满 3★` };

  const baseCost = getMemberStarUpCost(def.rarity);
  if (baseCost === null) return { ok: false, reason: '该稀有度不可购买排练点' };
  const price = run.getShopPrice(baseCost);
  if (!run.spendGold(price)) return { ok: false, reason: `金币不足（需要 ${price} 金币）` };

  const res = addMemberStarPoints(run, memberDefId, 1, `商店声乐排练台（-${price} 金）`);
  if (!res.ok) {
    run.addGold(price);
    return { ...res, price: 0 };
  }
  shop.starUpUsed = true;
  shop.starUpMemberId = memberDefId;
  run.saveCheckpoint('SHOP_BUY_STAR_POINT');
  return { ...res, price };
}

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
  if (deckIndex < 0 || deckIndex >= run.state.deck.length) return { ok: false, reason: '无效的卡牌位置' };

  const price = getShopRemovePrice(run.state.shopRemoveCount, run.state.shopPriceMultiplier);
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
