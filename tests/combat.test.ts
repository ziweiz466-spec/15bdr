import { describe, expect, it } from 'vitest';
import {
  canPlay,
  createCombat,
  endTurn,
  exhaustCard,
  getCombatView,
  playCard,
  resolvePendingDiscard,
  resolvePendingMove,
  resolvePendingRecover,
} from '../src/game/combat/engine';
import type { CardInstance } from '../src/game/combat/types';

const SEED = 20261113;

function make(deckCardIds?: string[], enemyId = 'enemy-practice-room') {
  return createCombat({
    seed: SEED,
    bandId: 'b1',
    enemyId,
    deckCardIds,
    levels: { 'b1-a': 1, 'b1-b': 1, 'b1-c': 1, 'b1-d': 1, 'b1-e': 1 },
  });
}

function uidOf(state: ReturnType<typeof make>, cardId: string): string {
  const entry = state.hand.find((card) => card.cardId === cardId);
  if (!entry) throw new Error(`手牌中没有 ${cardId}`);
  return entry.uid;
}

function give(state: ReturnType<typeof make>, cards: string[]): void {
  state.hand = cards.map((cardId, index) => ({ uid: `t${index}`, cardId }));
}

describe('战斗初始化', () => {
  it('同一种子产生相同手牌与牌堆', () => {
    const a = make();
    const b = make();
    expect(a.hand.map((c) => c.cardId)).toEqual(b.hand.map((c) => c.cardId));
    expect(a.drawPile.map((c) => c.cardId)).toEqual(b.drawPile.map((c) => c.cardId));
  });

  it('开局抽 5 张、阶段为玩家、记录目标分', () => {
    const state = make();
    expect(state.phase).toBe('player');
    expect(state.turn).toBe(1);
    expect(state.hand).toHaveLength(5);
    expect(state.targetScore).toBe(290);
    expect(state.turnLimit).toBe(6);
  });

  it('第三队 A 的抽牌被动在手牌不足 5 张时额外抽 1 张', () => {
    const state = createCombat({
      seed: SEED,
      bandId: 'b3',
      enemyId: 'enemy-practice-room',
      levels: { 'b3-a': 1 },
      drawPerTurn: 3,
    });
    expect(state.hand).toHaveLength(4);
    expect(state.drawPile).toHaveLength(6);
  });
});

describe('出牌与得分', () => {
  it('红色基础卡 +8 后结算 53', () => {
    const state = make();
    const result = playCard(state, uidOf(state, 'card-basic-play'));
    expect(result.ok).toBe(true);
    expect(state.scoreCard).toBe(8);
    expect(state.playedThisTurn[0]?.scoreDelta).toBe(8);

    endTurn(state);
    expect(state.lastBreakdown?.base).toBe(45);
    expect(state.lastBreakdown?.addPool).toBe(53);
    expect(state.totalScore).toBe(53);
    expect(state.turn).toBe(2);
    expect(state.phase).toBe('player');
  });

  it('第一队 A 在打出 3 张牌后永久提高基础分，下回合生效', () => {
    const state = make();
    give(state, ['card-basic-play', 'card-basic-play', 'card-basic-play']);
    playCard(state, 't0');
    playCard(state, 't1');
    playCard(state, 't2');
    endTurn(state);
    expect(state.heroBonus['b1-a']).toBe(1);
    expect(state.lastBreakdown?.base).toBe(46);
    expect(state.lastBreakdown?.addPool).toBe(70);
  });

  it('费用不足时不可打出', () => {
    const state = make(['card-basic-boost']);
    give(state, ['card-basic-boost']);
    expect(canPlay(state, 't0')).toBe(false);
    const result = playCard(state, 't0');
    expect(result.ok).toBe(false);
  });

  it('基础强化弃置后台牌并提升基础倍率', () => {
    const state = make(['card-basic-boost']);
    give(state, ['card-basic-boost']);
    state.backstage = [{ uid: 'bg', cardId: 'card-basic-play' }];
    const result = playCard(state, 't0');
    expect(result.ok).toBe(true);
    expect(state.baseMultiplier).toBeCloseTo(1.25);
    expect(state.discard.map((c) => c.cardId)).toContain('card-basic-play');
    expect(state.scoreCard).toBe(0);
  });
  it('抽牌堆耗尽时洗回弃牌堆', () => {
    const state = make();
    state.drawPile = [];
    state.discard = Array.from({ length: 6 }, (_, i) => ({
      uid: `d${i}`,
      cardId: 'card-basic-play',
    }));
    state.hand = [];
    endTurn(state);
    expect(state.turn).toBe(2);
    expect(state.drawPile.length).toBeGreaterThan(0);
    expect(state.drawPile.length + state.hand.length).toBe(6);
  });
});

