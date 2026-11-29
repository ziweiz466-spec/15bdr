import { describe, expect, it } from 'vitest';
import { createCombat } from '../src/game/combat/engine';
import { combatCardView, deckCardView, fixedScoreOf } from '../src/game/cards/view';
import { content } from '../src/content';
import type { RunState } from '../src/game/run/types';

describe('卡牌展示模型', () => {
  it('把基础值、永久强化、战斗成长与待触发增益分别展示', () => {
    const state = createCombat({
      seed: 1,
      bandId: 'b1',
      enemyId: 'enemy-practice-room',
      deck: [{ uid: 'x1', cardId: 'card-basic-play', upgraded: true }],
    });
    state.hand = [{ uid: 'x1', cardId: 'card-basic-play', upgraded: true }];
    state.cardBonus['x1'] = 2;
    state.pending = [{ kind: 'score', amount: 2, colors: [] }];

    const view = combatCardView(state, state.hand[0]!);
    const def = content.cards.find((card) => card.id === 'card-basic-play')!;
    expect(fixedScoreOf(def)).toBe(8);
    expect(view.upgraded).toBe(true);
    expect(view.battleBonus).toBe(2);
    expect(view.pendingBonus).toBe(2);
    expect(view.currentScore).toBe(15);
    expect(view.badges).toEqual(['upgraded', 'battle-growth', 'pending-bonus']);
    expect(view.text).toContain('本场固定分 +2');
  });

  it('卡组视图按实例展示强化，不合并同名卡', () => {
    const run = {
      upgradedCardIds: [],
      deck: [
        { uid: 'd0', cardId: 'card-basic-play', upgraded: true },
        { uid: 'd1', cardId: 'card-basic-play' },
      ],
    } as unknown as RunState;
    const first = deckCardView(run, run.deck[0]!);
    const second = deckCardView(run, run.deck[1]!);
    expect(first.upgraded).toBe(true);
    expect(second.upgraded).toBe(false);
    expect(first.currentScore).toBe(11);
    expect(second.currentScore).toBe(8);
    expect(first.text).toContain('强化');
    expect(second.text).not.toContain('强化');
    expect(first.uid).not.toBe(second.uid);
  });
});
