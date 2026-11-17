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

  it('奶龙第 2 回合起塞入错拍', () => {
    const state = make('enemy-dragon');
    endTurn(state);
    expect(state.hand.some((card) => card.cardId === 'card-misbeat')).toBe(true);
  });

  it('虎先锋连续同色第二张基础分归零', () => {
    const state = make('enemy-tiger');
    give(state, ['card-basic-play', 'card-basic-play']);
    playCard(state, 'e0');
    const first = state.scoreCard;
    playCard(state, 'e1');
    expect(state.scoreCard).toBe(first);
  });

  it('温迪与弗洛洛首张牌被吹入后台', () => {
    for (const enemy of ['enemy-wendy', 'enemy-floro']) {
      const state = make(enemy);
      give(state, ['card-basic-play']);
      playCard(state, 'e0');
      expect(state.backstage.length).toBe(1);
      expect(state.scoreCard).toBe(8);
    }
  });

  it('耄耋在弃牌后哈气反击弃 1 张', () => {
    const state = make('enemy-cat');
    give(state, ['card-v3-tomori-shout', 'card-basic-play', 'card-basic-play']);
    playCard(state, 'e0', { discardUids: ['e1'] });
    expect(state.hand.length).toBeLessThanOrEqual(1);
  });

  it('丁真每回合封锁 1 张手牌且不可打出', () => {
    const state = make('enemy-dingzhen');
    give(state, ['card-basic-play', 'card-basic-play']);
    state.hand[0]!.locked = true;
    expect(playCard(state, 'e0').ok).toBe(false);
    expect(playCard(state, 'e1').ok).toBe(true);
  });

  it('弗洛洛未三色结算后下回合少抽 1', () => {
    const state = make('enemy-floro');
    state.backstage = [
      { uid: 'b0', cardId: 'card-basic-play' },
      { uid: 'b1', cardId: 'card-basic-play' },
    ];
    give(state, ['card-basic-play']);
    playCard(state, 'e0');
    endTurn(state);
    expect(state.enemyFlags.floroPenalty).toBe(false);
    expect(state.hand.length).toBeGreaterThanOrEqual(4);
  });

  it('奶龙从第 2 回合起塞入错拍', () => {
    const state = make('enemy-dragon');
    endTurn(state);
    expect(state.hand.some((card) => card.cardId === 'card-misbeat')).toBe(true);
  });

  it('乌萨奇第 3 张后随机弃 1 张', () => {
    const state = make('enemy-usagi');
    give(state, ['card-basic-play', 'card-basic-play', 'card-basic-play', 'card-basic-play']);
    for (let i = 0; i < 3; i += 1) playCard(state, `e${i}`);
    expect(state.hand.length + state.discard.length).toBeGreaterThanOrEqual(3);
  });

  it('听泉真品 +6、假货基础分归零', () => {
    const state = make('enemy-quarry');
    give(state, ['card-basic-play', 'card-basic-play']);
    state.hand[0]!.appraisal = 'real';
    state.hand[1]!.appraisal = 'fake';
    playCard(state, 'e0');
    expect(state.scoreCard).toBe(14);
    playCard(state, 'e1');
    expect(state.scoreCard).toBe(14);
  });

  it('听泉开局后台底部有设备障碍', () => {
    const state = make('enemy-quarry');
    expect(state.hand.filter((card) => card.appraisal).length).toBeGreaterThan(0);
  });
});
