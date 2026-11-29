/**
 * 第一章商店（MVP）：进入时生成货架，本次访问内不变；卡牌/遗物/移除服务。
 */
import { createRng, streamSeed } from '../../core/rng';
import { content } from '../../content';
import { isV32PoolCard } from '../data/pool';
import type { CardDef, RelicDef } from '../data/types';
import type { RunShop, RunState, ShopItem } from './types';

const CARD_PRICE: Record<CardDef['rarity'], number> = {
  common: 50,
  uncommon: 80,
  rare: 140,
  legendary: 200,
};

const RELIC_PRICE: Record<RelicDef['rarity'], number> = {
  common: 160,
  uncommon: 160,
  rare: 160,
  legendary: 160,
};

export const SHOP_REMOVE_PRICE = 50;
const SHOP_CARD_COUNT = 4;
const SHOP_RELIC_COUNT = 2;

export function shopCardPrice(card: CardDef): number {
  return CARD_PRICE[card.rarity];
}

export function shopRelicPrice(relic: RelicDef): number {
  return RELIC_PRICE[relic.rarity];
}

/** 生成货架；同一 seed + 层数可复现。 */
export function generateShop(seed: number, layer: number, ownedRelics: string[]): ShopItem[] {
  const rng = createRng(seed);
  const member = ownedRelics.includes('relic-member-card');
  const priceOf = (base: number) => (member ? Math.ceil(base * 0.7) : base);
  const cards = content.cards.filter((card) => isV32PoolCard(card));
  const relics = content.relics.filter((relic) => !ownedRelics.includes(relic.id));
  const pickedCards = rng.shuffle([...cards]).slice(0, SHOP_CARD_COUNT);
  const pickedRelics = rng.shuffle([...relics]).slice(0, SHOP_RELIC_COUNT);
  return [
    ...pickedCards.map((card) => ({
      id: `shop-card-${card.id}`,
      kind: 'card' as const,
      refId: card.id,
      price: priceOf(shopCardPrice(card)),
      sold: false,
    })),
    ...pickedRelics.map((relic) => ({
      id: `shop-relic-${relic.id}`,
      kind: 'relic' as const,
      refId: relic.id,
      price: priceOf(shopRelicPrice(relic)),
      sold: false,
    })),
  ];
}

export function startShop(run: RunState): { ok: boolean } {
  run.phase = 'shop';
  const shopSeed = streamSeed(run.masterSeed, 'card', run.rngCounters.card++);
  run.shop = {
    stage: 'browse',
    items: generateShop(shopSeed, run.layer, run.relics),
    removePrice: run.relics.includes('relic-member-card')
      ? Math.ceil(SHOP_REMOVE_PRICE * 0.7)
      : SHOP_REMOVE_PRICE,
    removeUsed: false,
    message: '',
  };
  return { ok: true };
}

export function buyItem(run: RunState, itemId: string): { ok: boolean; error?: string } {
  const shop = run.shop;
  if (!shop || shop.stage !== 'browse') return { ok: false, error: '当前不能购买' };
  const item = shop.items.find((entry) => entry.id === itemId);
  if (!item) return { ok: false, error: '商品不存在' };
  if (item.sold) return { ok: false, error: '该商品已售出' };
  if (run.gold < item.price) return { ok: false, error: '金币不足' };

  if (item.kind === 'card') {
    run.deckCardIds.push(item.refId);
    run.deck.push({ uid: `r${run.uidSeq++}`, cardId: item.refId });
  } else {
    if (run.relics.includes(item.refId)) return { ok: false, error: '已经拥有该遗物' };
    run.relics.push(item.refId);
  }
  run.gold -= item.price;
  item.sold = true;
  const name =
    item.kind === 'card'
      ? content.cards.find((card) => card.id === item.refId)?.name
      : content.relics.find((relic) => relic.id === item.refId)?.name;
  shop.message = `已购买「${name ?? item.refId}」。`;
  shop.stage = 'result';
  return { ok: true };
}

export function beginRemove(run: RunState): { ok: boolean; error?: string } {
  const shop = run.shop;
  if (!shop || shop.stage !== 'browse') return { ok: false, error: '当前不能移除卡牌' };
  if (shop.removeUsed) return { ok: false, error: '本次访问已经使用过移除服务' };
  if (run.gold < shop.removePrice) return { ok: false, error: '金币不足' };
  if (run.deckCardIds.length <= 1) return { ok: false, error: '卡组只剩一张，无法移除' };
  shop.stage = 'pickRemove';
  return { ok: true };
}

export function cancelRemove(run: RunState): void {
  const shop = run.shop;
  if (!shop || shop.stage !== 'pickRemove') return;
  shop.stage = 'browse';
}

export function removeCard(run: RunState, uid: string): { ok: boolean; error?: string } {
  const shop = run.shop;
  if (!shop || shop.stage !== 'pickRemove') return { ok: false, error: '当前不能移除卡牌' };
  const index = run.deck.findIndex((ref) => ref.uid === uid);
  if (index < 0) return { ok: false, error: '卡组中没有这张牌' };
  if (run.deck.length <= 1) return { ok: false, error: '卡组只剩一张，无法移除' };
  const [removed] = run.deck.splice(index, 1);
  run.deckCardIds = run.deck.map((ref) => ref.cardId);
  run.gold -= shop.removePrice;
  shop.removeUsed = true;
  shop.stage = 'result';
  const card = content.cards.find((entry) => entry.id === removed?.cardId);
  shop.message = `已移除「${card?.name ?? removed?.cardId ?? uid}」。`;
  return { ok: true };
}

export function closeShop(run: RunState): void {
  run.shop = null;
  run.phase = 'map';
}

/** 离开结果页，回到浏览货架（购买后可继续买）。 */
export function continueShopping(run: RunState): void {
  if (run.shop) run.shop.stage = 'browse';
}
