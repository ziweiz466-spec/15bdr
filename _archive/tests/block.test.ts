import { describe, expect, it } from 'vitest';
import { createCombat, playBlockReason } from '../src/game/combat/engine';

const TEAM = ['b1-a', 'b1-b', 'b1-c', 'b1-d', 'b1-e'];

function combat(deck: string[]) {
  return createCombat({
    bandId: 'b1',
    characterIds: [...TEAM],
    enemyId: 'enemy-practice-room',
    seed: 3,
    deckCardIds: deck,
  });
}

describe('不可出牌原因', () => {
  it('可打出的牌返回 null', () => {
    const state = combat(Array.from({ length: 8 }, () => 'card-basic-play'));
    const card = state.hand[0]!;
    expect(playBlockReason(state, card.uid)).toBeNull();
  });

  it('费用牌在后台为空时给出原因', () => {
    const state = combat(Array.from({ length: 8 }, () => 'card-basic-boost'));
    const card = state.hand[0]!;
    expect(playBlockReason(state, card.uid)).toContain('后台');
  });

  it('诅咒牌不能打出', () => {
    const state = combat(Array.from({ length: 8 }, () => 'card-misbeat'));
    const card = state.hand[0]!;
    expect(playBlockReason(state, card.uid)).toContain('诅咒');
  });

  it('费用牌在其他手牌不足时给出数量或允许', () => {
    const state = combat(['card-basic-invest', 'card-basic-play']);
    const card = state.hand.find((item) => item.cardId === 'card-basic-invest');
    if (!card) return;
    const reason = playBlockReason(state, card.uid);
    expect(reason === null || reason.includes('手牌')).toBe(true);
  });
});
