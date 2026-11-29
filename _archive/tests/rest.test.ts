import { describe, expect, it } from 'vitest';
import { createRun } from '../src/game/run/run';
import {
  cancelRestPick,
  chooseRestAction,
  closeRest,
  removableCards,
  resolveRestCard,
  resolveRestCharacter,
  startRest,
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

  it('移除一张非基础牌，卡组减少且不能重复移除', () => {
    const state = run();
    state.deck.push({ uid: 'extra-1', cardId: 'card-v3-tomori-diary' });
    startRest(state, REST_NODE);
    expect(chooseRestAction(state, 'remove').ok).toBe(true);
    expect(state.rest?.stage).toBe('pickCard');
    const ref = removableCards(state).find((entry) => entry.uid === 'extra-1')!;
    const size = state.deck.length;
    expect(resolveRestCard(state, ref.uid).ok).toBe(true);
    expect(state.deck.length).toBe(size - 1);
    expect(state.deck.some((entry) => entry.uid === ref.uid)).toBe(false);
  });

  it('休整点只允许选一次行动', () => {
    const state = run();
    startRest(state, REST_NODE);
    chooseRestAction(state, 'train');
    const again = chooseRestAction(state, 'remove');
    expect(again.ok).toBe(false);
  });

  it('选牌阶段可以取消并回到行动选择', () => {
    const state = run();
    startRest(state, REST_NODE);
    expect(chooseRestAction(state, 'remove').ok).toBe(true);
    expect(state.rest?.stage).toBe('pickCard');
    cancelRestPick(state);
    expect(state.rest?.stage).toBe('choice');
    expect(state.rest?.action).toBeNull();
    expect(state.deck.length).toBe(10);
  });
});
