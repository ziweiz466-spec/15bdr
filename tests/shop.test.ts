import { describe, expect, it } from 'vitest';
import { createRun } from '../src/game/run/run';
import {
  beginRemove,
  buyItem,
  cancelRemove,
  closeShop,
  continueShopping,
  generateShop,
  removeCard,
  SHOP_REMOVE_PRICE,
  startShop,
} from '../src/game/run/shop';

function run() {
  const state = createRun({ seed: 33, bandId: 'b1' });
  state.layer = 4;
  state.gold = 200;
  startShop(state);
  return state;
}

describe('商店', () => {
  it('货架固定 4 张卡与 2 件遗物，同种子可复现', () => {
    const a = generateShop(33, 4, []);
    const b = generateShop(33, 4, []);
    expect(a).toEqual(b);
    expect(a.filter((item) => item.kind === 'card')).toHaveLength(4);
    expect(a.filter((item) => item.kind === 'relic')).toHaveLength(2);
    expect(new Set(a.map((item) => item.refId)).size).toBe(a.length);
  });

  it('购买卡牌：扣金币、加入卡组、商品售出', () => {
    const state = run();
    const item = state.shop!.items.find((entry) => entry.kind === 'card')!;
    const gold = state.gold;
    const deck = state.deckCardIds.length;
    expect(buyItem(state, item.id).ok).toBe(true);
    expect(state.gold).toBe(gold - item.price);
    expect(state.deckCardIds).toHaveLength(deck + 1);
    expect(item.sold).toBe(true);
    expect(state.shop?.stage).toBe('result');
    expect(buyItem(state, item.id).ok).toBe(false);
  });

  it('购买遗物：加入遗物列表，且不会重复购买同一件', () => {
    const state = run();
    const item = state.shop!.items.find((entry) => entry.kind === 'relic')!;
    expect(buyItem(state, item.id).ok).toBe(true);
    expect(state.relics).toContain(item.refId);
    continueShopping(state);
    expect(buyItem(state, item.id).ok).toBe(false);
  });

  it('金币不足时不能购买', () => {
    const state = run();
    state.gold = 0;
    const item = state.shop!.items[0]!;
    const result = buyItem(state, item.id);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('金币');
    expect(state.shop?.stage).toBe('browse');
  });

  it('移除服务：扣金币、移出卡组、只能使用一次', () => {
    const state = run();
    const uid = state.deck[0]!.uid;
    const cardId = state.deck[0]!.cardId;
    const deck = state.deckCardIds.length;
    const countBefore = state.deckCardIds.filter((id) => id === cardId).length;
    expect(beginRemove(state).ok).toBe(true);
    expect(state.shop?.stage).toBe('pickRemove');
    expect(removeCard(state, uid).ok).toBe(true);
    expect(state.deckCardIds).toHaveLength(deck - 1);
    expect(state.deckCardIds.filter((id) => id === cardId)).toHaveLength(countBefore - 1);
    expect(state.gold).toBe(200 - SHOP_REMOVE_PRICE);
    expect(state.shop?.removeUsed).toBe(true);
    expect(beginRemove(state).ok).toBe(false);
  });

  it('金币不足时移除服务不可用', () => {
    const state = run();
    state.gold = 10;
    const result = beginRemove(state);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('金币');
  });

  it('选牌移除阶段可以返回货架且不扣钱', () => {
    const state = run();
    const deck = state.deck.length;
    expect(beginRemove(state).ok).toBe(true);
    cancelRemove(state);
    expect(state.shop?.stage).toBe('browse');
    expect(state.deck).toHaveLength(deck);
    expect(state.gold).toBe(200);
  });

  it('离开商店回到地图', () => {
    const state = run();
    closeShop(state);
    expect(state.phase).toBe('map');
    expect(state.shop).toBeNull();
  });

  it('路线图包含商店节点', () => {
    const state = createRun({ seed: 33, bandId: 'b1' });
    expect(state.map.flat().some((node) => node.kind === 'shop')).toBe(true);
  });
});
