import { describe, expect, it } from 'vitest';
import { ACT1_EVENTS, buildStarterDeck, CARD_BY_ID, ENEMY_BY_ID, PHASE1_MEMBERS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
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
  recycleAllEventPackCards,
  resolveRhythmMinigame,
  zipItabagAndSettle,
} from '../src/game/event';
import { RunController } from '../src/game/run-state';
import { NERVOUS_STATUS_ID } from '../src/game/scoring';

function createMemoryStorage(): StorageAdapter {
  const raw = new Map<string, string>();
  return {
    getItem: (k) => raw.get(k) ?? null,
    setItem: (k, v) => { raw.set(k, v); },
    removeItem: (k) => { raw.delete(k); },
  };
}

describe('P2-6d 第一幕 8 敌特质与 11 个交互/连续事件生态验证', () => {
  it('enforces all 5 new enemy traits and curse_high_pitch unplayable penalty', () => {
    // 1. 音响破音测试员：首次打出黄牌塞 1 紧张
    const fb = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_feedback_tester')!,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ENEMY-FB'),
    });
    const fullMic = createCardInstance(CARD_BY_ID.get('yellow_full_mic')!);
    fb.state.hand = [fullMic];
    expect(fb.playCard(fullMic.uid).ok).toBe(true);
    expect(fb.state.backstage.some((c) => c.defId === NERVOUS_STATUS_ID)).toBe(true);

    // 2. 前排占位黄牛：1/5 号位自动锁位，手牌上限降为 7
    const scalper = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_front_row_scalper')!,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ENEMY-SCALPER'),
    });
    expect(scalper.state.members[0]?.locked).toBe(true);
    expect(scalper.state.members[4]?.locked).toBe(true);
    expect(scalper.state.handLimit).toBe(7);

    // 3. 挑剔的乐评博主：首张非蓝牌塞 1 紧张；演奏时后台 ≥5 张基本分 -25
    const blogger = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_picky_blogger')!,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ENEMY-BLOGGER'),
    });
    const playRed = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    blogger.state.hand = [playRed];
    expect(blogger.playCard(playRed.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(blogger.state.backstage.some((c) => c.defId === NERVOUS_STATUS_ID)).toBe(true);
    for (let i = 0; i < 4; i += 1) {
      pushToBackstage(blogger.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', blogger.state.discardPile, 6);
    }
    const bloggerPerf = blogger.perform();
    expect(bloggerPerf.enemyPenalty).toBeGreaterThanOrEqual(25 + 6);

    // 4. 安可起哄团：回合初牌库顶塞空白筹备 + 随机锁 1 人；第 5 张起出牌塞紧张
    const hecklers = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_encore_hecklers')!,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ENEMY-HECKLERS'),
    });
    expect(hecklers.state.drawPile[0]?.defId).toBe('token_blank_prep');
    expect(hecklers.state.members.some((m) => m.locked)).toBe(true);
    hecklers.state.hand = Array.from({ length: 5 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    for (let i = 0; i < 5; i += 1) {
      expect(hecklers.playCard(hecklers.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(true);
    }
    expect(hecklers.state.backstage.some((c) => c.defId === NERVOUS_STATUS_ID)).toBe(true);

    // 5. 资本对赌制作人：每回合限打 6 张；偶数回合 2/4 号位减半；回合末后台未满塞紧张；同时测诅咒牌不可打出且下回合 -12
    const boss2 = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_capital_producer')!,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ENEMY-BOSS2'),
    });
    const curse = createCardInstance(CARD_BY_ID.get('curse_high_pitch')!);
    boss2.state.hand = [
      ...Array.from({ length: 7 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!)),
      curse,
    ];
    expect(boss2.canPlayCard(curse.uid).ok).toBe(false);
    for (let i = 0; i < 6; i += 1) {
      expect(boss2.playCard(boss2.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(true);
    }
    expect(boss2.canPlayCard(boss2.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(false);
    boss2.perform(); // Turn 1 结束：后台未满塞紧张，手牌留诅咒 -> 下回合 -12
    expect(boss2.state.turn).toBe(2);
    expect(boss2.state.turnCursePenalty).toBe(12);
    expect(boss2.state.backstage.some((c) => c.defId === NERVOUS_STATUS_ID)).toBe(true);
    const t2Perf = boss2.perform(); // 偶数回合 2 号位(11→5) + 4 号位(9→4)：总成员分 6+5+8+4+12=35
    expect(t2Perf.sumMemberSegments).toBe(35);
    expect(t2Perf.enemyPenalty).toBeGreaterThanOrEqual(12 + 6);
  });

  it('runs V5.0 interactive minigames (flip, rhythm, itabag) and konbini event', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'EVENT-ECOSYSTEM',
      memberIds: PHASE1_MEMBERS.map((m) => m.id),
    });
    run.addGold(100);
    run.transitionTo('map');

    // 1. 翻牌寻宝：翻 1 张后见好就收
    run.transitionTo('event', { floor: 2, room: { nodeKind: 'event' } });
    const flipDef = ACT1_EVENTS.find((e) => e.id === 'event_push_luck_flip')!;
    const flipEv = ensureEventRoom(run, [flipDef])!;
    expect(flipEv.minigame?.kind).toBe('flip');
    expect(flipMinigameTile(run, 0).ok).toBe(true);
    if (!run.state.currentRoom?.event?.resolved) {
      expect(cashOutFlipMinigame(run).ok).toBe(true);
    }
    if (run.state.currentRoom?.event?.activeMixedPack) abandonEventMixedPack(run);
    if (run.state.currentRoom?.event?.activeCharPack) abandonEventCharPack(run);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 2. 节拍校准：3/3 命中获得选卡贴工艺 + 精选混搭包
    run.transitionTo('event', { floor: 3, room: { nodeKind: 'event' } });
    const rhythmDef = ACT1_EVENTS.find((e) => e.id === 'event_rhythm_timing')!;
    ensureEventRoom(run, [rhythmDef]);
    expect(resolveRhythmMinigame(run, 3, false).ok).toBe(true);
    expect(run.state.currentRoom?.event?.pendingCraftPool?.length).toBeGreaterThan(0);
    expect(applyCraftAtEvent(run, 0).ok).toBe(true);
    expect(run.state.deck[0]?.craft).toBeTruthy();
    if (run.state.currentRoom?.event?.activeMixedPack) abandonEventMixedPack(run);
    if (run.state.currentRoom?.event?.activePack) {
      recycleAllEventPackCards(run);
      confirmEventPack(run);
    }
    expect(leaveEventRoom(run).ok).toBe(true);

    // 3. 痛包 4×4 网格小游戏：清废纸盒并撤离
    run.transitionTo('event', { floor: 5, room: { nodeKind: 'event' } });
    const itaDef = ACT1_EVENTS.find((e) => e.id === 'evt_minigame_itabag')!;
    ensureEventRoom(run, [itaDef]);
    expect(clearItabagObstacle(run).ok).toBe(true);
    expect(zipItabagAndSettle(run).ok).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 4. 便利店深夜收银台：花 35 金获事件遗物【便利店集点卡】
    run.transitionTo('event', { floor: 7, room: { nodeKind: 'event' } });
    const konbiniDef = ACT1_EVENTS.find((e) => e.id === 'event_konbini_night')!;
    ensureEventRoom(run, [konbiniDef]);
    expect(chooseEventOption(run, 'konbini_help', [konbiniDef]).ok).toBe(true);
    expect(run.state.relicIds).toContain('relic_konbini_stamp');
    expect(leaveEventRoom(run).ok).toBe(true);
  });
});
