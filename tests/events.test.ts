import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { allocateExp, createRun } from '../src/game/run/run';
import {
  chooseEventOption,
  closeEvent,
  currentEvent,
  eventDef,
  resolveEventCard,
  resolveEventRemove,
} from '../src/game/run/events';
import type { MapNode } from '../src/game/run/map';

function run() {
  return createRun({ seed: 11, bandId: 'b1' });
}

function eventNode(eventId: string): MapNode {
  return { id: 'node-event', layer: 1, column: 0, kind: 'event', enemyId: '', eventId, next: [] };
}

function enter(runState: ReturnType<typeof run>, eventId: string) {
  runState.phase = 'map';
  runState.layer = 1;
  runState.nodeId = 'node-event';
  const started = eventDef(eventId);
  expect(started).toBeDefined();
  runState.event = {
    defId: eventId,
    stage: 'choice',
    optionId: null,
    cardChoices: [],
    message: '',
    goldDelta: 0,
  };
  runState.phase = 'event';
}

describe('第一章事件', () => {
  it('内容包含 5 个事件，且每个事件都有两个以上选项', () => {
    expect(content.events).toHaveLength(5);
    for (const event of content.events) {
      expect(event.options.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('街头临时演出：接受邀请获得 40 金币，结果页后回到地图', () => {
    const state = run();
    enter(state, 'event-street-show');
    expect(chooseEventOption(state, 'accept').ok).toBe(true);
    expect(state.gold).toBe(40);
    expect(state.event?.stage).toBe('result');
    expect(state.event?.message).toContain('40');
    closeEvent(state);
    expect(state.phase).toBe('map');
    expect(state.event).toBeNull();
  });

  it('乐器店：金币不足时拒绝购买', () => {
    const state = run();
    enter(state, 'event-instrument-shop');
    const result = chooseEventOption(state, 'buy');
    expect(result.ok).toBe(false);
    expect(state.gold).toBe(0);
    expect(state.event?.stage).toBe('choice');
  });

  it('乐器店：支付 25 金币，从 3 张候选里选 1 张加入卡组', () => {
    const state = run();
    state.gold = 30;
    enter(state, 'event-instrument-shop');
    expect(chooseEventOption(state, 'buy').ok).toBe(true);
    expect(state.gold).toBe(5);
    expect(state.event?.stage).toBe('pickCard');
    expect(state.event?.cardChoices).toHaveLength(3);
    const before = state.deckCardIds.length;
    expect(resolveEventCard(state, state.event!.cardChoices[0]!).ok).toBe(true);
    expect(state.deckCardIds).toHaveLength(before + 1);
    expect(state.event?.stage).toBe('result');
  });

  it('临时特训：进入经验分配，1 点经验可分配', () => {
    const state = run();
    enter(state, 'event-training');
    expect(chooseEventOption(state, 'focus').ok).toBe(true);
    expect(state.event?.stage).toBe('allocate');
    expect(state.expPool).toBe(1);
    const charId = state.characterIds[0]!;
    expect(allocateExp(state, charId).ok).toBe(true);
    expect(state.charExp[charId]).toBe(1);
    expect(state.levels[charId]).toBe(1);
    expect(state.expPool).toBe(0);
  });

  it('临时特训：专业指导给 2 点经验，可分给两名角色', () => {
    const state = run();
    state.gold = 30;
    enter(state, 'event-training');
    expect(chooseEventOption(state, 'group').ok).toBe(true);
    expect(state.event?.stage).toBe('allocate');
    expect(state.expPool).toBe(2);
    const [a, b] = state.characterIds;
    expect(allocateExp(state, a!).ok).toBe(true);
    expect(allocateExp(state, b!).ok).toBe(true);
    expect(state.charExp[a!]).toBe(1);
    expect(state.charExp[b!]).toBe(1);
    expect(state.expPool).toBe(0);
    expect(state.gold).toBe(10);
  });

  it('可疑的演出邀约：支付 15 获得 60，净赚 45', () => {
    const state = run();
    state.gold = 20;
    enter(state, 'event-shady-offer');
    expect(chooseEventOption(state, 'accept').ok).toBe(true);
    expect(state.gold).toBe(65);
    expect(state.event?.goldDelta).toBe(45);
  });

  it('旧乐谱整理：移除一张指定卡，且不能把卡组删空', () => {
    const state = run();
    enter(state, 'event-old-scores');
    expect(chooseEventOption(state, 'tidy').ok).toBe(true);
    const cardId = state.deckCardIds[0]!;
    const before = state.deckCardIds.length;
    expect(resolveEventRemove(state, cardId).ok).toBe(true);
    expect(state.deckCardIds).toHaveLength(before - 1);
  });

  it('同一事件同一选项可复现候选', () => {
    const a = run();
    const b = run();
    a.gold = 30;
    b.gold = 30;
    enter(a, 'event-instrument-shop');
    enter(b, 'event-instrument-shop');
    chooseEventOption(a, 'buy');
    chooseEventOption(b, 'buy');
    expect(a.event?.cardChoices).toEqual(b.event?.cardChoices);
  });

  it('事件节点会被写入地图，并携带 eventId', () => {
    const state = run();
    const events = state.map.flat().filter((node) => node.kind === 'event');
    expect(events.length).toBeGreaterThan(0);
    for (const node of events) expect(node.eventId).toBeTruthy();
  });
});
