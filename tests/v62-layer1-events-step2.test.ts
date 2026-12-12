import { describe, expect, it } from 'vitest';
import {
  ACT1_EVENTS,
  ACT2_EVENTS,
  ACT3_EVENTS,
  ALL_EVENTS,
  ALL_RELICS,
  CARD_BY_ID,
  MEMBER_BY_ID,
  MYGO_MEMBERS,
} from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { ensureChestRoom } from '../src/game/chest';
import {
  applyCraftAndCopyAtEventRoom,
  chooseEventOption,
  chooseRareCardAtEvent,
  chooseRelicOptionAtEvent,
  copyCardAtEventRoom,
  ensureEventRoom,
  leaveEventRoom,
  resolveRhythmMinigame,
} from '../src/game/event';
import { cashOutScratchMinigame } from '../src/game/event-minigames-l2';
import { rollRelicFromPool } from '../src/game/relics';
import { RunController } from '../src/game/run-state';
import { SHOP_REMOVE_ACT_SURCHARGE, SHOP_REMOVE_BASE_PRICE, SHOP_REMOVE_STEP_PRICE } from '../src/game/shop';

function createMemoryStorage(): StorageAdapter {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, v); },
    removeItem: (k) => { store.delete(k); },
  };
}

describe('V6.2 Layer 1 正式事件池与 Step 2 调参验证', () => {
  it('严格落实分幕独立 + 单局 seenEventIds 防重 + 相邻同 tag 冷却', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'L1-COOLDOWN', memberIds: MYGO_MEMBERS.map((m) => m.id) });
    run.transitionTo('map');

    let prevTag: string | undefined;
    for (let i = 0; i < 6; i += 1) {
      run.transitionTo('event', { floor: i + 1, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 1; } });
      const ev = ensureEventRoom(run)!;
      const def = ACT1_EVENTS.find((e) => e.id === ev.eventId);
      expect(def).toBeDefined();
      expect(def?.act).toBe(1);
      if (prevTag) expect(def?.tag).not.toBe(prevTag);
      prevTag = def?.tag;

      if (ev.minigame?.kind === 'rhythm') {
        resolveRhythmMinigame(run, 0, true);
      } else if (ev.minigame?.kind === 'scratch') {
        cashOutScratchMinigame(run);
      } else {
        const lastChoice = ev.dynamicChoices?.[ev.dynamicChoices.length - 1] ?? def!.choices[def!.choices.length - 1]!;
        chooseEventOption(run, lastChoice.id);
      }
      if (run.state.currentRoom?.event?.resolved) leaveEventRoom(run);
    }

    const seen = run.state.seenEventIds ?? [];
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('遗物互斥替代：狂热应援会转战斗力探测器；已持有时再降级为 +55 金', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'L1-MUTEX', memberIds: MYGO_MEMBERS.map((m) => m.id) });
    run.addRelic('relic_fan_basket');
    run.transitionTo('map');
    run.transitionTo('event', { floor: 3, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 2; } });

    const fanVisit = ACT2_EVENTS.find((e) => e.id === 'evt_act2_fanclub_visit')!;
    ensureEventRoom(run, [fanVisit]);
    chooseEventOption(run, 'fanclub_gift', [fanVisit]);
    expect(run.state.relicIds).toContain('relic_scouter');
    expect(run.state.deck.some((c) => c.defId === 'curse_anti_fan')).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);
  });

  it('跨幕总谱联动链：残破总谱 -> 大师手抄总谱 -> 传奇安可乐章（且链遗物不进常规随机池）', () => {
    const rng = new MultiStreamRng('CHAIN-EXCLUDE').stream('reward');
    for (let i = 0; i < 60; i += 1) {
      const rolled = rollRelicFromPool([], { act: 2, pools: ['common', 'elite', 'boss', 'event'] }, rng);
      expect(rolled?.id).not.toBe('relic_master_score');
      expect(rolled?.id).not.toBe('relic_legend_encore');
    }

    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'CHAIN-RUN', memberIds: MYGO_MEMBERS.map((m) => m.id) });
    run.addGold(120);
    run.transitionTo('map');

    // Act 1 起：买下残破总谱
    run.transitionTo('event', { floor: 3, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 1; } });
    const c1 = ACT1_EVENTS.find((e) => e.id === 'evt_act1_chain_score')!;
    ensureEventRoom(run, [c1]);
    chooseEventOption(run, 'chain1_buy', [c1]);
    expect(run.state.deck.some((c) => c.defId === 'event_tattered_score')).toBe(true);
    leaveEventRoom(run);

    // Act 2 承：持有残破总谱后自动优先刷出老调音师并修为【大师手抄总谱】
    run.transitionTo('event', { floor: 4, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 2; } });
    const ev2 = ensureEventRoom(run, ALL_EVENTS)!;
    expect(ev2.eventId).toBe('evt_act2_chain_tuner');
    chooseEventOption(run, 'chain2_restore');
    expect(run.state.relicIds).toContain('relic_master_score');
    expect(run.state.deck.some((c) => c.defId === 'event_tattered_score')).toBe(false);
    leaveEventRoom(run);

    // Act 3 合：持有大师手抄总谱后自动刷出制作人并升级为【传奇安可乐章】
    run.transitionTo('event', { floor: 4, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 3; } });
    const ev3 = ensureEventRoom(run, ALL_EVENTS)!;
    expect(ev3.eventId).toBe('evt_act3_chain_producer');
    chooseEventOption(run, 'chain3_premiere');
    expect(run.state.relicIds).not.toContain('relic_master_score');
    expect(run.state.relicIds).toContain('relic_legend_encore');
    leaveEventRoom(run);
  });

  it('Act 2 野生大佬入队、效果器二选一/宝箱稀有3选1、Act 3 派遣与退队危机、八卦贴膜复制', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'L1-MEMBERS', memberIds: MYGO_MEMBERS.map((m) => m.id) });
    run.addGold(300);
    run.transitionTo('map');

    // 1. 会咬人的闪耀宝箱：硬撬开箱 -> 稀有 3 选 1 + 40 金
    run.transitionTo('event', { floor: 2, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 1; } });
    const mimic = ACT1_EVENTS.find((e) => e.id === 'evt_act1_mimic_chest')!;
    const pMimic = ensureEventRoom(run, [mimic])!;
    chooseEventOption(run, 'chest_pry', [mimic]);
    expect(pMimic.pendingCardChoice?.length).toBe(3);
    const pickedRare = pMimic.pendingCardChoice![0]!;
    expect(chooseRareCardAtEvent(run, pickedRare).ok).toBe(true);
    expect(run.state.deck.some((c) => c.defId === pickedRare)).toBe(true);
    leaveEventRoom(run);

    // 2. 地下改装效果器作坊：二选一遗物
    run.transitionTo('event', { floor: 3, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 2; } });
    const workshop = ACT2_EVENTS.find((e) => e.id === 'evt_act2_pedal_workshop')!;
    const pWork = ensureEventRoom(run, [workshop])!;
    chooseEventOption(run, 'workshop_pedal', [workshop]);
    expect(pWork.pendingRelicChoice).toEqual(['relic_vintage_pedal', 'relic_modded_distortion']);
    expect(chooseRelicOptionAtEvent(run, 'relic_modded_distortion').ok).toBe(true);
    expect(run.state.relicIds).toContain('relic_modded_distortion');
    leaveEventRoom(run);

    // 3. 雨夜野生大佬入伙（无 N 路人时转为 +2 排练点）
    const ptsBefore = run.state.rehearsalPoints;
    run.transitionTo('event', { floor: 4, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 2; } });
    const stray = ACT2_EVENTS.find((e) => e.id === 'evt_act2_stray_pro')!;
    ensureEventRoom(run, [stray]);
    chooseEventOption(run, 'stray_ramen', [stray]);
    expect(run.state.rehearsalPoints).toBe(ptsBefore + 2);
    leaveEventRoom(run);

    // 4. 八卦周刊：卖猛料贴全息/出框并复制 1 张进牌库
    const deckLen = run.state.deck.length;
    run.transitionTo('event', { floor: 3, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 3; } });
    const tabloid = ACT3_EVENTS.find((e) => e.id === 'evt_act3_tabloid_interview')!;
    ensureEventRoom(run, [tabloid]);
    chooseEventOption(run, 'tabloid_scoop', [tabloid]);
    expect(applyCraftAndCopyAtEventRoom(run, 0).ok).toBe(true);
    expect(run.state.deck.length).toBe(deckLen + 2); // +1 黑牌 +1 复制牌
    leaveEventRoom(run);

    // 5. 黑心预付款：卖身流量约 + 复制 1 张牌
    run.transitionTo('event', { floor: 5, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 2; } });
    const broker = ACT2_EVENTS.find((e) => e.id === 'evt_act2_broker_advance')!;
    ensureEventRoom(run, [broker]);
    chooseEventOption(run, 'broker_traffic', [broker]);
    expect(copyCardAtEventRoom(run, 0).ok).toBe(true);
    leaveEventRoom(run);

    // 6. 夜间救场 & 退队危机：狠心放手换取 N 路人 + +140 金 + 全队永久 +3
    run.transitionTo('event', { floor: 5, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 3; } });
    const crisis = ACT3_EVENTS.find((e) => e.id === 'evt_act3_quarrel_crisis')!;
    const pCrisis = ensureEventRoom(run, [crisis])!;
    const leaverId = pCrisis.targetMemberDefId!;
    expect(leaverId).toBeTruthy();
    const goldBeforeKick = run.state.gold;
    chooseEventOption(run, 'crisis_kick', [crisis]);
    expect(run.state.gold).toBe(goldBeforeKick + 140);
    expect(run.state.members.some((m) => m.defId === leaverId)).toBe(false);
    expect(run.state.members.some((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N')).toBe(true);
    expect(ALL_RELICS.some((r) => r.id === 'relic_legend_encore')).toBe(true);
    expect(SHOP_REMOVE_BASE_PRICE).toBe(25);
    expect(SHOP_REMOVE_STEP_PRICE).toBe(10);
    expect(SHOP_REMOVE_ACT_SURCHARGE).toBe(10);
    expect(CARD_BY_ID.get('starter_full_play')?.playEffects?.[0]).toMatchObject({ amount: 4 });
  });

  it('Step 2 收紧宝箱遗物：Act 1 F6 必出普通遗物，Act 2/3 F6 为 35% 遗物 / 否则 +45 金', () => {
    const storage = createMemoryStorage();
    let relicCountAct2 = 0;
    let goldFallbackCountAct2 = 0;
    for (let i = 0; i < 40; i += 1) {
      const run = RunController.startNew(storage, { seed: `CHEST-TIGHT-${i}` });
      run.transitionTo('map');
      run.transitionTo('chest', { floor: 6, room: { nodeKind: 'chest' }, mutate: (s) => { s.act = 2; } });
      const ch = ensureChestRoom(run)!;
      if (ch.relicId) relicCountAct2 += 1;
      else if (ch.bonusGold === 45) goldFallbackCountAct2 += 1;
    }
    expect(relicCountAct2).toBeGreaterThan(0);
    expect(goldFallbackCountAct2).toBeGreaterThan(0);
    expect(relicCountAct2 + goldFallbackCountAct2).toBe(40);
  });
});
