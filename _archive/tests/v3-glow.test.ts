import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { cardConditionGlow, characterConditionGlow, createCombat } from '../src/game/combat/engine';

function make(levels: Record<string, number> = {}) {
  return createCombat({
    seed: 20261116,
    bandId: 'b5',
    enemyId: 'enemy-practice-room',
    characterIds: ['b5-a', 'b5-c', 'b5-b', 'b5-d', 'b5-e'],
    levels,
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

describe('角色条件流光状态机', () => {
  it('爱音 0 级、非 3 号位或结算阶段都不亮', () => {
    const level0 = make();
    level0.characterIds = ['b5-a', 'b5-c', 'b5-b', 'b5-d', 'b5-e'];
    expect(characterConditionGlow(level0, 'b5-b', 2)).toBe(false);

    const state = make({ 'b5-b': 1 });
    state.characterIds = ['b5-a', 'b5-c', 'b5-b', 'b5-d', 'b5-e'];
    expect(characterConditionGlow(state, 'b5-b', 2)).toBe(true);
    expect(characterConditionGlow(state, 'b5-b', 1)).toBe(false);
    state.phase = 'settling';
    expect(characterConditionGlow(state, 'b5-b', 2)).toBe(false);
  });

  it('立希第 3 张可用时亮，触发后熄灭', () => {
    const state = make({ 'b5-d': 1 });
    state.stats.cardsPlayed = 2;
    expect(characterConditionGlow(state, 'b5-d', 3)).toBe(true);
    state.onceFlags['passive-b5-d-lv1'] = true;
    expect(characterConditionGlow(state, 'b5-d', 3)).toBe(false);
  });

  it('灯的弃牌生石次数用完后不再亮', () => {
    const state = make({ 'b5-a': 1 });
    state.hand = [{ uid: 'stone', cardId: 'card-v3-pebble', upgraded: false }];
    expect(characterConditionGlow(state, 'b5-a', 0)).toBe(true);
    state.onceFlags['passive-b5-a-discard'] = true;
    expect(characterConditionGlow(state, 'b5-a', 0)).toBe(false);
  });

  it('素世只在 LV3 且普通后台 3 张时亮', () => {
    const cards = content.cards.filter((item) => !item.statusCard && !item.statusMorale).slice(0, 3);
    const state = make({ 'b5-c': 1 });
    state.backstage = cards.map((item, index) => ({ uid: `b${index}`, cardId: item.id, upgraded: false }));
    expect(characterConditionGlow(state, 'b5-c', 1)).toBe(false);

    state.levels['b5-c'] = 3;
    expect(characterConditionGlow(state, 'b5-c', 1)).toBe(true);
    state.phase = 'settling';
    expect(characterConditionGlow(state, 'b5-c', 1)).toBe(false);
  });

  it('乐奈可用次数耗尽后熄灭', () => {
    const red = content.cards.find((item) => item.color === 'red' && !item.statusCard);
    if (!red) throw new Error('missing red card');
    const state = make({ 'b5-e': 1 });
    state.hand = [{ uid: 'red', cardId: red.id, upgraded: false }];
    expect(characterConditionGlow(state, 'b5-e', 4)).toBe(true);
    state.triggerCounts ??= {};
    state.onceFlags['passive-b5-e-lv1'] = true;
    expect(characterConditionGlow(state, 'b5-e', 4)).toBe(false);
  });
});
