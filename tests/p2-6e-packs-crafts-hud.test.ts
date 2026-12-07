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
import {
  chooseRehearsalGainPoint,
  chooseRehearsalRestStamina,
  ensureRehearsalRoom,
} from '../src/game/rehearsal';
import { addMemberStarPoints, allocateRehearsalPointInRun } from '../src/game/member-roster';
import { RunController } from '../src/game/run-state';
import { getMemberCurrentScore } from '../src/game/scoring';
import {
  abandonShopMixedPack,
  buyShopPack,
  buyShopStarPoint,
  ensureShopRoom,
} from '../src/game/shop';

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

  it('supports V5.1 shop 2x2 mixed pack + vocal booth and V5.2 free 2-choose-1 rehearsal', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'SHOP-PACK-HUD',
      memberIds: PHASE1_MEMBERS.map((m) => m.id),
    });
    run.addGold(260);
    run.transitionTo('map');

    // 排练室 V5.2 免费互斥二选一：选项 B 获得 +1 排练点并可立即分配给非 N 角色（互斥锁死选项 A）
    run.transitionTo('rehearsal', { floor: 1, room: { nodeKind: 'rehearsal' } });
    ensureRehearsalRoom(run);
    expect(chooseRehearsalGainPoint(run).ok).toBe(true);
    expect(chooseRehearsalRestStamina(run).ok).toBe(false);
    expect(allocateRehearsalPointInRun(run, 'member_anon').gain).toBe(2);
    expect(run.state.gold).toBe(260);
    // 预置 1 点升星进度，方便测试商店声乐排练台突破 2★
    addMemberStarPoints(run, 'member_anon', 1);
    run.transitionTo('map', { room: null });

    // 商店购买普通混搭包（45 金）并全弃（0 回收金）+ 声乐排练台 +1 点突破 2★
    run.transitionTo('shop', { floor: 2, room: { nodeKind: 'shop' } });
    const shop = ensureShopRoom(run)!;
    expect(shop.packs).toHaveLength(2);
    expect(buyShopPack(run, 'shop_pack_common').ok).toBe(true);
    expect(shop.activeMixedPack?.opened).toBe(true);
    expect(abandonShopMixedPack(run)).toEqual({ ok: true, goldGained: 0 });
    const starBuy = buyShopStarPoint(run, 'member_anon');
    expect(starBuy.ok).toBe(true);
    expect(starBuy.newStar).toBe(2);
    expect(buyShopStarPoint(run, 'member_taki').ok).toBe(false);
  });

  it('scores all 4 V5.1 card crafts (foil +5 / emboss retain|+8 / holo +0.25 / full_art draw1) and 2 member crafts in battle', () => {
    const cleanEnemy = { ...ENEMY_BY_ID.get('enemy_cold_crowd')!, traitId: undefined, targetScore: 9999 };
    const session = new BattleSession({
      enemy: cleanEnemy,
      members: PHASE1_MEMBERS,
      memberCrafts: ['prism_standee', 'full_art_stage', undefined, undefined, undefined],
      runDeck: [
        { uid: 'c1', defId: 'starter_full_play', craft: 'foil' },       // +5 flat when played
        { uid: 'c2', defId: 'starter_full_play', craft: 'emboss' },     // grants retain (non-native retain)
        { uid: 'c3', defId: 'red_headbang', craft: 'emboss' },          // native retain -> +8 flat when played
        { uid: 'c4', defId: 'starter_full_play', craft: 'holo' },       // +0.25 baseMult when played
        { uid: 'c5', defId: 'yellow_full_mic', craft: 'full_art' },     // draws 1 on play (once/turn)
        { uid: 'c6', defId: 'starter_full_play' },                      // extra card in draw pile for full_art draw
      ],
      rng: new MultiStreamRng('CRAFT-BATTLE'),
      handSize: 5,
    });

    // 角色轻工艺：slot 0 (5+2 => 7), slot 1 (9+3 => 12)
    expect(getMemberCurrentScore(session.state.members[0]!)).toBe(7);
    expect(getMemberCurrentScore(session.state.members[1]!)).toBe(12);

    // 确保 5 张工艺卡都在手牌、c6 在抽牌堆供出框抽 1 验证
    const allCards = [...session.state.hand, ...session.state.drawPile];
    session.state.hand = allCards.filter((c) => c.runCardUid !== 'c6');
    session.state.drawPile = allCards.filter((c) => c.runCardUid === 'c6');

    const cFoil = session.state.hand.find((c) => c.runCardUid === 'c1')!;
    const cEmbossNew = session.state.hand.find((c) => c.runCardUid === 'c2')!;
    const cEmbossNative = session.state.hand.find((c) => c.runCardUid === 'c3')!;
    const cHolo = session.state.hand.find((c) => c.runCardUid === 'c4')!;
    const cFullArt = session.state.hand.find((c) => c.runCardUid === 'c5')!;

    expect(cEmbossNew.retain).toBe(true);
    expect(session.playCard(cFoil.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(cEmbossNative.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(cHolo.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(cFullArt.uid).ok).toBe(true);
    expect(session.state.hand.some((c) => c.runCardUid === 'c6')).toBe(true); // 出框抽 1 生效

    const perf = session.perform();
    // flatBonus = 5 (foil) + 8 (emboss on native retain) = 13
    expect(perf.performFlatBonus).toBe(13);
    // baseMult = 1.0 + 0.25 (holo) + 0.3 (full_mic) = 1.55
    expect(perf.teamBaseMult).toBeCloseTo(1.55, 4);
  });
});
