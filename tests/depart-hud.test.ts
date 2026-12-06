import { describe, expect, it } from 'vitest';
import { MYGO_MEMBERS } from '../src/content/catalog';
import type { StorageAdapter } from '../src/core/save';
import { createInitialRunState, RunController } from '../src/game/run-state';
import {
  BAND_BUDGET_LIMIT,
  buildDepartRosterSummary,
  swapDepartSlots,
} from '../src/ui/depart-view';
import { renderRunHudHtml, summarizeRunDeck } from '../src/ui/run-hud';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('P2-1c Depart Roster & Persistent Run HUD', () => {
  it('summarizes MyGO 5-member roster with 15/15 budget and 46 total base score', () => {
    const state = createInitialRunState({
      seed: 'DEPART-CHECK',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    const summary = buildDepartRosterSummary(state.members);

    expect(summary.members).toHaveLength(5);
    expect(summary.budgetLimit).toBe(BAND_BUDGET_LIMIT);
    expect(summary.totalCost).toBe(15);
    expect(summary.totalBaseScore).toBe(46);
    expect(summary.members.every((m) => m.starterCard !== null)).toBe(true);
    expect(summary.members.map((m) => m.state.slotIndex)).toEqual([0, 1, 2, 3, 4]);
  });

  it('swaps depart member slots and persists new order across room save/resume', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'SWAP-SAVE',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    const originalFirst = run.state.members[0]!.defId;
    const originalCenter = run.state.members[2]!.defId;

    expect(swapDepartSlots(run.state.members, 0, 0)).toBe(false);
    expect(swapDepartSlots(run.state.members, 0, 2)).toBe(true);
    run.saveCheckpoint('DEPART_REORDER');

    expect(run.state.members[0]!.defId).toBe(originalCenter);
    expect(run.state.members[2]!.defId).toBe(originalFirst);

    const restored = RunController.resume(storage);
    expect(restored).not.toBeNull();
    expect(restored!.controller.state.members[0]!.defId).toBe(originalCenter);
    expect(restored!.controller.state.members[2]!.defId).toBe(originalFirst);
  });

  it('aggregates starter deck counts by card and color for the deck viewer', () => {
    const state = createInitialRunState({ seed: 'DECK-SUMMARY' });
    const summary = summarizeRunDeck(state.deck);

    expect(summary.total).toBe(16);
    expect(summary.items).toHaveLength(16);
    const totalFromGroups = summary.groups.reduce((acc, g) => acc + g.count, 0);
    expect(totalFromGroups).toBe(16);
    expect(
      summary.byColor.red +
        summary.byColor.blue +
        summary.byColor.yellow +
        summary.byColor.other,
    ).toBe(16);
  });

  it('renders persistent HUD with gold, rehearsal points, floor, deck count, and relics', () => {
    const state = createInitialRunState({ seed: 'HUD-RENDER' });
    const departHtml = renderRunHudHtml(state);
    expect(departHtml).toContain('第 1 幕 · 出发整备');
    expect(departHtml).toContain('暂无遗物');
    expect(departHtml).toContain('data-testid="btn-hud-deck"');

    state.phase = 'map';
    expect(renderRunHudHtml(state)).toContain('第 1 幕 · 第 0 / 10 层');

    state.floor = 4;
    state.gold = 75;
    state.rehearsalPoints = 3;
    state.relicIds.push('relic_eco_metronome');

    const mapHtml = renderRunHudHtml(state);
    expect(mapHtml).toContain('第 1 幕 · 第 4 / 10 层');
    expect(mapHtml).toContain('75');
    expect(mapHtml).toContain('relic_eco_metronome');
    expect(mapHtml).toContain('节能节拍器');
    expect(mapHtml).toContain('遗物 1');
  });
});
