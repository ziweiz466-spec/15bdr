import { describe, expect, it } from 'vitest';
import {
  getMemberAllBoundCardIds,
  getMemberBoundCardId,
  MEMBER_BY_ID,
  MYGO_MEMBERS,
  NPC_MEMBERS,
} from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { calcCardRecycleGold, RECYCLE_BASE_GOLD } from '../src/game/card-pack';
import { CARD_CRAFT_META } from '../src/game/crafts';
import {
  chooseEventOption,
  confirmEventMixedPack,
  ensureEventRoom,
  recycleEventMixedPackSlot,
} from '../src/game/event';
import {
  addMemberStarPoints,
  getMemberRecycleGold,
  MEMBER_RECYCLE_GOLD,
  RARITY_RANK,
} from '../src/game/member-roster';
import {
  confirmMixedPack,
  generateMixedPack,
  getSlotRecycleGold,
  MIXED_PACK_SHOP_PRICES,
  openMixedPack,
  previewMixedPack,
  recycleMixedPackSlot,
} from '../src/game/mixed-pack';
import {
  confirmRewardMixedPack,
  enterBattleReward,
  getActiveReward,
  openRewardMixedPack,
  recycleRewardMixedPackSlot,
} from '../src/game/reward';
import { migrateAndValidateRunState } from '../src/game/run-migration';
import { RunController } from '../src/game/run-state';
import {
  buyShopPack,
  buyShopRelic,
  confirmShopMixedPack,
  ensureShopRoom,
  getActiveShop,
  getShopPackPrice,
  getShopRemovePrice,
  isCardLockedForShopRemove,
  leaveShopRoom,
  recycleShopMixedPackSlot,
  removeCardAtShop,
  SHOP_PACK_PRICE_STEP,
  SHOP_RELIC_OFFER_COUNT,
  SHOP_REMOVE_ACT_SURCHARGE,
  SHOP_REMOVE_BASE_PRICE,
  SHOP_REMOVE_STEP_PRICE,
} from '../src/game/shop';

function createTrackedStorage() {
  const map = new Map<string, string>();
  let writeCount = 0;
  const storage: StorageAdapter = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      writeCount += 1;
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
  return {
    storage,
    getWrites: () => writeCount,
    resetWrites: () => { writeCount = 0; },
  };
}

