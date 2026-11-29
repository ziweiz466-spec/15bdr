import { describe, expect, it } from 'vitest';
import {
  createCombat,
  endTurn,
  playCard,
  resolvePendingDiscard,
  resolvePendingMove,
} from '../src/game/combat/engine';

function deck(cardId: string, count: number): string[] {
  return Array.from({ length: count }, () => cardId);
}

function make(relics: string[], cards = deck('card-basic-play', 10)) {
  return createCombat({
    seed: 11,
    bandId: 'b1',
    enemyId: 'enemy-practice-room',
    deckCardIds: cards,
    relics,
  });
}

describe('首批遗物机制', () => {
  it('旧拨片开演获得 2 层气势', () => {
    expect(make(['relic-old-pick']).morale).toBe(2);
  });

  it('调音器开演多抽 1 张', () => {
    expect(make(['relic-tuner-fork']).hand).toHaveLength(6);
  });

  it('空白乐谱开演把牌库顶放上后台顶', () => {
    const state = make(['relic-blank-score']);
    expect(state.backstage).toHaveLength(1);
    expect(state.hand).toHaveLength(5);
  });

  it('创可贴首次弃牌 +8 分', () => {
    const cards = [...deck('card-basic-schedule', 5), ...deck('card-basic-play', 5)];
    const base = make([], cards);
    const schedule = base.hand.find((c) => c.cardId === 'card-basic-schedule');
    if (!schedule) throw new Error('no schedule');
    const discardUid = base.hand.find((c) => c.uid !== schedule.uid)!.uid;
    playCard(base, schedule.uid, {});
    resolvePendingDiscard(base, [discardUid]);
    const baseScore = base.scorePassive;

    const state = make(['relic-bandage'], cards);
    const schedule2 = state.hand.find((c) => c.cardId === 'card-basic-schedule');
    if (!schedule2) throw new Error('no schedule');
    const discardUid2 = state.hand.find((c) => c.uid !== schedule2.uid)!.uid;
    playCard(state, schedule2.uid, {});
    resolvePendingDiscard(state, [discardUid2]);
    expect(state.scorePassive - baseScore).toBe(8);
  });

  it('小柚子本回合首张牌 +6 分', () => {
    const base = make([]);
    playCard(base, base.hand[0]!.uid, {});
    const state = make(['relic-citrus']);
    playCard(state, state.hand[0]!.uid, {});
    expect(state.scorePassive - base.scorePassive).toBe(6);
  });

  it('马蹄铁本回合第 4 张牌抽 1 张', () => {
    const base = make([]);
    const state = make(['relic-horseshoe']);
    for (let i = 0; i < 4; i += 1) {
      playCard(base, base.hand[0]!.uid, {});
      playCard(state, state.hand[0]!.uid, {});
    }
    expect(state.hand.length - base.hand.length).toBe(1);
  });

  it('储钱罐胜利额外 +10 金', () => {
    const state = make(['relic-piggy-bank'], deck('card-basic-boost', 5));
    state.totalScore = 455;
    playCard(state, state.hand[0]!.uid, {});
    endTurn(state);
    expect(state.phase).toBe('won');
    expect(state.lastReward?.relicGold).toBe(10);
  });

  it('招财铃每弃置 3 张抽 1 张', () => {
    const cards = deck('card-basic-schedule', 10);
    const base = make(['relic-tuner-fork'], cards);
    const state = make(['relic-tuner-fork', 'relic-lucky-bell'], cards);
    for (const combat of [base, state]) {
      for (let i = 0; i < 3; i += 1) {
        const schedule = combat.hand.find((card) => card.cardId === 'card-basic-schedule');
        const discard = combat.hand.find((card) => card.uid !== schedule?.uid);
        if (!schedule || !discard) throw new Error('missing schedule/discard');
        playCard(combat, schedule.uid, {});
        resolvePendingDiscard(combat, [discard.uid]);
      }
    }
    expect(state.stats.drawn - base.stats.drawn).toBe(1);
  });

  it('铁臂铠首次换色 +0.15 基础倍率', () => {
    const cards = [...deck('card-basic-schedule', 5), ...deck('card-basic-play', 5)];
    const base = make([], cards);
    const state = make(['relic-arm-guard'], cards);
    for (const combat of [base, state]) {
      const schedule = combat.hand.find((card) => card.cardId === 'card-basic-schedule');
      const discard = combat.hand.find((card) => card.cardId === 'card-basic-play');
      if (!schedule || !discard) throw new Error('missing cards');
      playCard(combat, schedule.uid, {});
      resolvePendingDiscard(combat, [discard.uid]);
      const red = combat.hand.find((card) => card.cardId === 'card-basic-play');
      if (!red) throw new Error('missing red');
      playCard(combat, red.uid, {});
    }
    expect(base.baseMultiplier).toBe(1);
    expect(state.baseMultiplier).toBeCloseTo(1.15);
  });

  it('易拉环每消耗 1 张 +0.1 基础倍率', () => {
    const state = make(['relic-can-tab'], deck('card-v3-pebble', 10));
    const pebble = state.hand.find((card) => card.cardId === 'card-v3-pebble');
    if (!pebble) throw new Error('missing pebble');
    playCard(state, pebble.uid, {});
    expect(state.baseMultiplier).toBeCloseTo(1.1);
  });

  it('酒瓶塞洗回弃牌堆时全队 +2 基础分', () => {
    const state = make(['relic-cork'], deck('card-basic-play', 2));
    const before = Object.values(state.heroBonus).reduce((sum, value) => sum + value, 0);
    endTurn(state);
    const after = Object.values(state.heroBonus).reduce((sum, value) => sum + value, 0);
    expect(after - before).toBe(10);
  });

  it('蛋糕叉把保留牌数量加给 3 号位基础分', () => {
    const state = make(['relic-cake-fork'], deck('card-keyword-retain-tone', 10));
    const seat3Id = state.characterIds[2]!;
    endTurn(state);
    expect(state.heroBonus?.[seat3Id] ?? 0).toBe(5);
  });

  it('便签条在弃牌堆非空时结算 +8', () => {
    const state = make(['relic-sticky-note']);
    playCard(state, state.hand[0]!.uid);
    endTurn(state);
    expect(state.lastBreakdown?.passiveScore ?? 0).toBeGreaterThanOrEqual(8);
  });

  it('彼岸花弃空后台且弃牌 ≥2 时获得 ×1.5', () => {
    const cards = [...deck('card-basic-schedule', 5), ...deck('card-basic-play', 5)];
    const state = make(['relic-spider-lily'], cards);
    for (let i = 0; i < 2; i += 1) {
      const schedule = state.hand.find((c) => c.cardId === 'card-basic-schedule');
      if (!schedule) throw new Error('no schedule');
      const discardUid = state.hand.find((c) => c.uid !== schedule.uid)!.uid;
      playCard(state, schedule.uid, {});
      resolvePendingDiscard(state, [discardUid]);
    }
    endTurn(state);
    expect(state.lastBreakdown?.multipliers).toContain(1.5);
  });

  it('V50 小票每回合 -15 并获得独立 ×1.5', () => {
    const state = make(['relic-v50-receipt']);
    endTurn(state);
    expect(state.lastBreakdown?.passiveScore).toBe(-15);
    expect(state.lastBreakdown?.multipliers).toContain(1.5);
  });

  it('吉太拨片首张牌视为全色', () => {
    const state = make(['relic-gita-pick']);
    expect(state.nextAllColor).toBe(true);
    playCard(state, state.hand[0]!.uid);
    expect(state.nextAllColor).toBe(false);
  });

  it('东京胸针 3 号位加基础分，1/5 号位 -2', () => {
    const state = make(['relic-tokyo-brooch']);
    const ids = state.characterIds;
    expect(state.heroBonus?.[ids[2]!] ?? 0).toBeGreaterThan(0);
    expect(state.heroBonus?.[ids[0]!] ?? 0).toBe(-2);
    expect(state.heroBonus?.[ids[4]!] ?? 0).toBe(-2);
  });

  it('断琴弦打空手牌后最后一张额外结算一次', () => {
    const combat = createCombat({
      seed: 11,
      bandId: 'b1',
      enemyId: 'enemy-practice-room',
      deckCardIds: ['card-basic-play'],
      relics: ['relic-broken-string'],
    });
    const card = combat.hand[0]!;
    const before = combat.scoreCard;
    playCard(combat, card.uid);
    expect(combat.scoreCard - before).toBe(16);
    expect(combat.onceFlags['relic:broken-string']).toBe(true);
  });

  it('芒果箱后台每张红牌结算 +2 固定分', () => {
    const cards = [...deck('card-basic-invest', 2), ...deck('card-basic-play', 8)];
    const base = make([], cards);
    const state = make(['relic-mango-box'], cards);
    for (const combat of [base, state]) {
      const invest = combat.hand.find((card) => card.cardId === 'card-basic-invest');
      if (!invest) throw new Error('missing invest');
      playCard(combat, invest.uid, {});
      const red = combat.hand.find((card) => card.cardId === 'card-basic-play');
      if (!red) throw new Error('missing red');
      resolvePendingMove(combat, red.uid);
      expect(combat.backstage).toHaveLength(1);
      endTurn(combat);
    }
    expect((state.lastBreakdown?.passiveScore ?? 0) - (base.lastBreakdown?.passiveScore ?? 0)).toBe(2);
  });

  it('假面每回合额外抽2，首张牌0分0倍率', () => {
    const state = make(['relic-mask']);
    expect(state.hand).toHaveLength(7);
    const first = state.hand[0]!;
    playCard(state, first.uid, {});
    expect(state.scoreCard).toBe(0);
    expect(state.baseMultiplier).toBe(1);
    const second = state.hand[0]!;
    playCard(state, second.uid, {});
    expect(state.scoreCard).toBeGreaterThan(0);
  });

  it('大喇叭每张牌+8固定分并禁止保留', () => {
    const state = make(['relic-loudspeaker']);
    const first = state.hand[0]!;
    playCard(state, first.uid, {});
    expect(state.scorePassive).toBeGreaterThanOrEqual(8);
    const retaining = make(['relic-loudspeaker'], deck('card-keyword-retain-tone', 10));
    endTurn(retaining);
    expect(retaining.hand).toHaveLength(5);
  });

  it('指挥棒让 5 号位本局基础分 +20', () => {
    const state = make(['relic-baton']);
    const fifth = state.characterIds[4]!;
    expect(state.heroBonus?.[fifth] ?? 0).toBe(20);
  });
});
