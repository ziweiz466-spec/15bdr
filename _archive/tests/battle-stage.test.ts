import { describe, expect, it } from 'vitest';
import { createCombat } from '../src/game/combat/engine';
import { content } from '../src/content';

function make(relics: string[] = []) {
  return createCombat({
    seed: 101,
    bandId: 'b1',
    enemyId: 'enemy-practice-room',
    deckCardIds: Array.from({ length: 10 }, () => 'card-basic-play'),
    relics,
  });
}

describe('战斗角色区数据快照', () => {
  it('开战时记录每名角色的初始基础分', () => {
    const state = make();
    for (const id of state.characterIds) {
      const char = content.characters.find((c) => c.id === id)!;
      expect(state.baseScoreInitial?.[id]).toBe(
        char.baseScore + (state.levels[id] ?? 0) + (state.heroBonus[id] ?? 0),
      );
    }
  });

  it('指挥棒固定 5 号位并计入该席位基础分', () => {
    const state = make(['relic-baton']);
    expect(state.lockedSeats).toEqual([4]);
    const fifth = state.characterIds[4]!;
    const char = content.characters.find((c) => c.id === fifth)!;
    expect(state.heroBonus[fifth]).toBe(20);
    expect(state.baseScoreInitial?.[fifth]).toBe(char.baseScore + (state.levels[fifth] ?? 0) + 20);
  });
});