describe('P3-9h V5.2 1+3 回收包、3 栏商店、冷落潜规则与 SL 保护', () => {
  it('1. 1+3 混搭包（盲盒指南 1+4）与商店专属角色卡包构成、双保底与 3 乐队入池过滤', () => {
    const rng = new MultiStreamRng('P39H-STRUCT').stream('reward');
    const st = { relicIds: [] as string[], charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 0 }, shunnedMemberIds: [] };

    for (const tier of ['common', 'select', 'master'] as const) {
      const pack = generateMixedPack(st, tier, rng);
      expect(pack.slots).toHaveLength(4);
      expect(pack.slots.filter((s) => s.kind === 'member')).toHaveLength(1);
      expect(pack.slots.filter((s) => s.kind === 'card')).toHaveLength(3);
      expect(pack.slots.every((s) => s.state === 'kept')).toBe(true);
    }

    // 商店专属角色卡包固定 1 名 R+ 候选角色，即使持有盲盒指南也保持 1 槽
    st.relicIds = ['relic_pack_radar'];
    const radarMixed = generateMixedPack(st, 'common', rng);
    expect(radarMixed.slots).toHaveLength(5);
    expect(radarMixed.slots.filter((s) => s.kind === 'member')).toHaveLength(1);
    expect(radarMixed.slots.filter((s) => s.kind === 'card')).toHaveLength(4);

    for (let i = 0; i < 15; i += 1) {
      const charPack = generateMixedPack(st, 'character', rng, { allowedBandIds: ['mygo'] });
      expect(charPack.slots).toHaveLength(1);
      expect(charPack.slots[0]!.kind).toBe('member');
      if (charPack.slots[0]!.kind === 'member') {
        expect(RARITY_RANK[charPack.slots[0]!.rarity]).toBeGreaterThanOrEqual(RARITY_RANK.R);
        expect(MEMBER_BY_ID.get(charPack.slots[0]!.memberDefId)?.bandId).toBe('mygo');
      }
    }
  });

  it('2. 回收定价、默认全收、单向不可逆回收、满 5 人原子替换与 3★ 重复 +4', () => {
    // 校验定价（V5.2 千局防套利校准 D-039）
    expect(RECYCLE_BASE_GOLD).toEqual({ common: 5, uncommon: 10, rare: 18 });
    expect(MEMBER_RECYCLE_GOLD).toEqual({ N: 0, R: 15, SR: 25, SSR: 40, UR: 60 });
    expect(calcCardRecycleGold('common', undefined, [])).toBe(5);
    expect(calcCardRecycleGold('uncommon', 'foil', [])).toBe(10 + CARD_CRAFT_META.foil.recycleBonusGold);
    expect(calcCardRecycleGold('rare', 'full_art', [])).toBe(18 + CARD_CRAFT_META.full_art.recycleBonusGold);

    const { storage } = createTrackedStorage();
    const run = RunController.startNew(storage, {
      seed: 'P39H-CONFIRM',
      memberIds: ['member_anon', 'member_taki', 'member_soyo', 'member_tomori', NPC_MEMBERS[0]!.id],
    });
    addMemberStarPoints(run, 'member_anon', 5); // 升至满星 3★

    // 2A：1+3 混搭包：1 名新 SSR(乐奈) + 3 张卡，回收 1 张卡后尝试不传 replaceMemberId 确认 → 原子返回 needsReplacement=true 且零改动
    const pack1 = {
      tier: 'select' as const,
      opened: false,
      resolved: false,
      slots: [
        { slotIndex: 0, kind: 'member' as const, memberDefId: 'member_rana', rarity: 'SSR' as const, state: 'kept' as const, recycleGold: 40 },
        { slotIndex: 1, kind: 'card' as const, cardId: 'red_brute_force', state: 'kept' as const, recycleGold: 5 },
        { slotIndex: 2, kind: 'card' as const, cardId: 'blue_unplug', state: 'kept' as const, recycleGold: 5 },
        { slotIndex: 3, kind: 'card' as const, cardId: 'yellow_max_lights', state: 'kept' as const, recycleGold: 10 },
      ],
    };
    expect(openMixedPack(pack1)).toBe(true);
    // 单向回收 slot 1：第二次回收失败（不可逆、无反悔函数）
    expect(recycleMixedPackSlot(pack1, 1)).toEqual({ ok: true, slotIndex: 1, recycleGold: 5 });
    expect(recycleMixedPackSlot(pack1, 1).ok).toBe(false);
    expect(pack1.slots[1]!.state).toBe('recycled');

    const prev = previewMixedPack(run.state, pack1);
    expect(prev.needsReplacement).toBe(true);
    expect(prev.pendingMemberDefId).toBe('member_rana');
    expect(prev.keptCardCount).toBe(2);
    expect(prev.slotRecycleGold).toBe(5);

    const deckBefore = run.state.deck.length;
    const goldBefore = run.state.gold;
    const blocked = confirmMixedPack(run, pack1);
    expect(blocked.ok).toBe(false);
    expect(blocked.needsReplacement).toBe(true);
    expect(blocked.pendingMemberDefId).toBe('member_rana');
    // 确认未提前修改任何存档状态
    expect(run.state.deck.length).toBe(deckBefore);
    expect(run.state.gold).toBe(goldBefore);
    expect(pack1.resolved).toBe(false);

    // 提供非 N 替换目标（立希 SR，回收价 25）：立希离队（旧绑定牌移出、入冷落池、+25 金）+ 乐奈入队 + 2 张卡入库 + slot 1 回收 +6 金
    const takiDef = MEMBER_BY_ID.get('member_taki')!;
    const ranaDef = MEMBER_BY_ID.get('member_rana')!;
    const settled = confirmMixedPack(run, pack1, 'member_taki');
    expect(settled.ok).toBe(true);
    expect(settled.memberMode).toBe('replaced');
    expect(settled.replacedMemberDefId).toBe('member_taki');
    expect(settled.keptCardIds).toEqual(['blue_unplug', 'yellow_max_lights']);
    expect(settled.recycledGold).toBe(5);
    expect(settled.replaceRecycleGold).toBe(getMemberRecycleGold('SR'));
    expect(settled.totalGoldGained).toBe(5 + 25);
    expect(run.state.gold).toBe(goldBefore + 30);
    expect(run.state.shunnedMemberIds).toContain('member_taki');
    expect(run.state.deck.some((c) => getMemberAllBoundCardIds(takiDef).includes(c.defId))).toBe(false);
    expect(run.state.deck.some((c) => c.defId === getMemberBoundCardId(ranaDef, 1))).toBe(true);
    expect(run.state.deck.length).toBe(deckBefore + 2); // -1 旧绑定牌 +1 新绑定牌 +2 保留卡

    // 2B：3★ 同名爱音在卡包中默认保留领取 → +4 永久能力值（无需替换弹窗）
    const pack3Star = {
      tier: 'character' as const,
      opened: true,
      resolved: false,
      slots: [
        { slotIndex: 0, kind: 'member' as const, memberDefId: 'member_anon', rarity: 'R' as const, state: 'kept' as const, recycleGold: 15 },
      ],
    };
    const res3Star = confirmMixedPack(run, pack3Star);
    expect(res3Star.ok).toBe(true);
    expect(res3Star.memberMode).toBe('max_star_bonus');
    expect(run.state.members.find((m) => m.defId === 'member_anon')?.permBaseScoreBonus).toBe(4);
  });

  it('3. 冷落潜规则：旧存档迁移补空数组、回收非 N 记入冷落、抽卡大幅降权（0.2 权重）且全冷落兜底不报错', () => {
    const { storage } = createTrackedStorage();
    const run = RunController.startNew(storage, {
      seed: 'P39H-SHUN',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });

    // 旧存档迁移：缺失 shunnedMemberIds 自动补 []
    const legacyRaw = JSON.parse(JSON.stringify(run.state)) as Record<string, unknown>;
    delete legacyRaw.shunnedMemberIds;
    const migrated = migrateAndValidateRunState(legacyRaw);
    expect(migrated).not.toBeNull();
    expect(migrated!.shunnedMemberIds).toEqual([]);

    // 卡包内主动回收非 N 角色（素世）→ 记入 shunnedMemberIds；回收 N 角色 → 不记入
    const recPack = {
      tier: 'common' as const,
      opened: true,
      resolved: false,
      slots: [
        { slotIndex: 0, kind: 'member' as const, memberDefId: 'member_soyo', rarity: 'SR' as const, state: 'kept' as const, recycleGold: 25 },
      ],
    };
    recycleMixedPackSlot(recPack, 0);
    expect(confirmMixedPack(run, recPack).ok).toBe(true);
    expect(run.state.shunnedMemberIds).toContain('member_soyo');

    const npcPack = {
      tier: 'common' as const,
      opened: true,
      resolved: false,
      slots: [
        { slotIndex: 0, kind: 'member' as const, memberDefId: NPC_MEMBERS[0]!.id, rarity: 'N' as const, state: 'kept' as const, recycleGold: 0 },
      ],
    };
    recycleMixedPackSlot(npcPack, 0);
    expect(confirmMixedPack(run, npcPack).ok).toBe(true);
    expect(run.state.shunnedMemberIds).not.toContain(NPC_MEMBERS[0]!.id);

    // 统计降权验证：仅保留 2 名 SR（taki 未冷落权重 1.0 vs soyo 冷落权重 0.2），400 次抽取 soyo 占比应远低于 taki
    const srPool = MYGO_MEMBERS.filter((m) => m.rarity === 'SR');
    expect(srPool).toHaveLength(2);
    const statRng = new MultiStreamRng('P39H-SHUN-STAT').stream('reward');
    let soyoHits = 0;
    let takiHits = 0;
    for (let i = 0; i < 400; i += 1) {
      const p = generateMixedPack(
        { relicIds: [], charPity: { packsSinceSrPlus: 4, packsSinceSsrPlus: 0 }, shunnedMemberIds: ['member_soyo'] },
        'character',
        statRng,
        { memberPool: srPool },
      );
      const id = p.slots[0]!.kind === 'member' ? p.slots[0]!.memberDefId : '';
      if (id === 'member_soyo') soyoHits += 1;
      if (id === 'member_taki') takiHits += 1;
    }
    expect(soyoHits + takiHits).toBe(400);
    expect(soyoHits).toBeLessThan(120); // 理论期望 400 * (0.2 / 1.2) ≈ 67
    expect(takiHits).toBeGreaterThan(280);

    // 全员均在冷落池内：仍能正常兜底抽出角色，绝不报错
    const allShunned = srPool.map((m) => m.id);
    const fallbackPack = generateMixedPack(
      { relicIds: [], charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 0 }, shunnedMemberIds: allShunned },
      'character',
      statRng,
      { memberPool: srPool },
    );
    expect(fallbackPack.slots).toHaveLength(1);
    expect(fallbackPack.slots[0]!.kind).toBe('member');
  });

  it('4. 200 次抽样防套利验算：白银/黄金/角色卡包全回收期望严格低于商店售价（含盲盒指南）', () => {
    const rng = new MultiStreamRng('P39H-ANTI-ARB').stream('shop');
    const tiers = ['common', 'select', 'character'] as const;

    for (const relics of [[] as string[], ['relic_pack_radar']]) {
      for (const tier of tiers) {
        const st = {
          relicIds: relics,
          charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 0 },
          shunnedMemberIds: [] as string[],
        };
        let totalRecycle = 0;
        for (let i = 0; i < 200; i += 1) {
          const pack = generateMixedPack(st, tier, rng, { isBattleReward: false });
          totalRecycle += pack.slots.reduce((sum, s) => sum + getSlotRecycleGold(s, relics), 0);
        }
        const avgRecycle = totalRecycle / 200;
        expect(avgRecycle).toBeLessThan(MIXED_PACK_SHOP_PRICES[tier]);
      }
    }
  });

  it('5. 3 栏商店重构：第 1 栏补货递增涨价（兼容高利贷）、第 2 栏 3 遗物不补货、第 3 栏删非锁定卡跨幕涨价', () => {
    const { storage } = createTrackedStorage();
    const run = RunController.startNew(storage, {
      seed: 'P39H-SHOP-3SHELF',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.multiplyShopPrices(1.25); // 模拟高利贷 +25%
    run.addGold(1500);
    run.transitionTo('map');
    run.transitionTo('shop', { floor: 4, room: { nodeKind: 'shop' } });

    const shop = ensureShopRoom(run)!;
    // 第 1 栏：固定 3 卡包（白银/黄金/角色），受高利贷 1.25x 影响
    expect(shop.packs?.map((p) => p.tier)).toEqual(['common', 'select', 'character']);
    expect(shop.packs?.map((p) => p.price)).toEqual([
      Math.round(MIXED_PACK_SHOP_PRICES.common * 1.25),
      Math.round(MIXED_PACK_SHOP_PRICES.select * 1.25),
      Math.round(MIXED_PACK_SHOP_PRICES.character * 1.25),
    ]);

    // 连续买 2 包：每次立即补货（sold=false）且价格持续递增
    const buy1 = buyShopPack(run, 'shop_pack_common');
    expect(buy1.ok).toBe(true);
    expect(shop.packs![0]!.sold).toBe(false);
    expect(shop.packs![0]!.price).toBe(getShopPackPrice('common', 1, 1.25));
    expect(shop.packs![1]!.price).toBe(getShopPackPrice('select', 1, 1.25));
    expect(shop.packs![2]!.price).toBe(getShopPackPrice('character', 1, 1.25));
    expect(shop.packs![0]!.price).toBeGreaterThan(buy1.price!);
    // 确认当前卡包后再买第 2 包（角色卡包）
    const mSlot1 = shop.activeMixedPack!.slots.find((s) => s.kind === 'member')!;
    recycleShopMixedPackSlot(run, mSlot1.slotIndex);
    expect(confirmShopMixedPack(run).ok).toBe(true);

    const buy2 = buyShopPack(run, 'shop_pack_character');
    expect(buy2.ok).toBe(true);
    expect(buy2.price).toBe(Math.round((MIXED_PACK_SHOP_PRICES.character + SHOP_PACK_PRICE_STEP.character) * 1.25));
    expect(shop.packs![2]!.sold).toBe(false);
    expect(shop.packs![2]!.price).toBe(getShopPackPrice('character', 2, 1.25));
    recycleShopMixedPackSlot(run, 0);
    expect(confirmShopMixedPack(run).ok).toBe(true);

    // 第 2 栏：固定 3 件遗物，售出不补货
    expect(shop.relics).toHaveLength(SHOP_RELIC_OFFER_COUNT);
    expect(SHOP_RELIC_OFFER_COUNT).toBe(3);
    const rel0 = shop.relics[0]!;
    expect(buyShopRelic(run, rel0.offerId).ok).toBe(true);
    expect(rel0.sold).toBe(true);
    expect(buyShopRelic(run, rel0.offerId).ok).toBe(false);

    // 第 3 栏：禁止删锁定牌（成员招牌卡），可删非锁定牌，且售出不补货
    const sigIdx = run.state.deck.findIndex((c) => isCardLockedForShopRemove(c));
    expect(sigIdx).toBeGreaterThanOrEqual(0);
    expect(removeCardAtShop(run, sigIdx).ok).toBe(false);
    const normalIdx = run.state.deck.findIndex((c) => !isCardLockedForShopRemove(c));
    const rm1 = removeCardAtShop(run, normalIdx);
    expect(rm1.ok).toBe(true);
    expect(rm1.price).toBe(getShopRemovePrice(0, 1.25, 1));
    expect(removeCardAtShop(run, 0).ok).toBe(false); // 本店不补货
    leaveShopRoom(run);

    // 跨幕递增验证：第 2 幕再进店，删牌价同时体现累计删牌次数(+25)与第 2 幕加价(+20)
    run.state.act = 2;
    run.transitionTo('shop', { floor: 3, room: { nodeKind: 'shop' } });
    ensureShopRoom(run);
    const normalIdx2 = run.state.deck.findIndex((c) => !isCardLockedForShopRemove(c));
    const rm2 = removeCardAtShop(run, normalIdx2);
    expect(rm2.ok).toBe(true);
    expect(rm2.price).toBe(
      Math.round((SHOP_REMOVE_BASE_PRICE + SHOP_REMOVE_STEP_PRICE + SHOP_REMOVE_ACT_SURCHARGE) * 1.25),
    );
    expect(rm2.price!).toBeGreaterThan(rm1.price!);
  });

  it('6. 开包 SL 保护约定：战利品/商店/事件开包与点击回收绝不落盘，仅确认领取后才落盘存档', () => {
    const { storage, getWrites, resetWrites } = createTrackedStorage();
    const run = RunController.startNew(storage, {
      seed: 'P39H-SL-GUARD',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.addGold(300);
    run.transitionTo('map');

    // 6A 战利品开包 SL 保护
    run.transitionTo('battle', { floor: 1, room: { nodeKind: 'battle_easy', enemyId: 'enemy_act1_nyanpasu' } });
    const rw = enterBattleReward(run, { turnsUsed: 3 });
    expect(rw.mixedPack?.opened).toBe(false);
    resetWrites();

    expect(openRewardMixedPack(run).ok).toBe(true);
    expect(recycleRewardMixedPackSlot(run, 0).ok).toBe(true);
    expect(recycleRewardMixedPackSlot(run, 1).ok).toBe(true);
    // 开包与点回收期间：零写盘！
    expect(getWrites()).toBe(0);

    // 模拟刷新 SL：恢复后卡包回到未拆开、全槽 kept 状态
    const slReward = RunController.resume(storage)!;
    const restoredRw = getActiveReward(slReward.controller.state)!;
    expect(restoredRw.mixedPack!.opened).toBe(false);
    expect(restoredRw.mixedPack!.slots.every((s) => s.state === 'kept')).toBe(true);

    // 确认领取后才真正落盘
    expect(openRewardMixedPack(slReward.controller).ok).toBe(true);
    expect(recycleRewardMixedPackSlot(slReward.controller, 0).ok).toBe(true);
    expect(getWrites()).toBe(0);
    expect(confirmRewardMixedPack(slReward.controller).ok).toBe(true);
    expect(getWrites()).toBeGreaterThan(0);

    // 6B 商店买包 SL 保护：买包 + 点回收绝不落盘，刷新后金币与货架价格完整回滚至购包前
    const run2 = slReward.controller;
    run2.transitionTo('map', { room: null });
    run2.transitionTo('shop', { floor: 3, room: { nodeKind: 'shop' } });
    const shop = ensureShopRoom(run2)!;
    const goldBeforeBuy = run2.state.gold;
    const priceBeforeBuy = shop.packs![0]!.price;
    resetWrites();

    expect(buyShopPack(run2, 'shop_pack_common').ok).toBe(true);
    expect(run2.state.gold).toBe(goldBeforeBuy - priceBeforeBuy);
    expect(recycleShopMixedPackSlot(run2, 0).ok).toBe(true);
    expect(getWrites()).toBe(0);

    // 刷新 SL：金币、价格与未购包状态 100% 恢复
    const slShop = RunController.resume(storage)!;
    expect(slShop.controller.state.gold).toBe(goldBeforeBuy);
    const restoredShop = getActiveShop(slShop.controller.state)!;
    expect(restoredShop.activeMixedPack).toBeNull();
    expect(restoredShop.packs![0]!.price).toBe(priceBeforeBuy);

    // 重新买包并确认领取 → 正式落盘
    expect(buyShopPack(slShop.controller, 'shop_pack_common').ok).toBe(true);
    expect(recycleShopMixedPackSlot(slShop.controller, 0).ok).toBe(true);
    expect(getWrites()).toBe(0);
    expect(confirmShopMixedPack(slShop.controller).ok).toBe(true);
    expect(getWrites()).toBeGreaterThan(0);

    // 6C 事件内开包 SL 保护
    const run3 = slShop.controller;
    run3.transitionTo('map', { room: null });
    run3.transitionTo('event', { floor: 5, room: { nodeKind: 'event', eventId: 'evt_rooftop_swap' } });
    const ev = ensureEventRoom(run3)!;
    // 若随机抽到其他事件，直接定位测试 grant_pack_reward 事件
    if (ev.eventId === 'evt_rooftop_swap') {
      chooseEventOption(run3, 'open_common_pack');
    } else {
      ev.activeMixedPack = generateMixedPack(run3.state, 'common', run3.rng.stream('event'));
      openMixedPack(ev.activeMixedPack);
      run3.saveCheckpoint('TEST_EVENT_PACK_READY');
    }
    resetWrites();
    expect(recycleEventMixedPackSlot(run3, 0).ok).toBe(true);
    expect(getWrites()).toBe(0);
    const slEv = RunController.resume(storage)!;
    expect(slEv.controller.state.currentRoom?.event?.activeMixedPack?.slots[0]?.state).toBe('kept');
    expect(recycleEventMixedPackSlot(slEv.controller, 0).ok).toBe(true);
    expect(confirmEventMixedPack(slEv.controller).ok).toBe(true);
    expect(getWrites()).toBeGreaterThan(0);
  });
});
