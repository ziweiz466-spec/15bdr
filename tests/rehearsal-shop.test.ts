import { describe, expect, it } from 'vitest';
import { ACT1_RELICS, MYGO_MEMBERS } from '../src/content/catalog';
import type { StorageAdapter } from '../src/core/save';
import {
  chooseRehearsalGainPoint,
  chooseRehearsalRestStamina,
  ensureRehearsalRoom,
  getActiveRehearsal,
  leaveRehearsalRoom,
} from '../src/game/rehearsal';
import { RunController } from '../src/game/run-state';
import {
  abandonShopMixedPack,
  buyShopPack,
  buyShopRelic,
  confirmShopMixedPack,
  ensureShopRoom,
  getActiveShop,
  getShopPackPrice,
  getShopRemovePrice,
  leaveShopRoom,
  recycleShopMixedPackSlot,
  removeCardAtShop,
  SHOP_CARD_OFFER_COUNT,
  SHOP_PACK_OFFER_COUNT,
  SHOP_RELIC_OFFER_COUNT,
  SHOP_REMOVE_ACT_SURCHARGE,
  SHOP_REMOVE_BASE_PRICE,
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

describe('P3-9c / V5.2 免费二选一排练室与 3 栏货架乐器行商店', () => {
  it('排练室 V5.2 免费互斥二选一（休息回体 +1 vs 专项排练 +1 排练点）与 SL 锁定', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'REHEARSAL-V52',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.consumeStamina(2); // 体力 3 -> 1
    run.transitionTo('map');
    run.transitionTo('rehearsal', { floor: 5, room: { nodeKind: 'rehearsal' } });

    const room = ensureRehearsalRoom(run)!;
    expect(room.primaryAction).toBeNull();

    const resumed0 = RunController.resume(storage)!;
    expect(getActiveRehearsal(resumed0.controller.state)?.primaryAction).toBeNull();

    const rest1 = chooseRehearsalRestStamina(resumed0.controller);
    expect(rest1.ok).toBe(true);
    expect(rest1.restored).toBe(1);
    expect(resumed0.controller.state.stamina).toBe(2);
    expect(chooseRehearsalGainPoint(resumed0.controller).ok).toBe(false);
    leaveRehearsalRoom(resumed0.controller);

    resumed0.controller.transitionTo('rehearsal', { floor: 9, room: { nodeKind: 'rehearsal' } });
    const pt = chooseRehearsalGainPoint(resumed0.controller);
    expect(pt.ok).toBe(true);
    expect(pt.pointsGained).toBe(1);
    expect(resumed0.controller.state.rehearsalPoints).toBe(1);
    expect(chooseRehearsalRestStamina(resumed0.controller).ok).toBe(false);
    leaveRehearsalRoom(resumed0.controller);
  });

  it('商店严格 3 栏货架（3 卡包补货涨价 / 3 遗物不补货 / 删牌跨幕递增不补货）', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'SHOP-V52',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.addGold(800);
    run.transitionTo('map');
    run.transitionTo('shop', { floor: 3, room: { nodeKind: 'shop' } });

    const shop = ensureShopRoom(run)!;
    expect(SHOP_CARD_OFFER_COUNT).toBe(0);
    expect(SHOP_PACK_OFFER_COUNT).toBe(3);
    expect(SHOP_RELIC_OFFER_COUNT).toBe(3);
    expect(shop.cards).toEqual([]);
    expect(shop.packs?.map((p) => p.tier)).toEqual(['common', 'select', 'character']);
    expect(shop.packs?.map((p) => p.price)).toEqual([55, 85, 50]);
    expect(shop.relics).toHaveLength(3);

    // SL 货架锁定一致
    const resumed = RunController.resume(storage)!;
    expect(getActiveShop(resumed.controller.state)).toEqual(shop);

    // ① 第 1 栏买白银卡包：立即补货（sold=false）且 3 档同步涨价
    expect(buyShopPack(resumed.controller, 'shop_pack_common').ok).toBe(true);
    const activeShop = getActiveShop(resumed.controller.state)!;
    expect(activeShop.packs![0]!.sold).toBe(false);
    expect(activeShop.packs![0]!.price).toBe(getShopPackPrice('common', 1));
    expect(activeShop.packs![1]!.price).toBe(getShopPackPrice('select', 1));
    expect(activeShop.packs![2]!.price).toBe(getShopPackPrice('character', 1));
    const memberSlot = activeShop.activeMixedPack!.slots.find((s) => s.kind === 'member')!;
    recycleShopMixedPackSlot(resumed.controller, memberSlot.slotIndex);
    expect(confirmShopMixedPack(resumed.controller).ok).toBe(true);

    // 买角色卡包并全回收
    expect(buyShopPack(resumed.controller, 'shop_pack_character').ok).toBe(true);
    expect(activeShop.activeMixedPack!.slots).toHaveLength(1);
    const abChar = abandonShopMixedPack(resumed.controller);
    expect(abChar.ok).toBe(true);
    expect(abChar.goldGained).toBeGreaterThanOrEqual(15);

    // ② 第 2 栏买遗物：售出不补货
    const firstRelic = activeShop.relics[0]!;
    expect(buyShopRelic(resumed.controller, firstRelic.offerId).ok).toBe(true);
    expect(firstRelic.sold).toBe(true);
    expect(buyShopRelic(resumed.controller, firstRelic.offerId).ok).toBe(false);
    expect(resumed.controller.state.relicIds).toContain(firstRelic.relicId);

    // ③ 第 3 栏删牌：按累计次数 + 所在幕数跨幕递增，不补货
    expect(getShopRemovePrice(0, 1, 1)).toBe(SHOP_REMOVE_BASE_PRICE);
    expect(getShopRemovePrice(1, 1, 1)).toBe(SHOP_REMOVE_BASE_PRICE + SHOP_REMOVE_STEP_PRICE);
    expect(getShopRemovePrice(1, 1, 2)).toBe(SHOP_REMOVE_BASE_PRICE + SHOP_REMOVE_STEP_PRICE + SHOP_REMOVE_ACT_SURCHARGE);
    expect(getShopRemovePrice(2, 1, 3)).toBe(SHOP_REMOVE_BASE_PRICE + 2 * SHOP_REMOVE_STEP_PRICE + 2 * SHOP_REMOVE_ACT_SURCHARGE);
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
