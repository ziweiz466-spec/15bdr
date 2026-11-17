import { describe, expect, it } from 'vitest';
import { createCombat, endTurn, playCard, resolvePendingMove } from '../src/game/combat/engine';

const SEED = 20261116;
const LEVELS = { 'b5-a': 1, 'b5-b': 1, 'b5-c': 1, 'b5-d': 1, 'b5-e': 1 };

function make() {
  return createCombat({
    seed: SEED,
    bandId: 'b5',
    enemyId: 'enemy-practice-room',
    levels: LEVELS,
  });
}

function give(state: ReturnType<typeof make>, cardIds: string[]): void {
  state.hand = cardIds.map((cardId, index) => ({ uid: `t${index}`, cardId }));
}

describe('V3 MyGO LV1 被动', () => {
  it('高松灯回合开始生成鹅卵石', () => {
    const state = make();
    expect(state.hand.some((card) => card.cardId === 'card-v3-pebble')).toBe(true);
  });

  it('椎名立希第 3 张牌额外 +12', () => {
    const state = make();
    give(state, ['card-basic-play', 'card-basic-play', 'card-basic-play']);
    playCard(state, 't0');
    playCard(state, 't1');
    const before = state.scoreCard + state.scorePassive;
    playCard(state, 't2');
    expect(state.scoreCard + state.scorePassive - before).toBeGreaterThanOrEqual(20);
    expect(state.log.some((line) => line.includes('严格节拍'))).toBe(true);
  });

  it('长崎素世首次埋底抽 1 并使自身基础分 +2', () => {
    const state = make();
    give(state, ['card-v3-soyo-tea', 'card-basic-play', 'card-basic-play']);
    const handBefore = state.hand.length;
    expect(playCard(state, 't0', { moveUids: ['t1'] }).ok).toBe(true);
    expect(state.heroBonus['b5-c']).toBe(2);
    expect(state.hand.length).toBeGreaterThanOrEqual(handBefore - 1);
  });

  it('要乐奈首次红牌后自动打出牌库顶红牌', () => {
    const state = make();
    give(state, ['card-v3-rana-pluck', 'card-basic-play']);
    state.drawPile = [{ uid: 'top', cardId: 'card-basic-play' }];
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.log.some((line) => line.includes('免费打出'))).toBe(true);
  });

  it('千早爱音在 3 号位时左右相邻基础分 +2 且倍率 +0.15', () => {
    const state = make();
    state.characterIds = ['b5-a', 'b5-c', 'b5-b', 'b5-d', 'b5-e'];
    state.targetScore = 999999;
    endTurn(state);
    expect(state.heroBonus['b5-c']).toBe(2);
    expect(state.heroBonus['b5-d']).toBe(2);
    expect(state.lastBreakdown?.baseMultiplier).toBeCloseTo(1.15, 5);
  });

  it('千早爱音顺位加成只立即作用于右侧未结算座位', () => {
    const state = make();
    state.characterIds = ['b5-a', 'b5-c', 'b5-b', 'b5-d', 'b5-e'];
    state.targetScore = 999999;
    endTurn(state);
    const first = state.lastBreakdown!.perCharacter;
    expect(first.find((entry) => entry.characterId === 'b5-c')!.baseScore).toBe(8);
    expect(first.find((entry) => entry.characterId === 'b5-d')!.baseScore).toBe(12);

    endTurn(state);
    const second = state.lastBreakdown!.perCharacter;
    expect(second.find((entry) => entry.characterId === 'b5-c')!.baseScore).toBe(10);
    expect(second.find((entry) => entry.characterId === 'b5-d')!.baseScore).toBe(14);

    endTurn(state);
    const third = state.lastBreakdown!.perCharacter;
    expect(third.find((entry) => entry.characterId === 'b5-c')!.baseScore).toBe(12);
    expect(third.find((entry) => entry.characterId === 'b5-d')!.baseScore).toBe(16);
  });

  it('长崎素世：待选置入后台底部也应触发被动', () => {
    const state = make();
    give(state, ['card-v3-soyo-tea', 'card-basic-play', 'card-basic-play']);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.pendingMove).toBe(1);
    expect(state.pendingMovePosition).toBe('bottom');
    resolvePendingMove(state, 't1');
    expect(state.heroBonus['b5-c']).toBe(2);
    expect(state.log.some((line) => line.includes('表面温柔'))).toBe(true);
  });

  it('作曲稿纸按立希当前左邻结算，1 号位无目标', () => {
    const state = make();
    state.characterIds = ['b5-d', 'b5-a', 'b5-b', 'b5-c', 'b5-e'];
    give(state, ['card-v3-taki-paper']);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.heroBonus['b5-d'] ?? 0).toBe(0);

    state.characterIds = ['b5-a', 'b5-d', 'b5-b', 'b5-c', 'b5-e'];
    give(state, ['card-v3-taki-paper']);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.heroBonus['b5-a']).toBe(3);
  });
});
