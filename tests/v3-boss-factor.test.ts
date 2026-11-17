import { describe, expect, it } from 'vitest';
import { createCombat, endTurn, playCard } from '../src/game/combat/engine';

function make(enemyId: string) {
  return createCombat({ seed: 20261117, bandId: 'b1', enemyId });
}

function give(state: ReturnType<typeof make>, count: number): void {
  state.hand = Array.from({ length: count }, (_, index) => ({ uid: `b${index}`, cardId: 'card-basic-play' }));
}

describe('敌方实时惩罚因子', () => {
  it('耄耋 0 张时实时 ×0.75，打满 3 张立即恢复 1', () => {
    const state = make('enemy-cat');
    give(state, 3);
    expect(state.bossMultFactor).toBeCloseTo(0.75);
    playCard(state, 'b0');
    expect(state.bossMultFactor).toBeCloseTo(0.75);
    playCard(state, 'b1');
    expect(state.bossMultFactor).toBeCloseTo(0.75);
    playCard(state, 'b2');
    expect(state.bossMultFactor).toBeCloseTo(1);
  });

  it('东海帝王 0 张时实时 ×0.7，打满 3 张恢复 1', () => {
    const state = make('enemy-teio');
    give(state, 3);
    expect(state.bossMultFactor).toBeCloseTo(0.7);
    playCard(state, 'b0');
    playCard(state, 'b1');
    playCard(state, 'b2');
    expect(state.bossMultFactor).toBeCloseTo(1);
  });

  it('弗洛洛后台三张未三色时实时 ×0.6', () => {
    const state = make('enemy-floro');
    state.backstage = [
      { uid: 'x1', cardId: 'card-basic-play' },
      { uid: 'x2', cardId: 'card-basic-play' },
      { uid: 'x3', cardId: 'card-basic-play' },
    ];
    state.hand = [{ uid: 'f0', cardId: 'card-basic-play' }];
    playCard(state, 'f0');
    expect(state.bossMultFactor).toBeCloseTo(0.6);
  });

  it('耄耋打满三张后结算按当前面板 24 分，不再额外扣', () => {
    const state = make('enemy-cat');
    give(state, 3);
    playCard(state, 'b0');
    playCard(state, 'b1');
    playCard(state, 'b2');
    expect(state.lastBreakdown).toBeNull();
    expect(state.scoreCard).toBe(24);
    endTurn(state);
    expect(state.lastBreakdown?.cardPool).toBe(24);
    expect(state.lastBreakdown?.total).toBe(64);
  });

  it('疯狂星期四回合开始直接 -10', () => {
    const state = make('enemy-thursday');
    expect(state.scoreCard).toBe(-10);
  });
});
