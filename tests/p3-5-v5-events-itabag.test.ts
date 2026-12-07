import { describe, expect, it } from 'vitest';
import { ACT1_EVENTS, MYGO_MEMBERS } from '../src/content/catalog';
import { validateEvents } from '../src/content/validate';
import type { StorageAdapter } from '../src/core/save';
import { addMemberStarPoints } from '../src/game/char-pack';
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

describe('P3-5 V5.0 第一幕 11 事件与《痛包 4×4 网格》纯逻辑引擎', () => {
  it('第一幕事件表严格为 11 个去模板化事件（3 特殊战 + 3 高风险 + 5 奖励/小游戏）且通过数据校验', () => {
    expect(ACT1_EVENTS).toHaveLength(11);
    expect(validateEvents(ACT1_EVENTS)).toEqual([]);
    expect(ACT1_EVENTS.filter((e) => e.kind === 'special_battle')).toHaveLength(3);
    expect(ACT1_EVENTS.some((e) => e.id === 'evt_minigame_itabag' && e.kind === 'minigame_itabag')).toBe(true);
    expect(ACT1_EVENTS.some((e) => e.id === 'evt_risk_loan_shark')).toBe(true);
    expect(ACT1_EVENTS.some((e) => e.id === 'evt_risk_vintage_tube')).toBe(true);
    expect(ACT1_EVENTS.some((e) => e.id === 'evt_risk_mod_amp')).toBe(true);
  });

  it('3 个特殊战斗事件均支持拒绝安全离开或接受直入带特殊词缀与附加战利品的战斗', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'P35-SP-BATTLE',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.transitionTo('map');

    // 1. 地下音像店秘密擂台：拒绝离开
    run.transitionTo('event', { floor: 4, room: { nodeKind: 'event' } });
    const recDef = ACT1_EVENTS.find((e) => e.id === 'evt_battle_record_shop')!;
    const p1 = ensureEventRoom(run, [recDef])!;
    expect(p1.dynamicChoices).toHaveLength(2);
    const dec = chooseEventOption(run, 'decline_record_shop', [recDef]);
    expect(dec.ok).toBe(true);
    expect(dec.enteredBattle).toBe(false);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 2. 街头三回合速通悬赏：接受并切入带 street_speedrun 词缀的战斗
    run.transitionTo('event', { floor: 5, room: { nodeKind: 'event' } });
    const spDef = ACT1_EVENTS.find((e) => e.id === 'evt_battle_speedrun')!;
    ensureEventRoom(run, [spDef]);
    const acc = chooseEventOption(run, 'accept_speedrun', [spDef]);
    expect(acc.ok).toBe(true);
    expect(acc.enteredBattle).toBe(true);
    expect(run.state.phase).toBe('battle');
    expect(run.state.currentRoom?.specialAffix).toBe('street_speedrun');
    expect(run.state.currentRoom?.specialReward?.bonusGold).toBe(65);
    expect(run.state.currentRoom?.specialReward?.bonusMixedPackTier).toBe('common');
  });

  it('3 个高风险负面事件：高利贷(+95金/普通混搭包/催债传单/商店+25%)、复古电子管(高阶工艺+全队+3 vs 降星/2啸叫)、魔改失真器(黑金包+事件遗物 vs 2啸叫+2紧张)', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'P35-HIGH-RISK',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    addMemberStarPoints(run, 'member_anon', 2); // V5.1 2 点升至 2★ 供电子管降星验证
    run.transitionTo('map');

    // 1. 高利贷乐器行
    run.transitionTo('event', { floor: 3, room: { nodeKind: 'event' } });
    const loanDef = ACT1_EVENTS.find((e) => e.id === 'evt_risk_loan_shark')!;
    ensureEventRoom(run, [loanDef]);
    expect(chooseEventOption(run, 'loan_accept', [loanDef]).ok).toBe(true);
    expect(run.state.gold).toBe(95);
    expect(run.state.shopPriceMultiplier).toBeCloseTo(1.25, 4);
    expect(run.state.deck.some((c) => c.defId === 'curse_debt_flyer')).toBe(true);
    expect(run.state.currentRoom?.event?.activeMixedPack).toBeTruthy();
    expect(abandonEventMixedPack(run).ok).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 2. 走音的复古电子管（有 2★ 成员时降 1 星 + 指定高阶工艺 + 全队永久 +3）
    run.transitionTo('event', { floor: 5, room: { nodeKind: 'event' } });
    const tubeDef = ACT1_EVENTS.find((e) => e.id === 'evt_risk_vintage_tube')!;
    ensureEventRoom(run, [tubeDef]);
    expect(chooseEventOption(run, 'tube_overdrive', [tubeDef]).ok).toBe(true);
    expect(run.state.members.find((m) => m.defId === 'member_anon')?.star).toBe(1);
    expect(run.state.members.every((m) => (m.permBaseScoreBonus ?? 0) === 3)).toBe(true);
    expect(applyCraftAtEvent(run, 0).ok).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 3. 禁断的魔改失真器（黑金典藏包 + 事件池遗物 + 2 张高音啸叫 + 下战 2 层紧张）
    run.transitionTo('event', { floor: 7, room: { nodeKind: 'event' } });
    const ampDef = ACT1_EVENTS.find((e) => e.id === 'evt_risk_mod_amp')!;
    ensureEventRoom(run, [ampDef]);
    expect(chooseEventOption(run, 'amp_accept', [ampDef]).ok).toBe(true);
    expect(run.state.deck.filter((c) => c.defId === 'curse_high_pitch')).toHaveLength(2);
    expect(run.state.eventFlags?.nextBattleNervous).toBe(2);
    expect(run.state.relicIds.length).toBe(1);
    expect(run.state.currentRoom?.event?.activeMixedPack?.tier).toBe('master');
    expect(abandonEventMixedPack(run).ok).toBe(true);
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

    const itaDef = ACT1_EVENTS.find((e) => e.id === 'evt_minigame_itabag')!;
    const ev = ensureEventRoom(run, [itaDef])!;
    expect(ev.minigame?.kind).toBe('itabag');
    if (ev.minigame?.kind !== 'itabag') throw new Error('expected itabag');
    expect(ev.minigame.clearsLeft).toBe(1);
    expect(ev.minigame.placed.some((p) => p.kind === 'cardboard_box')).toBe(true);

    // 清除 2×2 防震废纸盒
    expect(clearItabagObstacle(run).ok).toBe(true);
    expect(ev.minigame.clearsLeft).toBe(0);
    expect(ev.minigame.placed).toHaveLength(0);

    // 旋转摆放 1×3 角色立牌（横放为 3×1 放在 row 0, col 0）和 1×2 门票券（放在 row 1, col 0）
    const standee = ev.minigame.queue.find((q) => q.kind === 'standee')!;
    const ticket = ev.minigame.queue.find((q) => q.kind === 'ticket')!;
    expect(getItemDimensions(standee, true)).toEqual({ w: 3, h: 1 });
    expect(canPlaceItabagRect(ev.minigame.placed, 4, 0, 0, 3, 1)).toBe(true);
    expect(placeItabagItem(run, standee.itemId, 0, 0, true).ok).toBe(true);
    expect(placeItabagItem(run, ticket.itemId, 1, 0, false).ok).toBe(true);

    // 主动拉上拉链撤离：V5.1 拿到 +18 金与 1 包精选混搭包
    expect(zipItabagAndSettle(run).ok).toBe(true);
    expect(run.state.gold).toBe(18);
    expect(ev.activeMixedPack?.tier).toBe('select');
    expect(abandonEventMixedPack(run).ok).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 另一局测试贪心强塞触发爆包溢出：挤掉最高价值物（角色立牌）并强制结算剩余门票
    run.transitionTo('event', { floor: 6, room: { nodeKind: 'event' } });
    const ev2 = ensureEventRoom(run, [itaDef])!;
    if (ev2.minigame?.kind !== 'itabag') throw new Error('expected itabag 2');
    clearItabagObstacle(run);
    const s2 = ev2.minigame.queue.find((q) => q.kind === 'standee')!;
    const t2 = ev2.minigame.queue.find((q) => q.kind === 'ticket')!;
    const b2 = ev2.minigame.queue.find((q) => q.kind === 'glitter_badge')!;
    placeItabagItem(run, s2.itemId, 0, 0, false); // (0..2, 0)
    placeItabagItem(run, t2.itemId, 0, 1, false); // (0..1, 1)
    // 强塞 2×2 闪粉徽章至 (0,0) 重叠位，触发爆包溢出！
    const ov = placeItabagItem(run, b2.itemId, 0, 0, false, true);
    expect(ov.ok).toBe(true);
    expect(ov.overflowed).toBe(true);
    expect(ev2.minigame.overflowed).toBe(true);
    expect(ev2.minigame.evictedItemName).toBe('角色立牌');
    expect(ev2.activeMixedPack).toBeUndefined(); // 立牌被挤飞，不再给精选混搭包
    expect(leaveEventRoom(run).ok).toBe(true);
  });

  it('升级版翻牌寻宝（含 +25 金/普通混搭包/工艺）、3 拍校准与天台交换歌单完整跑通', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'P35-MINIGAMES',
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.transitionTo('map');

    // 翻牌寻宝：翻开后立刻收手
    run.transitionTo('event', { floor: 2, room: { nodeKind: 'event' } });
    const flipDef = ACT1_EVENTS.find((e) => e.id === 'event_push_luck_flip')!;
    const fEv = ensureEventRoom(run, [flipDef])!;
    if (fEv.minigame?.kind === 'flip') {
      expect(fEv.minigame.tiles).toContain('gold_40');
      expect(fEv.minigame.tiles).toContain('char_pack_normal');
    }
    expect(flipMinigameTile(run, 0).ok).toBe(true);
    if (!fEv.resolved) expect(cashOutFlipMinigame(run).ok).toBe(true);
    if (fEv.activeMixedPack) abandonEventMixedPack(run);
    if (fEv.activeCharPack) abandonEventCharPack(run);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 3 拍校准：2/3 命中得普通混搭包 + 15 金
    run.transitionTo('event', { floor: 3, room: { nodeKind: 'event' } });
    const rDef = ACT1_EVENTS.find((e) => e.id === 'event_rhythm_timing')!;
    const rEv = ensureEventRoom(run, [rDef])!;
    expect(resolveRhythmMinigame(run, 2, false).ok).toBe(true);
    expect(rEv.activeMixedPack?.tier).toBe('common');
    expect(abandonEventMixedPack(run).ok).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);

    // V5.1 天台交换歌单：删 1 牌 / 普通混搭包 / +15 金三选一
    run.transitionTo('event', { floor: 5, room: { nodeKind: 'event' } });
    const roofDef = ACT1_EVENTS.find((e) => e.id === 'evt_rooftop_playlist')!;
    ensureEventRoom(run, [roofDef]);
    expect(chooseEventOption(run, 'rooftop_exchange', [roofDef]).ok).toBe(true);
    expect(removeCardAtEvent(run, 0).ok).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);

    run.transitionTo('event', { floor: 6, room: { nodeKind: 'event' } });
    const roofEv2 = ensureEventRoom(run, [roofDef])!;
    expect(chooseEventOption(run, 'rooftop_pack', [roofDef]).ok).toBe(true);
    expect(roofEv2.activeMixedPack?.tier).toBe('common');
    expect(abandonEventMixedPack(run).ok).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);
  });
});
