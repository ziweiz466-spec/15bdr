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

  it('supports shop pack purchase + recycle all and HUD anytime upgrade outside rehearsal room', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'SHOP-PACK-HUD' });
    run.addGold(200);
    run.addRehearsalPoints(2); // 总共 3 点，足够在 map 阶段直接把 1 人升到 LV2
    run.transitionTo('map');

    // HUD 随时升星：在 map 阶段无需进排练室即可 LV0->LV1->LV2 并触发全局 pendingGlobalLv2Choice
    expect(allocateRehearsalUpgrade(run, 'member_anon').ok).toBe(true);
    expect(allocateRehearsalUpgrade(run, 'member_anon').ok).toBe(true);
    expect(run.state.pendingGlobalLv2Choice?.candidateCardIds).toHaveLength(3);
    expect(pickLv2ExclusiveCard(run, run.state.pendingGlobalLv2Choice!.candidateCardIds[0]!).ok).toBe(true);
    expect(run.state.pendingGlobalLv2Choice).toBeNull();

    // 商店购买普通演出包并一键全回收
    run.transitionTo('shop', { floor: 2, room: { nodeKind: 'shop' } });
    const shop = ensureShopRoom(run)!;
    expect(shop.packs).toHaveLength(2);
    expect(buyShopPack(run, 'shop_pack_common').ok).toBe(true);
    expect(shop.activePack?.opened).toBe(true);
    expect(recycleAllShopPackCards(run).ok).toBe(true);
    const conf = confirmShopPack(run);
    expect(conf.ok).toBe(true);
    expect(conf.keptCount).toBe(0);
    expect(conf.recycledGold).toBeGreaterThan(0);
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

    // 角色轻工艺：slot 0 (+2 => 6), slot 1 (+3 => 13)
    expect(getMemberCurrentScore(session.state.members[0]!)).toBe(6);
    expect(getMemberCurrentScore(session.state.members[1]!)).toBe(13);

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
