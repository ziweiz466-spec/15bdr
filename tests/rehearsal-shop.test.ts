import { describe, expect, it } from 'vitest';
import { ACT1_RELICS, CARD_BY_ID, MEMBER_BY_ID, PHASE1_CARDS, PHASE1_MEMBERS } from '../src/content/catalog';
import type { StorageAdapter } from '../src/core/save';
import {
  allocateRehearsalUpgrade,
  buffMemberBaseScoreAtRehearsal,
  claimRehearsalPoints,
  ensureRehearsalRoom,
  getActiveRehearsal,
  leaveRehearsalRoom,
  pickLv2ExclusiveCard,
  pickRehearsalExclusiveCard,
  REHEARSAL_GAIN_POINTS,
  REHEARSAL_MEMBER_BASE_BUFF,
  skipLv2ExclusiveCard,
  startRehearsalExclusiveChoice,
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

describe('P2-1f / V4.5 排练室与乐器行商店', () => {
  it('supports D-026 pure-member rehearsal 3-choose-1 (+2 points / member +4 perm base / 3-pick-1 exclusive)', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'REHEARSAL-1' });
    run.transitionTo('map');
    run.transitionTo('rehearsal', { floor: 5, room: { nodeKind: 'rehearsal' } });

    const room = ensureRehearsalRoom(run)!;
    expect(room.primaryAction).toBeNull();
    expect(run.state.rehearsalPoints).toBe(1);

    // 选项 A：+2 排练点（幂等，不可再选其他主行动）
    const gainRes = claimRehearsalPoints(run);
    expect(gainRes).toEqual({ ok: true, points: REHEARSAL_GAIN_POINTS });
    expect(run.state.rehearsalPoints).toBe(3);
    expect(claimRehearsalPoints(run).ok).toBe(false);
    expect(buffMemberBaseScoreAtRehearsal(run, 'member_anon').ok).toBe(false);

    // 刷新 SL 恢复：排练点与已完成标记严格保留
    const resumed = RunController.resume(storage)!;
    expect(resumed.controller.state.rehearsalPoints).toBe(3);
    expect(getActiveRehearsal(resumed.controller.state)?.primaryAction).toBe('gain_points');

    leaveRehearsalRoom(resumed.controller);
    expect(resumed.controller.state.phase).toBe('map');

    // 第二个排练室选择选项 B：基本功打磨（成员永久基础分 +4）
    resumed.controller.transitionTo('rehearsal', { floor: 9, room: { nodeKind: 'rehearsal' } });
    const buffRes = buffMemberBaseScoreAtRehearsal(resumed.controller, 'member_rana');
    expect(buffRes.ok).toBe(true);
    expect(resumed.controller.state.members.find((m) => m.defId === 'member_rana')?.permBaseScoreBonus).toBe(
      REHEARSAL_MEMBER_BASE_BUFF,
    );
    expect(resumed.controller.state.shopRemoveCount).toBe(0);

    // 第三个排练室选择选项 C：专属曲目排练（先升爱音到 LV1，获得 3 选 1 专属卡）
    leaveRehearsalRoom(resumed.controller);
    resumed.controller.upgradeMember('member_anon');
    resumed.controller.transitionTo('rehearsal', { floor: 9, room: { nodeKind: 'rehearsal' } });
    const excStart = startRehearsalExclusiveChoice(resumed.controller);
    expect(excStart.ok).toBe(true);
    expect(excStart.candidateCardIds?.length).toBe(3);
    expect(pickRehearsalExclusiveCard(resumed.controller, excStart.candidateCardIds![0]!).ok).toBe(true);
  });

  it('allocates rehearsal points across LV1/LV2/LV3 with V5.0 bound starter cards and fixture exclusive pool', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'REHEARSAL-LV-V45' });
    run.state.rehearsalPoints = 6; // 刚好足够将 1 人升到 LV3 (1+2+3=6)
    run.transitionTo('map');
    run.transitionTo('rehearsal', { floor: 9, room: { nodeKind: 'rehearsal' } });
    ensureRehearsalRoom(run);

    // 使用局部测试夹具验证旧版 LV2 4 抽 3 专属三选一状态机（P3-3 将切换为 V5.0 角色卡包 + 定向升星）
    const fixtureCards = [
      ...PHASE1_CARDS,
      { ...CARD_BY_ID.get('red_duo_spotlight')!, ownerMemberId: 'member_anon', unlockLevel: 2 as const },
      { ...CARD_BY_ID.get('prism_chorus_cue')!, ownerMemberId: 'member_anon', unlockLevel: 2 as const },
      { ...CARD_BY_ID.get('blue_lyrics_sticky')!, ownerMemberId: 'member_anon', unlockLevel: 2 as const },
      { ...CARD_BY_ID.get('blue_tape_swap')!, ownerMemberId: 'member_anon', unlockLevel: 2 as const },
      { ...CARD_BY_ID.get('red_twin_wings_light')!, ownerMemberId: 'member_anon', unlockLevel: 3 as const },
    ];
    const anonDef = MEMBER_BY_ID.get('member_anon')!;
    const anonLv2Ids = fixtureCards.filter((c) => c.ownerMemberId === 'member_anon' && c.unlockLevel === 2).map((c) => c.id);
    const anonLv3Ids = fixtureCards.filter((c) => c.ownerMemberId === 'member_anon' && c.unlockLevel === 3).map((c) => c.id);
    const deckCount0 = run.state.deck.length;

    // LV0 -> LV1 (消耗 1 点，自动加入爱音 1★ 绑定初始招牌卡 ×2)
    const lv1Res = allocateRehearsalUpgrade(run, 'member_anon', fixtureCards);
    expect(lv1Res.ok).toBe(true);
    expect(lv1Res.newLevel).toBe(1);
    expect(lv1Res.addedStarterCardId).toBe(anonDef.starterCardId);
    expect(lv1Res.addedStarterCardCount).toBe(2);
    expect(run.state.rehearsalPoints).toBe(5);
    expect(run.state.deck.length).toBe(deckCount0 + 2);
    expect(run.state.deck.filter((c) => c.defId === anonDef.starterCardId)).toHaveLength(2);

    // LV1 -> LV2 (消耗 2 点，从 4 张 LV2 专属卡夹具中抽 3 张三选一，绝不混入 LV3 稀有)
    const lv2Res = allocateRehearsalUpgrade(run, 'member_anon', fixtureCards);
    expect(lv2Res.ok).toBe(true);
    expect(lv2Res.newLevel).toBe(2);
    expect(run.state.rehearsalPoints).toBe(3);
    expect(lv2Res.lv2Choice?.candidateCardIds).toHaveLength(3);
    expect(new Set(lv2Res.lv2Choice?.candidateCardIds).size).toBe(3);
    for (const cid of lv2Res.lv2Choice!.candidateCardIds) {
      expect(anonLv2Ids).toContain(cid);
      expect(anonLv3Ids).not.toContain(cid);
    }

    // 未完成三选一前禁止继续升级
    expect(allocateRehearsalUpgrade(run, 'member_anon', fixtureCards).ok).toBe(false);

    // 刷新 SL 后待选 LV2 三选一仍保留
    const resumed = RunController.resume(storage)!;
    const pending = getActiveRehearsal(resumed.controller.state)?.pendingLv2Choice;
    expect(pending?.candidateCardIds).toEqual(lv2Res.lv2Choice?.candidateCardIds);

    const chosenId = pending!.candidateCardIds[1]!;
    expect(pickLv2ExclusiveCard(resumed.controller, chosenId).ok).toBe(true);
    expect(resumed.controller.state.deck.some((c) => c.defId === chosenId)).toBe(true);
    expect(getActiveRehearsal(resumed.controller.state)?.pendingLv2Choice).toBeNull();

    // LV2 -> LV3 (消耗 3 点，满级后再升失败)
    const lv3Res = allocateRehearsalUpgrade(resumed.controller, 'member_anon', fixtureCards);
    expect(lv3Res.ok).toBe(true);
    expect(lv3Res.newLevel).toBe(3);
    expect(resumed.controller.state.rehearsalPoints).toBe(0);
    expect(allocateRehearsalUpgrade(resumed.controller, 'member_anon', fixtureCards).ok).toBe(false);

    // 其余 4 名 MyGO 成员逐一验证：LV1 加 ×2 绑定 1★ 招牌卡（真实 PHASE1_CARDS 无旧 LV2 随机专属池）
    for (const member of PHASE1_MEMBERS.filter((m) => m.id !== 'member_anon')) {
      resumed.controller.state.rehearsalPoints = 3;
      const before = resumed.controller.state.deck.length;
      const mLv1 = allocateRehearsalUpgrade(resumed.controller, member.id);
      expect(mLv1.ok).toBe(true);
      expect(mLv1.addedStarterCardId).toBe(member.starterCardId);
      expect(mLv1.addedStarterCardCount).toBe(2);
      expect(resumed.controller.state.deck.length).toBe(before + 2);

      const mLv2 = allocateRehearsalUpgrade(resumed.controller, member.id);
      expect(mLv2.ok).toBe(true);
      expect(mLv2.lv2Choice).toBeNull();
      expect(skipLv2ExclusiveCard(resumed.controller).ok).toBe(false);
    }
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
