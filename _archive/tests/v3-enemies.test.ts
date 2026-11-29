import { describe, expect, it } from 'vitest';
import { createCombat, endTurn, playCard } from '../src/game/combat/engine';
import { content } from '../src/content';

const SEED = 20261117;

function make(enemyId: string) {
  return createCombat({ seed: SEED, bandId: 'b1', enemyId });
}

function give(state: ReturnType<typeof make>, cardIds: string[]): void {
  state.hand = cardIds.map((cardId, index) => ({ uid: `e${index}`, cardId }));
}

describe('V3 第一幕敌人词条', () => {
  it('13 名敌人均加载了干扰规则', () => {
    expect(content.enemies).toHaveLength(13);
    for (const enemy of content.enemies) {
      if (enemy.id === 'enemy-practice-room') continue;
      const hasRules = Boolean(enemy.mods) || (enemy.effects?.length ?? 0) > 0 || enemy.id === 'enemy-quarry';
      expect(hasRules, enemy.name).toBe(true);
    }
  });

  it('乌萨奇额外抽 1，起手 6 张', () => {
    const state = make('enemy-usagi');
    expect(state.hand.length).toBe(6);
  });

  it('疯狂星期四回合初基础分 -10', () => {
    const state = make('enemy-thursday');
    expect(state.scoreCard).toBe(-10);
  });

  it('温迪前两次出牌后把其他手牌吹入后台', () => {
    const state = make('enemy-wendy');
    give(state, ['card-basic-play', 'card-basic-play']);
    playCard(state, 'e0');
    expect(state.backstage.length).toBe(1);
    expect(state.hand.length).toBe(0);
  });

  it('弗洛洛首张牌进入后台顶', () => {
    const state = make('enemy-floro');
    give(state, ['card-basic-play']);
    playCard(state, 'e0');
    expect(state.backstage.length).toBe(1);
  });

  it('曼波手牌上限 6 且所有牌失去保留', () => {
    const state = make('enemy-manbo');
    expect(state.handLimit).toBe(6);
    state.hand = [{ uid: 'r', cardId: 'card-v3-tomori-bandage' }];
    endTurn(state);
    expect(state.discard.some((card) => card.uid === 'r')).toBe(true);
  });

  it('卡皮巴拉回合末按出牌数 +2', () => {
    const state = make('enemy-capybara');
    give(state, ['card-basic-play']);
    playCard(state, 'e0');
    expect(state.scoreCard).toBe(8);
    endTurn(state);
    expect(state.lastBreakdown?.cardPool).toBe(10);
  });

  it('东海帝王前两张牌固定分减半', () => {
    const state = make('enemy-teio');
    give(state, ['card-basic-play', 'card-basic-play']);
    playCard(state, 'e0');
    playCard(state, 'e1');
    expect(state.scoreCard).toBe(8);
  });

  it('虎先锋同色第二张完全无效', () => {
    const state = make('enemy-tiger');
    give(state, ['card-basic-play', 'card-basic-play']);
    playCard(state, 'e0');
    const first = state.scoreCard;
    playCard(state, 'e1');
    expect(state.scoreCard).toBe(first);
  });

  it('听泉每回合标记真品与赝品', () => {
    const state = make('enemy-quarry');
    const marks = state.hand.filter((card) => card.appraisal);
    expect(marks.length).toBeGreaterThanOrEqual(2);
  });

  it('丁真封锁牌不可打出', () => {
    const state = make('enemy-dingzhen');
    const locked = state.hand.find((card) => card.locked);
    expect(locked).toBeTruthy();
    expect(playCard(state, locked!.uid).ok).toBe(false);
  });

  it('耄耋弃牌触发哈气', () => {
    const state = make('enemy-cat');
    give(state, ['card-v3-tomori-shout', 'card-basic-play', 'card-basic-play']);
    playCard(state, 'e0', { discardUids: ['e1'] });
    expect(state.hand.length).toBeLessThanOrEqual(1);
  });

  it('奶龙从第 2 回合塞入我是奶龙', () => {
    const state = make('enemy-dragon');
    endTurn(state);
    expect(state.hand.some((card) => card.cardId === 'card-v3-milk-curse')).toBe(true);
  });
});
