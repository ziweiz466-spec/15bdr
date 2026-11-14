import { describe, expect, it } from 'vitest';
import { createCombat, endTurn, playCard } from '../src/game/combat/engine';
import type { CombatState } from '../src/game/combat/types';

function makeState(cards: string[]): CombatState {
  return createCombat({
    seed: 11,
    bandId: 'b1',
    enemyId: 'enemy-practice-room',
    deckCardIds: cards,
  });
}

function putInHand(state: CombatState, cardId: string, uid: string): void {
  state.hand.push({ uid, cardId });
}

describe('关键词：保留 / 装备', () => {
  it('保留牌在回合结束时留在手牌', () => {
    const state = makeState(['card-basic-play']);
    putInHand(state, 'card-keyword-retain-tone', 'retain-1');
    const before = state.hand.length;
    endTurn(state);
    expect(state.turn).toBe(2);
    expect(state.hand.some((card) => card.uid === 'retain-1')).toBe(true);
    expect(state.hand.length).toBe(before);
  });

  it('装备牌打出后进入后台，并在回合开始抽 1 张', () => {
    const state = makeState(Array.from({ length: 12 }, () => 'card-basic-play'));
    putInHand(state, 'card-keyword-equip-metronome', 'equip-1');
    expect(playCard(state, 'equip-1').ok).toBe(true);
    expect(state.backstage.some((card) => card.uid === 'equip-1')).toBe(true);

    endTurn(state);
    expect(state.turn).toBe(2);
    expect(state.hand).toHaveLength(6);
  });

  it('装备在结算时提供基础倍率', () => {
    const state = makeState(['card-basic-play']);
    putInHand(state, 'card-keyword-equip-headphone', 'equip-2');
    expect(playCard(state, 'equip-2').ok).toBe(true);
    endTurn(state);
    expect(state.lastBreakdown?.baseMultiplier).toBeCloseTo(1.05, 5);
  });

  it('装备在有牌离开后台时提供固定分', () => {
    const state = makeState(Array.from({ length: 12 }, () => 'pool-017'));
    state.backstage.push({ uid: 'pedal', cardId: 'card-keyword-equip-pedal' });
    state.backstage.push({ uid: 'dummy', cardId: 'card-basic-play' });
    const release = state.hand.find((card) => card.cardId === 'pool-017')!;
    playCard(state, release.uid);
    expect(state.scoreCard).toBeGreaterThanOrEqual(4);
    expect(state.backstage.some((card) => card.uid === 'pedal')).toBe(true);
    expect(state.backstage.some((card) => card.uid === 'dummy')).toBe(false);
  });
});
