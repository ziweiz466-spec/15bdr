import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, PHASE1_CARDS, PHASE1_MEMBERS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import {
  claimRewardGold,
  enterBattleReward,
  generateBattleReward,
  getActiveReward,
  GOLD_PER_REMAINING_TURN,
  leaveRewardRoom,
  pickRewardCard,
  skipRewardCard,
} from '../src/game/reward';
import { RunController } from '../src/game/run-state';
import type { RunMemberState } from '../src/game/run-types';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function createRunAtBattle(seed = 'REWARD-SEED', nodeKind: 'battle_easy' | 'elite' | 'boss' = 'battle_easy') {
  const storage = createMemoryStorage();
  const run = RunController.startNew(storage, {
    seed,
    memberIds: PHASE1_MEMBERS.map((m) => m.id),
  });
  run.transitionTo('map');
  const enemyId =
    nodeKind === 'boss'
      ? 'enemy_act1_phrolova'
      : nodeKind === 'elite'
        ? 'enemy_act1_tiancan'
        : 'enemy_act1_nyanpasu';
  run.transitionTo('battle', {
    floor: nodeKind === 'boss' ? 10 : nodeKind === 'elite' ? 5 : 1,
    room: { nodeKind, enemyId },
  });
  return { storage, run };
}

describe('P2-1d / V5.0 战后奖励结算流', () => {
  it('按 15 金币/回合折算剩余回合，并按节点发放基础金币与角色卡包（退场排练点）', () => {
    const members: RunMemberState[] = [
      { defId: 'member_anon', level: 1, star: 1, starPoints: 0, slotIndex: 0 },
      { defId: 'member_tomori', level: 1, star: 1, starPoints: 0, slotIndex: 1 },
      { defId: 'member_soyo', level: 1, star: 1, starPoints: 0, slotIndex: 2 },
      { defId: 'member_taki', level: 1, star: 1, starPoints: 0, slotIndex: 3 },
      { defId: 'member_rana', level: 1, star: 1, starPoints: 0, slotIndex: 4 },
    ];

    const easyFast = generateBattleReward(
      { members, floor: 1, currentRoom: { nodeKind: 'battle_easy', enemyId: 'enemy_cold_crowd' } },
      { turnsUsed: 3 },
      new MultiStreamRng('GOLD-1').stream('reward'),
    );
    expect(easyFast.remainingTurns).toBe(3);
    expect(easyFast.turnBonusGold).toBe(Math.min(3 * GOLD_PER_REMAINING_TURN, 10));
    expect(easyFast.baseGold).toBe(20);
    expect(easyFast.totalGold).toBe(30);
    expect(easyFast.rehearsalPoints).toBe(0);
    expect(easyFast.rehearsalClaimed).toBe(true);
    expect(easyFast.mixedPack?.tier).toBe('common');
    expect(easyFast.mixedPack?.slots).toHaveLength(4);

    const eliteLastTurn = generateBattleReward(
      { members, floor: 5, currentRoom: { nodeKind: 'elite', enemyId: 'enemy_strict_scout' } },
      { turnsUsed: 6 },
      new MultiStreamRng('GOLD-2').stream('reward'),
    );
    expect(eliteLastTurn.remainingTurns).toBe(0);
    expect(eliteLastTurn.baseGold).toBe(38);
    expect(eliteLastTurn.totalGold).toBe(38);
    expect(eliteLastTurn.rehearsalPoints).toBe(0);
    expect(eliteLastTurn.mixedPack?.tier).toBe('select');

    const bossFast = generateBattleReward(
      { members, floor: 10, currentRoom: { nodeKind: 'boss', enemyId: 'enemy_rigged_jury' } },
      { turnsUsed: 4 },
      new MultiStreamRng('GOLD-3').stream('reward'),
    );
    expect(bossFast.remainingTurns).toBe(2);
    expect(bossFast.baseGold).toBe(60);
    expect(bossFast.totalGold).toBe(70);
    expect(bossFast.isBossVictory).toBe(true);
    expect(bossFast.mixedPack?.tier).toBe('master');
    expect(bossFast.mixedPack?.slots.filter((s) => s.kind === 'member')).toHaveLength(1);
    expect(bossFast.mixedPack?.slots.filter((s) => s.kind === 'card')).toHaveLength(3);
  });

  it('V5.0 战后通用卡牌包严格纯通用卡池且三卡不重复，绝不泄漏角色绑定牌', () => {
    const members: RunMemberState[] = PHASE1_MEMBERS.map((m, i) => ({
      defId: m.id,
      level: 2,
      star: 2,
      starPoints: 0,
      slotIndex: i,
    }));

    for (let i = 0; i < 15; i += 1) {
      const reward = generateBattleReward(
        { members, floor: 6, currentRoom: { nodeKind: 'boss', enemyId: 'enemy_rigged_jury' } },
        { turnsUsed: 4 },
        new MultiStreamRng(`V5-PURE-${i}`).stream('reward'),
        PHASE1_CARDS,
      );
      expect(reward.cardOptions).toHaveLength(3);
      expect(new Set(reward.cardOptions.map((o) => o.cardId)).size).toBe(3);
      for (const opt of reward.cardOptions) {
        expect(opt.slotKind).toBe('general');
        const def = CARD_BY_ID.get(opt.cardId)!;
        expect(def.ownerMemberId).toBeUndefined();
        expect(['common', 'uncommon', 'rare']).toContain(def.rarity);
      }
    }
  });

  it('领奖/选卡幂等、自动落盘存档，且刷新恢复后状态严格一致', () => {
    const { storage, run } = createRunAtBattle('SL-REWARD', 'elite');
    const deckBefore = run.state.deck.length;

    const generated = enterBattleReward(run, { turnsUsed: 2, scoreEarned: 540 });
    expect(run.state.phase).toBe('reward');
    expect(run.state.stats.battlesWon).toBe(1);
    expect(run.state.stats.elitesWon).toBe(1);
    expect(generated.totalGold).toBe(38 + 10);
    expect(generated.mixedPack?.tier).toBe('select');

    const restored1 = RunController.resume(storage);
    expect(restored1).not.toBeNull();
    const active1 = getActiveReward(restored1!.controller.state)!;
    expect(active1.totalGold).toBe(generated.totalGold);
    expect(active1.cardOptions.map((o) => o.cardId)).toEqual(generated.cardOptions.map((o) => o.cardId));

    expect(claimRewardGold(restored1!.controller)).toEqual({ ok: true, amount: 48 });
    expect(claimRewardGold(restored1!.controller)).toEqual({ ok: false, amount: 0 });
    expect(restored1!.controller.state.gold).toBe(48);

    const chosenId = active1.cardOptions[0]!.cardId;
    expect(pickRewardCard(restored1!.controller, chosenId)).toEqual({ ok: true });
    expect(pickRewardCard(restored1!.controller, active1.cardOptions[1]!.cardId).ok).toBe(false);
    expect(skipRewardCard(restored1!.controller).ok).toBe(false);
    expect(restored1!.controller.state.deck.length).toBe(deckBefore + 1);

    const restored2 = RunController.resume(storage)!;
    const active2 = getActiveReward(restored2.controller.state)!;
    expect(active2.goldClaimed).toBe(true);
    expect(active2.pickedCardId).toBe(chosenId);

    const next = leaveRewardRoom(restored2.controller);
    expect(next).toBe('map');
    expect(restored2.controller.state.phase).toBe('map');
    expect(restored2.controller.state.currentRoom).toBeNull();
  });

  it('未手动点领金币直接离开时自动补领，第 1 幕 Boss 胜利推进至第 2 幕，第 3 幕 Boss 进入 summary 胜利结算', () => {
    const { run } = createRunAtBattle('BOSS-AUTO-CLAIM', 'boss');
    const reward = enterBattleReward(run, { turnsUsed: 5 });
    expect(skipRewardCard(run)).toEqual({ ok: true });

    // 第 1 幕 Boss 离开后应推进至第 2 幕地图并自动补领金币（skipRewardCard 还会结算全回收金）
    const goldAfterSkip = run.state.gold;
    const next = leaveRewardRoom(run);
    expect(next).toBe('map');
    expect(run.state.phase).toBe('map');
    expect(run.state.act).toBe(2);
    expect(run.state.map?.act).toBe(2);
    expect(run.state.gold).toBe(goldAfterSkip + reward.totalGold);

    // 第 3 幕 Boss 胜利离开后进入 summary 胜利终态
    run.state.act = 3;
    run.transitionTo('battle', { floor: 10, room: { nodeKind: 'boss', enemyId: 'enemy_act3_flandre' } });
    enterBattleReward(run, { turnsUsed: 5 });
    const finalNext = leaveRewardRoom(run);
    expect(finalNext).toBe('summary');
    expect(run.state.phase).toBe('summary');
    expect(run.state.currentRoom?.outcome).toBe('victory');
  });
});