describe('后台与设备障碍', () => {
  it('设备障碍被费用弃置后扣 10 分并进入弃牌堆', () => {
    const state = createCombat({
      seed: SEED,
      bandId: 'b3',
      enemyId: 'enemy-practice-room',
      deckCardIds: ['card-basic-boost'],
    });
    give(state, ['card-basic-boost']);
    state.backstage = [{ uid: 'obs', cardId: 'card-obstacle' }];

    const result = playCard(state, 't0');
    expect(result.ok).toBe(true);
    expect(state.scorePenalty).toBe(10);
    expect(state.discard.map((c) => c.cardId)).toContain('card-obstacle');
    expect(state.spent).toHaveLength(0);
  });

  it('被消耗的牌离开循环，进入消耗区', () => {
    const state = make();
    give(state, ['card-basic-play']);
    expect(exhaustCard(state, 't0')).toBe(true);
    expect(state.hand.find((c) => c.uid === 't0')).toBeUndefined();
    expect(state.exhaust.map((c) => c.uid)).toEqual(['t0']);

    endTurn(state);
    expect(state.drawPile.concat(state.hand, state.discard).some((c) => c.uid === 't0')).toBe(false);
  });

  it('战斗成长写入卡牌实例的 modifier，且带来源', () => {
    const state = createCombat({
      seed: SEED,
      bandId: 'b1',
      enemyId: 'enemy-practice-room',
      deckCardIds: ['card-basic-play'],
      levels: { 'b1-b': 1 },
    });
    give(state, ['card-basic-play']);
    playCard(state, 't0');
    const played = state.discard.find((card) => card.uid === 't0');
    expect(played?.modifiers?.length).toBe(1);
    expect(played?.modifiers?.[0]).toMatchObject({
      property: 'score',
      value: 2,
      duration: 'battle',
    });
    expect(state.cardBonus['t0']).toBe(2);
  });

  it('战斗成长不跨战斗残留', () => {
    const first = createCombat({
      seed: SEED,
      bandId: 'b1',
      enemyId: 'enemy-practice-room',
      deckCardIds: ['card-basic-play'],
      levels: { 'b1-b': 1 },
    });
    give(first, ['card-basic-play']);
    playCard(first, 't0');
    expect(first.cardBonus['t0']).toBe(2);

    const second = createCombat({
      seed: SEED + 1,
      bandId: 'b1',
      enemyId: 'enemy-practice-room',
      deckCardIds: ['card-basic-play'],
      levels: { 'b1-b': 1 },
    });
    expect(second.cardBonus).toEqual({});
  });

  it('置入后台效果进入待选队列，不再自动取第一张', () => {
    const state = createCombat({
      seed: SEED,
      bandId: 'b1',
      enemyId: 'enemy-practice-room',
      deckCardIds: ['card-basic-invest', 'card-basic-play'],
      levels: {},
    });
    give(state, ['card-basic-invest', 'card-basic-play']);
    expect(playCard(state, 't0', { costUids: [] }).ok).toBe(true);
    expect(state.pendingMove).toBe(1);
    expect(state.backstage).toHaveLength(0);
    expect(resolvePendingMove(state, 't1')).toBe(true);
    expect(state.pendingMove).toBe(0);
    expect(state.backstage.map((item) => item.uid)).toEqual(['t1']);
  });

  it('基础回收从弃牌堆取牌，不能清理设备障碍', () => {
    const state = createCombat({
      seed: SEED,
      bandId: 'b3',
      enemyId: 'enemy-practice-room',
      deckCardIds: ['card-basic-release'],
      levels: {},
    });
    give(state, ['card-basic-release']);
    state.backstage = [{ uid: 'obs', cardId: 'card-obstacle' }];
    state.discard = [{ uid: 'gone', cardId: 'card-basic-play' }];

    const result = playCard(state, 't0');
    expect(result.ok).toBe(true);
    expect(state.pendingRecover).toBe(1);

    expect(resolvePendingRecover(state, 'gone')).toBe(true);
    expect(state.discard).toHaveLength(1);
    expect(state.backstage.map((c) => c.cardId)).toContain('card-basic-play');
    expect(state.backstage.map((c) => c.cardId)).toContain('card-obstacle');

    endTurn(state);
    expect(state.lastBreakdown?.penalty).toBe(4);
    expect(state.lastBreakdown?.addPool).toBe(36);
  });

  it('设备障碍开局进入后台底部且不可直接打出', () => {
    const state = make(undefined, 'enemy-quarry');
    const obstacles = state.backstage.filter((c) => c.cardId === 'card-obstacle');
    expect(obstacles).toHaveLength(1);
    const result = playCard(state, obstacles[0]?.uid ?? '');
    expect(result.ok).toBe(false);
  });
});

