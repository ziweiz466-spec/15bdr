import { describe, expect, it } from 'vitest';
import { ACT1_EVENTS, ACT2_EVENTS, ACT3_EVENTS, ALL_EVENTS, MYGO_MEMBERS } from '../src/content/catalog';
import type { EventDef } from '../src/content/types';
import { validateEvents } from '../src/content/validate';
import type { StorageAdapter } from '../src/core/save';
import {
  abandonEventCharPack,
  abandonEventMixedPack,
  applyCraftAtEvent,
  cashOutFlipMinigame,
  chooseEventOption,
  clearItabagObstacle,
  confirmEventPack,
  ensureEventRoom,
  flipMinigameTile,
  leaveEventRoom,
  placeItabagItem,
  recycleAllEventPackCards,
  removeCardAtEvent,
  resolveRhythmMinigame,
  zipItabagAndSettle,
} from '../src/game/event';
import { canPlaceItabagRect, getItemDimensions } from '../src/game/event-itabag';
import { RunController } from '../src/game/run-state';

function createMemoryStorage(): StorageAdapter {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, v); },
    removeItem: (k) => { store.delete(k); },
  };
}

describe('P3-5 / Layer 1 正式三幕 22 事件与《痛包 4×4 网格》纯逻辑引擎', () => {
  it('Layer 1 + Layer 2 事件表严格为三幕 26 个事件（9+9+8）且全部通过数据校验', () => {
    expect(ACT1_EVENTS).toHaveLength(9);
    expect(ACT2_EVENTS).toHaveLength(9);
    expect(ACT3_EVENTS).toHaveLength(8);
    expect(ALL_EVENTS).toHaveLength(26);
    expect(validateEvents(ALL_EVENTS)).toEqual([]);
    expect(ALL_EVENTS.filter((e) => e.kind === 'special_battle')).toHaveLength(2);
    expect(ALL_EVENTS.some((e) => e.id === 'evt_act1_chain_score')).toBe(true);
    expect(ALL_EVENTS.some((e) => e.id === 'evt_act2_chain_tuner')).toBe(true);
    expect(ALL_EVENTS.some((e) => e.id === 'evt_act3_chain_producer')).toBe(true);
  });

  it('特殊战斗事件支持拒绝离开或接战进入对应特殊词缀与双倍金币/遗物掉落战斗', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'P35-SP-BATTLE',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.transitionTo('map');

    // 1. 第一幕地下 Livehouse 踢馆赛：掉头就走（无事发生但收下黑粉应援）
    run.transitionTo('event', { floor: 4, room: { nodeKind: 'event' } });
    const duelDef = ACT1_EVENTS.find((e) => e.id === 'evt_act1_livehouse_duel')!;
    const p1 = ensureEventRoom(run, [duelDef])!;
    expect(p1.dynamicChoices).toHaveLength(3);
    const walkRes = chooseEventOption(run, 'decline_livehouse_duel', [duelDef]);
    expect(walkRes.ok).toBe(true);
    expect(walkRes.enteredBattle).toBe(false);
    expect(run.state.deck.some((c) => c.defId === 'curse_anti_fan')).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 2. 第三幕地狱级试音间：接受直入地狱试音特殊战（2 件遗物掉落 + 高阶掉包）
    run.transitionTo('event', { floor: 5, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 3; } });
    const hellDef = ACT3_EVENTS.find((e) => e.id === 'evt_act3_hell_audition')!;
    ensureEventRoom(run, [hellDef]);
    const acc = chooseEventOption(run, 'accept_hell_audition', [hellDef]);
    expect(acc.ok).toBe(true);
    expect(acc.enteredBattle).toBe(true);
    expect(run.state.phase).toBe('battle');
    expect(run.state.currentRoom?.specialAffix).toBe('hell_audition');
    expect(run.state.currentRoom?.specialReward?.bonusRelicCount).toBe(2);
    expect(run.state.currentRoom?.specialReward?.bonusMixedPackTier).toBe('select');
  });

  it('偏负止损、黑心预付款、八卦专访与宝箱事件正常结算代价与收益', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'P35-HIGH-RISK',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.transitionTo('map');

    // 1. 黑心经纪人预付款：签对赌协议 +140 金但塞入黑牌
    run.transitionTo('event', { floor: 3, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 2; } });
    const loanDef = ACT2_EVENTS.find((e) => e.id === 'evt_act2_broker_advance')!;
    ensureEventRoom(run, [loanDef]);
    expect(chooseEventOption(run, 'broker_gamble', [loanDef]).ok).toBe(true);
    expect(run.state.gold).toBe(140);
    expect(run.state.deck.some((c) => c.defId === 'curse_contract_limit' || c.defId === 'curse_debt_flyer')).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 2. 器材车半路爆胎（纯偏负事件，叫道路救援 -55 金）
    run.transitionTo('event', { floor: 5, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 2; } });
    const tireDef = ACT2_EVENTS.find((e) => e.id === 'evt_act2_flat_tire')!;
    ensureEventRoom(run, [tireDef]);
    expect(chooseEventOption(run, 'tire_rescue', [tireDef]).ok).toBe(true);
    expect(run.state.gold).toBe(85);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 3. 八卦周刊：公关摆平 -30 金销毁全部黑牌诅咒
    run.transitionTo('event', { floor: 7, room: { nodeKind: 'event' }, mutate: (s) => { s.act = 3; } });
    const tabloidDef = ACT3_EVENTS.find((e) => e.id === 'evt_act3_tabloid_interview')!;
    ensureEventRoom(run, [tabloidDef]);
    expect(chooseEventOption(run, 'tabloid_pr', [tabloidDef]).ok).toBe(true);
    expect(run.state.gold).toBe(55);
    expect(run.state.deck.some((c) => c.defId === 'curse_contract_limit' || c.defId === 'curse_debt_flyer')).toBe(false);
    expect(leaveEventRoom(run).ok).toBe(true);
  });

  it('《痛包 4×4 网格》支持清除废纸盒、旋转摆放、随时拉链撤离结算，以及贪心强塞触发爆包溢出挤掉最高价值物', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'P35-ITABAG-1',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.transitionTo('map');
    run.transitionTo('event', { floor: 4, room: { nodeKind: 'event' } });

    const itaDef: EventDef = { id: 'evt_minigame_itabag', title: '痛包整理', narrative: '整理器材包', act: 1, kind: 'minigame_itabag', choices: [] };
    const ev = ensureEventRoom(run, [itaDef])!;
    expect(ev.minigame?.kind).toBe('itabag');
    if (ev.minigame?.kind !== 'itabag') throw new Error('expected itabag');
    expect(ev.minigame.clearsLeft).toBe(1);
    expect(ev.minigame.placed.some((p) => p.kind === 'cardboard_box')).toBe(true);

    expect(clearItabagObstacle(run).ok).toBe(true);
    expect(ev.minigame.clearsLeft).toBe(0);
    expect(ev.minigame.placed).toHaveLength(0);

    const standee = ev.minigame.queue.find((q) => q.kind === 'standee')!;
    const ticket = ev.minigame.queue.find((q) => q.kind === 'ticket')!;
    expect(getItemDimensions(standee, true)).toEqual({ w: 3, h: 1 });
    expect(canPlaceItabagRect(ev.minigame.placed, 4, 0, 0, 3, 1)).toBe(true);
    expect(placeItabagItem(run, standee.itemId, 0, 0, true).ok).toBe(true);
    expect(placeItabagItem(run, ticket.itemId, 1, 0, false).ok).toBe(true);

    expect(zipItabagAndSettle(run).ok).toBe(true);
    expect(run.state.gold).toBe(18);
    expect(ev.activeMixedPack?.tier).toBe('select');
    expect(abandonEventMixedPack(run).ok).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);

    run.transitionTo('event', { floor: 6, room: { nodeKind: 'event' } });
    const ev2 = ensureEventRoom(run, [itaDef])!;
    if (ev2.minigame?.kind !== 'itabag') throw new Error('expected itabag 2');
    clearItabagObstacle(run);
    const s2 = ev2.minigame.queue.find((q) => q.kind === 'standee')!;
    const t2 = ev2.minigame.queue.find((q) => q.kind === 'ticket')!;
    const b2 = ev2.minigame.queue.find((q) => q.kind === 'glitter_badge')!;
    placeItabagItem(run, s2.itemId, 0, 0, false);
    placeItabagItem(run, t2.itemId, 0, 1, false);
    const ov = placeItabagItem(run, b2.itemId, 0, 0, false, true);
    expect(ov.ok).toBe(true);
    expect(ov.overflowed).toBe(true);
    expect(ev2.minigame.overflowed).toBe(true);
    expect(ev2.minigame.evictedItemName).toBe('角色立牌');
    expect(ev2.activeMixedPack).toBeUndefined();
    expect(leaveEventRoom(run).ok).toBe(true);
  });

  it('翻牌寻宝、3 拍校准引擎与 Layer 1 废纸箱删初始卡完整跑通', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'P35-MINIGAMES',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.transitionTo('map');

    const flipDef: EventDef = { id: 'event_push_luck_flip', title: '翻牌', narrative: '翻牌', act: 1, kind: 'minigame_flip', choices: [] };
    run.transitionTo('event', { floor: 2, room: { nodeKind: 'event' } });
    const fEv = ensureEventRoom(run, [flipDef])!;
    expect(flipMinigameTile(run, 0).ok).toBe(true);
    if (!fEv.resolved) expect(cashOutFlipMinigame(run).ok).toBe(true);
    if (fEv.activeMixedPack) abandonEventMixedPack(run);
    if (fEv.activeCharPack) abandonEventCharPack(run);
    expect(leaveEventRoom(run).ok).toBe(true);

    const rDef: EventDef = { id: 'event_rhythm_timing', title: '节拍', narrative: '节拍', act: 1, kind: 'minigame_rhythm', choices: [] };
    run.transitionTo('event', { floor: 3, room: { nodeKind: 'event' } });
    const rEv = ensureEventRoom(run, [rDef])!;
    expect(resolveRhythmMinigame(run, 2, false).ok).toBe(true);
    expect(rEv.activeMixedPack?.tier).toBe('common');
    expect(abandonEventMixedPack(run).ok).toBe(true);
    if (rEv.activePack) {
      recycleAllEventPackCards(run);
      confirmEventPack(run);
    }
    expect(leaveEventRoom(run).ok).toBe(true);

    // Layer 1 废纸箱：仅可删除 1 张初始卡
    run.transitionTo('event', { floor: 5, room: { nodeKind: 'event' } });
    const cornerDef = ACT1_EVENTS.find((e) => e.id === 'evt_act1_corner_score')!;
    ensureEventRoom(run, [cornerDef]);
    expect(chooseEventOption(run, 'corner_tidy', [cornerDef]).ok).toBe(true);
    const starterIdx = run.state.deck.findIndex((c) => c.defId.startsWith('starter_'));
    expect(removeCardAtEvent(run, starterIdx).ok).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);
  });
});
