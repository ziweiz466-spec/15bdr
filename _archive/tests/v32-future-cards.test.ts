import { describe, expect, it } from 'vitest';
import future from '../src/content/cards-v32-future.json';

describe('V3.2 Stage2/Stage3 预留表', () => {
  it('共 30 张，15/15 分阶段', () => {
    expect(future).toHaveLength(30);
    expect(future.filter((card) => card.stage === 2)).toHaveLength(15);
    expect(future.filter((card) => card.stage === 3)).toHaveLength(15);
  });

  it('id/名称唯一且均标记为预留', () => {
    expect(new Set(future.map((card) => card.id)).size).toBe(30);
    expect(new Set(future.map((card) => card.name)).size).toBe(30);
    expect(future.every((card) => card.status === 'reserved')).toBe(true);
  });

  it('颜色和稀有度合法', () => {
    const colors = new Set(['red', 'yellow', 'blue']);
    const rarities = new Set(['common', 'uncommon', 'rare']);
    for (const card of future) {
      expect(colors.has(card.color)).toBe(true);
      expect(rarities.has(card.rarity)).toBe(true);
      expect(card.text.length).toBeGreaterThan(0);
    }
  });
});
