import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { allocateExp, chooseLv2Card, chooseLv3Option, createRun } from '../src/game/run/run';

function freshRun() {
  const run = createRun({ seed: 77, bandId: 'b5' });
  run.phase = 'reward';
  run.expPool = 6;
  return run;
}

describe('升级选择', () => {
  it('经验达到 Lv2 时进入专属卡三选一', () => {
    const run = freshRun();
    expect(allocateExp(run, 'b5-a', 3).ok).toBe(true);
    expect(run.phase).toBe('levelup');
    expect(run.pendingLevel).toEqual({ characterId: 'b5-a', level: 2 });
    expect(run.levelupFrom).toBe('reward');

    const char = content.characters.find((item) => item.id === 'b5-a')!;
    const deckBefore = run.deck.length;
    const result = chooseLv2Card(run, char.lv2Cards![0]!);
    expect(result.ok).toBe(true);
    expect(run.deck.length).toBe(deckBefore + 1);
    expect(run.deckCardIds.at(-1)).toBe(char.lv2Cards![0]);
    expect(run.phase).toBe('reward');
    expect(run.pendingLevel).toBeNull();
  });

  it('经验达到 Lv3 时进入被动二选一', () => {
    const run = freshRun();
    expect(allocateExp(run, 'b5-a', 3).ok).toBe(true);
    const char = content.characters.find((item) => item.id === 'b5-a')!;
    chooseLv2Card(run, char.lv2Cards![0]!);

    expect(allocateExp(run, 'b5-a', 3).ok).toBe(true);
    expect(run.phase).toBe('levelup');
    expect(run.pendingLevel).toEqual({ characterId: 'b5-a', level: 3 });
    expect(chooseLv3Option(run, char.lv3Options![0]!.id).ok).toBe(true);
    expect(run.lv3Chosen['b5-a']).toBe(char.lv3Options![0]!.id);
    expect(run.phase).toBe('reward');
  });

  it('拒绝不属于该角色的升级选项', () => {
    const run = freshRun();
    allocateExp(run, 'b5-a', 3);
    expect(chooseLv2Card(run, 'card-basic-play').ok).toBe(false);
  });
});
