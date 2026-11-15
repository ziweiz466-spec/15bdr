import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { allocateExp, createRun } from '../src/game/run/run';

describe('V3 MyGO 入队底座', () => {
  const mygo = content.characters.filter((char) => char.bandId === 'b5');

  it('五人费用合计 13，基础分与 V3.1 一致', () => {
    expect(mygo).toHaveLength(5);
    expect(mygo.reduce((sum, char) => sum + char.price, 0)).toBe(13);
    expect(
      Object.fromEntries(mygo.map((char) => [char.id, char.baseScore])),
    ).toEqual({ 'b5-a': 8, 'b5-b': 5, 'b5-c': 7, 'b5-d': 9, 'b5-e': 10 });
  });

  it('每人两张入队卡都存在且唯一，共 10 张', () => {
    const ids = mygo.flatMap((char) => char.starterCards ?? []);
    expect(ids).toHaveLength(10);
    expect(new Set(ids).size).toBe(10);
    for (const id of ids) {
      expect(content.cards.some((card) => card.id === id), id).toBe(true);
    }
  });

  it('LV1 解锁时把该角色的两张入队卡加入卡组', () => {
    const run = createRun({ seed: 11, bandId: 'b5' });
    run.expPool = 1;
    const before = run.deck.length;
    const result = allocateExp(run, 'b5-a', 1);
    expect(result.ok).toBe(true);
    expect(run.levels['b5-a']).toBe(1);
    expect(run.deck.length).toBe(before + 2);
    expect(run.deck.slice(-2).map((card) => card.cardId)).toEqual([
      'card-v3-tomori-diary',
      'card-v3-tomori-shout',
    ]);
  });

  it('同一角色不会重复发放入队卡', () => {
    const run = createRun({ seed: 12, bandId: 'b5' });
    run.expPool = 3;
    allocateExp(run, 'b5-a', 3);
    expect(run.deck.filter((card) => card.cardId.startsWith('card-v3-tomori-'))).toHaveLength(2);
  });
});
