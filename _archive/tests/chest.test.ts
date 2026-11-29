import { describe, expect, it } from 'vitest';
import { chestTierForRoll, chooseNode, createRun } from '../src/game/run/run';
import { chooseEventOption, closeEvent } from '../src/game/run/events';
import { generateMap } from '../src/game/run/map';
import { content } from '../src/content';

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

describe('? 箱三形态', () => {
  it('70/20/10 档位边界正确', () => {
    expect(chestTierForRoll(0)).toBe('small');
    expect(chestTierForRoll(0.6999)).toBe('small');
    expect(chestTierForRoll(0.7)).toBe('locked');
    expect(chestTierForRoll(0.8999)).toBe('locked');
    expect(chestTierForRoll(0.9)).toBe('mimic');
    expect(chestTierForRoll(0.9999)).toBe('mimic');
  });

  it('第 2、7 层各有一个问号箱节点', () => {
    const map = generateMap(7);
    for (const layer of [2, 7]) {
      expect(map[layer]!.map((node) => node.kind)).toContain('chest');
    }
  });

  it('小箱给 25 金与普通/罕见遗物', () => {
    const state = run();
    enter(state, 'ev-chest-small');
    expect(chooseEventOption(state, 'open').ok).toBe(true);
    expect(state.gold).toBe(25);
    expect(state.relics).toHaveLength(1);
    const relicId = state.relics[0]!;
    const rarity = content.relics.find((item) => item.id === relicId)?.rarity;
    expect(['common', 'uncommon']).toContain(rarity);
  });

  it('上锁箱需要 40 金，开箱后净得 20 金', () => {
    const state = run();
    state.gold = 40;
    enter(state, 'ev-chest-locked');
    expect(chooseEventOption(state, 'open').ok).toBe(true);
    expect(state.gold).toBe(60);
    expect(state.relics).toHaveLength(1);
  });

  it('宝箱怪会转成一场精英战', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const state = createRun({ seed, bandId: 'b1' });
      const chest = state.map[2]!.find((node) => node.kind === 'chest')!;
      const start = state.map[1]!.find((node) => node.next.includes(chest.id));
      if (!start) continue;
      state.phase = 'map';
      state.layer = 1;
      state.nodeId = start.id;
      expect(chooseNode(state, chest.id).ok).toBe(true);
      if ((state.phase as string) === 'battle' && chest.chestMimic) {
        expect(chest.kind).toBe('elite');
        expect(chest.enemyId).toBeTruthy();
        expect(state.combat?.enemyId).toBe(chest.enemyId);
        return;
      }
    }
    throw new Error('300 个种子内没有出现宝箱怪精英战');
  });
});
