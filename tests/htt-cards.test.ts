import { describe, expect, it } from 'vitest';
import { createCombat, playCard } from '../src/game/combat/engine';

const SEED = 20261118;

function make() {
  return createCombat({
    seed: SEED,
    bandId: 'b8',
    characterIds: ['b8-a', 'b8-b', 'b8-c', 'b8-d', 'b8-e'],
    enemyId: 'enemy-practice-room',
    levels: {},
  });
}

function give(state: ReturnType<typeof make>, cardIds: string[]): void {
  state.hand = cardIds.map((cardId, index) => ({ uid: `t${index}`, cardId }));
}

describe('HTT 精确效果', () => {
  it('全色卡触发额外固定分并授予下一张全色', () => {
    const state = make();
    give(state, ['card-b8-a-4', 'card-basic-play']);
    state.allColorUids = ['t0'];
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.scoreCard).toBe(14);
    expect(state.nextAllColor).toBe(true);
  });

  it('第 1 张额外 +8，后续不触发', () => {
    const state = make();
    give(state, ['card-b8-b-1', 'card-basic-play']);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.scoreCard).toBe(16);

    give(state, ['card-b8-b-1', 'card-basic-play']);
    state.scoreCard = 0;
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.scoreCard).toBe(8);
  });

  it('其余手牌数计次时排除打出的自身，最多 4 次', () => {
    const state = make();
    state.backstage = [{ uid: 'b0', cardId: 'card-basic-play' }];
    give(state, [
      'card-b8-b-6',
      'card-basic-play',
      'card-basic-play',
      'card-basic-play',
      'card-basic-play',
    ]);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.scoreCard).toBe(30);
  });

  it('抽牌堆顶放入后台底，并生成豪华茶点', () => {
    const state = make();
    give(state, ['card-b8-c-1']);
    state.drawPile = [{ uid: 'd0', cardId: 'card-basic-play' }];
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.hand.some((card) => card.cardId === 'card-b8-c-tea')).toBe(true);
    expect(state.backstage.at(-1)?.uid).toBe('d0');
  });

  it('复制手牌中的爬格子练习', () => {
    const state = make();
    give(state, ['card-b8-d-4', 'card-b8-d-1']);
    state.drawPile = [{ uid: 'd0', cardId: 'card-basic-play' }];
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.hand.filter((card) => card.cardId === 'card-b8-d-1')).toHaveLength(2);
  });

  it('后台空时获得独立倍率', () => {
    const state = make();
    state.backstage = [{ uid: 'b0', cardId: 'card-basic-play' }];
    give(state, ['card-b8-e-6']);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(state.scoreCard).toBe(18);
    expect(state.multipliers).toContain(1.5);
  });

  it('费用移动手牌后按后台数量增长基础倍率', () => {
    const state = make();
    give(state, ['card-b8-e-1', 'card-basic-play']);
    expect(playCard(state, 't0', { costUids: ['t1'] }).ok).toBe(true);
    expect(state.baseMultiplier).toBeCloseTo(1.25);
  });
});
