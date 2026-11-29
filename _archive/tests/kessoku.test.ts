import { describe, expect, it } from 'vitest';
import { createCombat, playCard } from '../src/game/combat/engine';

function make(levels: Record<string, number> = {}) {
  return createCombat({
    seed: 20261118,
    bandId: 'b6',
    enemyId: 'enemy-practice-room',
    characterIds: ['b6-a', 'b6-b', 'b6-c', 'b6-d', 'b5-a'],
    levels,
  });
}

describe('Kessoku Band：后藤一里', () => {
  it('连续第 2 张红牌进入独奏态并获得 2 层气势', () => {
    const state = make({ 'b6-a': 1 });
    state.hand = [
      { uid: 'test-red-1', cardId: 'card-basic-play' },
      { uid: 'test-red-2', cardId: 'card-basic-play' },
    ];
    expect(playCard(state, 'test-red-1').ok).toBe(true);
    expect(state.solo).toBe(false);
    expect(playCard(state, 'test-red-2').ok).toBe(true);
    expect(state.solo).toBe(true);
    expect(state.morale).toBe(2);
  });

  it('虹夏在手牌降至 2 张时抽 1 并给左右邻座 +2 基础分', () => {
    const state = make({ 'b6-b': 1 });
    state.hand = [
      { uid: 'test-n1', cardId: 'card-basic-play' },
      { uid: 'test-n2', cardId: 'card-basic-play' },
      { uid: 'test-n3', cardId: 'card-basic-play' },
    ];
    const leftBefore = state.heroBonus['b6-a'] ?? 0;
    const rightBefore = state.heroBonus['b6-c'] ?? 0;
    expect(playCard(state, 'test-n1').ok).toBe(true);
    expect(state.hand.length).toBe(3);
    expect(state.heroBonus['b6-a']).toBe(leftBefore + 2);
    expect(state.heroBonus['b6-c']).toBe(rightBefore + 2);
  });
});

describe('Kessoku Band：山田凉', () => {
  it('首次降低基础分时触发抽牌与自身成长', () => {
    const state = make({ 'b6-c': 1 });
    state.hand = [
      { uid: 'test-rana-borrow', cardId: 'card-b6-c-borrow' },
      { uid: 'test-rana-fill', cardId: 'card-basic-play' },
    ];
    expect(playCard(state, 'test-rana-borrow').ok).toBe(true);
    expect(state.baseLoweredThisTurn).toBe(1);
    expect(state.heroBonus['b6-c'] ?? 0).toBeGreaterThanOrEqual(3);
  });

  it('抢夺基础分并叠加独立倍率', () => {
    const state = make({ 'b6-c': 1 });
    state.hand = [{ uid: 'test-rana-gear', cardId: 'card-b6-c-gear' }];
    expect(playCard(state, 'test-rana-gear').ok).toBe(true);
    expect(state.baseLoweredThisTurn).toBe(1);
    expect(state.multipliers.length).toBeGreaterThan(0);
  });
});