describe('敌人干扰', () => {
  it('节拍器在第 2 回合开始塞入错拍', () => {
    const state = make(undefined, 'enemy-dragon');
    expect(state.hand.some((c) => c.cardId === 'card-misbeat')).toBe(false);
    endTurn(state);
    expect(state.turn).toBe(2);
    expect(state.hand.some((c) => c.cardId === 'card-misbeat')).toBe(true);
  });
});

describe('胜负判定', () => {
  it('累计达到目标分即胜利', () => {
    const state = make();
    state.totalScore = 299;
    playCard(state, uidOf(state, 'card-basic-play'));
    endTurn(state);
    expect(state.phase).toBe('won');
    expect(state.totalScore).toBeGreaterThanOrEqual(300);
  });

  it('最后一回合未达标即失败', () => {
    const state = make();
    state.turn = 6;
    state.totalScore = 10;
    endTurn(state);
    expect(state.phase).toBe('lost');
  });

  it('胜利后不能再出牌', () => {
    const state = make();
    state.phase = 'won';
    const result = playCard(state, state.hand[0]?.uid ?? '');
    expect(result.ok).toBe(false);
  });
});

describe('可配置默认规则', () => {
  it('抽牌数与手牌上限可改写', () => {
    const state = createCombat({
      seed: SEED,
      bandId: 'b1',
      enemyId: 'enemy-practice-room',
      drawPerTurn: 3,
      handLimit: 4,
    });
    expect(state.hand).toHaveLength(3);
    endTurn(state);
    expect(state.hand).toHaveLength(3);
  });

  it('出牌次数上限可限制', () => {
    const state = createCombat({
      seed: SEED,
      bandId: 'b1',
      enemyId: 'enemy-practice-room',
      maxPlaysPerTurn: 1,
    });
    give(state, ['card-basic-play', 'card-basic-play']);
    expect(playCard(state, 't0').ok).toBe(true);
    expect(playCard(state, 't1').ok).toBe(false);
    expect(canPlay(state, 't1')).toBe(false);
  });
});

describe('只读视图', () => {
  it('返回副本，不暴露内部数组引用', () => {
    const state = make();
    const view = getCombatView(state);
    view.hand.push({ uid: 'x', cardId: 'card-basic-play' } as CardInstance);
    expect(state.hand).not.toHaveLength(6);
    expect(view.targetScore).toBe(290);
  });
});

describe('成长被动（红色打磨）', () => {
  it('只强化实际打出的那一张，并在后续回合生效', () => {
    const state = make();
    state.levels = { 'b1-b': 1 };
    state.hand = [
      { uid: 'x1', cardId: 'card-basic-play' },
      { uid: 'x2', cardId: 'card-basic-play' },
    ];
    const first = playCard(state, 'x1');
    expect(first.ok).toBe(true);
    expect(state.cardBonus['x1']).toBe(2);
    expect(state.scoreCard).toBe(8);

    endTurn(state);
    const index = state.discard.findIndex((card) => card.uid === 'x1');
    expect(index).toBeGreaterThanOrEqual(0);
    const [played] = state.discard.splice(index, 1);
    if (!played) throw new Error('missing played card');
    state.hand.push(played);
    const second = playCard(state, 'x1');
    expect(second.ok).toBe(true);
    expect(state.scoreCard).toBe(10);
  });

  it('手牌为空时待弃牌请求自动落空，不会卡死', () => {
    const state = make();
    state.hand = [];
    state.pendingDiscard = 1;
    state.pendingQueue = [{ kind: 'discard', count: 1 }];
    expect(resolvePendingDiscard(state)).toBe(0);
    expect(state.pendingDiscard).toBe(0);
    expect(state.pendingQueue).toHaveLength(0);
  });
});
