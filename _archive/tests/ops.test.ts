import { describe, expect, it } from 'vitest';
import { createCombat } from '../src/game/combat/engine';
import { exhaust, zoneOf } from '../src/game/combat/ops';
import type { CombatState } from '../src/game/combat/types';

function make(): CombatState {
  return createCombat({
    seed: 1,
    bandId: 'b1',
    enemyId: 'enemy-practice-room',
    deckCardIds: ['card-basic-play'],
  });
}

describe('CardOps 区域移动', () => {
  it('能查到牌所在区域', () => {
    const state = make();
    state.hand = [{ uid: 'h1', cardId: 'card-basic-play' }];
    state.discard = [{ uid: 'd1', cardId: 'card-basic-play' }];
    expect(zoneOf(state, 'h1')).toBe('hand');
    expect(zoneOf(state, 'd1')).toBe('discard');
    expect(zoneOf(state, 'none')).toBeNull();
  });

  it('消耗后进入 exhaust 且只出现一次', () => {
    const state = make();
    state.hand = [{ uid: 'h1', cardId: 'card-basic-play' }];
    expect(exhaust(state, 'h1')).toBe(true);
    expect(zoneOf(state, 'h1')).toBe('exhaust');
    expect(state.exhaust).toHaveLength(1);
    expect(exhaust(state, 'h1')).toBe(false);
  });
});
