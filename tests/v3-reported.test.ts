import { describe, expect, it } from 'vitest';
import { createCombat, playCard } from '../src/game/combat/engine';

const SEED = 20261117;
const make = () => createCombat({ seed: SEED, bandId: 'b5', characterIds: ['b5-a', 'b5-b', 'b5-c', 'b5-d', 'b5-e'], enemyId: 'enemy-practice-room' });

describe('V3.2 实机反馈卡牌回归', () => {
  it('热身起势只弃置后台顶', () => {
    const state = make();
    state.hand = [{ uid: 't', cardId: 'card-v3-anthem' }];
    state.backstage = [{ uid: 'b', cardId: 'card-basic-play' }, { uid: 'a', cardId: 'card-basic-play' }];
    expect(playCard(state, 't').ok).toBe(true);
    expect(state.backstage[0]?.uid).toBe('b');
    expect(state.morale).toBe(3);
  });

  it('气势状态牌可以被后台费用弃置', () => {
    const state = make();
    state.hand = [{ uid: 'u', cardId: 'card-basic-boost' }];
    state.backstage = [{ uid: 'm', cardId: 'card-status-morale', layers: 3 }];
    state.morale = 3;
    expect(playCard(state, 'u').ok).toBe(true);
    expect(state.morale).toBe(0);
  });

  it('微弱的呐喊弃鹅卵石额外 +6', () => {
    const state = make();
    state.hand = [{ uid: 's', cardId: 'card-v3-tomori-shout' }, { uid: 'p', cardId: 'card-v3-pebble' }];
    playCard(state, 's', { discardUids: ['p'] });
    expect(state.scoreCard).toBeGreaterThanOrEqual(14);
  });
});
