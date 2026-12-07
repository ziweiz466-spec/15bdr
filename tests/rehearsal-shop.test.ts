import { describe, expect, it } from 'vitest';
import { ACT1_RELICS, MYGO_MEMBERS } from '../src/content/catalog';
import type { StorageAdapter } from '../src/core/save';
import {
  chooseRehearsalFreeCraftCard,
  chooseRehearsalFreeRemoveCard,
  chooseRehearsalFreeStarPoint,
  ensureRehearsalRoom,
  getActiveRehearsal,
  leaveRehearsalRoom,
} from '../src/game/rehearsal';
import { RunController } from '../src/game/run-state';
import {
  abandonShopMixedPack,
  buyShopPack,
  buyShopRelic,
  buyShopStarPoint,
  ensureShopRoom,
  getActiveShop,
  getShopRemovePrice,
  leaveShopRoom,
  pickShopMixedPackSlot,
  removeCardAtShop,
  SHOP_CARD_OFFER_COUNT,
  SHOP_RELIC_OFFER_COUNT,
  SHOP_REMOVE_BASE_PRICE,
  SHOP_REMOVE_MAX_PRICE,
  SHOP_REMOVE_STEP_PRICE,
} from '../src/game/shop';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
  };
}

describe('P3-9c V5.1 免费 3 选 1 排练室与 2×2 四区块乐器行商店', () => {
  it('排练室 0 金币纯免费互斥 3 选 1（特训+1点 / 删1牌 / 随机3选1工艺精雕）且 SL 锁定工艺池', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'REHEARSAL-V51',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.transitionTo('map');
    run.transitionTo('rehearsal', { floor: 5, room: { nodeKind: 'rehearsal' } });

    const room = ensureRehearsalRoom(run)!;
    expect(room.primaryAction).toBeNull();
    expect(room.craftOptions).toHaveLength(3);

    // 刷新 SL 后工艺 3 选 1 池严格锁定
    const resumed0 = RunController.resume(storage)!;
    expect(getActiveRehearsal(resumed0.controller.state)?.craftOptions).toEqual(room.craftOptions);

    // 选项 A：免费 +1 排练点，互斥锁死 B/C
    const up1 = chooseRehearsalFreeStarPoint(resumed0.controller, 'member_anon');
    expect(up1.ok).toBe(true);
    expect(up1.costSpent).toBe(0);
    expect(up1.starPoints).toBe(1);
    expect(chooseRehearsalFreeRemoveCard(resumed0.controller, 0).ok).toBe(false);
    expect(chooseRehearsalFreeCraftCard(resumed0.controller, 0, room.craftOptions![0]!).ok).toBe(false);
    leaveRehearsalRoom(resumed0.controller);

    // 第二个排练室选 B：免费删 1 牌
    resumed0.controller.transitionTo('rehearsal', { floor: 7, room: { nodeKind: 'rehearsal' } });
    const deckBefore = resumed0.controller.state.deck.length;
    expect(chooseRehearsalFreeRemoveCard(resumed0.controller, 0).ok).toBe(true);
    expect(resumed0.controller.state.deck.length).toBe(deckBefore - 1);
    leaveRehearsalRoom(resumed0.controller);

    // 第三个排练室选 C：免费工艺精雕
    resumed0.controller.transitionTo('rehearsal', { floor: 9, room: { nodeKind: 'rehearsal' } });
    const r9 = ensureRehearsalRoom(resumed0.controller)!;
    const craft = r9.craftOptions![0]!;
    expect(chooseRehearsalFreeCraftCard(resumed0.controller, 0, craft).ok).toBe(true);
    expect(resumed0.controller.state.deck[0]!.craft).toBe(craft);
  });

  it('商店严格 2×2 四区块（0明牌单卡 / 2混搭包45·80 / 2遗物125·155 / 排练台限1 / 删牌40·65·90封顶）', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'SHOP-V51',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.addGold(600);
    run.transitionTo('map');
    run.transitionTo('shop', { floor: 3, room: { nodeKind: 'shop' } });

    const shop = ensureShopRoom(run)!;
    expect(SHOP_CARD_OFFER_COUNT).toBe(0);
    expect(shop.cards).toEqual([]);
    expect(shop.packs?.map((p) => p.price)).toEqual([45, 80]);
    expect(shop.relics).toHaveLength(SHOP_RELIC_OFFER_COUNT);

    // SL 货架锁定一致
    const resumed = RunController.resume(storage)!;
    expect(getActiveShop(resumed.controller.state)).toEqual(shop);

    // ① 买混搭包并 5 选 1（或全弃 0 金）
    expect(buyShopPack(resumed.controller, 'shop_pack_common').ok).toBe(true);
    const cardSlot = getActiveShop(resumed.controller.state)!.activeMixedPack!.slots.find((s) => s.kind === 'card')!;
    expect(pickShopMixedPackSlot(resumed.controller, cardSlot.slotIndex).ok).toBe(true);
    expect(buyShopPack(resumed.controller, 'shop_pack_select').ok).toBe(true);
    expect(abandonShopMixedPack(resumed.controller)).toEqual({ ok: true, goldGained: 0 });

    // ② 买遗物
    const firstRelic = shop.relics[0]!;
    expect(buyShopRelic(resumed.controller, firstRelic.offerId).ok).toBe(true);
    expect(resumed.controller.state.relicIds).toContain(firstRelic.relicId);

    // ③ 声乐排练台限购 1 次（R=45）
    const starRes = buyShopStarPoint(resumed.controller, 'member_anon');
    expect(starRes.ok).toBe(true);
    expect(starRes.price).toBe(45);
    expect(buyShopStarPoint(resumed.controller, 'member_taki').ok).toBe(false);

    // ④ 歌单精简台递增 40 / 65 / 90 封顶
    expect(getShopRemovePrice(0)).toBe(SHOP_REMOVE_BASE_PRICE);
    expect(getShopRemovePrice(1)).toBe(SHOP_REMOVE_BASE_PRICE + SHOP_REMOVE_STEP_PRICE);
    expect(getShopRemovePrice(2)).toBe(SHOP_REMOVE_MAX_PRICE);
    expect(getShopRemovePrice(5)).toBe(SHOP_REMOVE_MAX_PRICE);
    expect(removeCardAtShop(resumed.controller, 0).price).toBe(40);
    expect(removeCardAtShop(resumed.controller, 0).ok).toBe(false);

    // 遗物池空时优雅为空数组
    for (const r of ACT1_RELICS) {
      if (r.rarity !== 'boss') resumed.controller.addRelic(r.id);
    }
    leaveShopRoom(resumed.controller);
    resumed.controller.transitionTo('shop', { floor: 8, room: { nodeKind: 'shop' } });
    expect(ensureShopRoom(resumed.controller)!.relics).toEqual([]);
  });
});
