import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, ENEMY_BY_ID, EVENT_BY_ID, MEMBER_BY_ID, PHASE1_ENEMIES } from '../src/content/catalog';
import { saveRoomSnapshot, type StorageAdapter } from '../src/core/save';
import { BattleSession } from '../src/game/battle';
import { claimSponsorChest, ensureChestRoom, leaveChestRoom, openSponsorChest } from '../src/game/chest';
import { chooseEventOption, ensureEventRoom, leaveEventRoom, removeCardAtEvent } from '../src/game/event';
import { getSelectableNodeIds } from '../src/game/map-gen';
import {
  allocateRehearsalUpgrade,
  claimRehearsalPoints,
  ensureRehearsalRoom,
  leaveRehearsalRoom,
  pickLv2ExclusiveCard,
} from '../src/game/rehearsal';
import {
  claimRewardGold,
  claimRewardRehearsal,
  claimRewardRelic,
  enterBattleReward,
  leaveRewardRoom,
  pickRewardCard,
  skipRewardCard,
} from '../src/game/reward';
import { inspectSavedRun, RunController } from '../src/game/run-state';
import { buyShopCard, ensureShopRoom, leaveShopRoom } from '../src/game/shop';
import { buildRunSummaryReport, enterDefeatSummary } from '../src/game/summary';

function createMemoryStorage(): StorageAdapter & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

function simulateRoomStep(run: RunController): void {
  const s = run.state;
  if (s.phase === 'battle') {
    const enemy =
      (s.currentRoom?.enemyId ? ENEMY_BY_ID.get(s.currentRoom.enemyId) : undefined) ??
      PHASE1_ENEMIES[0]!;
    const sortedMembers = [...s.members].sort((a, b) => a.slotIndex - b.slotIndex);
    const session = new BattleSession({
      enemy,
      members: sortedMembers.map((m) => MEMBER_BY_ID.get(m.defId)!),
      memberLevels: sortedMembers.map((m) => m.level),
      relicIds: s.relicIds,
      deck: s.deckCardIds.map((id) => CARD_BY_ID.get(id)!),
      rng: run.rng,
      replay: run.replay,
    });
    expect(session.state.hand.length).toBeGreaterThan(0);

    // 实际打出若干张合法 V4.5 手牌并执行至少 1 次完整演奏结算，验证引擎无异常且产分
    let plays = 0;
    for (const c of [...session.state.hand]) {
      if (plays >= 2) break;
      const target = c.requiresTarget ? { memberSlot: 4 } : undefined;
      if (session.canPlayCard(c.uid, target).ok && session.playCard(c.uid, target).ok) {
        plays += 1;
      }
    }
    const perfRes = session.perform();
    expect(perfRes.turnScore).toBeGreaterThan(0);

    const reward = enterBattleReward(run, {
      turnsUsed: 4,
      maxTurns: enemy.maxTurns,
      scoreEarned: Math.max(enemy.targetScore, perfRes.turnScore),
    });
    // 校验战后 2+1 隔离：左 2 恒为通用卡池，右 1 根据 LV2+ 成员状态决定是否掉落专属卡
    expect(reward.cardOptions).toHaveLength(3);
    expect(reward.cardOptions[0]?.slotKind).toBe('general');
    expect(reward.cardOptions[1]?.slotKind).toBe('general');
    const hasLv2Plus = s.members.some((m) => m.level >= 2);
    if (hasLv2Plus) {
      expect(reward.cardOptions[2]?.slotKind).toBe('exclusive');
      const exDef = CARD_BY_ID.get(reward.cardOptions[2]!.cardId);
      expect(exDef?.ownerMemberId).toBeTruthy();
    } else {
      expect(reward.cardOptions[2]?.slotKind).toBe('exclusive_fallback');
    }

    expect(reward.totalGold).toBeGreaterThan(0);
    claimRewardGold(run);
    if (reward.rehearsalPoints > 0) claimRewardRehearsal(run);
    if (reward.relicId) claimRewardRelic(run);
    const preferredCard = reward.cardOptions[2] ?? reward.cardOptions[0];
    if (preferredCard) {
      pickRewardCard(run, preferredCard.cardId);
    } else {
      skipRewardCard(run);
    }
    leaveRewardRoom(run);
    return;
  }

  if (s.phase === 'chest') {
    ensureChestRoom(run);
    openSponsorChest(run);
    claimSponsorChest(run);
    leaveChestRoom(run);
    return;
  }

  if (s.phase === 'rehearsal') {
    ensureRehearsalRoom(run);
    claimRehearsalPoints(run);
    // 尽可能把首位成员一路升到 LV1 -> LV2 -> LV3，测试真实 4 抽 3 专属选卡与后续战后第 3 槽解锁
    const firstMember = s.members[0]!;
    while (firstMember.level < 3) {
      const up = allocateRehearsalUpgrade(run, firstMember.defId);
      if (!up.ok) break;
      const lv2Choice = s.currentRoom?.rehearsal?.pendingLv2Choice;
      if (lv2Choice && lv2Choice.candidateCardIds[0]) {
        expect(lv2Choice.candidateCardIds).toHaveLength(3);
        expect(pickLv2ExclusiveCard(run, lv2Choice.candidateCardIds[0]).ok).toBe(true);
      }
    }
    leaveRehearsalRoom(run);
    return;
  }

  if (s.phase === 'shop') {
    const shop = ensureShopRoom(run);
    const affordable = shop?.cards.find((c) => !c.sold && c.price <= s.gold);
    if (affordable) {
      buyShopCard(run, affordable.offerId);
    }
    leaveShopRoom(run);
    return;
  }

  if (s.phase === 'event') {
    const ev = ensureEventRoom(run)!;
    const def = EVENT_BY_ID.get(ev.eventId)!;
    const opt = def.choices[0]!;
    chooseEventOption(run, opt.id);
    while ((run.state.currentRoom?.event?.pendingRemoveCount ?? 0) > 0 && run.state.deckCardIds.length > 0) {
      removeCardAtEvent(run, 0);
    }
    leaveEventRoom(run);
  }
}

