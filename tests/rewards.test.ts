import { describe, expect, it } from 'vitest';
import { createCombat, earlyWinBonus, endTurn } from '../src/game/combat/engine';

const BAND = 'b1';

describe('提前达成目标的金币奖励', () => {
  it.each([
    [5, 50],
    [4, 40],
    [3, 30],
    [2, 20],
    [1, 10],
    [0, 0],
  ])('剩余 %i 回合 → +%i 金币', (remaining, gold) => {
    expect(earlyWinBonus(remaining, 'normal')).toBe(gold);
    expect(earlyWinBonus(remaining, 'elite')).toBe(gold);
    expect(earlyWinBonus(remaining, 'boss')).toBe(gold);
  });

  it('提前回合金币可超过 5 回合', () => {
    expect(earlyWinBonus(6, 'normal')).toBe(60);
    expect(earlyWinBonus(9, 'normal')).toBe(90);
  });

  it('普通敌人第 1 回合获胜：基础 20 + 提前 30', () => {
    const state = createCombat({ seed: 1, bandId: BAND, enemyId: 'enemy-practice-room' });
    state.scoreCard = 999;
    endTurn(state);
    expect(state.phase).toBe('won');
    expect(state.lastReward).toEqual({
      baseGold: 20,
      earlyBonus: 30,
      remainingTurns: 3,
      relicGold: 0,
      totalGold: 50,
    });
    expect(state.gold).toBe(50);
  });

  it('Boss 第 1 回合获胜同样享受提前奖励', () => {
    const state = createCombat({ seed: 1, bandId: BAND, enemyId: 'boss-conductor' });
    state.scoreCard = 9999;
    endTurn(state);
    expect(state.phase).toBe('won');
    expect(state.lastReward?.earlyBonus).toBe(50);
    expect(state.lastReward?.totalGold).toBe(110);
  });

  it('失败时不发金币', () => {
    const state = createCombat({ seed: 1, bandId: BAND, enemyId: 'enemy-tense-rehearsal' });
    for (let i = 0; i < 6; i++) endTurn(state);
    expect(state.phase).toBe('lost');
    expect(state.lastReward).toBeNull();
    expect(state.gold).toBe(0);
  });
});
