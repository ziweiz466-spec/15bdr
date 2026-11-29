import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { createRun } from '../src/game/run/run';
import {
  chooseEventOption,
  closeEvent,
  eventDef,
  resolveEventCard,
  resolveEventRemove,
} from '../src/game/run/events';

function run() {
  return createRun({ seed: 11, bandId: 'b1' });
}

function enter(runState: ReturnType<typeof run>, eventId: string) {
  expect(eventDef(eventId)).toBeDefined();
  runState.phase = 'event';
  runState.event = {
    defId: eventId,
    stage: 'choice',
    optionId: null,
    cardChoices: [],
    message: '',
    goldDelta: 0,
  };
}

describe('第一幕 V3 事件', () => {
  it('正式池包含 10 个事件，且每个事件至少两个选项', () => {
    const active = content.events.filter((event) => event.active !== false);
    expect(active).toHaveLength(10);
    for (const event of active) expect(event.options.length).toBeGreaterThanOrEqual(2);
  });

  it('路边捡到亮晶晶：离开获得 15 金币并返回路线', () => {
    const state = run();
    enter(state, 'event-glitter-box');
    expect(chooseEventOption(state, 'leave').ok).toBe(true);
    expect(state.gold).toBe(15);
    expect(state.event?.stage).toBe('result');
    closeEvent(state);
    expect(state.phase).toBe('map');
    expect(state.event).toBeNull();
  });

  it('街头临时加演：金币不足时拒绝，付 40 后进入经验分配', () => {
    const state = run();
    enter(state, 'event-street-encore');
    expect(chooseEventOption(state, 'accept').ok).toBe(false);
    state.gold = 40;
    expect(chooseEventOption(state, 'accept').ok).toBe(true);
    expect(state.gold).toBe(0);
    expect(state.event?.stage).toBe('allocate');
    expect(state.expPool).toBe(2);
  });

  it('二手器材行：卖基础牌获得 30 金币并进入移除选择', () => {
    const state = run();
    enter(state, 'event-secondhand-gear');
    expect(chooseEventOption(state, 'sell').ok).toBe(true);
    expect(state.gold).toBe(30);
    expect(state.event?.stage).toBe('pickRemove');
    const before = state.deckCardIds.length;
    expect(resolveEventRemove(state, state.deck[0]!.uid).ok).toBe(true);
    expect(state.deck.length).toBe(before - 1);
  });

  it('自动贩卖机：拍两下花 10 金币进入选卡，可加入卡组', () => {
    const state = run();
    state.gold = 10;
    enter(state, 'event-vending-machine');
    expect(chooseEventOption(state, 'shake').ok).toBe(true);
    expect(state.gold).toBe(0);
    expect(state.event?.stage).toBe('pickCard');
    expect(state.event?.cardChoices).toHaveLength(1);
    const before = state.deckCardIds.length;
    expect(resolveEventCard(state, state.event!.cardChoices[0]!).ok).toBe(true);
    expect(state.deckCardIds.length).toBe(before + 1);
  });

  it('事件节点都携带 eventId', () => {
    const state = run();
    const events = state.map.flat().filter((node) => node.kind === 'event');
    expect(events.length).toBeGreaterThan(0);
    for (const node of events) expect(node.eventId).toBeTruthy();
  });
});
