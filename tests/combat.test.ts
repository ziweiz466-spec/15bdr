import { describe, expect, it } from 'vitest';
import {
  canPlay,
  createCombat,
  endTurn,
  getCombatView,
  playCard,
} from '../src/game/combat/engine';
import type { CardInstance } from '../src/game/combat/types';

const SEED = 20261113;

function make(deckCardIds?: string[], enemyId = 'enemy-practice-room') {
  return createCombat({
    seed: SEED,
    bandId: 'b1',
    enemyId,
    deckCardIds,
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
    expect(state.targetScore).toBe(460);
    expect(state.turnLimit).toBe(6);
  });

  it('第三队 A 的首次抽牌被动额外抽 1 张', () => {
    const state = createCombat({
      seed: SEED,
      bandId: 'b3',
      enemyId: 'enemy-practice-room',
    });
    expect(state.hand).toHaveLength(6);
    expect(state.drawPile).toHaveLength(6);
  });
});

describe('出牌与得分', () => {
  it('红色基础卡 +5，A/E 被动各 +2，结算 49', () => {
    const state = make();
    const result = playCard(state, uidOf(state, 'card-basic-play'));
    expect(result.ok).toBe(true);
    expect(state.scoreCard).toBe(5);
    expect(state.scorePassive).toBe(4);
    expect(state.playedThisTurn[0]?.scoreDelta).toBe(5);

    endTurn(state);
    expect(state.lastBreakdown?.base).toBe(40);
    expect(state.lastBreakdown?.addPool).toBe(49);
    expect(state.totalScore).toBe(49);
    expect(state.turn).toBe(2);
    expect(state.phase).toBe('player');
  });

  it('A/E 被动每回合只触发一次', () => {
    const state = make();
    give(state, ['card-basic-play', 'card-basic-play']);
    playCard(state, 't0');
    playCard(state, 't1');
    expect(state.scoreCard).toBe(10);
    expect(state.scorePassive).toBe(4);
  });

  it('费用不足时不可打出', () => {
    const state = make(['card-b1-b']);
    give(state, ['card-b1-b']);
    expect(canPlay(state, 't0')).toBe(false);
    const result = playCard(state, 't0');
    expect(result.ok).toBe(false);
  });

  it('即兴独奏支付 1 张手牌并产生独立倍率', () => {
    const state = make(['card-b1-b', 'card-basic-play']);
    give(state, ['card-b1-b', 'card-basic-play']);
    const result = playCard(state, 't0', { moveUids: ['t1'] });
    expect(result.ok).toBe(true);
    expect(state.multipliers).toEqual([1.5, 1.1]);
    expect(state.backstage.map((c) => c.cardId)).toEqual(['card-basic-play']);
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
  it('解放设备障碍扣 10 分并移出循环', () => {
    const state = createCombat({
      seed: SEED,
      bandId: 'b3',
      enemyId: 'enemy-practice-room',
      deckCardIds: ['card-b3-d'],
    });
    give(state, ['card-b3-d']);
    state.backstage = [{ uid: 'obs', cardId: 'card-obstacle' }];

    const result = playCard(state, 't0');
    expect(result.ok).toBe(true);
    expect(state.scorePenalty).toBe(10);
    expect(state.spent.map((c) => c.cardId)).toEqual(['card-obstacle']);
    expect(state.multipliers).toContain(1.2);
    expect(state.multipliers).toContain(1.4);

    endTurn(state);
    expect(state.lastBreakdown?.addPool).toBe(30);
  });

  it('设备障碍开局进入后台底部且不可直接打出', () => {
    const state = make(undefined, 'enemy-stage-gear');
    const obstacles = state.backstage.filter((c) => c.cardId === 'card-obstacle');
    expect(obstacles).toHaveLength(2);
    const result = playCard(state, obstacles[0]?.uid ?? '');
    expect(result.ok).toBe(false);
  });
});

describe('敌人干扰', () => {
  it('节拍器在第 2 回合开始塞入错拍', () => {
    const state = make(undefined, 'enemy-metronome');
    expect(state.hand.some((c) => c.cardId === 'card-misbeat')).toBe(false);
    endTurn(state);
    expect(state.turn).toBe(2);
    expect(state.hand.some((c) => c.cardId === 'card-misbeat')).toBe(true);
  });
});

describe('胜负判定', () => {
  it('累计达到目标分即胜利', () => {
    const state = make();
    state.totalScore = 459;
    playCard(state, uidOf(state, 'card-basic-play'));
    endTurn(state);
    expect(state.phase).toBe('won');
    expect(state.totalScore).toBeGreaterThanOrEqual(460);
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
    expect(view.targetScore).toBe(460);
  });
});
