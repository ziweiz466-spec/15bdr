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

const BANDS = ['b1', 'b2', 'b3', 'b4'] as const;
const ENEMIES = ['enemy-practice-room', 'enemy-metronome', 'enemy-stage-gear'];

/** 简单策略：能打就打第一张，否则结束回合。 */
function autoPlay(state: CombatState): void {
  let guard = 0;
  while (state.phase === 'player' && guard < 500) {
    guard++;
    const playable = state.hand.find((card) => canPlay(state, card.uid));
    if (!playable) {
      endTurn(state);
      continue;
    }
    const result = playCard(state, playable.uid);
    while (state.pendingRecover > 0 && state.discard.length > 0) {
      resolvePendingRecover(state, state.discard[0]!.uid);
    }
    while (state.pendingMove > 0 && state.hand.length > 0) {
      resolvePendingMove(state, state.hand[0]!.uid);
    }
    if (state.pendingDiscard > 0) resolvePendingDiscard(state);
    if (!result.ok) endTurn(state);
  }
}

describe('基础分下限观测', () => {
  it('完全不出牌时，6 回合累计为基础分 × 6（对高分敌人也不够）', () => {
    const state = createCombat({ seed: 1, bandId: 'b1', enemyId: 'boss-fans' });
    while (state.phase === 'player') endTurn(state);
    expect(state.totalScore).toBe(240);
    expect(state.phase).toBe('lost');
  });

  it('第一场普通敌人不能靠“完全不出牌”通过（DEC-135）', () => {
    const state = createCombat({ seed: 1, bandId: 'b1', enemyId: 'enemy-practice-room' });
    while (state.phase === 'player') endTurn(state);
    expect(state.phase).toBe('lost');
    expect(state.totalScore).toBe(240);
  });
});

describe('批量战斗冒烟', () => {
  it('四队 × 三敌 × 多组种子均能正常结束', () => {
    let battles = 0;
    let wins = 0;
    const perEnemy = new Map<string, { battles: number; wins: number }>();
    for (const bandId of BANDS) {
      for (const enemyId of ENEMIES) {
        for (let seed = 1; seed <= 8; seed++) {
          const state = createCombat({ seed: seed * 7919, bandId, enemyId });
          autoPlay(state);
          expect(['won', 'lost']).toContain(state.phase);
          expect(state.turn).toBeLessThanOrEqual(state.turnLimit);
          battles++;
          if (state.phase === 'won') wins++;
          const row = perEnemy.get(enemyId) ?? { battles: 0, wins: 0 };
          row.battles++;
          if (state.phase === 'won') row.wins++;
          perEnemy.set(enemyId, row);
        }
      }
    }
    expect(battles).toBe(96);
    for (const [enemyId, row] of perEnemy) {
      console.info(`${enemyId}: ${row.wins}/${row.battles} 胜`);
    }
    console.info(`冒烟模拟：${battles} 场，胜利 ${wins} 场（${((wins / battles) * 100).toFixed(1)}%）`);
    // 仅作观测：默认策略下不应全部失败或全部胜利。
    expect(wins).toBeGreaterThan(0);
  });
});
