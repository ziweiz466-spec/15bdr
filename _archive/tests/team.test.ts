import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { createRng } from '../src/core/rng';
import { draftMetaForName } from '../src/game/draft/draft-tags';
import { coversAll, planAutoDraft, type AutoDraftCandidate } from '../src/game/draft/team';
import type { Color } from '../src/game/data/types';

const playable = content.characters.filter((char) => ['b5', 'b6', 'b7', 'b8'].includes(char.bandId));

function fallbackDimension(attrs: Record<Color, number>): Color {
  return (Object.entries(attrs) as [Color, number][]).sort((a, b) => b[1] - a[1])[0]![0];
}

const candidates: AutoDraftCandidate[] = playable.map((char) => ({
  id: char.id,
  price: char.price,
  dimension: draftMetaForName(char.displayName)?.dimension ?? fallbackDimension(char.attrs),
}));

describe('一键配队', () => {
  it('空队伍连续 20 次都能补出合法五人队', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const plan = planAutoDraft([], candidates);
      expect(plan, `seed ${seed}`).toBeTruthy();
      const team = plan!.map((id) => candidates.find((item) => item.id === id)!);
      expect(new Set(plan).size).toBe(5);
      expect(team.reduce((sum, item) => sum + item.price, 0)).toBeLessThanOrEqual(15);
      expect(coversAll(team)).toBe(true);
    }
  });

  it('保留已选并补齐空位，20 组随机已选均合法', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const rng = createRng(seed * 7919);
      const pool = [...candidates];
      for (let i = pool.length - 1; i > 0; i -= 1) {
        const j = rng.int(i + 1);
        [pool[i], pool[j]] = [pool[j]!, pool[i]!];
      }
      const picked = pool.slice(0, seed % 3);
      const plan = planAutoDraft(picked.map((item) => item.id), candidates);
      expect(plan, `seed ${seed}`).toBeTruthy();
      expect(new Set(plan).size).toBe(5);
      for (const item of picked) expect(plan).toContain(item.id);
      const team = plan!.map((id) => candidates.find((item) => item.id === id)!);
      expect(team.reduce((sum, item) => sum + item.price, 0)).toBeLessThanOrEqual(15);
      expect(coversAll(team)).toBe(true);
    }
  });

  it('未知角色或超预算返回 null', () => {
    expect(planAutoDraft(['no-such-character'], candidates)).toBeNull();
    const expensive: AutoDraftCandidate[] = ['a', 'b', 'c', 'd'].map((id) => ({
      id,
      price: 5,
      dimension: 'red',
    }));
    expect(planAutoDraft(expensive.map((item) => item.id), expensive)).toBeNull();
  });
});
