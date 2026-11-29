import { describe, expect, it } from 'vitest';
import { createCombat, playCard, resolvePendingMove } from '../src/game/combat/engine';
import type { CombatState } from '../src/game/combat/types';

function playThenResolve(): CombatState {
  const state = createCombat({
    seed: 11,
    bandId: 'b6',
    enemyId: 'enemy-practice-room',
    deckCardIds: Array.from({ length: 8 }, () => 'lv2-b6-a-3'),
  });
  const card = state.hand[0];
  if (!card) throw new Error('hand empty');
  const result = playCard(state, card.uid);
  expect(result.ok).toBe(true);
  return state;
}

describe('卡面效果顺序', () => {
  it('置入后台后的抽牌必须等待选择完成', () => {
    const state = playThenResolve();
    expect(state.pendingMove).toBe(2);
    const handBeforeChoice = state.hand.length;

    const first = state.hand[0];
    if (!first) throw new Error('hand empty');
    expect(resolvePendingMove(state, first.uid)).toBe(true);
    expect(state.pendingMove).toBe(1);
    // 选择尚未结束，抽牌效果不能提前执行。
    expect(state.hand.length).toBe(handBeforeChoice - 1);

    const second = state.hand[0];
    if (!second) throw new Error('hand empty');
    expect(resolvePendingMove(state, second.uid)).toBe(true);
    expect(state.pendingMove).toBe(0);
    expect(state.hand.length).toBe(handBeforeChoice - 2 + 1);
  });

  it('效果全部完成后才把牌放进弃牌堆', () => {
    const state = playThenResolve();
    const first = state.hand[0];
    if (!first) throw new Error('hand empty');
    expect(state.discard.some((card) => card.cardId === 'lv2-b6-a-3')).toBe(false);
    resolvePendingMove(state, first.uid);
    expect(state.discard.some((card) => card.cardId === 'lv2-b6-a-3')).toBe(false);
    const second = state.hand[0];
    if (!second) throw new Error('hand empty');
    resolvePendingMove(state, second.uid);
    expect(state.discard.some((card) => card.cardId === 'lv2-b6-a-3')).toBe(true);
  });
});
