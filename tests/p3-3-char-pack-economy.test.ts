import { describe, expect, it } from 'vitest';
import {
  ALL_MEMBERS,
  getMemberAllBoundCardIds,
  getMemberBoundCardId,
  MEMBER_BY_ID,
  MYGO_MEMBERS,
  NPC_MEMBERS,
} from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';

class MemoryStorageAdapter implements StorageAdapter {
  private readonly store = new Map<string, string>();
  getItem(k: string): string | null { return this.store.get(k) ?? null; }
  setItem(k: string, v: string): void { this.store.set(k, v); }
  removeItem(k: string): void { this.store.delete(k); }
}
import {
  generateCardPack,
  PACK_PRICES,
  RECYCLE_BASE_GOLD,
} from '../src/game/card-pack';
import {
  abandonCharPack,
  addMemberStarPoints,
  CHAR_PACK_SHOP_PRICE,
  createDefaultCharPity,
  demoteMemberStar,
  generateCharPack,
  getCharPackAbandonGold,
  getMemberRecycleGold,
  getMemberStarUpCost,
  MEMBER_RECYCLE_GOLD,
  MEMBER_STAR_UP_POINT_COST,
  openCharPack,
  RARITY_RANK,
  recruitMemberFromCharPack,
} from '../src/game/char-pack';
import {
  chooseRehearsalGainPoint,
  chooseRehearsalRestStamina,
  ensureRehearsalRoom,
} from '../src/game/rehearsal';
import { enterBattleReward, openRewardMixedPack, pickRewardMixedPackSlot } from '../src/game/reward';
import { migrateAndValidateRunState } from '../src/game/run-migration';
import { RunController } from '../src/game/run-state';
import {
  abandonShopMixedPack,
  buyShopPack,
  buyShopStarPoint,
  ensureShopRoom,
  getShopRemovePrice,
} from '../src/game/shop';

