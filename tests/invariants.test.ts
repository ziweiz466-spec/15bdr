import { describe, expect, it } from 'vitest';
import {
  canPlay,
  createCombat,
  endTurn,
  playCard,
  resolvePendingDiscard,
  resolvePendingMove,
  resolvePendingRecover,
} from '../src/game/combat/engine';
import type { CombatState } from '../src/game/combat/types';

const ENEMIES = [
  'enemy-practice-room',
  'enemy-metronome',
  'enemy-stage-gear',
  'enemy-strict-coach',
  'boss-conductor',
];

function assertInvariants(state: CombatState): void {
  expect(state.hand.length).toBeLessThanOrEqual(state.handLimit);
  expect(state.backstage.length).toBeLessThanOrEqual(state.backstageCap);
  expect(state.totalScore).toBeGreaterThanOrEqual(0);
  expect(state.baseMultiplier).toBeGreaterThanOrEqual(1);
  const all = [
    ...state.drawPile,
    ...state.hand,
    ...state.discard,
    ...state.backstage,
    ...state.spent,
    ...state.exhaust,
  ].map((card) => card.uid);
  expect(new Set(all).size).toBe(all.length);
}

/** 随机但确定性的出牌策略，用来扩大状态覆盖面。 */
function fuzz(state: CombatState, rounds: number): void {
  let step = 0;
  while (state.phase === 'player' && step < rounds) {
    step++;
    const playable = state.hand.filter((card) => canPlay(state, card.uid));
    if (playable.length > 0 && step % 3 !== 0) {
      const pick = playable[step % playable.length]!;
      playCard(state, pick.uid);
      while (state.pendingRecover > 0 && state.discard.length > 0) {
        resolvePendingRecover(state, state.discard[0]!.uid);
      }
      while (state.pendingMove > 0 && state.hand.length > 0) {
        resolvePendingMove(state, state.hand[0]!.uid);
      }
      if (state.pendingDiscard > 0) resolvePendingDiscard(state);
    } else {
      endTurn(state);
    }
    assertInvariants(state);
  }
}

describe('战斗状态不变量', () => {
  it('随机操作后手牌/后台不超限，卡牌 uid 不重复', { timeout: 30_000 }, () => {
    for (const enemyId of ENEMIES) {
      for (let seed = 1; seed <= 20; seed++) {
        const state = createCombat({ seed: seed * 7919, bandId: 'b1', enemyId });
        assertInvariants(state);
        fuzz(state, 200);
        expect(['won', 'lost']).toContain(state.phase);
      }
    }
  });

  it('注入的错拍与障碍也保持 uid 唯一', () => {
    for (const enemyId of ['enemy-metronome', 'enemy-stage-gear', 'enemy-practice-room']) {
      const state = createCombat({ seed: 99, bandId: 'b1', enemyId });
      while (state.phase === 'player') {
        endTurn(state);
        assertInvariants(state);
      }
    }
  });
});
