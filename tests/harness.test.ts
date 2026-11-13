import { describe, expect, it } from 'vitest';
import { CombatHarness, HARNESS_SCENARIOS, findScenario } from '../src/game/testharness';

describe('TestHarness', () => {
  it('按名称创建场景', () => {
    const harness = new CombatHarness('b1-practice');
    expect(harness.scenario.enemyId).toBe('enemy-practice-room');
    expect(harness.view().phase).toBe('player');
    expect(harness.view().hand).toHaveLength(5);
  });

  it('未知场景明确报错', () => {
    expect(() => findScenario('nope')).toThrow(/未知测试场景/);
  });

  it('同一场景与同一操作序列产生相同快照', () => {
    const a = new CombatHarness('b1-practice');
    const b = new CombatHarness('b1-practice');
    for (let i = 0; i < 2; i++) {
      let played = false;
      for (const card of a.view().hand) {
        if (a.playByCardId(card.cardId).ok) {
          expect(b.playByCardId(card.cardId).ok).toBe(true);
          played = true;
          break;
        }
      }
      if (!played) {
        a.endTurn();
        b.endTurn();
        continue;
      }
      a.endTurn();
      b.endTurn();
    }
    expect(a.snapshot()).toEqual(b.snapshot());
  });

  it('reset 恢复初始状态', () => {
    const harness = new CombatHarness('b2-metronome');
    const before = harness.snapshot();
    const card = harness.view().hand[0];
    if (card) harness.playByCardId(card.cardId);
    harness.endTurn();
    expect(harness.snapshot()).not.toEqual(before);
    harness.reset();
    expect(harness.snapshot()).toEqual(before);
  });

  it('不存在的卡牌返回错误而不是抛异常', () => {
    const harness = new CombatHarness('b1-practice');
    const result = harness.playByCardId('card-not-exist');
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/手牌中没有/);
  });

  it('所有内置场景都能正常跑到终局', () => {
    for (const scenario of HARNESS_SCENARIOS) {
      const harness = new CombatHarness(scenario.id);
      let guard = 0;
      while (harness.view().phase === 'player' && guard < 80) {
        guard++;
        const card = harness.view().hand.find((item) => harness.canPlayCardId(item.cardId));
        if (card) harness.playByCardId(card.cardId);
        else harness.endTurn();
      }
      expect(['won', 'lost']).toContain(harness.view().phase);
    }
  });
});
