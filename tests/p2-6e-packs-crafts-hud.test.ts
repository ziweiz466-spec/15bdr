import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, ENEMY_BY_ID, PHASE1_MEMBERS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { BattleSession } from '../src/game/battle';
import {
  confirmCardPackAllocation,
  generateCardPack,
  openCardPack,
  PACK_PRICES,
  recycleAllPackCards,
  setPackCardDecision,
} from '../src/game/card-pack';
import { allocateRehearsalUpgrade, pickLv2ExclusiveCard } from '../src/game/rehearsal';
import { RunController } from '../src/game/run-state';
import { getMemberCurrentScore } from '../src/game/scoring';
import { buyShopPack, confirmShopPack, ensureShopRoom, recycleAllShopPackCards } from '../src/game/shop';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

describe('P2-6e 分档TCG卡包、逐卡回收防套利、4卡工艺+2角色工艺与HUD随时排练', () => {
  it('enforces master box double guarantee (>=1 rare & >=1 craft), pack_radar 4 cards, and zero shop arbitrage', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'PACK-GUARANTEE' });
    const rng = new MultiStreamRng('PACK-RNG').stream('reward');

    // 黑金典藏包 30 次抽样：每次必含 >=1 Rare 且 >=1 Craft
    for (let i = 0; i < 30; i += 1) {
      const pack = generateCardPack(run.state, 'master', rng, { isBattleReward: true });
      expect(pack.cards).toHaveLength(3);
      expect(pack.cards.some((c) => CARD_BY_ID.get(c.cardId)?.rarity === 'rare')).toBe(true);
      expect(pack.cards.some((c) => Boolean(c.craft))).toBe(true);
    }

    // 商店防刷钱验算：200 次全回收普通包(55金)与精选包(95金)均严格净亏，杜绝套利
    let commonRecycleSum = 0;
    let selectRecycleSum = 0;
    const arbRng = new MultiStreamRng('ARB-CHECK').stream('shop');
    const mockState = { members: run.state.members, relicIds: [] as string[], rarePityBonus: 0 };
    for (let i = 0; i < 200; i += 1) {
      const p1 = generateCardPack(mockState, 'common', arbRng);
      commonRecycleSum += p1.cards.reduce((s, c) => s + (c.recycleGold ?? 0), 0);
      const p2 = generateCardPack(mockState, 'select', arbRng);
      selectRecycleSum += p2.cards.reduce((s, c) => s + (c.recycleGold ?? 0), 0);
    }
    expect(commonRecycleSum / 200).toBeLessThan(PACK_PRICES.common - 5);
    expect(selectRecycleSum / 200).toBeLessThan(PACK_PRICES.select - 15);

    // 拆开卡包默认全部加入卡组，支持零额外点击直接确认；单卡点回收后减少入组数并折算金币
    const defaultKeepPack = generateCardPack(run.state, 'common', rng);
    expect(defaultKeepPack.cards.every((c) => c.decision === 'keep')).toBe(true);
    expect(openCardPack(defaultKeepPack)).toBe(true);
    expect(setPackCardDecision(defaultKeepPack, 0, 'recycle')).toBe(true);
    const deckBeforeDefault = run.state.deck.length;
    const goldBeforeDefault = run.state.gold;
    const defaultRes = confirmCardPackAllocation(run, defaultKeepPack, 'reward', 'battle_easy');
    expect(defaultRes.ok).toBe(true);
    expect(defaultRes.keptCount).toBe(defaultKeepPack.cards.length - 1);
    expect(run.state.deck.length).toBe(deckBeforeDefault + defaultKeepPack.cards.length - 1);
    expect(run.state.gold).toBe(goldBeforeDefault + defaultRes.recycledGold);

    // 持有「周边盲盒指南」：开包变 4 张，每张回收价 +3
    run.addRelic('relic_pack_radar');
    const radarPack = generateCardPack(run.state, 'common', rng);
    expect(radarPack.cards).toHaveLength(4);
    expect(openCardPack(radarPack)).toBe(true);
    expect(setPackCardDecision(radarPack, 0, 'keep')).toBe(true);
    expect(setPackCardDecision(radarPack, 1, 'recycle')).toBe(true);
    expect(setPackCardDecision(radarPack, 2, 'recycle')).toBe(true);
    expect(setPackCardDecision(radarPack, 3, 'recycle')).toBe(true);
    const deckBefore = run.state.deck.length;
    const goldBefore = run.state.gold;
    const res = confirmCardPackAllocation(run, radarPack, 'reward', 'battle_easy');
    expect(res.ok).toBe(true);
    expect(res.keptCount).toBe(1);
    expect(run.state.deck.length).toBe(deckBefore + 1);
    expect(run.state.gold).toBe(goldBefore + res.recycledGold);
    expect(recycleAllPackCards(radarPack)).toBe(false); // 已结算不可再改
  });

  it('supports shop pack purchase + recycle all and V5.0 rehearsal paid star-up', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'SHOP-PACK-HUD',
      memberIds: PHASE1_MEMBERS.map((m) => m.id),
    });
    run.addGold(260);
    run.transitionTo('map');

    // 排练室付费定向升星：爱音 1★ -> 2★ (2 点 × 45 金)
    run.transitionTo('rehearsal', { floor: 1, room: { nodeKind: 'rehearsal' } });
    expect(allocateRehearsalUpgrade(run, 'member_anon').ok).toBe(true);
    expect(allocateRehearsalUpgrade(run, 'member_anon').ok).toBe(true);
    expect(run.state.members.find((m) => m.defId === 'member_anon')?.star).toBe(2);
    run.transitionTo('map', { room: null });

    // 商店购买普通演出包并一键全弃（V5.1 零回收金）
    run.transitionTo('shop', { floor: 2, room: { nodeKind: 'shop' } });
    const shop = ensureShopRoom(run)!;
    expect(shop.packs).toHaveLength(2);
    expect(buyShopPack(run, 'shop_pack_common').ok).toBe(true);
    expect(shop.activePack?.opened).toBe(true);
    expect(recycleAllShopPackCards(run).ok).toBe(true);
    const conf = confirmShopPack(run);
    expect(conf.ok).toBe(true);
    expect(conf.keptCount).toBe(0);
    expect(conf.recycledGold).toBe(0);
  });

  it('scores all 4 card crafts (foil/emboss/holo/full_art) and 2 member crafts (prism_standee/full_art_stage) in battle', () => {
    const cleanEnemy = { ...ENEMY_BY_ID.get('enemy_cold_crowd')!, traitId: undefined, targetScore: 9999 };
    const session = new BattleSession({
      enemy: cleanEnemy,
      members: PHASE1_MEMBERS,
      memberCrafts: ['prism_standee', 'full_art_stage', undefined, undefined, undefined],
      runDeck: [
        { uid: 'c1', defId: 'starter_full_play', craft: 'foil' },       // +12 flat when played
        { uid: 'c2', defId: 'starter_full_play', craft: 'emboss' },     // grants retain (non-native retain)
        { uid: 'c3', defId: 'red_headbang', craft: 'emboss' },          // native retain -> +15 flat when played
        { uid: 'c4', defId: 'starter_full_play', craft: 'holo' },       // +0.2 baseMult when played
        { uid: 'c5', defId: 'yellow_full_mic', craft: 'full_art' },     // backstage -> +18 flat & +0.25 baseMult (+0.5 card)
      ],
      rng: new MultiStreamRng('CRAFT-BATTLE'),
      handSize: 5,
    });

    // 角色轻工艺：slot 0 (6+2 => 8), slot 1 (11+3 => 14)
    expect(getMemberCurrentScore(session.state.members[0]!)).toBe(8);
    expect(getMemberCurrentScore(session.state.members[1]!)).toBe(14);

    const cFoil = session.state.hand.find((c) => c.runCardUid === 'c1')!;
    const cEmbossNew = session.state.hand.find((c) => c.runCardUid === 'c2')!;
    const cEmbossNative = session.state.hand.find((c) => c.runCardUid === 'c3')!;
    const cHolo = session.state.hand.find((c) => c.runCardUid === 'c4')!;
    const cFullArt = session.state.hand.find((c) => c.runCardUid === 'c5')!;

    expect(cEmbossNew.retain).toBe(true); // 浮雕赋予非保留卡「保留」
    expect(session.playCard(cFoil.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(cEmbossNative.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(cHolo.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(cFullArt.uid).ok).toBe(true);

    const perf = session.perform();
    // flatBonus = 12 (foil) + 15 (emboss on native retain) + 18 (full_art backstage) = 45
    expect(perf.performFlatBonus).toBe(45);
    // baseMult = 1.0 + 0.2 (holo) + 0.5 (full_mic) + 0.25 (full_art backstage) = 1.95
    expect(perf.teamBaseMult).toBeCloseTo(1.95, 4);
  });
});
