import { describe, expect, it } from 'vitest';
import { createRun } from '../src/game/run/run';
import { chooseEventOption, closeEvent } from '../src/game/run/events';
import { generateMap } from '../src/game/run/map';

type RunState = ReturnType<typeof createRun>;

function run(): RunState {
  return createRun({ seed: 11, bandId: 'b1' });
}

function enter(state: RunState, eventId: string): void {
  state.phase = 'event';
  state.event = {
    defId: eventId,
    stage: 'choice',
    optionId: null,
    cardChoices: [],
    message: '',
    goldDelta: 0,
  };
}

describe('固定普通宝箱', () => {
  it('第 6 层两个节点都指向普通宝箱事件', () => {
    for (const seed of [1, 42, 20261118]) {
      const chests = generateMap(seed)[5]!;
      expect(chests).toHaveLength(2);
      expect(chests.map((node) => node.kind)).toEqual(['event', 'event']);
      expect(chests.map((node) => node.eventId)).toEqual([
        'ev-chest-common',
        'ev-chest-common-b',
      ]);
    }
  });

  it('打开宝箱获得 25 金币与 1 件遗物', () => {
    const state = run();
    const before = state.relics.length;
    enter(state, 'ev-chest-common');
    expect(chooseEventOption(state, 'open').ok).toBe(true);
    expect(state.gold).toBe(25);
    expect(state.relics.length).toBe(before + 1);
    expect(state.event?.stage).toBe('result');
    closeEvent(state);
    expect(state.phase).toBe('map');
  });

  it('离开宝箱不获得任何奖励', () => {
    const state = run();
    enter(state, 'ev-chest-common-b');
    expect(chooseEventOption(state, 'leave').ok).toBe(true);
    expect(state.gold).toBe(0);
    expect(state.relics).toHaveLength(0);
  });
});
