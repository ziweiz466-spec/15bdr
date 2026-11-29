import { describe, expect, it } from 'vitest';
import { createCombat, endTurn, playCard } from '../src/game/combat/engine';

function make() {
  return createCombat({
    seed: 3,
    bandId: 'b5',
    enemyId: 'enemy-practice-room',
    levels: {},
  });
}

function give(state: ReturnType<typeof make>, cardIds: string[]): void {
  state.hand = cardIds.map((cardId, index) => ({ uid: `s${index}`, cardId }));
}

describe('V3 状态牌', () => {
  it('约定投入后台后倒计时，归零消耗并结算倍率与创可贴', () => {
    const state = make();
    give(state, ['card-v3-tomori-promise', 'card-basic-play', 'card-basic-play']);
    const result = playCard(state, 's0');
    expect(result.ok).toBe(true);
    const promise = state.backstage.find((card) => card.cardId === 'card-v3-tomori-promise');
    expect(promise?.countdown).toBe(3);

    endTurn(state);
    endTurn(state);
    endTurn(state);

    expect(state.exhaust.some((card) => card.cardId === 'card-v3-tomori-promise')).toBe(true);
    expect(state.backstage.filter((card) => card.cardId === 'card-v3-tomori-bandage')).toHaveLength(2);
  });

  it('状态牌不能被普通后台费用解放', () => {
    const state = make();
    state.backstage = [
      { uid: 'b0', cardId: 'card-v3-tomori-promise', countdown: 3 },
      { uid: 'b1', cardId: 'card-basic-play' },
    ];
    give(state, ['card-basic-boost']);
    expect(playCard(state, 's0').ok).toBe(true);
    expect(state.backstage.some((card) => card.uid === 'b0')).toBe(true);
    expect(state.backstage.some((card) => card.uid === 'b1')).toBe(false);
  });
});
