import { describe, expect, it } from 'vitest';
import { createCombat, playCard } from '../src/game/combat/engine';

const SEED = 20261117;

function make(enemyId: string, levels?: Record<string, number>) {
  return createCombat({ seed: SEED, bandId: 'b5', enemyId, levels });
}

describe('V3 演出事件', () => {
  it('出牌后推入计分快照', () => {
    const state = make('enemy-practice-room');
    state.hand = [{ uid: 'a', cardId: 'card-basic-play' }, { uid: 'b', cardId: 'card-basic-play' }];
    playCard(state, 'a');
    expect(state.presentation?.some((event) => event.kind === 'SCORE_DELTA')).toBe(true);
  });

  it('虎先锋同色弹反推入敌人事件', () => {
    const state = make('enemy-tiger');
    state.hand = [
      { uid: 'a', cardId: 'card-basic-play' },
      { uid: 'b', cardId: 'card-basic-play' },
    ];
    playCard(state, 'a');
    playCard(state, 'b');
    const trigger = state.presentation?.find((event) => event.kind === 'ENEMY_TRIGGER');
    expect(trigger && trigger.kind === 'ENEMY_TRIGGER' ? trigger.ruleTitle : '').toBe('铜头铁臂');
  });

  it('温迪首个出牌推入强制入后台', () => {
    const state = make('enemy-wendy');
    state.hand = [{ uid: 'a', cardId: 'card-basic-play' }, { uid: 'b', cardId: 'card-basic-play' }];
    playCard(state, 'a');
    const move = state.presentation?.find((event) => event.kind === 'CARD_FORCE_MOVE');
    expect(move && move.kind === 'CARD_FORCE_MOVE' ? move.direction : '').toBe('TO_BACKSTAGE');
  });

  it('耄耋在弃牌时推入强制弃置事件', () => {
    const state = make('enemy-cat');
    state.backstage = [{ uid: 'bg', cardId: 'card-basic-play' }];
    state.hand = [
      { uid: 'a', cardId: 'card-basic-boost' },
      { uid: 'b', cardId: 'card-basic-play' },
    ];
    playCard(state, 'a', { backstageCostUids: ['bg'] });
    const move = state.presentation?.find((event) => event.kind === 'CARD_FORCE_MOVE');
    expect(move && move.kind === 'CARD_FORCE_MOVE' ? move.sourceLabel : '').toContain('耄耋');
  });

  it('乐奈自动打出牌推入 CARD_AUTO_PLAY', () => {
    const state = make('enemy-practice-room', { 'b5-e': 1 });
    state.hand = [
      { uid: 'red', cardId: 'card-basic-play' },
      { uid: 'x', cardId: 'card-basic-play' },
    ];
    state.drawPile = [{ uid: 'top', cardId: 'card-basic-play' }];
    playCard(state, 'red');
    const auto = state.presentation?.find((event) => event.kind === 'CARD_AUTO_PLAY');
    expect(auto && auto.kind === 'CARD_AUTO_PLAY' ? auto.cardId : '').toBe('card-basic-play');
  });
});
