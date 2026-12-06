import { describe, expect, it } from 'vitest';
import { ACT1_EVENTS, ACT1_RELICS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import {
  chooseEventOption,
  confirmEventPack,
  ensureEventRoom,
  EVENT_PITY_BASE,
  leaveEventRoom,
  recycleAllEventPackCards,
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

    const rooftop = ACT1_EVENTS.find((e) => e.id === 'evt_rooftop_playlist')!;
    const payload = ensureEventRoom(run, [rooftop]);
    expect(payload?.eventId).toBe('evt_rooftop_playlist');

    // 选择交换歌单：永久删 1 牌 + 免费普通演出包
    const pickRemove = chooseEventOption(run, 'rooftop_exchange', [rooftop]);
    expect(pickRemove.ok).toBe(true);
    expect(pickRemove.payload?.pendingRemoveCount).toBe(1);
    expect(pickRemove.payload?.resolved).toBe(false);

    // 未完成删牌与卡包分配前禁止离开
    expect(leaveEventRoom(run).ok).toBe(false);

    // 模拟刷新 SL 恢复
    const resumed = RunController.resume(storage);
    expect(resumed).not.toBeNull();
    const resumedRun = resumed!.controller;
    expect(resumedRun.state.phase).toBe('event');
    expect(resumedRun.state.currentRoom?.event?.pendingRemoveCount).toBe(1);

    const beforeDeckLen = resumedRun.state.deck.length;
    const rm = removeCardAtEvent(resumedRun, 0);
    expect(rm.ok).toBe(true);
    expect(resumedRun.state.deck).toHaveLength(beforeDeckLen - 1);
    expect(recycleAllEventPackCards(resumedRun).ok).toBe(true);
    expect(confirmEventPack(resumedRun).ok).toBe(true);
    expect(resumedRun.state.currentRoom?.event?.resolved).toBe(true);

    // 完成后可正常返回路线图
    const left = leaveEventRoom(resumedRun);
    expect(left.ok).toBe(true);
    expect(resumedRun.state.phase).toBe('map');
  });

  it('grants gold/cards and falls back to +60 gold when event relic pool is exhausted', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'EVENT-REWARDS' });
    // 持有全部第一幕遗物，验证事件抽遗物优雅降级为 +60 金币
    for (const r of ACT1_RELICS) {
      run.addRelic(r.id);
    }
    run.transitionTo('map');
    run.transitionTo('event', { room: { nodeKind: 'event' } });

    const modAmp = ACT1_EVENTS.find((e) => e.id === 'evt_risk_mod_amp')!;
    ensureEventRoom(run, [modAmp]);
    const fallbackRes = chooseEventOption(run, 'amp_accept', [modAmp]);
    expect(fallbackRes.ok).toBe(true);
    expect(run.state.gold).toBe(60);
    expect(fallbackRes.payload?.addedRelicIds).toEqual([]);
    expect(recycleAllEventPackCards(run).ok).toBe(true);
    expect(confirmEventPack(run).ok).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 再验证事件奖励卡（便利店深夜便当 +15 金）
    const goldBeforeKonbini = run.state.gold;
    run.transitionTo('event', { room: { nodeKind: 'event' } });
    const konbini = ACT1_EVENTS.find((e) => e.id === 'event_konbini_night')!;
    ensureEventRoom(run, [konbini]);
    const res = chooseEventOption(run, 'konbini_bento', [konbini]);
    expect(res.ok).toBe(true);
    expect(run.state.gold).toBe(goldBeforeKonbini + 15);
    expect(res.payload?.addedCardIds).toEqual(['event_late_bento']);
    expect(res.payload?.resolved).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);
  });
});
