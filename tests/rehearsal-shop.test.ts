import { describe, expect, it } from 'vitest';
import { ACT1_RELICS, CARD_BY_ID, MEMBER_BY_ID, PHASE1_CARDS } from '../src/content/catalog';
import type { CardDef } from '../src/content/types';
import type { StorageAdapter } from '../src/core/save';
import {
  allocateRehearsalUpgrade,
  claimRehearsalPoints,
  ensureRehearsalRoom,
  getActiveRehearsal,
  leaveRehearsalRoom,
  pickLv2ExclusiveCard,
  REHEARSAL_GAIN_POINTS,
  removeCardAtRehearsal,
  skipLv2ExclusiveCard,
} from '../src/game/rehearsal';
import { RunController } from '../src/game/run-state';
import {
  buyShopCard,
  buyShopRelic,
  ensureShopRoom,
  getActiveShop,
  getShopRemovePrice,
  leaveShopRoom,
  removeCardAtShop,
  SHOP_CARD_OFFER_COUNT,
  SHOP_RELIC_OFFER_COUNT,
  SHOP_REMOVE_BASE_PRICE,
  SHOP_REMOVE_STEP_PRICE,
} from '../src/game/shop';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

const MOCK_LV2_CARDS: CardDef[] = [
  ...PHASE1_CARDS,
  {
    id: 'ex_anon_lv2_1',
    name: '爱音聚光灯',
    color: 'red',
    rarity: 'common',
    text: 'LV2 专属卡 1。',
    ownerMemberId: 'member_anon',
    unlockLevel: 2,
  },
  {
    id: 'ex_anon_lv2_2',
    name: '爱音营业照',
    color: 'blue',
    rarity: 'common',
    text: 'LV2 专属卡 2。',
    ownerMemberId: 'member_anon',
    unlockLevel: 2,
  },
  {
    id: 'ex_anon_lv2_3',
    name: '爱音节奏切入',
    color: 'yellow',
    rarity: 'uncommon',
    text: 'LV2 专属卡 3。',
    ownerMemberId: 'member_anon',
    unlockLevel: 2,
  },
  {
    id: 'ex_anon_lv2_4',
    name: '爱音破圈直拍',
    color: 'red',
    rarity: 'uncommon',
    text: 'LV2 专属卡 4。',
    ownerMemberId: 'member_anon',
    unlockLevel: 2,
  },
];

