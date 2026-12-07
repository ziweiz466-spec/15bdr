import { describe, expect, it } from 'vitest';
import { ACT1_RELICS, CARD_BY_ID, MYGO_MEMBERS } from '../src/content/catalog';
import type { StorageAdapter } from '../src/core/save';
import {
  buyRehearsalStarPoint,
  chooseRehearsalFreeCharPack,
  ensureRehearsalRoom,
  getActiveRehearsal,
  leaveRehearsalRoom,
  pickRehearsalCharPackMember,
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

describe('P2-1f / V5.0 排练室与乐器行商店', () => {
  it('supports V5.0 rehearsal 2-choose-1 (free normal char pack vs paid star-up) with SL persistence', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'REHEARSAL-1',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.addGold(200);
    run.transitionTo('map');
    run.transitionTo('rehearsal', { floor: 5, room: { nodeKind: 'rehearsal' } });

    const room = ensureRehearsalRoom(run)!;
    expect(room.primaryAction).toBeNull();

    // 选项 ①：免费普通角色包（选择后锁定付费升星）
    expect(chooseRehearsalFreeCharPack(run).ok).toBe(true);
    expect(buyRehearsalStarPoint(run, 'member_anon').ok).toBe(false);
    const pack = room.activeCharPack!;
    expect(pack.opened).toBe(true);
    expect(pickRehearsalCharPackMember(run, pack.options[0]!.memberDefId, 4).ok).toBe(true);

    const resumed = RunController.resume(storage)!;
    expect(getActiveRehearsal(resumed.controller.state)?.primaryAction).toBe('free_char_pack');
    leaveRehearsalRoom(resumed.controller);
    expect(resumed.controller.state.phase).toBe('map');

    // 第二个排练室选择选项 ②：付费定向升星（V5.1 2+3 曲线：爱音 R 2 点升 2★，再 3 点升 3★）
    resumed.controller.addGold(250);
    resumed.controller.transitionTo('rehearsal', { floor: 9, room: { nodeKind: 'rehearsal' } });
    const up1 = buyRehearsalStarPoint(resumed.controller, 'member_anon');
    expect(up1.ok).toBe(true);
    expect(up1.newStar).toBe(1);
    expect(up1.starPoints).toBe(1);
    expect(up1.costSpent).toBe(45);
    expect(chooseRehearsalFreeCharPack(resumed.controller).ok).toBe(false);

    const up1b = buyRehearsalStarPoint(resumed.controller, 'member_anon');
    expect(up1b.ok).toBe(true);
    expect(up1b.newStar).toBe(2);

    const up2 = buyRehearsalStarPoint(resumed.controller, 'member_anon');
    expect(up2.ok).toBe(true);
    expect(up2.newStar).toBe(2);
    expect(up2.starPoints).toBe(1);
    expect(buyRehearsalStarPoint(resumed.controller, 'member_anon').starPoints).toBe(2);
    const up3 = buyRehearsalStarPoint(resumed.controller, 'member_anon');
    expect(up3.ok).toBe(true);
    expect(up3.newStar).toBe(3);
    expect(resumed.controller.state.deck.some((c) => c.defId === 'sig_anon_3' && c.craft === 'holo')).toBe(true);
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
    const deckBefore = resumed1.controller.state.deck.length;

    expect(buyShopCard(resumed1.controller, firstCard.offerId)).toEqual({
      ok: true,
      cardId: firstCard.cardId,
      price: firstCard.price,
    });
    expect(buyShopCard(resumed1.controller, firstCard.offerId).ok).toBe(false); // 不可重复买
    expect(resumed1.controller.state.deck.length).toBe(deckBefore + 1);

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
