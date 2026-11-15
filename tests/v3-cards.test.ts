import { describe, expect, it } from 'vitest';
import { createCombat, playCard } from '../src/game/combat/engine';

const SEED = 20261116;

function make() {
  return createCombat({
    seed: SEED,
    bandId: 'b1',
    enemyId: 'enemy-practice-room',
    levels: { 'b1-a': 1, 'b1-b': 1, 'b1-c': 1, 'b1-d': 1, 'b1-e': 1 },
  });
}

function give(state: ReturnType<typeof make>, cardIds: string[]): void {
  state.hand = cardIds.map((cardId, index) => ({ uid: `t${index}`, cardId }));
}

describe('V3 卡牌效果', () => {
  it('即兴小调生成 2 张即兴音符，音符打出后进入消耗区', () => {
    const state = make();
    give(state, ['card-v3-improv']);
    expect(playCard(state, 't0').ok).toBe(true);
    const notes = state.hand.filter((card) => card.cardId === 'card-improv-note');
    expect(notes).toHaveLength(2);
    expect(playCard(state, notes[0]!.uid).ok).toBe(true);
    expect(state.exhaust.some((card) => card.cardId === 'card-improv-note')).toBe(true);
  });

  it('气势使红色牌每层 +4 固定分', () => {
    const state = make();
    give(state, ['card-v3-anthem', 'card-basic-play']);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.morale).toBe(2);
    const before = state.scoreCard;
    expect(playCard(state, 't1').ok).toBe(true);
    expect(state.scoreCard - before).toBe(16);
  });

  it('共鸣增幅消耗自身并让气势翻倍', () => {
    const state = make();
    state.morale = 2;
    state.backstage = [{ uid: 'b0', cardId: 'card-basic-play' }];
    give(state, ['card-v3-limitbreak']);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.morale).toBe(4);
    expect(state.exhaust.some((card) => card.cardId === 'card-v3-limitbreak')).toBe(true);
  });

  it('无限回响消耗自身并把弃牌堆洗回抽牌堆', () => {
    const state = make();
    give(state, ['card-v3-echo']);
    state.discard = [{ uid: 'd0', cardId: 'card-basic-play' }];
    state.drawPile = [];
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.exhaust.some((card) => card.cardId === 'card-v3-echo')).toBe(true);
    expect(state.discard).toHaveLength(0);
    expect(state.hand).toHaveLength(1);
  });
});