describe('P2-1f 排练室与乐器行商店', () => {
  it('supports rehearsal +2 points vs free card removal (without raising shop remove cost)', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'REHEARSAL-1' });
    run.transitionTo('map');
    run.transitionTo('rehearsal', { floor: 5, room: { nodeKind: 'rehearsal' } });

    const room = ensureRehearsalRoom(run)!;
    expect(room.primaryAction).toBeNull();
    expect(run.state.rehearsalPoints).toBe(1);

    // 选项 A：+2 排练点（幂等，不可再选删牌）
    const gainRes = claimRehearsalPoints(run);
    expect(gainRes).toEqual({ ok: true, points: REHEARSAL_GAIN_POINTS });
    expect(run.state.rehearsalPoints).toBe(3);
    expect(claimRehearsalPoints(run).ok).toBe(false);
    expect(removeCardAtRehearsal(run, 0).ok).toBe(false);

    // 刷新 SL 恢复：排练点与已完成标记严格保留
    const resumed = RunController.resume(storage)!;
    expect(resumed.controller.state.rehearsalPoints).toBe(3);
    expect(getActiveRehearsal(resumed.controller.state)?.primaryAction).toBe('gain_points');

    leaveRehearsalRoom(resumed.controller);
    expect(resumed.controller.state.phase).toBe('map');

    // 第二个排练室选择选项 B：免费永久删 1 张牌，且不增加 shopRemoveCount
    resumed.controller.transitionTo('rehearsal', { floor: 9, room: { nodeKind: 'rehearsal' } });
    const deckBefore = resumed.controller.state.deckCardIds.length;
    const targetCardId = resumed.controller.state.deckCardIds[0]!;
    const removeRes = removeCardAtRehearsal(resumed.controller, 0);
    expect(removeRes).toEqual({ ok: true, removedCardId: targetCardId });
    expect(resumed.controller.state.deckCardIds.length).toBe(deckBefore - 1);
    expect(resumed.controller.state.shopRemoveCount).toBe(0);
    expect(getShopRemovePrice(resumed.controller.state.shopRemoveCount)).toBe(SHOP_REMOVE_BASE_PRICE);
  });

  it('allocates rehearsal points across LV1/LV2/LV3 including LV1 starter card & LV2 4-pick-3 choice', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'REHEARSAL-LV' });
    run.state.rehearsalPoints = 6; // 刚好足够将 1 人升到 LV3 (1+2+3=6)
    run.transitionTo('map');
    run.transitionTo('rehearsal', { floor: 9, room: { nodeKind: 'rehearsal' } });
    ensureRehearsalRoom(run);

    const anonDef = MEMBER_BY_ID.get('member_anon')!;
    const deckCount0 = run.state.deckCardIds.length;

    // LV0 -> LV1 (消耗 1 点，自动加入爱音初始卡 ×2)
    const lv1Res = allocateRehearsalUpgrade(run, 'member_anon', MOCK_LV2_CARDS);
    expect(lv1Res.ok).toBe(true);
    expect(lv1Res.newLevel).toBe(1);
    expect(lv1Res.addedStarterCardId).toBe(anonDef.starterCardId);
    expect(lv1Res.addedStarterCardCount).toBe(2);
    expect(run.state.rehearsalPoints).toBe(5);
    expect(run.state.deckCardIds.length).toBe(deckCount0 + 2);
    expect(run.state.deckCardIds.filter((id) => id === anonDef.starterCardId)).toHaveLength(2);

    // LV1 -> LV2 (消耗 2 点，从 4 张 LV2 专属卡中抽 3 张三选一)
    const lv2Res = allocateRehearsalUpgrade(run, 'member_anon', MOCK_LV2_CARDS);
    expect(lv2Res.ok).toBe(true);
    expect(lv2Res.newLevel).toBe(2);
    expect(run.state.rehearsalPoints).toBe(3);
    expect(lv2Res.lv2Choice?.candidateCardIds).toHaveLength(3);

    // 未完成三选一前禁止继续升级
    expect(allocateRehearsalUpgrade(run, 'member_anon', MOCK_LV2_CARDS).ok).toBe(false);

    // 刷新 SL 后待选 LV2 三选一仍保留
    const resumed = RunController.resume(storage)!;
    const pending = getActiveRehearsal(resumed.controller.state)?.pendingLv2Choice;
    expect(pending?.candidateCardIds).toEqual(lv2Res.lv2Choice?.candidateCardIds);

    const chosenId = pending!.candidateCardIds[1]!;
    expect(pickLv2ExclusiveCard(resumed.controller, chosenId, MOCK_LV2_CARDS).ok).toBe(true);
    expect(resumed.controller.state.deckCardIds).toContain(chosenId);
    expect(getActiveRehearsal(resumed.controller.state)?.pendingLv2Choice).toBeNull();

    // LV2 -> LV3 (消耗 3 点，满级后再升失败)
    const lv3Res = allocateRehearsalUpgrade(resumed.controller, 'member_anon', MOCK_LV2_CARDS);
    expect(lv3Res.ok).toBe(true);
    expect(lv3Res.newLevel).toBe(3);
    expect(resumed.controller.state.rehearsalPoints).toBe(0);
    expect(allocateRehearsalUpgrade(resumed.controller, 'member_anon', MOCK_LV2_CARDS).ok).toBe(false);

    // 跳过 LV2 选卡分支验证（现高松灯拥有真实 4 张 LV2 专属卡，升 LV2 触发三选一并支持跳过）
    resumed.controller.state.rehearsalPoints = 3;
    allocateRehearsalUpgrade(resumed.controller, 'member_tomori');
    const tomoriLv2 = allocateRehearsalUpgrade(resumed.controller, 'member_tomori');
    expect(tomoriLv2.lv2Choice?.candidateCardIds).toHaveLength(3);
    expect(skipLv2ExclusiveCard(resumed.controller).ok).toBe(true);
    expect(skipLv2ExclusiveCard(resumed.controller).ok).toBe(false);
  });

  it('locks shop inventory deterministically, buys cards/relics, and enforces escalating removal prices', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'SHOP-1' });
    run.addGold(500);
    run.transitionTo('map');
    run.transitionTo('shop', { floor: 3, room: { nodeKind: 'shop' } });

    const shop = ensureShopRoom(run)!;
    expect(shop.cards).toHaveLength(SHOP_CARD_OFFER_COUNT);
    expect(shop.relics).toHaveLength(SHOP_RELIC_OFFER_COUNT);
    expect(new Set(shop.cards.map((c) => c.cardId)).size).toBe(SHOP_CARD_OFFER_COUNT);
    expect(new Set(shop.relics.map((r) => r.relicId)).size).toBe(SHOP_RELIC_OFFER_COUNT);
    for (const c of shop.cards) {
      const def = CARD_BY_ID.get(c.cardId)!;
      expect(def.ownerMemberId).toBeUndefined();
      expect(['common', 'uncommon', 'rare']).toContain(def.rarity);
    }

    // 刷新 SL 后商品列表锁定一致（防 SL 刷货架）
    const resumed1 = RunController.resume(storage)!;
    expect(getActiveShop(resumed1.controller.state)).toEqual(shop);

    // 买第 1 张卡与第 1 件遗物
    const firstCard = shop.cards[0]!;
    const firstRelic = shop.relics[0]!;
    const goldBefore = resumed1.controller.state.gold;
    const deckBefore = resumed1.controller.state.deckCardIds.length;

    expect(buyShopCard(resumed1.controller, firstCard.offerId)).toEqual({
      ok: true,
      cardId: firstCard.cardId,
      price: firstCard.price,
    });
    expect(buyShopCard(resumed1.controller, firstCard.offerId).ok).toBe(false); // 不可重复买
    expect(resumed1.controller.state.deckCardIds.length).toBe(deckBefore + 1);

    expect(buyShopRelic(resumed1.controller, firstRelic.offerId)).toEqual({
      ok: true,
      relicId: firstRelic.relicId,
      price: firstRelic.price,
    });
    expect(resumed1.controller.state.relicIds).toContain(firstRelic.relicId);
    expect(resumed1.controller.state.gold).toBe(goldBefore - firstCard.price - firstRelic.price);

    // 第 1 次商店删牌：50 金币，同店不可删第 2 次
    const removePrice1 = getShopRemovePrice(resumed1.controller.state.shopRemoveCount);
    expect(removePrice1).toBe(SHOP_REMOVE_BASE_PRICE);
    expect(removeCardAtShop(resumed1.controller, 0).price).toBe(SHOP_REMOVE_BASE_PRICE);
    expect(resumed1.controller.state.shopRemoveCount).toBe(1);
    expect(removeCardAtShop(resumed1.controller, 0).ok).toBe(false);

    leaveShopRoom(resumed1.controller);
    expect(resumed1.controller.state.phase).toBe('map');

    // 第 2 次进商店：删牌涨价至 75 金币，且不会刷出已持有的遗物
    resumed1.controller.transitionTo('shop', { floor: 7, room: { nodeKind: 'shop' } });
    const shop2 = ensureShopRoom(resumed1.controller)!;
    expect(shop2.relics.map((r) => r.relicId)).not.toContain(firstRelic.relicId);
    expect(getShopRemovePrice(resumed1.controller.state.shopRemoveCount)).toBe(
      SHOP_REMOVE_BASE_PRICE + SHOP_REMOVE_STEP_PRICE,
    );

    // 校验金币不足拦截
    resumed1.controller.state.gold = 10;
    expect(removeCardAtShop(resumed1.controller, 0).ok).toBe(false);
    expect(buyShopCard(resumed1.controller, shop2.cards[0]!.offerId).ok).toBe(false);

    // 当所有非 Boss 遗物已持有时，商店遗物栏优雅为空数组
    for (const r of ACT1_RELICS) {
      if (r.rarity !== 'boss') resumed1.controller.addRelic(r.id);
    }
    leaveShopRoom(resumed1.controller);
    resumed1.controller.transitionTo('shop', { floor: 8, room: { nodeKind: 'shop' } });
    const shop3 = ensureShopRoom(resumed1.controller)!;
    expect(shop3.relics).toEqual([]);
  });
});
