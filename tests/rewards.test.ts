import { describe, expect, it } from 'vitest';
import { createCombat, earlyWinBonus, endTurn } from '../src/game/combat/engine';

const BAND = 'b1';

describe('提前达成目标的金币奖励', () => {
  it.each([
    [5, 15],
    [4, 12],
    [3, 9],
    [2, 6],
    [1, 3],
    [0, 0],
  ])('剩余 %i 回合 → +%i 金币', (remaining, gold) => {
    expect(earlyWinBonus(remaining, 'normal')).toBe(gold);
    expect(earlyWinBonus(remaining, 'elite')).toBe(gold);
  });

  it('剩余回合超过 5 时按 5 回合封顶', () => {
    expect(earlyWinBonus(6, 'normal')).toBe(15);
    expect(earlyWinBonus(9, 'normal')).toBe(15);
  });

  it('Boss 不享受提前奖励', () => {
    expect(earlyWinBonus(5, 'boss')).toBe(0);
    expect(earlyWinBonus(0, 'boss')).toBe(0);
  });

  it('普通敌人第 1 回合获胜：基础 10 + 提前 15', () => {
    const state = createCombat({ seed: 1, bandId: BAND, enemyId: 'enemy-practice-room' });
    state.scoreCard = 999;
    endTurn(state);
    expect(state.phase).toBe('won');
    expect(state.lastReward).toEqual({
      baseGold: 10,
      earlyBonus: 15,
      remainingTurns: 5,
      relicGold: 0,
      totalGold: 25,
    });
    expect(state.gold).toBe(25);
  });

  it('Boss 第 1 回合获胜只有基础金币', () => {
    const state = createCombat({ seed: 1, bandId: BAND, enemyId: 'boss-conductor' });
    state.scoreCard = 9999;
    endTurn(state);
    expect(state.phase).toBe('won');
    expect(state.lastReward?.earlyBonus).toBe(0);
    expect(state.lastReward?.totalGold).toBe(25);
  });

  it('失败时不发金币', () => {
    const state = createCombat({ seed: 1, bandId: BAND, enemyId: 'enemy-tense-rehearsal' });
    for (let i = 0; i < 6; i++) endTurn(state);
    expect(state.phase).toBe('lost');
    expect(state.lastReward).toBeNull();
    expect(state.gold).toBe(0);
  });
});
