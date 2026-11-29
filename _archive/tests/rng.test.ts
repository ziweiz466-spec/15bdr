import { describe, expect, it } from 'vitest';
import { createRng, hashSeed, rngFromState } from '../src/core/rng';

describe('createRng', () => {
  it('相同种子产生相同序列', () => {
    const a = createRng('beacon');
    const b = createRng('beacon');
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('不同种子产生不同序列', () => {
    const a = createRng('beacon');
    const b = createRng('abyss');
    expect(a.next()).not.toBe(b.next());
  });

  it('数字种子与字符串种子都可用', () => {
    expect(hashSeed(42)).toBe(42);
    expect(hashSeed('42')).toBeTypeOf('number');
  });

  it('next 始终落在 [0, 1)', () => {
    const rng = createRng(7);
    for (let i = 0; i < 5000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('int 落在 [0, max) 且覆盖各值', () => {
    const rng = createRng('range');
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const v = rng.int(6);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(6);
      seen.add(v);
    }
    expect(seen.size).toBe(6);
  });

  it('int 拒绝非法上界', () => {
    const rng = createRng(1);
    expect(() => rng.int(0)).toThrow(RangeError);
    expect(() => rng.int(-1)).toThrow(RangeError);
    expect(() => rng.int(1.5)).toThrow(RangeError);
  });

  it('shuffle 不修改入参且保留全部元素', () => {
    const rng = createRng('shuffle');
    const input = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]);
    const out = rng.shuffle(input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(out).not.toBe(input);
    expect(out.slice().sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('shuffle 是确定性的', () => {
    const a = createRng('same').shuffle([1, 2, 3, 4, 5]);
    const b = createRng('same').shuffle([1, 2, 3, 4, 5]);
    expect(a).toEqual(b);
  });

  it('pick 拒绝空数组', () => {
    expect(() => createRng(1).pick([])).toThrow(RangeError);
  });

  it('状态可以恢复并继续同一序列', () => {
    const rng = createRng('save');
    for (let i = 0; i < 10; i++) rng.next();
    const snapshot = rng.state();
    const expected = Array.from({ length: 10 }, () => rng.next());
    const restored = rngFromState(snapshot);
    const actual = Array.from({ length: 10 }, () => restored.next());
    expect(actual).toEqual(expected);
  });

  it('状态快照是纯数据，可 JSON 序列化', () => {
    const rng = createRng('json');
    rng.next();
    const json = JSON.stringify(rng.state());
    const restored = rngFromState(JSON.parse(json));
    expect(restored.next()).toBeTypeOf('number');
  });
});
