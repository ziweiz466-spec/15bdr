import { describe, expect, it } from 'vitest';
import { createCombat, playCard } from '../src/game/combat/engine';

const SEED = 20261117;

function make(enemyId: string) {
  return createCombat({ seed: SEED, bandId: 'b1', enemyId });
}

function give(state: ReturnType<typeof make>, cardIds: string[]): void {
  state.hand = cardIds.map((cardId, index) => ({ uid: `e${index}`, cardId }));
}

describe('V3 第一幕敌人词条', () => {
  it('乌萨奇额外抽 1，起手 6 张', () => {
    const state = make('enemy-usagi');
    expect(state.hand.length).toBe(6);
  });

  it('疯狂星期四首张牌 -10', () => {
    const state = make('enemy-thursday');
    give(state, ['card-basic-play', 'card-basic-play']);
    playCard(state, 'e0');
    expect(state.scoreCard).toBe(-2);
  });

  it('温迪首张牌被投入后台', () => {
    const state = make('enemy-wendy');
    give(state, ['card-basic-play', 'card-basic-play']);
    playCard(state, 'e0');
    expect(state.backstage.some((card) => card.cardId === 'card-basic-play')).toBe(true);
  });

  it('曼波连续同色牌第二张基础分归零', () => {
    const state = make('enemy-manbo');
    give(state, ['card-basic-play', 'card-basic-play']);
    playCard(state, 'e0');
    const first = state.scoreCard;
    playCard(state, 'e1');
    expect(state.scoreCard).toBe(first);
  });

  it('卡皮巴拉每张牌 +2 固定分', () => {
    const state = make('enemy-capybara');
    give(state, ['card-basic-play']);
    playCard(state, 'e0');
    expect(state.scoreCard).toBe(10);
  });

  it('东海帝王前两张牌得分减半', () => {
    const state = make('enemy-teio');
    give(state, ['card-basic-play', 'card-basic-play']);
    playCard(state, 'e0');
    playCard(state, 'e1');
    expect(state.scoreCard).toBe(8);
  });

  it('听泉开局后台底部有设备障碍', () => {
    const state = make('enemy-quarry');
    expect(state.backstage.some((card) => card.cardId === 'card-obstacle')).toBe(true);
  });
});
