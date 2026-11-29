import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import {
  DRAFT_TAGS_BY_NAME,
  coverTagsFor,
  draftMetaForName,
  qualityForPrice,
} from '../src/game/draft/draft-tags';

const playable = content.characters.filter((char) => ['b5', 'b6', 'b7', 'b8'].includes(char.bandId));

describe('draft tags', () => {
  it('19 名可玩角色都有且只有 4 个互不重复的标签', () => {
    expect(playable).toHaveLength(19);
    for (const char of playable) {
      const meta = draftMetaForName(char.displayName);
      expect(meta, char.displayName).toBeTruthy();
      expect(meta!.tags).toHaveLength(4);
      expect(new Set(meta!.tags).size).toBe(4);
      expect(['red', 'yellow', 'blue']).toContain(meta!.dimension);
    }
    expect(Object.keys(DRAFT_TAGS_BY_NAME).length).toBeGreaterThanOrEqual(19);
  });

  it('同一种子始终从 4 个标签中抽 2 个不重复标签', () => {
    const char = playable[0]!;
    const meta = draftMetaForName(char.displayName)!;
    const a = coverTagsFor(char.displayName, meta.tags, 'ABCDEF');
    const b = coverTagsFor(char.displayName, meta.tags, 'ABCDEF');
    expect(a).toEqual(b);
    expect(a).toHaveLength(2);
    expect(new Set(a).size).toBe(2);
    for (const tag of a) expect(meta.tags).toContain(tag);
  });

  it('品质色按费用 1–5 映射', () => {
    expect([1, 2, 3, 4, 5, 0, 9].map(qualityForPrice)).toEqual([1, 2, 3, 4, 5, 1, 5]);
  });
});
