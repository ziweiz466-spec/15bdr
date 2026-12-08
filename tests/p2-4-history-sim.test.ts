import { describe, expect, it } from 'vitest';
import { EVENT_BY_ID, MYGO_MEMBERS } from '../src/content/catalog';
import type { StorageAdapter } from '../src/core/save';
import { runAct1SimulationBatch } from '../src/game/act1-sim';
import { ACT1_TARGET_SCORE_BASELINE, getAct1TargetScore } from '../src/game/battle-scaling';
import { claimSponsorChest, ensureChestRoom, leaveChestRoom } from '../src/game/chest';
import { chooseEventOption, ensureEventRoom, leaveEventRoom, removeCardAtEvent } from '../src/game/event';
import { getSelectableNodeIds } from '../src/game/map-gen';
import { addMemberStarPoints, allocateRehearsalPointInRun } from '../src/game/member-roster';
import {
  chooseRehearsalGainPoint,
  ensureRehearsalRoom,
  leaveRehearsalRoom,
} from '../src/game/rehearsal';
import {
  claimRewardGold,
  enterBattleReward,
  leaveRewardRoom,
  pickRewardCard,
} from '../src/game/reward';
import { migrateAndValidateRunState } from '../src/game/run-migration';
import { RunController } from '../src/game/run-state';
import { buyShopPack, buyShopRelic, confirmShopMixedPack, ensureShopRoom, leaveShopRoom, recycleShopMixedPackSlot, removeCardAtShop } from '../src/game/shop';
import { buildRunSummaryReport, enterDefeatSummary, formatSummaryReportAsText } from '../src/game/summary';

function createMemoryStorage(): StorageAdapter {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, v); },
    removeItem: (k) => { store.delete(k); },
  };
}

