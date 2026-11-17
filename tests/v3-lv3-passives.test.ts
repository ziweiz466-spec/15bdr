import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { createCombat, endTurn, playCard, resolvePendingDiscard } from '../src/game/combat/engine';
import { createRun, resolveLv3Passives } from '../src/game/run/run';
import type { PassiveDef } from '../src/game/data/types';

const team = ['b5-a', 'b5-b', 'b5-c', 'b5-d', 'b5-e'];

function lv3Passives(id: string): PassiveDef[] {
  const option = content.characters.find((char) => char.id === id)?.lv3Options?.[0];
  if (!option) throw new Error(`missing lv3: ${id}`);
  return option.passives ?? (option.passive ? [option.passive] : []);
}

function combatFor(id: string) {
  return createCombat({
    seed: 101,
    bandId: 'b5',
    characterIds: team,
    enemyId: 'enemy-practice-room',
    levels: { [id]: 3 },
    passiveOverrides: { [id]: lv3Passives(id) },
  });
}

describe('LV3 多被动：保留 LV1 核心触发', () => {
  it('五人的 LV3 都是完整被动列表', () => {
    for (const id of ['b5-a', 'b5-c', 'b5-d']) {
      expect(lv3Passives(id).length).toBeGreaterThanOrEqual(2);
    }
    expect(lv3Passives('b5-b').some((passive) => passive.trigger === 'onScoreSettlement')).toBe(true);
    expect(lv3Passives('b5-e')[0]?.maxPerTurn).toBe(2);
  });

  it('从 Run 的 LV3 选择解析出完整被动列表', () => {
    const run = createRun({ seed: 9, bandId: 'b5', characterIds: team });
    run.levels['b5-d'] = 3;
    run.lv3Chosen['b5-d'] = 'b5-d-lv3';
    const passives = resolveLv3Passives(run, 'b5-d');
    expect(passives.map((passive) => passive.trigger)).toEqual([
      'thirdCardPlayed',
      'onScoreSettlement',
    ]);
  });

  it('立希 LV3 保留第 3 张 +20，并在结算追加 20 分/0.2 倍率', () => {
    const state = combatFor('b5-d');
    state.hand = [
      { uid: 't1', cardId: 'card-basic-play' },
      { uid: 't2', cardId: 'card-basic-play' },
      { uid: 't3', cardId: 'card-basic-play' },
    ];
    state.drawPile = [];
    for (const uid of ['t1', 't2', 't3']) expect(playCard(state, uid).ok).toBe(true);
    expect(state.scoreCard).toBe(24);
    expect(state.scorePassive).toBe(20);
    expect(state.log.some((line) => line.includes('严格节拍：每回合第 3 张牌额外 +20'))).toBe(true);
    endTurn(state);
    expect(state.lastBreakdown?.baseMultiplier).toBeCloseTo(1.2, 2);
    expect(state.lastBreakdown?.passiveScore ?? 0).toBeGreaterThanOrEqual(20);
  });

  it('灯 LV3 保留回合初生石，并把首次弃牌升级为前 2 次生石', () => {
    const state = combatFor('b5-a');
    expect(state.hand.some((card) => card.cardId === 'card-v3-pebble')).toBe(true);
    state.hand = [
      { uid: 'a1', cardId: 'card-basic-schedule' },
      { uid: 'a2', cardId: 'card-basic-play' },
    ];
    state.drawPile = [
      { uid: 'a3', cardId: 'card-basic-play' },
      { uid: 'a4', cardId: 'card-basic-play' },
    ];
    expect(playCard(state, 'a1', { deferDiscard: true }).ok).toBe(true);
    expect(state.pendingDiscard).toBeGreaterThan(0);
    resolvePendingDiscard(state, ['a2']);
    expect(state.hand.some((card) => card.cardId === 'card-v3-pebble')).toBe(true);
  });

  it('素世 LV3 保留埋底抽 1 与自身 +2', () => {
    const state = combatFor('b5-c');
    state.hand = [
      { uid: 'c1', cardId: 'card-v3-soyo-tea' },
      { uid: 'c2', cardId: 'card-basic-play' },
    ];
    state.drawPile = [{ uid: 'c3', cardId: 'card-basic-play' }];
    const beforeBonus = state.heroBonus['b5-c'] ?? 0;
    expect(playCard(state, 'c1', { moveUids: ['c2'] }).ok).toBe(true);
    expect(state.heroBonus['b5-c'] ?? 0).toBe(beforeBonus + 2);
    expect(state.hand.some((card) => card.uid === 'c3')).toBe(true);
  });

  it('乐奈 LV3 前两次红牌各翻顶突袭 +10，第三次不再触发', () => {
    const state = combatFor('b5-e');
    state.hand = [
      { uid: 'r1', cardId: 'card-basic-play' },
      { uid: 'r2', cardId: 'card-basic-play' },
      { uid: 'r3', cardId: 'card-basic-play' },
    ];
    state.drawPile = [
      { uid: 'p1', cardId: 'card-basic-play' },
      { uid: 'p2', cardId: 'card-basic-play' },
    ];
    for (const uid of ['r1', 'r2', 'r3']) expect(playCard(state, uid).ok).toBe(true);
    expect(state.log.filter((line) => line.includes('被免费打出')).length).toBe(2);
    expect(state.scoreCard).toBe(60);
    expect(state.ranaTopPlayed).toBe(true);
  });
});