describe('P2-2b-3 V4.5 第一幕全闭环联调、LV 成长 2+1 掉落与 SL 回归自测', () => {
  it('完整跑通第 1 层至第 10 层 Boss 胜利并生成准确战绩报告', () => {
    const storage = createMemoryStorage();
    let run = RunController.startNew(storage, { seed: 'ACT1-LOOP-WIN', devMode: false });

    // 出发页调换 1 号位与 3 号位，模拟刷新 SL
    const m0 = run.state.members[0]!;
    const m2 = run.state.members[2]!;
    m0.slotIndex = 2;
    m2.slotIndex = 0;
    run.saveCheckpoint('DEPART_REORDER');

    const resumedDepart = RunController.resume(storage);
    expect(resumedDepart).not.toBeNull();
    run = resumedDepart!.controller;
    expect(run.state.members.find((m) => m.defId === m0.defId)?.slotIndex).toBe(2);

    run.transitionTo('map');
    expect(run.state.map?.nodes.length).toBeGreaterThan(0);

    let guard = 0;
    while (run.state.phase === 'map' && guard < 20) {
      guard += 1;
      const selectable = getSelectableNodeIds(run.state.map!);
      expect(selectable.length).toBeGreaterThan(0);
      run.enterMapNode(selectable[0]!);

      // 每个房间入口模拟一次中途刷新恢复（SL）
      const snapshotBeforeResume = JSON.stringify(run.state);
      const resumed = RunController.resume(storage);
      expect(resumed).not.toBeNull();
      expect(JSON.stringify(resumed!.controller.state)).toBe(snapshotBeforeResume);
      run = resumed!.controller;

      simulateRoomStep(run);
    }

    expect(run.state.phase).toBe('summary');
    const report = buildRunSummaryReport(run.state);
    expect(report.outcome).toBe('victory');
    expect(report.floorReached).toBe(10);
    expect(report.stats.bossesWon).toBe(1);
    expect(report.stats.battlesWon).toBeGreaterThanOrEqual(2);
    expect(report.stats.totalScore).toBeGreaterThan(0);
    expect(report.members).toHaveLength(5);
    expect(report.members[0]?.slotIndex).toBe(0);

    // 进入 summary 终态后，主界面不应再提示【继续演出】
    expect(inspectSavedRun(storage)).toBeNull();
    run.clearSavedRun();
    expect(RunController.resume(storage)).toBeNull();
  });

  it('主存档损坏时可自动从备份槽无损恢复，且战后奖励刷新不重复领奖', () => {
    const storage = createMemoryStorage();
    let run = RunController.startNew(storage, { seed: 'ACT1-SL-BACKUP', devMode: false });
    run.transitionTo('map');
    const firstId = getSelectableNodeIds(run.state.map!)[0]!;
    run.enterMapNode(firstId);

    // 战后只领金币，不选卡，模拟刷新
    const reward = enterBattleReward(run, { turnsUsed: 3, maxTurns: 6, scoreEarned: 200 });
    const goldBefore = run.state.gold;
    claimRewardGold(run);
    expect(run.state.gold).toBe(goldBefore + reward.totalGold);

    // 人为破坏主存档，保留备份存档
    saveRoomSnapshot(storage, { ...run.state, phase: 'reward' }, '2026-12-04T00:00:00.000Z');
    storage.setItem('fifteen_band_v4_save_primary', '{broken-json');

    const restored = RunController.resume(storage);
    expect(restored).not.toBeNull();
    expect(restored!.recoveredFromBackup).toBe(true);
    run = restored!.controller;
    expect(run.state.phase).toBe('reward');
    // 再次尝试领金币应幂等拒绝
    expect(claimRewardGold(run).ok).toBe(false);
    expect(run.state.gold).toBe(goldBefore + reward.totalGold);
  });

  it('演出失败时正确累计末场回合与得分并生成 defeat 战绩报告', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'ACT1-DEFEAT', devMode: false });
    run.transitionTo('map');
    const firstId = getSelectableNodeIds(run.state.map!)[0]!;
    run.enterMapNode(firstId);

    enterDefeatSummary(run, { turnsUsed: 6, scoreEarned: 145 });
    expect(run.state.phase).toBe('summary');

    const report = buildRunSummaryReport(run.state);
    expect(report.outcome).toBe('defeat');
    expect(report.floorReached).toBe(1);
    expect(report.stats.turnsUsed).toBe(6);
    expect(report.stats.totalScore).toBe(145);
    expect(inspectSavedRun(storage)).toBeNull();
  });
});
