import { describe, expect, it } from 'vitest';
import { createCombat, playCard } from '../src/game/combat/engine';
import type { CombatState } from '../src/game/combat/types';

const CARD_ID = 'card-reward-continuous-accent';

function make(): CombatState {
  return createCombat({
    seed: 7,
    bandId: 'b1',
    characterIds: ['b1-a', 'b1-b', 'b1-c', 'b1-d', 'b1-e'],
    enemyId: 'enemy-practice-room',
    deckCardIds: ['card-basic-play', 'card-basic-play', 'card-basic-play'],
  });
}

function addProbe(state: CombatState): void {
  state.hand.push({ uid: 'probe', cardId: CARD_ID });
}

describe('条件卡触发统计', () => {
  it('条件不满足时记录 total=1, met=0', () => {
    const state = make();
    addProbe(state);
    expect(playCard(state, 'probe').ok).toBe(true);
    expect(state.conditionStats[CARD_ID]).toEqual({ total: 1, met: 0 });
  });

  it('条件满足时记录 met=1', () => {
    const state = make();
    addProbe(state);
    state.stats.cardsPlayed = 3;
    expect(playCard(state, 'probe').ok).toBe(true);
    expect(state.conditionStats[CARD_ID]).toEqual({ total: 1, met: 1 });
  });
});
