import { describe, expect, it } from 'vitest';
import { ACT1_EVENTS, ACT2_EVENTS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import {
  chooseEventOption,
  ensureEventRoom,
  EVENT_PITY_BASE,
  leaveEventRoom,
  removeCardAtEvent,
  rollQuestionMarkOutcome,
} from '../src/game/event';
import { createDefaultEventPity, RunController } from '../src/game/run-state';

function createMemoryStorage(): StorageAdapter {
  const raw = new Map<string, string>();
  return {
    getItem: (key) => raw.get(key) ?? null,
    setItem: (key, value) => {
      raw.set(key, value);
    },
    removeItem: (key) => {
      raw.delete(key);
    },
  };
}

describe('P2-1g ? Pity Pool & Act 1 Events', () => {
  it('accumulates un-triggered weights and resets triggered weight on 85/10/3/2 pool', () => {
    const pity = createDefaultEventPity();
    const rng = new MultiStreamRng('PITY-TEST-1').stream('event');

    const first = rollQuestionMarkOutcome(pity, rng);
    if (first === 'event') {
      expect(pity.eventWeight).toBe(EVENT_PITY_BASE.event);
      expect(pity.battleWeight).toBe(EVENT_PITY_BASE.battle * 2);
      expect(pity.shopWeight).toBe(EVENT_PITY_BASE.shop * 2);
      expect(pity.chestWeight).toBe(EVENT_PITY_BASE.chest * 2);
      expect(pity.lastWasShop).toBe(false);
    } else {
      expect(pity.eventWeight).toBe(EVENT_PITY_BASE.event * 2);
    }
  });

  it('never rolls shop twice in a row when lastWasShop is true', () => {
    const rng = new MultiStreamRng('NO-DOUBLE-SHOP').stream('event');
    for (let i = 0; i < 40; i += 1) {
      const pity = {
        eventWeight: 85,
        battleWeight: 10,
        shopWeight: 9999,
        chestWeight: 2,
        lastWasShop: true,
      };
      const outcome = rollQuestionMarkOutcome(pity, rng);
      expect(outcome).not.toBe('shop');
      expect(pity.lastWasShop).toBe(false);
    }
  });

  it('resolves event choice, persists pending card removal across SL, and returns to map', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'EVENT-SL-TEST' });
    run.transitionTo('map');
    run.transitionTo('event', { room: { nodeKind: 'event' } });

    const cornerScore = ACT1_EVENTS.find((e) => e.id === 'evt_act1_corner_score')!;
    const payload = ensureEventRoom(run, [cornerScore]);
    expect(payload?.eventId).toBe('evt_act1_corner_score');

    // 选择整理旧包：免费永久删除 1 张初始卡
    const pickRemove = chooseEventOption(run, 'corner_tidy', [cornerScore]);
    expect(pickRemove.ok).toBe(true);
    expect(pickRemove.payload?.pendingRemoveCount).toBe(1);
    expect(pickRemove.payload?.pendingRemoveFilter).toBe('starter');
    expect(pickRemove.payload?.resolved).toBe(false);

    // 未完成删牌前禁止离开
    expect(leaveEventRoom(run).ok).toBe(false);

    // 模拟刷新 SL 恢复
    const resumed = RunController.resume(storage);
    expect(resumed).not.toBeNull();
    const resumedRun = resumed!.controller;
    expect(resumedRun.state.phase).toBe('event');
    expect(resumedRun.state.currentRoom?.event?.pendingRemoveCount).toBe(1);

    const beforeDeckLen = resumedRun.state.deck.length;
    const starterIdx = resumedRun.state.deck.findIndex((c) => c.defId.startsWith('starter_'));
    const rm = removeCardAtEvent(resumedRun, starterIdx);
    expect(rm.ok).toBe(true);
    expect(resumedRun.state.deck).toHaveLength(beforeDeckLen - 1);
    expect(resumedRun.state.currentRoom?.event?.resolved).toBe(true);

    // 完成后可正常返回路线图
    const left = leaveEventRoom(resumedRun);
    expect(left.ok).toBe(true);
    expect(resumedRun.state.phase).toBe('map');
  });

  it('grants gold/cards and falls back to +55 gold when relic is already owned', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'EVENT-REWARDS' });
    // 持有大妈扇后再次获取时自动降级为 +55 金币
    run.addRelic('relic_tui_fan');
    run.addGold(80);
    const goldBeforeFallback = run.state.gold;
    run.transitionTo('map');
    run.transitionTo('event', { floor: 3, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 2; } });

    const auntie = ACT2_EVENTS.find((e) => e.id === 'evt_act2_auntie_advice')!;
    ensureEventRoom(run, [auntie]);
    const fallbackRes = chooseEventOption(run, 'auntie_fan', [auntie]);
    expect(fallbackRes.ok).toBe(true);
    expect(run.state.gold - goldBeforeFallback).toBe(-60 + 55);
    expect(fallbackRes.payload?.addedRelicIds).toEqual([]);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 验证疯狂星期四买深夜便当 (-20 金获白衍生卡)
    const goldBeforeBento = run.state.gold;
    run.transitionTo('event', { floor: 4, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 1; } });
    const thursday = ACT1_EVENTS.find((e) => e.id === 'evt_act1_crazy_thursday')!;
    ensureEventRoom(run, [thursday]);
    const res = chooseEventOption(run, 'thursday_bento', [thursday]);
    expect(res.ok).toBe(true);
    expect(run.state.gold).toBe(goldBeforeBento - 20);
    expect(res.payload?.addedCardIds).toEqual(['event_late_bento']);
    expect(res.payload?.resolved).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);
  });
});
