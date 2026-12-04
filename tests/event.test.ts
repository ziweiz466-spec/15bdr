import { describe, expect, it } from 'vitest';
import { ACT1_EVENTS, ACT1_RELICS } from '../src/content/catalog';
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

    const brokenString = ACT1_EVENTS.find((e) => e.id === 'event_broken_string')!;
    const payload = ensureEventRoom(run, [brokenString]);
    expect(payload?.eventId).toBe('event_broken_string');

    // 金币不足时不能选择需 40 金币的选项
    const blocked = chooseEventOption(run, 'coated_strings', [brokenString]);
    expect(blocked.ok).toBe(false);

    // 选择永久删牌选项，进入待删牌状态
    const pickRemove = chooseEventOption(run, 'clean_old_scores', [brokenString]);
    expect(pickRemove.ok).toBe(true);
    expect(pickRemove.payload?.pendingRemoveCount).toBe(1);
    expect(pickRemove.payload?.resolved).toBe(false);

    // 未完成删牌前禁止离开
    expect(leaveEventRoom(run).ok).toBe(false);

    // 模拟刷新 SL 恢复
    const resumed = RunController.resume(storage);
    expect(resumed).not.toBeNull();
    const resumedRun = resumed!.controller;
    expect(resumedRun.state.phase).toBe('event');
    expect(resumedRun.state.currentRoom?.event?.pendingRemoveCount).toBe(1);

    const beforeDeckLen = resumedRun.state.deckCardIds.length;
    const rm = removeCardAtEvent(resumedRun, 0);
    expect(rm.ok).toBe(true);
    expect(resumedRun.state.deckCardIds).toHaveLength(beforeDeckLen - 1);
    expect(resumedRun.state.currentRoom?.event?.resolved).toBe(true);

    // 完成后可正常返回路线图
    const left = leaveEventRoom(resumedRun);
    expect(left.ok).toBe(true);
    expect(resumedRun.state.phase).toBe('map');
  });

  it('grants gold/rehearsal/cards and falls back to +60 gold when relic pool is exhausted', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'EVENT-REWARDS' });
    run.addGold(50);
    // 持有全部 10 件第一幕遗物，验证事件抽遗物优雅降级为 +60 金币
    for (const r of ACT1_RELICS) {
      run.addRelic(r.id);
    }
    run.transitionTo('map');
    run.transitionTo('event', { room: { nodeKind: 'event' } });

    const brokenString = ACT1_EVENTS.find((e) => e.id === 'event_broken_string')!;
    ensureEventRoom(run, [brokenString]);
    const fallbackRes = chooseEventOption(run, 'coated_strings', [brokenString]);
    expect(fallbackRes.ok).toBe(true);
    // -40 金币 + 60 遗物池空保底 = 50 - 40 + 60 = 70
    expect(run.state.gold).toBe(70);
    expect(fallbackRes.payload?.addedRelicIds).toEqual([]);
    expect(fallbackRes.payload?.resolved).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 再验证随机给卡事件（绝不给出衍生卡或专属卡）
    run.transitionTo('event', { room: { nodeKind: 'event' } });
    const flyer = ACT1_EVENTS.find((e) => e.id === 'event_livehouse_flyer')!;
    ensureEventRoom(run, [flyer]);
    const res = chooseEventOption(run, 'treat_hot_drink', [flyer]);
    expect(res.ok).toBe(true);
    expect(run.state.gold).toBe(40);
    expect(res.payload?.addedCardIds).toHaveLength(1);
    expect(res.payload?.resolved).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);
  });
});
