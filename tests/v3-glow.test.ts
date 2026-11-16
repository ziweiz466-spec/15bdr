import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { cardConditionGlow, createCombat } from '../src/game/combat/engine';

function make() {
  return createCombat({
    seed: 20261116,
    bandId: 'b5',
    enemyId: 'enemy-practice-room',
    characterIds: ['b5-a', 'b5-b', 'b5-c', 'b5-d', 'b5-e'],
  });
}

function def(id: string) {
  const found = content.cards.find((card) => card.id === id);
  if (!found) throw new Error(`missing card ${id}`);
  return found;
}

describe('条件触发高光', () => {
  it('爱音第一手抢镜只在第 1 张时发亮', () => {
    const state = make();
    state.stats.cardsPlayed = 0;
    expect(cardConditionGlow(state, def('card-v3-anon-first'))).toBe(true);
    state.stats.cardsPlayed = 1;
    expect(cardConditionGlow(state, def('card-v3-anon-first'))).toBe(false);
  });

  it('立希强力重鼓只在第 3 张时发亮', () => {
    const state = make();
    state.stats.cardsPlayed = 2;
    expect(cardConditionGlow(state, def('card-v3-taki-drum'))).toBe(true);
    state.stats.cardsPlayed = 3;
    expect(cardConditionGlow(state, def('card-v3-taki-drum'))).toBe(false);
  });

  it('没有条件效果的牌不发光', () => {
    const state = make();
    expect(cardConditionGlow(state, def('card-basic-play'))).toBe(false);
  });
});
