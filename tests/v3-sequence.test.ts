import { describe, expect, it } from 'vitest';
import { createCombat, playCard, previewPlayDelta, resolvePendingDiscard } from '../src/game/combat/engine';

function make() {
  return createCombat({
    seed: 20261116,
    bandId: 'b1',
    enemyId: 'enemy-practice-room',
    levels: { 'b1-a': 1, 'b1-b': 1, 'b1-c': 1, 'b1-d': 1, 'b1-e': 1 },
  });
}

describe('V3 卡牌行为顺序', () => {
  it('打出前可预览本次得分变化', () => {
    const state = make();
    state.hand = [{ uid: 'p0', cardId: 'card-basic-play' }];
    expect(previewPlayDelta(state, 'p0')).toBe(8);
  });

  it('先弃后抽：清嗓弃掉旧牌，再从牌堆抽新牌', () => {
    const state = make();
    state.hand = [
      { uid: 'c0', cardId: 'pool-009' },
      { uid: 'c1', cardId: 'card-basic-play' },
      { uid: 'c2', cardId: 'card-basic-play' },
    ];
    state.drawPile = [{ uid: 'd0', cardId: 'card-basic-boost' }];
    expect(playCard(state, 'c0', { deferDiscard: true }).ok).toBe(true);
    expect(state.pendingDiscard).toBe(1);
    expect(state.hand).toHaveLength(2);
    resolvePendingDiscard(state, ['c1']);
    expect(state.hand).toHaveLength(2);
    expect(state.hand.some((card) => card.uid === 'd0')).toBe(true);
    expect(state.pendingDiscard).toBe(0);
  });

  it('先抽后弃：伦敦跑路经验先把手牌补到 4 张，再要求弃 1', () => {
    const state = make();
    state.hand = [
      { uid: 'c0', cardId: 'card-v3-anon-london' },
      { uid: 'c1', cardId: 'card-basic-play' },
    ];
    state.drawPile = [
      { uid: 'd0', cardId: 'card-basic-play' },
      { uid: 'd1', cardId: 'card-basic-boost' },
    ];
    expect(playCard(state, 'c0', { deferDiscard: true }).ok).toBe(true);
    expect(state.hand).toHaveLength(3);
    expect(state.pendingDiscard).toBe(1);
    resolvePendingDiscard(state, ['c1']);
    expect(state.hand).toHaveLength(2);
    expect(state.hand.some((card) => card.uid === 'd1')).toBe(true);
  });

  it('弃、加分、条件抽牌按描述顺序执行', () => {
    const state = make();
    state.hand = [
      { uid: 'c0', cardId: 'card-v3-taki-what' },
      { uid: 'c1', cardId: 'card-basic-play' },
    ];
    state.drawPile = [{ uid: 'd0', cardId: 'card-basic-play' }];
    state.stats.cardsPlayed = 1;
    const before = state.scoreCard;
    expect(playCard(state, 'c0', { deferDiscard: true }).ok).toBe(true);
    expect(state.pendingDiscard).toBe(1);
    resolvePendingDiscard(state, ['c1']);
    expect(state.scoreCard - before).toBe(12);
    expect(state.hand.some((card) => card.uid === 'd0')).toBe(true);
  });
});
