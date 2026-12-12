import { describe, expect, it } from 'vitest';
import { ACT1_EVENTS, ACT2_EVENTS, ACT3_EVENTS, ALL_EVENTS, MYGO_MEMBERS } from '../src/content/catalog';
import { validateEvents } from '../src/content/validate';
import type { StorageAdapter } from '../src/core/save';
import { handleSimEvent } from '../src/game/act1-sim-event-policy';
import {
  abandonEventMixedPack,
  applyCraftAtEvent,
  clearItabagObstacle,
  ensureEventRoom,
  leaveEventRoom,
  placeItabagItem,
  resolveRhythmMinigame,
  zipItabagAndSettle,
} from '../src/game/event';
import { unplaceItabagItem } from '../src/game/event-itabag';
import {
  cashOutScratchMinigame,
  pullRouletteTrigger,
  scratchMinigameTile,
  stopRouletteMinigame,
} from '../src/game/event-minigames-l2';
import { RunController } from '../src/game/run-state';

function createMemoryStorage(): StorageAdapter {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, v); },
    removeItem: (k) => { store.delete(k); },
  };
}

describe('V6.2 Layer 2 娱乐小游戏专项验证', () => {
  it('4 席 Layer 2 小游戏事件已正式入池三幕（9+9+8=26）且均携带 minigame 冷却标签', () => {
    expect(validateEvents(ALL_EVENTS)).toEqual([]);
    const rhythm = ACT1_EVENTS.find((e) => e.id === 'evt_act1_flash_rhythm');
    const scratch = ACT1_EVENTS.find((e) => e.id === 'evt_act1_scratch_card');
    const gear = ACT2_EVENTS.find((e) => e.id === 'evt_act2_gear_case');
    const roulette = ACT3_EVENTS.find((e) => e.id === 'evt_act3_bar_roulette');

    expect(rhythm?.kind).toBe('minigame_rhythm');
    expect(scratch?.kind).toBe('minigame_scratch');
    expect(gear?.kind).toBe('minigame_itabag');
    expect(roulette?.kind).toBe('minigame_roulette');
    for (const ev of [rhythm, scratch, gear, roulette]) {
      expect(ev?.tag).toBe('minigame');
    }
  });

  it('便利店唱片刮刮乐：支持兑奖结算、0 刮离开（+0 金）、SL 恢复与 2 噪点炸卡', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'L2-SCRATCH', memberIds: MYGO_MEMBERS.map((m) => m.id) });
    run.transitionTo('map');

    const scratchDef = ACT1_EVENTS.find((e) => e.id === 'evt_act1_scratch_card')!;

    // 1. 0 刮直接离开：+0 金
    run.transitionTo('event', { floor: 2, room: { nodeKind: 'event' } });
    const ev0 = ensureEventRoom(run, [scratchDef])!;
    expect(ev0.minigame?.kind).toBe('scratch');
    expect(cashOutScratchMinigame(run).ok).toBe(true);
    expect(run.state.gold).toBe(0);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 2. 控制好牌格兑奖（含普通包+精选包叠加补金 & SL 保留）
    run.transitionTo('event', { floor: 3, room: { nodeKind: 'event' } });
    const ev1 = ensureEventRoom(run, [scratchDef])!;
    if (ev1.minigame?.kind !== 'scratch') throw new Error('expected scratch');
    ev1.minigame.tiles = ['gold_30', 'pack_common', 'pack_select', 'craft_foil', 'gold_20', 'gold_20', 'noise', 'noise', 'noise'];
    expect(scratchMinigameTile(run, 0).ok).toBe(true);
    expect(scratchMinigameTile(run, 1).ok).toBe(true);
    expect(scratchMinigameTile(run, 2).ok).toBe(true);

    const resumed = RunController.resume(storage)!.controller;
    const resEv = resumed.state.currentRoom?.event;
    expect(resEv?.minigame?.kind).toBe('scratch');
    if (resEv?.minigame?.kind === 'scratch') {
      expect(resEv.minigame.scratched.slice(0, 3)).toEqual([true, true, true]);
    }
    expect(cashOutScratchMinigame(resumed).ok).toBe(true);
    expect(resumed.state.gold).toBe(48); // 30 + 18 extra pack
    expect(resEv?.activeMixedPack?.tier).toBe('select');
    expect(abandonEventMixedPack(resumed).ok).toBe(true);
    expect(leaveEventRoom(resumed).ok).toBe(true);

    // 3. 刮出第 2 个噪点：炸卡清零并塞【划伤唱片】
    resumed.transitionTo('event', { floor: 4, room: { nodeKind: 'event' } });
    const ev2 = ensureEventRoom(resumed, [scratchDef])!;
    if (ev2.minigame?.kind !== 'scratch') throw new Error('expected scratch 2');
    ev2.minigame.tiles = ['gold_30', 'noise', 'noise', 'gold_20', 'gold_20', 'craft_foil', 'pack_common', 'pack_select', 'noise'];
    const goldBeforeBust = resumed.state.gold;
    expect(scratchMinigameTile(resumed, 0).ok).toBe(true);
    expect(scratchMinigameTile(resumed, 1).busted).toBe(false);
    const bust = scratchMinigameTile(resumed, 2);
    expect(bust.ok).toBe(true);
    expect(bust.busted).toBe(true);
    expect(resumed.state.gold).toBe(goldBeforeBust);
    expect(resumed.state.deck.some((c) => c.defId === 'gray_scratched_disc')).toBe(true);
    expect(leaveEventRoom(resumed).ok).toBe(true);
  });

  it('地下酒吧俄式轮盘：空弹阶梯奖池（含 4 连清膛遗物）与实弹扣体/0体兜底诅咒', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'L2-ROULETTE', memberIds: MYGO_MEMBERS.map((m) => m.id) });
    run.transitionTo('map');
    const rouletteDef = ACT3_EVENTS.find((e) => e.id === 'evt_act3_bar_roulette')!;

    // 1. 4 连空弹清膛：+240 金 + 1 体力 + 稀有/普通遗物
    run.consumeStamina(1);
    const staminaBefore = run.state.stamina;
    run.transitionTo('event', { floor: 3, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 3; } });
    const ev1 = ensureEventRoom(run, [rouletteDef])!;
    if (ev1.minigame?.kind !== 'roulette') throw new Error('expected roulette');
    ev1.minigame.chambers = ['blank', 'blank', 'blank', 'blank', 'live', 'live'];
    for (let i = 0; i < 4; i += 1) {
      expect(pullRouletteTrigger(run).fired).toBe('blank');
    }
    expect(ev1.resolved).toBe(true);
    expect(run.state.gold).toBe(240);
    expect(run.state.stamina).toBe(staminaBefore + 1);
    expect(ev1.addedRelicIds.length + (ev1.goldDelta > 240 ? 1 : 0)).toBeGreaterThanOrEqual(1);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 2. 0 体力走火：不扣至负数，改为塞入【连带违约】+【高音啸叫】
    run.consumeStamina(run.state.stamina);
    expect(run.state.stamina).toBe(0);
    run.transitionTo('event', { floor: 5, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 3; } });
    const ev2 = ensureEventRoom(run, [rouletteDef])!;
    if (ev2.minigame?.kind !== 'roulette') throw new Error('expected roulette 2');
    ev2.minigame.chambers = ['blank', 'live', 'blank', 'blank', 'live', 'blank'];
    expect(pullRouletteTrigger(run).fired).toBe('blank');
    expect(pullRouletteTrigger(run).fired).toBe('live');
    expect(ev2.resolved).toBe(true);
    expect(run.state.gold).toBe(240); // 未额外发金
    expect(run.state.deck.some((c) => c.defId === 'curse_joint_default')).toBe(true);
    expect(run.state.deck.some((c) => c.defId === 'curse_high_pitch')).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 3. 提前收手：0 枪 +0 金
    run.transitionTo('event', { floor: 7, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 3; } });
    ensureEventRoom(run, [rouletteDef]);
    expect(stopRouletteMinigame(run).ok).toBe(true);
    expect(run.state.gold).toBe(240);
    expect(leaveEventRoom(run).ok).toBe(true);
  });

  it('快闪路演零白嫖婉拒与器材箱 4×4 取出重摆均完整闭环，AI 模拟 4 席均可顺利通关节点', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'L2-RHYTHM-GEAR', memberIds: MYGO_MEMBERS.map((m) => m.id) });
    run.transitionTo('map');

    const rhythmDef = ACT1_EVENTS.find((e) => e.id === 'evt_act1_flash_rhythm')!;
    run.transitionTo('event', { floor: 2, room: { nodeKind: 'event' } });
    ensureEventRoom(run, [rhythmDef]);
    expect(resolveRhythmMinigame(run, 0, true).ok).toBe(true);
    expect(run.state.gold).toBe(0);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 器材箱 4×4 支持放置后取出再重放
    const gearDef = ACT2_EVENTS.find((e) => e.id === 'evt_act2_gear_case')!;
    run.transitionTo('event', { floor: 3, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 2; } });
    const gEv = ensureEventRoom(run, [gearDef])!;
    if (gEv.minigame?.kind !== 'itabag') throw new Error('expected gear case');
    clearItabagObstacle(run);
    const ticket = gEv.minigame.queue.find((q) => q.kind === 'ticket')!;
    expect(placeItabagItem(run, ticket.itemId, 0, 0, false).ok).toBe(true);
    expect(unplaceItabagItem(run, ticket.itemId).ok).toBe(true);
    expect(gEv.minigame.queue.some((q) => q.itemId === ticket.itemId)).toBe(true);
    expect(placeItabagItem(run, ticket.itemId, 0, 0, true).ok).toBe(true);
    expect(zipItabagAndSettle(run).ok).toBe(true);
    expect(run.state.gold).toBe(18);
    expect(leaveEventRoom(run).ok).toBe(true);

    // AI 策略驱动全部 4 席 Layer 2 小游戏均无卡死
    for (const [act, def] of [
      [1, rhythmDef],
      [1, ACT1_EVENTS.find((e) => e.id === 'evt_act1_scratch_card')!],
      [2, gearDef],
      [3, ACT3_EVENTS.find((e) => e.id === 'evt_act3_bar_roulette')!],
    ] as const) {
      run.transitionTo('event', { floor: 4, room: { nodeKind: 'event' }, mutate: (s) => { s.act = act; } });
      ensureEventRoom(run, [def]);
      handleSimEvent(run, 'balanced');
      if (run.state.phase === 'event' && run.state.currentRoom?.event?.pendingCraftPool) {
        applyCraftAtEvent(run, 0);
        leaveEventRoom(run);
      }
      expect(run.state.phase).toBe('map');
    }
  });
});