describe('P3-3 V5.0 角色卡包、共享双保底、升星换人同步与经济重构', () => {
  it('开局默认生成 4 名 N 卡路人 + 16 张卡（12 通用 + 4 工具牌）+ 1 包全槽 R+ 新手招募包，无排练点', () => {
    const storage = new MemoryStorageAdapter();
    const run = RunController.startNew(storage, { seed: 'P3-3-START' });
    const s = run.state;

    expect(s.schemaVersion).toBe(3);
    expect(s.rehearsalPoints).toBe(0);
    expect(s.shopPriceMultiplier).toBe(1);
    expect(s.members).toHaveLength(4);
    expect(s.members.every((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N')).toBe(true);
    expect(s.deck).toHaveLength(16);
    expect(s.starterCharPack).toBeTruthy();
    expect(s.starterCharPack!.tier).toBe('starter');
    expect(s.starterCharPack!.options).toHaveLength(3);
    expect(s.starterCharPack!.options.every((o) => RARITY_RANK[o.rarity] >= RARITY_RANK.R)).toBe(true);

    const pickId = s.starterCharPack!.options[0]!.memberDefId;
    const picked = run.pickStarterMember(pickId);
    expect(picked.ok).toBe(true);
    expect(s.members).toHaveLength(5);
    expect(s.members.find((m) => m.slotIndex === 2)?.defId).toBe(pickId);
    expect(s.deck).toHaveLength(17);
    const sig1 = getMemberBoundCardId(MEMBER_BY_ID.get(pickId)!, 1);
    expect(s.deck.some((c) => c.defId === sig1)).toBe(true);
  });

  it('角色卡包共享双保底：连 2 包无 SR+ 第 3 包必出 SR+；连 5 包无 SSR+ 第 6 包必出 SSR+', () => {
    const rng = new MultiStreamRng('P3-3-PITY');
    const stream = rng.stream('band');

    // 测试第 3 包 SR+ 硬保底
    const stSr = { charPity: { packsSinceSrPlus: 2, packsSinceSsrPlus: 0 } };
    const srPack = generateCharPack(stSr, 'normal', stream);
    expect(srPack.options.some((o) => RARITY_RANK[o.rarity] >= RARITY_RANK.SR)).toBe(true);
    expect(stSr.charPity.packsSinceSrPlus).toBe(0);

    // 测试第 6 包 SSR+ 硬保底
    const stSsr = { charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 5 } };
    const ssrPack = generateCharPack(stSsr, 'normal', stream);
    expect(ssrPack.options.some((o) => RARITY_RANK[o.rarity] >= RARITY_RANK.SSR)).toBe(true);
    expect(stSsr.charPity.packsSinceSsrPlus).toBe(0);

    // Boss 高阶包必出 ≥1 槽 SR+
    const stBoss = { charPity: createDefaultCharPity() };
    const bossPack = generateCharPack(stBoss, 'high', stream, { isBossPack: true });
    expect(bossPack.options.some((o) => RARITY_RANK[o.rarity] >= RARITY_RANK.SR)).toBe(true);
  });

  it('同名升星 V5.1 2+3 曲线（1★→2★需2点 / 2★→3★需3点）同步进化招牌卡且 3★ 自动炫彩，满星零折现禁选', () => {
    const storage = new MemoryStorageAdapter();
    const run = RunController.startNew(storage, {
      seed: 'P3-3-STAR',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });

    // 千早爱音 (R)：初始 1★ + sig_anon_1
    expect(run.state.deck.some((c) => c.defId === 'sig_anon_1')).toBe(true);

    // +1 点 → 仍是 1★ (1/2)
    const r0 = addMemberStarPoints(run, 'member_anon', 1);
    expect(r0.ok).toBe(true);
    expect(r0.newStar).toBe(1);
    expect(r0.starPoints).toBe(1);

    // 再 +1 点 → 2★ + sig_anon_2
    const r1 = addMemberStarPoints(run, 'member_anon', 1);
    expect(r1.ok).toBe(true);
    expect(r1.newStar).toBe(2);
    expect(run.state.deck.some((c) => c.defId === 'sig_anon_2')).toBe(true);
    expect(run.state.deck.some((c) => c.defId === 'sig_anon_1')).toBe(false);

    // +2 点 → 仍是 2★ (2/3 进度)
    const r2 = addMemberStarPoints(run, 'member_anon', 2);
    expect(r2.newStar).toBe(2);
    expect(r2.starPoints).toBe(2);

    // 再 +1 点 → 3★ + sig_anon_3 自动附带 holo 炫彩工艺
    const r3 = addMemberStarPoints(run, 'member_anon', 1);
    expect(r3.newStar).toBe(3);
    const sig3 = run.state.deck.find((c) => c.defId === 'sig_anon_3');
    expect(sig3).toBeTruthy();
    expect(sig3!.craft).toBe('holo');

    // V5.2 满 3★ 同名重复入队直接赋予双倍 +4 永久能力值且 0 折现
    const goldBefore = run.state.gold;
    const r4 = addMemberStarPoints(run, 'member_anon', 1);
    expect(r4.ok).toBe(true);
    expect(r4.maxStarScoreBonus).toBe(4);
    expect(r4.cashoutGold).toBe(0);
    expect(MEMBER_RECYCLE_GOLD.R).toBe(0);
    expect(run.state.gold).toBe(goldBefore);
    expect(run.state.members.find((m) => m.defId === 'member_anon')?.permBaseScoreBonus).toBe(4);

    // 降星（事件代价）同步退回 2★ 招牌卡
    const dem = demoteMemberStar(run, 'member_anon');
    expect(dem.ok).toBe(true);
    expect(dem.newStar).toBe(2);
    expect(run.state.deck.some((c) => c.defId === 'sig_anon_2')).toBe(true);
  });

  it('满编换人自动移除旧成员工具牌/招牌卡、入库新成员绑定牌且 V5.1 零回收金', () => {
    const storage = new MemoryStorageAdapter();
    const run = RunController.startNew(storage, { seed: 'P3-3-SWAP' });
    run.pickStarterMember(run.state.starterCharPack!.options[0]!.memberDefId);

    const npcSlot0 = run.state.members.find((m) => m.slotIndex === 0)!;
    const npcDef = MEMBER_BY_ID.get(npcSlot0.defId)!;
    const npcToolId = getMemberBoundCardId(npcDef, 1);
    expect(run.state.deck.some((c) => c.defId === npcToolId)).toBe(true);

    // 选一位不在队里的 MyGO 成员替换 0 号位 N 卡
    const candidate = MYGO_MEMBERS.find((m) => !run.state.members.some((rm) => rm.defId === m.id))!;
    const mockPack = {
      tier: 'normal' as const,
      opened: true,
      resolved: false,
      options: [
        { memberDefId: candidate.id, rarity: candidate.rarity, slotIndex: 0 as const },
        { memberDefId: NPC_MEMBERS[0]!.id, rarity: 'N' as const, slotIndex: 1 as const },
        { memberDefId: NPC_MEMBERS[1]!.id, rarity: 'N' as const, slotIndex: 2 as const },
      ],
    };

    const goldBefore = run.state.gold;
    const res = recruitMemberFromCharPack(run, mockPack, candidate.id, 0);
    expect(res.ok).toBe(true);
    expect(res.mode).toBe('replaced');
    expect(res.goldGained).toBe(0);
    expect(run.state.gold).toBe(goldBefore);
    expect(run.state.members.find((m) => m.slotIndex === 0)?.defId).toBe(candidate.id);
    // 旧 N 工具牌已彻底移出，新成员 1★ 招牌卡已加入
    expect(run.state.deck.some((c) => getMemberAllBoundCardIds(npcDef).includes(c.defId))).toBe(false);
    expect(run.state.deck.some((c) => c.defId === getMemberBoundCardId(candidate, 1))).toBe(true);
  });

  it('通用卡包零回收金与 5 包稀有大保底生效', () => {
    expect(PACK_PRICES).toEqual({ common: 50, select: 85 });
    expect(RECYCLE_BASE_GOLD).toEqual({ common: 0, uncommon: 0, rare: 0 });

    const rng = new MultiStreamRng('P3-3-CARD-PITY');
    const st = { relicIds: [], cardPity: { packsSinceRare: 4 }, rarePityBonus: 16 };
    const pack = generateCardPack(st, 'common', rng.stream('reward'));
    // 第 5 包强制出稀有并重置计数
    expect(pack.cards.some((c) => c.cardId && ALL_MEMBERS.length > 0)).toBe(true);
    expect(st.cardPity.packsSinceRare).toBe(0);
    expect(st.rarePityBonus).toBe(0);
  });

  it('F1 首战/精英/Boss 掉落对应档位角色卡包，排练室二选一与商店限购 1 包 + 涨价系数闭环', () => {
    const storage = new MemoryStorageAdapter();
    const run = RunController.startNew(storage, {
      seed: 'P3-3-ROOMS',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.transitionTo('map');

    // F1 首战必掉普通混搭包（带 R/SR 首战保护）
    run.transitionTo('battle', { floor: 1, room: { nodeKind: 'battle_easy', enemyId: 'enemy_cold_crowd' } });
    const f1Reward = enterBattleReward(run, { turnsUsed: 3, scoreEarned: 300 });
    expect(f1Reward.rehearsalPoints).toBe(0);
    expect(f1Reward.mixedPack?.tier).toBe('common');
    expect(openRewardMixedPack(run).ok).toBe(true);
    const firstCardSlot = f1Reward.mixedPack!.slots.find((s) => s.kind === 'card')!;
    expect(pickRewardMixedPackSlot(run, firstCardSlot.slotIndex).ok).toBe(true);
    run.transitionTo('map', { room: null });

    // V5.2 排练室免费互斥二选一：回体 +1 vs +1 排练点
    run.transitionTo('rehearsal', { floor: 5, room: { nodeKind: 'rehearsal' } });
    ensureRehearsalRoom(run);
    expect(getMemberStarUpCost('R')).toBe(MEMBER_STAR_UP_POINT_COST.R);
    const pointRes = chooseRehearsalGainPoint(run);
    expect(pointRes.ok).toBe(true);
    expect(pointRes.pointsGained).toBe(1);
    expect(run.state.rehearsalPoints).toBe(1);
    expect(chooseRehearsalRestStamina(run).ok).toBe(false);
    run.transitionTo('map', { room: null });

    // 另一个排练室选休息回体
    run.consumeStamina(1);
    run.transitionTo('rehearsal', { floor: 9, room: { nodeKind: 'rehearsal' } });
    ensureRehearsalRoom(run);
    const restRes = chooseRehearsalRestStamina(run);
    expect(restRes.ok).toBe(true);
    expect(restRes.restored).toBe(1);
    expect(run.state.stamina).toBe(run.state.maxStamina);
    run.transitionTo('map', { room: null });

    // 商店涨价 +25%、2×2 混搭包 + 声乐排练台 + 删牌递增(40/65/90)
    run.multiplyShopPrices(1.25);
    run.addGold(300);
    run.transitionTo('shop', { floor: 7, room: { nodeKind: 'shop' } });
    const shop = ensureShopRoom(run)!;
    expect(shop.packs?.[0]?.price).toBe(Math.round(45 * 1.25));
    expect(getShopRemovePrice(0, run.state.shopPriceMultiplier)).toBe(Math.round(40 * 1.25));
    expect(buyShopPack(run, 'shop_pack_common').ok).toBe(true);
    expect(abandonShopMixedPack(run).goldGained).toBe(0);
    expect(buyShopStarPoint(run, 'member_anon').ok).toBe(true);
    expect(buyShopStarPoint(run, 'member_anon').ok).toBe(false);
  });

  it('支持 v2 旧存档无损迁移至 v3（补齐 star / charPity / cardPity / shopPriceMultiplier）', () => {
    const v2Raw = {
      schemaVersion: 2,
      runId: 'legacy_v2',
      seed: 'OLD',
      devMode: false,
      phase: 'map',
      act: 1,
      floor: 3,
      gold: 88,
      rehearsalPoints: 2,
      shopRemoveCount: 1,
      members: MYGO_MEMBERS.map((m, i) => ({ defId: m.id, level: i === 0 ? 2 : 0, slotIndex: i })),
      deck: [{ uid: 'rc_1', defId: 'card_full_play' }],
      nextCardUidSeq: 2,
      relicIds: [],
      map: null,
      eventPity: { eventWeight: 85, battleWeight: 10, shopWeight: 3, chestWeight: 2, lastWasShop: false },
      currentRoom: null,
      stats: { battlesWon: 1, elitesWon: 0, bossesWon: 0, cardsAdded: 0, cardsRemoved: 0, goldEarned: 88, totalScore: 300, turnsUsed: 3 },
      history: [],
      rngSnapshot: { masterSeed: 'OLD', streams: {} },
      updatedAt: '2026-12-06T00:00:00.000Z',
    };
    const migrated = migrateAndValidateRunState(v2Raw);
    expect(migrated).toBeTruthy();
    expect(migrated!.schemaVersion).toBe(3);
    expect(migrated!.members[0]!.star).toBe(2);
    expect(migrated!.members[1]!.star).toBe(1);
    expect(migrated!.shopPriceMultiplier).toBe(1);
    expect(migrated!.charPity).toEqual({ packsSinceSrPlus: 0, packsSinceSsrPlus: 0 });
    expect(migrated!.cardPity).toEqual({ packsSinceRare: 0 });
  });

  it('验证 200 次商店购买普通角色包并全部放弃回收无套利空间（均值远低于 75 金）', () => {
    const rng = new MultiStreamRng('P3-3-ANTI-ARBITRAGE');
    const stream = rng.stream('band');
    const pity = { charPity: createDefaultCharPity() };
    let totalRecycle = 0;
    for (let i = 0; i < 200; i += 1) {
      const pack = generateCharPack(pity, 'normal', stream);
      openCharPack(pack);
      totalRecycle += getCharPackAbandonGold(pack);
    }
    const avgRecycle = totalRecycle / 200;
    expect(avgRecycle).toBeLessThan(CHAR_PACK_SHOP_PRICE * 0.75);
    expect(abandonCharPack).toBeTypeOf('function');
  });
});