describe('P2-4 详细战绩历程日志与第一幕千局模拟校验', () => {
  it('记录战斗、排练、商店、宝箱、事件选择与全量资源/卡组变动明细，并支持 SL 与文本导出', () => {
    const storage = createMemoryStorage();
    let run = RunController.startNew(storage, {
      seed: 'P24-HISTORY-01',
      devMode: false,
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    run.transitionTo('map');

    // F1：进入第一层普通战，胜利后领金币与选卡（pickRewardCard 保留指定卡并回收其余槽）
    const f1Node = getSelectableNodeIds(run.state.map!)[0]!;
    run.enterMapNode(f1Node);
    const reward = enterBattleReward(run, { turnsUsed: 4, maxTurns: 6, scoreEarned: 320 });
    claimRewardGold(run);
    const pickedId = reward.cardOptions[0]!.cardId;
    pickRewardCard(run, pickedId);
    const recycleBonus = reward.mixedPack?.recycledGoldTotal ?? 0;
    leaveRewardRoom(run);

    // 模拟刷新 SL，确认 history 完整保留
    const resumed = RunController.resume(storage);
    expect(resumed).not.toBeNull();
    run = resumed!.controller;
    expect(run.state.history).toHaveLength(1);
    const f1Log = run.state.history[0]!;
    expect(f1Log.floor).toBe(1);
    expect(f1Log.battle?.outcome).toBe('victory');
    expect(f1Log.battle?.scoreEarned).toBe(320);
    expect(f1Log.battle?.targetScore).toBe(ACT1_TARGET_SCORE_BASELINE.easyF1);
    expect(f1Log.deltas.gold).toBe(reward.totalGold + recycleBonus);
    expect(f1Log.deltas.cardsAdded).toEqual([pickedId]);

    // F2：测试排练室记录（V5.2 专项排练 +1 排练点并分配给乐奈 + 同步升星记录）
    run.state.members.find((m) => m.defId === 'member_rana')!.starPoints = 1;
    run.transitionTo('rehearsal', { floor: 2, room: { nodeKind: 'rehearsal' } });
    ensureRehearsalRoom(run);
    expect(chooseRehearsalGainPoint(run).ok).toBe(true);
    expect(allocateRehearsalPointInRun(run, 'member_rana').ok).toBe(true);
    const up1 = addMemberStarPoints(run, 'member_rana', 1);
    expect(up1.ok).toBe(true);
    expect(up1.promoted).toBe(true);
    leaveRehearsalRoom(run);

    // F3：测试乐器行商店买混搭包与删牌记录
    run.addGold(250);
    run.transitionTo('shop', { floor: 3, room: { nodeKind: 'shop' } });
    const shop = ensureShopRoom(run)!;
    expect(buyShopPack(run, 'shop_pack_common').ok).toBe(true);
    const memberSlot = shop.activeMixedPack?.slots.find((sl) => sl.kind === 'member');
    if (memberSlot) recycleShopMixedPackSlot(run, memberSlot.slotIndex);
    expect(confirmShopMixedPack(run).ok).toBe(true);
    expect(buyShopRelic(run, shop.relics[0]!.offerId).ok).toBe(true);
    expect(removeCardAtShop(run, 0).ok).toBe(true);
    leaveShopRoom(run);

    // F4：测试突发事件具体选项与结果记录
    run.transitionTo('event', { floor: 4, room: { nodeKind: 'event' } });
    const ev = ensureEventRoom(run)!;
    const evDef = EVENT_BY_ID.get(ev.eventId)!;
    const choice = evDef.choices[0]!;
    chooseEventOption(run, choice.id);
    while ((run.state.currentRoom?.event?.pendingRemoveCount ?? 0) > 0 && run.state.deck.length > 1) {
      removeCardAtEvent(run, 0);
    }
    leaveEventRoom(run);

    // F6：测试赞助宝箱记录
    run.transitionTo('chest', { floor: 6, room: { nodeKind: 'chest' } });
    ensureChestRoom(run);
    claimSponsorChest(run);
    leaveChestRoom(run);

    // F7：测试战败落盘历程
    run.transitionTo('battle', { floor: 7, room: { nodeKind: 'elite', enemyId: 'enemy_strict_scout' } });
    enterDefeatSummary(run, { turnsUsed: 6, scoreEarned: 510 });

    const report = buildRunSummaryReport(run.state);
    expect(report.outcome).toBe('defeat');
    expect(report.history.length).toBeGreaterThanOrEqual(6);

    const rehearsalRow = report.history.find((r) => r.nodeKind === 'rehearsal');
    expect(rehearsalRow?.chips.some((c) => c.kind === 'upgrade')).toBe(true);

    const shopRow = report.history.find((r) => r.nodeKind === 'shop');
    expect(shopRow?.chips.some((c) => c.kind === 'card_add')).toBe(true);
    expect(shopRow?.chips.some((c) => c.kind === 'card_remove')).toBe(true);

    const eventRow = report.history.find((r) => r.nodeKind === 'event');
    expect(eventRow?.subtitle).toContain(choice.label);

    const chestRow = report.history.find((r) => r.nodeKind === 'chest');
    expect(chestRow?.chips.some((c) => c.kind === 'relic')).toBe(true);

    const defeatRow = report.history[report.history.length - 1]!;
    expect(defeatRow.outcome).toBe('defeat');
    expect(defeatRow.subtitle).toContain('510');

    expect(report.totals.upgradesCount).toBe(1);
    expect(report.totals.shopsVisited).toBe(1);
    expect(report.totals.eventsVisited).toBe(1);
    expect(report.totals.rehearsalsVisited).toBe(1);

    const exported = formatSummaryReportAsText(report);
    expect(exported).toContain('P24-HISTORY-01');
    expect(exported).toContain('巡演历程');
    expect(exported).toContain(choice.label);
  });

  it('缺少 history 字段的旧存档可无损迁移并正常构建结算报告', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'LEGACY-NO-HISTORY', devMode: false });
    const rawWithoutHistory = JSON.parse(JSON.stringify(run.state)) as Record<string, unknown>;
    delete rawWithoutHistory.history;

    const migrated = migrateAndValidateRunState(rawWithoutHistory);
    expect(migrated).not.toBeNull();
    expect(migrated!.history).toEqual([]);
    const report = buildRunSummaryReport(migrated!);
    expect(report.history).toEqual([]);
  });

  it('第一幕按楼层目标分缩放函数覆盖全部战斗节点且平滑递进', () => {
    expect(getAct1TargetScore('battle_easy', 1)).toBe(280);
    expect(getAct1TargetScore('battle_easy', 2)).toBeLessThan(getAct1TargetScore('battle_easy', 3)!);
    expect(getAct1TargetScore('battle_hard', 5)).toBeLessThan(getAct1TargetScore('battle_hard', 7)!);
    expect(getAct1TargetScore('elite', 4)).toBeLessThan(getAct1TargetScore('elite', 7)!);
    expect(getAct1TargetScore('boss', 10)).toBe(ACT1_TARGET_SCORE_BASELINE.boss);
  });

  it('第一幕 AI 批量模拟可确定性复现且输出完整分节点曲线与归因数据', () => {
    const runA = runAct1SimulationBatch({ count: 16, profile: 'balanced', seedPrefix: 'DET-CHECK' });
    const runB = runAct1SimulationBatch({ count: 16, profile: 'balanced', seedPrefix: 'DET-CHECK' });

    expect(runA.wins).toBe(runB.wins);
    expect(runA.avgFloorReached).toBe(runB.avgFloorReached);
    expect(runA.battleBuckets.F1_easy?.fights).toBe(16);
    expect(runA.battleBuckets.F1_easy?.wins).toBeGreaterThanOrEqual(12);
    expect(runA.avgFloorReached).toBeGreaterThan(2);
    expect(runA.relicStats.length).toBeGreaterThan(0);
  });
});
