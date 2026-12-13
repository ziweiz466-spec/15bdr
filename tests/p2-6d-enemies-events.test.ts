import { describe, expect, it } from 'vitest';
import { ACT1_EVENTS, buildStarterDeck, CARD_BY_ID, ENEMY_BY_ID, PHASE1_MEMBERS } from '../src/content/catalog';
import type { EventDef } from '../src/content/types';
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
  it('enforces Act 1 new enemy traits and curse_high_pitch unplayable penalty', () => {
    // 1. 丁真：手牌上限 -1(9)；每回合首次打出黄牌生 1 层「僵直」入后台底部
    const dz = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_act1_dingzhen')!,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ENEMY-DZ'),
    });
    expect(dz.state.handLimit).toBe(9);
    const fullMic = createCardInstance(CARD_BY_ID.get('yellow_full_mic')!);
    dz.state.hand = [fullMic];
    expect(dz.playCard(fullMic.uid).ok).toBe(true);
    expect(dz.state.backstage[dz.state.backstage.length - 1]?.defId).toBe('status_stiff');
    expect(dz.state.handLimit).toBe(9);

    // 2. 天残地缺：1/5 号位自动锁位，首牌非红/蓝生破音
    const tc = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_act1_tiancan')!,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ENEMY-TC'),
    });
    expect(tc.state.members[0]?.locked).toBe(true);
    expect(tc.state.members[4]?.locked).toBe(true);
    const ym = createCardInstance(CARD_BY_ID.get('yellow_full_mic')!);
    tc.state.hand = [ym];
    expect(tc.playCard(ym.uid).ok).toBe(true);
    expect(tc.state.backstage.some((c) => c.defId === 'status_off_pitch')).toBe(true);

    // 3. 蓝蓝路：每回合第 5 张牌起每打 1 牌目标分 +12；同时测诅咒牌不可打出且下回合 -12
    const lll = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_act1_lanlanlu')!,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ENEMY-LLL'),
    });
    const targetBefore = lll.state.targetScore;
    const curse = createCardInstance(CARD_BY_ID.get('curse_high_pitch')!);
    lll.state.hand = [
      ...Array.from({ length: 5 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!)),
      curse,
    ];
    expect(lll.canPlayCard(curse.uid).ok).toBe(false);
    for (let i = 0; i < 5; i += 1) {
      expect(lll.playCard(lll.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(true);
    }
    const p1 = lll.perform();
    expect(p1.enemyPenalty).toBe(0);
    expect(lll.state.targetScore).toBe(targetBefore + 12);
    expect(lll.state.turnCursePenalty).toBe(12);
  });

  it('runs V5.0 interactive minigame engines (flip, rhythm, itabag) and Layer 1 crazy thursday event', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'EVENT-ECOSYSTEM',
      memberIds: PHASE1_MEMBERS.map((m) => m.id),
    });
    run.addGold(100);
    run.transitionTo('map');

    const mockFlipDef: EventDef = { id: 'event_push_luck_flip', title: '翻牌', narrative: '翻牌', act: 1, kind: 'minigame_flip', choices: [] };
    const mockRhythmDef: EventDef = { id: 'event_rhythm_timing', title: '节拍', narrative: '节拍', act: 1, kind: 'minigame_rhythm', choices: [] };
    const mockItaDef: EventDef = { id: 'evt_minigame_itabag', title: '痛包', narrative: '痛包', act: 1, kind: 'minigame_itabag', choices: [] };

    // 1. 翻牌寻宝：翻 1 张后见好就收
    run.transitionTo('event', { floor: 2, room: { nodeKind: 'event' } });
    const flipEv = ensureEventRoom(run, [mockFlipDef])!;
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
    ensureEventRoom(run, [mockRhythmDef]);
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
    ensureEventRoom(run, [mockItaDef]);
    expect(clearItabagObstacle(run).ok).toBe(true);
    expect(zipItabagAndSettle(run).ok).toBe(true);
    expect(leaveEventRoom(run).ok).toBe(true);

    // 4. 疯狂星期四收据：金币 >50 时花 45 金购便利店集点卡
    run.transitionTo('event', { floor: 7, room: { nodeKind: 'event' } });
    const thursdayDef = ACT1_EVENTS.find((e) => e.id === 'evt_act1_crazy_thursday')!;
    ensureEventRoom(run, [thursdayDef]);
    expect(chooseEventOption(run, 'thursday_pocket', [thursdayDef]).ok).toBe(true);
    expect(run.state.relicIds).toContain('relic_konbini_stamp');
    expect(leaveEventRoom(run).ok).toBe(true);
  });
});
