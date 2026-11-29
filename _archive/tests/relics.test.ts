import { describe, expect, it } from 'vitest';
import { createCombat, endTurn, playCard, resolvePendingMove } from '../src/game/combat/engine';
import type { CombatState } from '../src/game/combat/types';

function deck(cardId: string, count: number): string[] {
  return Array.from({ length: count }, () => cardId);
}

function makeState(relics: string[], cards = deck('card-basic-play', 5)): CombatState {
  return createCombat({
    seed: 7,
    bandId: 'b1',
    enemyId: 'enemy-practice-room',
    deckCardIds: cards,
    relics,
  });
}

function playYellow(state: CombatState): void {
  const invest = state.hand.find((card) => card.cardId === 'card-basic-invest');
  if (invest) {
    playCard(state, invest.uid, {});
    const moveTarget = state.hand[0];
    if (moveTarget) resolvePendingMove(state, moveTarget.uid);
  }
  const boost = state.hand.find((card) => card.cardId === 'card-basic-boost');
  if (!boost) throw new Error('手牌中没有黄卡');
  playCard(state, boost.uid, {});
}

function playFirst(state: CombatState): void {
  const uid = state.hand[0]?.uid;
  if (!uid) throw new Error('手牌为空');
  playCard(state, uid, {});
}

describe('遗物效果', () => {
  it('备用谱架使后台上限 +2', () => {
    expect(makeState(['relic-spare-stand']).backstageCap).toBe(8);
  });

  it('舞台灯光在战斗开始时提供基础倍率 +0.1', () => {
    expect(makeState(['relic-stage-light']).baseMultiplier).toBeCloseTo(1.1);
  });

  it('演出手册在战斗开始时额外抽 1 张', () => {
    expect(makeState(['relic-manual'], deck('card-basic-play', 6)).hand).toHaveLength(6);
  });

  it('蓝色耳返在首次抽牌时额外抽 1 张', () => {
    expect(makeState(['relic-blue-earphone'], deck('card-basic-play', 6)).hand).toHaveLength(6);
  });

  it('红色拨片每回合首次红卡 +3，且同回合不重复', () => {
    const baseline = makeState([]);
    playFirst(baseline);
    const state = makeState(['relic-red-pick']);
    playFirst(state);
    expect(state.scorePassive - baseline.scorePassive).toBe(3);
    playFirst(state);
    expect(state.scorePassive - baseline.scorePassive).toBe(3);
  });

  it('黄色节拍器每回合首次黄卡 +4，同回合不重复', () => {
    const yellowDeck = [...deck('card-basic-invest', 2), ...deck('card-basic-boost', 6)];
    const baseline = makeState([], yellowDeck);
    playYellow(baseline);
    const state = makeState(['relic-tuner'], yellowDeck);
    playYellow(state);
    expect(state.scorePassive - baseline.scorePassive).toBe(4);
    playYellow(state);
    expect(state.scorePassive - baseline.scorePassive).toBe(4);
  });

  it('纪念徽章在胜利时额外给 5 金币', () => {
    const state = makeState(['relic-badge'], deck('card-basic-boost', 5));
    state.totalScore = 455;
    playFirst(state);
    endTurn(state);
    expect(state.phase).toBe('won');
    expect(state.lastReward?.relicGold).toBe(5);
    expect(state.lastReward?.totalGold).toBe(
      (state.lastReward?.baseGold ?? 0) +
        (state.lastReward?.earlyBonus ?? 0) +
        (state.lastReward?.relicGold ?? 0),
    );
  });
});
