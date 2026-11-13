import { describe, expect, it } from 'vitest';
import { createCombat, endTurn, exhaustCard, copyCardToDrawPile, playCard } from '../src/game/combat/engine';
import type { CardInstance, CombatState } from '../src/game/combat/types';

const SEED = 20261114;

function make(): CombatState {
  return createCombat({
    seed: SEED,
    bandId: 'b1',
    enemyId: 'enemy-practice-room',
    levels: { 'b1-a': 1, 'b1-b': 1, 'b1-c': 1, 'b1-d': 1, 'b1-e': 1 },
  });
}

function giveHand(state: CombatState, cards: string[]): void {
  state.hand = cards.map((cardId, index) => ({ uid: `t${index}`, cardId }));
}

describe('GameEvent 事件流（M2.4）', () => {
  it('开场按顺序记录 turnStart 与抽牌事件', () => {
    const state = make();
    expect(state.gameEvents[0]?.type).toBe('turnStart');
    const draws = state.gameEvents.filter((event) => event.type === 'draw');
    expect(draws.length).toBe(5);
    const seqs = state.gameEvents.map((event) => event.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
  });

  it('出牌、弃牌与结算按发生顺序追加', () => {
    const state = make();
    giveHand(state, ['card-basic-play', 'card-basic-schedule']);
    playCard(state, 't0');
    expect(state.gameEvents.some((event) => event.type === 'cardPlayed' && event.cardId === 'card-basic-play')).toBe(true);
    endTurn(state);
    const types = state.gameEvents.map((event) => event.type);
    expect(types.indexOf('turnEnd')).toBeGreaterThan(types.indexOf('cardPlayed'));
    expect(types.indexOf('settle')).toBeGreaterThan(types.indexOf('turnEnd'));
    const settle = state.gameEvents.find((event) => event.type === 'settle');
    expect(settle?.data?.totalScore).toBe(state.totalScore);
  });

  it('消耗与后台移动记录到事件流', () => {
    const state = make();
    giveHand(state, ['card-basic-play', 'card-basic-invest']);
    playCard(state, 't1', { moveUids: ['t0'] });
    expect(state.gameEvents.some((event) => event.type === 'backstageEntered')).toBe(true);
    const played = state.discard[0] as CardInstance;
    exhaustCard(state, played.uid);
    expect(state.gameEvents.some((event) => event.type === 'exhaust')).toBe(true);
  });

  it('复制品进入抽牌堆且不能被再次复制', () => {
    const state = make();
    giveHand(state, ['card-basic-play', 'card-basic-invest']);
    const source = state.hand[0] as CardInstance;
    const copy = copyCardToDrawPile(state, source.uid);
    expect(copy).not.toBeNull();
    expect(copy?.createdInBattle).toBe(true);
    expect(state.drawPile.some((card) => card.uid === copy?.uid)).toBe(true);
    expect(state.gameEvents.some((event) => event.type === 'cardCopied')).toBe(true);
    expect(copyCardToDrawPile(state, copy?.uid ?? '')).toBeNull();
  });
});
