import { describe, expect, it } from 'vitest';
import { createCombat, playCard } from '../src/game/combat/engine';
import {
  applySelection,
  hasPendingSelection,
  pendingSelection,
  selectionCards,
} from '../src/game/combat/selection';

const SEED = 20261115;

function make() {
  return createCombat({
    seed: SEED,
    bandId: 'b1',
    enemyId: 'enemy-practice-room',
    levels: {},
  });
}

describe('通用目标选择门面（M2-502）', () => {
  it('调度牌打出后生成弃牌选择，提交后解除阻塞', () => {
    const state = make();
    state.hand = [{ uid: 't0', cardId: 'card-basic-schedule' }, { uid: 't1', cardId: 'card-basic-play' }];
    playCard(state, 't0', { deferDiscard: true });
    expect(hasPendingSelection(state)).toBe(true);
    const selection = pendingSelection(state);
    expect(selection?.kind).toBe('discard');
    expect(selection?.zone).toBe('hand');
    expect(selection?.options.length).toBeGreaterThan(0);
    expect(selectionCards(state, selection!).length).toBe(selection?.options.length);
    const uid = selection!.options[0]!;
    expect(applySelection(state, uid)).toBe(true);
    expect(state.pendingDiscard).toBe(0);
    expect(state.discard.some((card) => card.uid === uid)).toBe(true);
  });

  it('回收选择只接受弃牌堆中的卡', () => {
    const state = make();
    state.pendingRecover = 1;
    state.discard = [{ uid: 'd0', cardId: 'card-basic-play' }];
    const selection = pendingSelection(state);
    expect(selection?.kind).toBe('recover');
    expect(selection?.zone).toBe('discard');
    expect(applySelection(state, 'missing')).toBe(false);
    expect(applySelection(state, 'd0')).toBe(true);
    expect(state.backstage.some((card) => card.uid === 'd0')).toBe(true);
  });
});
