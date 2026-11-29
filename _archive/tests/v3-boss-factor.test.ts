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

  it('丁真惩罚每次纯函数重算，解除封锁后回到 1 且无浮点长尾', () => {
    const state = make('enemy-dingzhen');
    give(state, 3);
    state.hand[0]!.locked = true;
    expect(playCard(state, 'b1').ok).toBe(true);
    expect(state.bossMultFactor).toBe(0.64);
    delete state.hand[0]!.locked;
    expect(playCard(state, 'b0').ok).toBe(true);
    expect(state.bossMultFactor).toBe(1);
    expect(String(state.bossMultFactor)).not.toContain('644444');
  });

  it('爱音顺位：左侧已结算只吃下回合成长，右侧立即吃当前成长', () => {
    const state = createCombat({
      seed: 20261117,
      bandId: 'b5',
      enemyId: 'enemy-practice-room',
      levels: { 'b5-a': 1, 'b5-b': 1, 'b5-c': 1, 'b5-d': 1, 'b5-e': 1 },
    });
    state.characterIds = ['b5-a', 'b5-c', 'b5-b', 'b5-d', 'b5-e'];
    state.targetScore = 999999;
    endTurn(state);
    const first = state.lastBreakdown!.perCharacter;
    const c1 = first.find((entry) => entry.characterId === 'b5-c')!.baseScore;
    const d1 = first.find((entry) => entry.characterId === 'b5-d')!.baseScore;
    endTurn(state);
    const second = state.lastBreakdown!.perCharacter;
    const c2 = second.find((entry) => entry.characterId === 'b5-c')!.baseScore;
    const d2 = second.find((entry) => entry.characterId === 'b5-d')!.baseScore;
    expect(c2 - c1).toBe(2);
    expect(d1).toBeGreaterThan(10);
    expect(d2 - d1).toBe(2);
  });
});
