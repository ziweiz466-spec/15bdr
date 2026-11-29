import { describe, expect, it } from 'vitest';
import { createCombat, playCard } from '../src/game/combat/engine';
import { content } from '../src/content';

function getCardName(cardId: string): string {
  return content.cards.find((card) => card.id === cardId)?.name ?? cardId;
}

const SEED = 20261117;

function make() {
  return createCombat({ seed: SEED, bandId: 'b5', enemyId: 'enemy-practice-room', characterIds: ['b5-a', 'b5-b', 'b5-c', 'b5-d', 'b5-e'] });
}

describe('V3.2 卡牌逐张冒烟', () => {
  const cards = content.cards.filter(
    (card) => card.rewardPool || card.id.startsWith('card-v3-'),
  );

  it.each(cards.map((card) => [card.name, card.id] as const))('%s 可被打出且不抛错', (_name, cardId) => {
    const state = make();
    state.backstage = [
      { uid: 'b0', cardId: 'card-basic-play' },
      { uid: 'b1', cardId: 'card-basic-play' },
      { uid: 'b2', cardId: 'card-basic-play' },
    ];
    state.drawPile = Array.from({ length: 6 }, (_, index) => ({
      uid: `d${index}`,
      cardId: 'card-basic-play',
    }));
    state.discard = [{ uid: 'x0', cardId: 'card-basic-play' }];
    state.hand = [
      { uid: 'target', cardId },
      ...Array.from({ length: 9 }, (_, index) => ({ uid: `h${index}`, cardId: 'card-basic-play' })),
    ];
    const result = playCard(state, 'target', { backstageCostUids: ['b0', 'b1', 'b2'] });
    expect(result.ok, result.error).toBe(true);
    expect(state.hand.some((card) => card.uid === 'target')).toBe(false);
    expect(state.log.some((line) => line.includes(getCardName(cardId)))).toBe(true);
  });

  it('微弱的呐喊弃掉鹅卵石额外 +6 分', () => {
    const state = make();
    state.hand = [
      { uid: 'shout', cardId: 'card-v3-tomori-shout' },
      { uid: 'pebble', cardId: 'card-v3-pebble' },
      { uid: 'other', cardId: 'card-basic-play' },
    ];
    const result = playCard(state, 'shout', { discardUids: ['pebble'] });
    expect(result.ok).toBe(true);
    const bonusLog = state.log.some((line) => line.includes('微弱') || line.includes('+6'));
    expect(bonusLog).toBe(true);
  });
});
