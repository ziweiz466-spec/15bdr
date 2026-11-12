import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import {
  DRAFT_BUDGET,
  DRAFT_SIZE,
  draftCost,
  draftDeck,
  draftCharacters,
  fillDraftWithBand,
  toggleDraftCharacter,
} from '../src/game/draft/draft';
import { summarizeDeck } from '../src/game/draft/deck';
import { createRun } from '../src/game/run/run';
import { chooseNode, currentCombat } from '../src/game/run/run';
import { createCombat } from '../src/game/combat/engine';

describe('跨队自选（draft）', () => {
  it('默认整队总价等于预算', () => {
    for (const band of content.bands) {
      const selected = fillDraftWithBand(band.id);
      expect(selected).toHaveLength(DRAFT_SIZE);
      expect(draftCost(selected)).toBe(DRAFT_BUDGET);
      expect(draftDeck(selected).length).toBeGreaterThan(0);
    }
  });

  it('可以跨队混编，卡组只包含所选角色', () => {
    const selected = ['b1-a', 'b2-b', 'b3-c', 'b4-d', 'b1-e'];
    expect(draftCost(selected)).toBeLessThanOrEqual(DRAFT_BUDGET);
    const chars = draftCharacters(selected);
    const deck = draftDeck(selected);
    for (const char of chars) {
      expect(deck).toContain(char.uniqueCardId);
    }
    const summary = summarizeDeck(deck, content.cards);
    expect(summary.total).toBe(deck.length);
  });

  it('超过 5 人时拒绝', () => {
    let selected: string[] = [];
    const ids = content.characters.slice(0, 6).map((c) => c.id);
    for (const id of ids.slice(0, 5)) {
      selected = toggleDraftCharacter(selected, id).selected;
    }
    const result = toggleDraftCharacter(selected, ids[5]!);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('5 人');
  });

  it('超过预算时拒绝', () => {
    const result = toggleDraftCharacter(['b1-a', 'b1-b', 'b2-a', 'b2-b'], 'b3-a');
    expect(result.ok).toBe(false);
    expect(result.error).toContain('预算');
  });

  it('再次点击可取消', () => {
    const added = toggleDraftCharacter([], 'b1-a');
    expect(added.selected).toEqual(['b1-a']);
    const removed = toggleDraftCharacter(added.selected, 'b1-a');
    expect(removed.selected).toEqual([]);
  });
});

describe('自定义队伍进入战斗', () => {
  it('createCombat 使用传入的五名角色', () => {
    const ids = ['b2-a', 'b3-b', 'b4-c', 'b1-d', 'b2-e'];
    const state = createCombat({ seed: 1, bandId: 'b2', characterIds: ids, enemyId: 'enemy-practice-room' });
    expect(state.characterIds).toEqual(ids);
  });

  it('人数不足时拒绝', () => {
    expect(() =>
      createCombat({ seed: 1, bandId: 'b1', characterIds: ['b1-a'], enemyId: 'enemy-practice-room' }),
    ).toThrow('5 人');
  });

  it('单局沿用自定义队伍', () => {
    const ids = ['b1-a', 'b2-b', 'b3-c', 'b4-d', 'b1-e'];
    const run = createRun({ seed: 5, bandId: 'b1', characterIds: ids });
    expect(run.characterIds).toEqual(ids);
    const node = run.map[0]?.[0];
    expect(node).toBeDefined();
    chooseNode(run, node!.id);
    expect(currentCombat(run)?.characterIds).toEqual(ids);
  });
});
