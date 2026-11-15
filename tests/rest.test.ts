import { describe, expect, it } from 'vitest';
import { createCombat, playCard, resolvePendingMove } from '../src/game/combat/engine';
import { createRun } from '../src/game/run/run';
import {
  chooseRestAction,
  closeRest,
  resolveRestCard,
  resolveRestCharacter,
  startRest,
  upgradableCards,
} from '../src/game/run/rest';
import type { MapNode } from '../src/game/run/map';

const REST_NODE: MapNode = {
  id: 'node-rest',
  layer: 3,
  column: 1,
  kind: 'rest',
  enemyId: '',
  next: [],
};

const TEAM = ['b1-a', 'b1-b', 'b1-c', 'b1-d', 'b1-e'];

function run() {
  return createRun({ seed: 21, bandId: 'b1' });
}

describe('休整点', () => {
  it('进入休整、特训一名角色获得经验并回到地图', () => {
    const state = run();
    startRest(state, REST_NODE);
    expect(state.phase).toBe('rest');
    const charId = state.characterIds[0]!;
    expect(chooseRestAction(state, 'train').ok).toBe(true);
    expect(state.rest?.stage).toBe('pickCharacter');
    expect(resolveRestCharacter(state, charId).ok).toBe(true);
    expect(state.charExp[charId]).toBe(1);
    expect(state.levels[charId]).toBe(1);
    closeRest(state);
    expect(state.phase).toBe('map');
    expect(state.rest).toBeNull();
  });

  it('强化一张卡实例，同一张卡不能重复强化', () => {
    const state = run();
    startRest(state, REST_NODE);
    expect(chooseRestAction(state, 'upgrade').ok).toBe(true);
    expect(state.rest?.stage).toBe('pickCard');
    const ref = upgradableCards(state)[0]!;
    expect(resolveRestCard(state, ref.uid).ok).toBe(true);
    expect(state.deck.find((entry) => entry.uid === ref.uid)?.upgraded).toBe(true);
    expect(upgradableCards(state).some((entry) => entry.uid === ref.uid)).toBe(false);
    expect(upgradableCards(state).length).toBe(state.deck.length - 1);
  });

  it('休整点只允许选一次行动', () => {
    const state = run();
    startRest(state, REST_NODE);
    chooseRestAction(state, 'train');
    const again = chooseRestAction(state, 'upgrade');
    expect(again.ok).toBe(false);
  });
});

describe('卡牌强化在战斗中生效', () => {
  function combat(cardId: string, upgraded: string[] = [], deck = Array.from({ length: 12 }, () => cardId)) {
    return createCombat({
      bandId: 'b1',
      characterIds: [...TEAM],
      enemyId: 'enemy-practice-room',
      seed: 5,
      deckCardIds: deck,
      upgradedCardIds: upgraded,
    });
  }

  it('实例强化只影响被强化的那一张，同名复制卡不受影响', () => {
    const deck = [
      { uid: 'u1', cardId: 'card-basic-play', upgraded: true },
      { uid: 'u2', cardId: 'card-basic-play' },
      { uid: 'u3', cardId: 'card-basic-play' },
      { uid: 'u4', cardId: 'card-basic-play' },
      { uid: 'u5', cardId: 'card-basic-play' },
      { uid: 'u6', cardId: 'card-basic-play' },
    ];
    const state = createCombat({
      bandId: 'b1',
      characterIds: [...TEAM],
      enemyId: 'enemy-practice-room',
      seed: 7,
      deck,
      drawPerTurn: 6,
    });
    const upgraded = state.hand.find((item) => item.uid === 'u1')!;
    expect(playCard(state, upgraded.uid).ok).toBe(true);
    expect(state.scoreCard).toBe(11);
    const plain = state.hand.find((item) => item.cardId === 'card-basic-play')!;
    expect(playCard(state, plain.uid).ok).toBe(true);
    expect(state.scoreCard).toBe(19);
  });

  it('红色卡强化：固定分 +3', () => {
    const state = combat('card-basic-play', ['card-basic-play']);
    const before = state.hand.length;
    const card = state.hand.find((item) => item.cardId === 'card-basic-play')!;
    expect(playCard(state, card.uid).ok).toBe(true);
    expect(state.scoreCard).toBe(11);
    expect(state.hand.length).toBe(before - 1);
  });

  it('黄色卡强化：基础倍率额外 +0.1', () => {
    const state = combat('card-basic-boost', ['card-basic-boost'], Array.from({ length: 12 }, (_, i) => (i < 6 ? 'card-basic-invest' : 'card-basic-boost')));
    const invest = state.hand.find((item) => item.cardId === 'card-basic-invest')!;
    expect(playCard(state, invest.uid).ok).toBe(true);
    resolvePendingMove(state, state.hand[0]!.uid);
    const card = state.hand.find((item) => item.cardId === 'card-basic-boost')!;
    expect(playCard(state, card.uid).ok).toBe(true);
    expect(state.baseMultiplier).toBeCloseTo(1.45, 5);
  });

  it('蓝色卡强化：额外抽 1 张', () => {
    const state = combat('card-basic-schedule', ['card-basic-schedule']);
    const card = state.hand.find((item) => item.cardId === 'card-basic-schedule')!;
    const handBefore = state.hand.length;
    expect(playCard(state, card.uid, { deferDiscard: true }).ok).toBe(true);
    // 抽 2 + 强化额外 1 = 3 张；打出本身 -1，弃牌待处理。
    expect(state.hand.length).toBe(handBefore - 1 + 3);
    expect(state.pendingDiscard).not.toBeNull();
  });
});
