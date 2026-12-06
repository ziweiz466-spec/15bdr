import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, PHASE1_CARDS, PHASE1_MEMBERS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';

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
import {
  claimRewardGold,
  claimRewardRehearsal,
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

function createRunAtBattle(seed = 'REWARD-SEED', nodeKind: 'battle_easy' | 'elite' | 'boss' = 'battle_easy') {
  const storage = createMemoryStorage();
  const run = RunController.startNew(storage, { seed });
  run.transitionTo('map');
  const enemyId =
    nodeKind === 'boss'
      ? 'enemy_rigged_jury'
      : nodeKind === 'elite'
        ? 'enemy_strict_scout'
        : 'enemy_cold_crowd';
  run.transitionTo('battle', {
    floor: nodeKind === 'boss' ? 10 : nodeKind === 'elite' ? 5 : 1,
    room: { nodeKind, enemyId },
  });
  return { storage, run };
}

describe('P2-1d 战后奖励结算流', () => {
  it('按 15 金币/回合折算剩余回合，并按节点发放基础金币与排练点', () => {
    const members: RunMemberState[] = [
      { defId: 'member_anon', level: 0, slotIndex: 0 },
      { defId: 'member_tomori', level: 0, slotIndex: 1 },
      { defId: 'member_soyo', level: 0, slotIndex: 2 },
      { defId: 'member_taki', level: 0, slotIndex: 3 },
      { defId: 'member_rana', level: 0, slotIndex: 4 },
    ];

    const easyFast = generateBattleReward(
      { members, currentRoom: { nodeKind: 'battle_easy', enemyId: 'enemy_cold_crowd' } },
      { turnsUsed: 3 },
      new MultiStreamRng('GOLD-1').stream('reward'),
    );
    expect(easyFast.remainingTurns).toBe(3);
    expect(easyFast.turnBonusGold).toBe(3 * GOLD_PER_REMAINING_TURN);
    expect(easyFast.baseGold).toBe(25);
    expect(easyFast.totalGold).toBe(70);
    expect(easyFast.rehearsalPoints).toBe(0);
    expect(easyFast.rehearsalClaimed).toBe(true);

    const eliteLastTurn = generateBattleReward(
      { members, currentRoom: { nodeKind: 'elite', enemyId: 'enemy_strict_scout' } },
      { turnsUsed: 6 },
      new MultiStreamRng('GOLD-2').stream('reward'),
    );
    expect(eliteLastTurn.remainingTurns).toBe(0);
    expect(eliteLastTurn.turnBonusGold).toBe(0);
    expect(eliteLastTurn.baseGold).toBe(45);
    expect(eliteLastTurn.totalGold).toBe(45);
    expect(eliteLastTurn.rehearsalPoints).toBe(1);
    expect(eliteLastTurn.rehearsalClaimed).toBe(false);

    const bossFast = generateBattleReward(
      { members, currentRoom: { nodeKind: 'boss', enemyId: 'enemy_rigged_jury' } },
      { turnsUsed: 4 },
      new MultiStreamRng('GOLD-3').stream('reward'),
    );
    expect(bossFast.remainingTurns).toBe(2);
    expect(bossFast.turnBonusGold).toBe(30);
    expect(bossFast.baseGold).toBe(80);
    expect(bossFast.totalGold).toBe(110);
    expect(bossFast.rehearsalPoints).toBe(2);
    expect(bossFast.isBossVictory).toBe(true);
  });

  it('战后【2+1】严格隔离：左 2 永远通用卡，右 1 无 LV2+ 时优雅降级且三卡不重复', () => {
    const members: RunMemberState[] = [
      { defId: 'member_anon', level: 1, slotIndex: 0 },
      { defId: 'member_tomori', level: 1, slotIndex: 1 },
      { defId: 'member_soyo', level: 0, slotIndex: 2 },
      { defId: 'member_taki', level: 0, slotIndex: 3 },
      { defId: 'member_rana', level: 0, slotIndex: 4 },
    ];

    const reward = generateBattleReward(
      { members, currentRoom: { nodeKind: 'battle_easy', enemyId: 'enemy_cold_crowd' } },
      { turnsUsed: 4 },
      new MultiStreamRng('ISO-NO-LV2').stream('reward'),
      PHASE1_CARDS,
    );

    expect(reward.cardOptions).toHaveLength(3);
    expect(reward.cardOptions[0]!.slotKind).toBe('general');
    expect(reward.cardOptions[1]!.slotKind).toBe('general');
    expect(reward.cardOptions[2]!.slotKind).toBe('exclusive_fallback');
    expect(reward.cardOptions[2]!.fallbackReason).toBe('no_lv2_member');

    const ids = reward.cardOptions.map((opt) => opt.cardId);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) {
      const def = CARD_BY_ID.get(id)!;
      expect(def.ownerMemberId).toBeUndefined();
      expect(['common', 'uncommon', 'rare']).toContain(def.rarity);
    }
  });

  it('有 LV2/LV3 成员时，左 2 永不被专属卡污染，右 1 仅按等级抽取对应专属卡（夹具隔离 + V5.0 通用池纯净）', () => {
    const lv2Members: RunMemberState[] = [
      { defId: 'member_anon', level: 1, slotIndex: 0 },
      { defId: 'member_tomori', level: 2, slotIndex: 1 },
      { defId: 'member_soyo', level: 0, slotIndex: 2 },
      { defId: 'member_taki', level: 0, slotIndex: 3 },
      { defId: 'member_rana', level: 0, slotIndex: 4 },
    ];

    // V5.0 真实 PHASE1_CARDS 中招牌卡/路人牌永不泄漏进常规奖励池
    const realReward = generateBattleReward(
      { members: lv2Members, currentRoom: { nodeKind: 'boss', enemyId: 'enemy_rigged_jury' } },
      { turnsUsed: 4 },
      new MultiStreamRng('V5-GENERAL-PURE').stream('reward'),
      PHASE1_CARDS,
    );
    for (const opt of realReward.cardOptions) {
      const def = CARD_BY_ID.get(opt.cardId)!;
      expect(def.ownerMemberId).toBeUndefined();
      expect(['common', 'uncommon', 'rare']).toContain(def.rarity);
    }

    // 使用夹具卡池验证按等级隔离逻辑（P3-3 将切换为 V5.0 角色包机制）
    const fixturePool = [
      ...PHASE1_CARDS,
      { id: 'fix_tomori_lv2_1', name: '灯LV2-1', color: 'blue' as const, rarity: 'common' as const, ownerMemberId: 'member_tomori', unlockLevel: 2 as const, text: 't' },
      { id: 'fix_tomori_lv2_2', name: '灯LV2-2', color: 'yellow' as const, rarity: 'uncommon' as const, ownerMemberId: 'member_tomori', unlockLevel: 2 as const, text: 't' },
      { id: 'fix_tomori_lv3_1', name: '灯LV3-1', color: 'red' as const, rarity: 'rare' as const, ownerMemberId: 'member_tomori', unlockLevel: 3 as const, text: 't' },
      { id: 'fix_tomori_lv3_2', name: '灯LV3-2', color: 'yellow' as const, rarity: 'rare' as const, ownerMemberId: 'member_tomori', unlockLevel: 3 as const, text: 't' },
    ];
    const tomoriLv2Ids = ['fix_tomori_lv2_1', 'fix_tomori_lv2_2'];
    const tomoriLv3Ids = ['fix_tomori_lv3_1', 'fix_tomori_lv3_2'];

    for (let i = 0; i < 20; i += 1) {
      const reward = generateBattleReward(
        { members: lv2Members, currentRoom: { nodeKind: 'boss', enemyId: 'enemy_rigged_jury' } },
        { turnsUsed: 4 },
        new MultiStreamRng(`LV2-CHECK-${i}`).stream('reward'),
        fixturePool,
      );
      expect(reward.cardOptions[0]!.slotKind).toBe('general');
      expect(reward.cardOptions[1]!.slotKind).toBe('general');
      expect(reward.cardOptions[2]!.slotKind).toBe('exclusive');
      expect(reward.cardOptions[2]!.ownerMemberId).toBe('member_tomori');
      expect(tomoriLv2Ids).toContain(reward.cardOptions[2]!.cardId);
      expect(tomoriLv3Ids).not.toContain(reward.cardOptions[2]!.cardId);
    }

    const lv3Members = lv2Members.map((m) =>
      m.defId === 'member_tomori' ? { ...m, level: 3 as const } : m,
    );
    let sawLv3Rare = false;
    for (let i = 0; i < 40; i += 1) {
      const reward = generateBattleReward(
        { members: lv3Members, currentRoom: { nodeKind: 'boss', enemyId: 'enemy_rigged_jury' } },
        { turnsUsed: 4 },
        new MultiStreamRng(`LV3-CHECK-${i}`).stream('reward'),
        fixturePool,
      );
      if (tomoriLv3Ids.includes(reward.cardOptions[2]!.cardId)) {
        sawLv3Rare = true;
        break;
      }
    }
    expect(sawLv3Rare).toBe(true);
    expect(PHASE1_MEMBERS).toHaveLength(5);
  });

  it('领奖/选卡幂等、自动落盘存档，且刷新恢复后状态严格一致', () => {
    const { storage, run } = createRunAtBattle('SL-REWARD', 'elite');
    const deckBefore = run.state.deck.length;
    const rpBefore = run.state.rehearsalPoints;

    const generated = enterBattleReward(run, { turnsUsed: 2, scoreEarned: 540 });
    expect(run.state.phase).toBe('reward');
    expect(run.state.stats.battlesWon).toBe(1);
    expect(run.state.stats.elitesWon).toBe(1);
    expect(generated.totalGold).toBe(45 + 4 * 15);
    expect(generated.rehearsalPoints).toBe(1);

    // 模拟刷新页面后恢复：应停留在 reward 房间且选项完全一致
    const restored1 = RunController.resume(storage);
    expect(restored1).not.toBeNull();
    const active1 = getActiveReward(restored1!.controller.state)!;
    expect(active1.totalGold).toBe(generated.totalGold);
    expect(active1.cardOptions.map((o) => o.cardId)).toEqual(generated.cardOptions.map((o) => o.cardId));

    // 领取金币与排练点（重复点击不可多领）
    expect(claimRewardGold(restored1!.controller)).toEqual({ ok: true, amount: 105 });
    expect(claimRewardGold(restored1!.controller)).toEqual({ ok: false, amount: 0 });
    expect(claimRewardRehearsal(restored1!.controller)).toEqual({ ok: true, amount: 1 });
    expect(claimRewardRehearsal(restored1!.controller)).toEqual({ ok: false, amount: 0 });
    expect(restored1!.controller.state.gold).toBe(105);
    expect(restored1!.controller.state.rehearsalPoints).toBe(rpBefore + 1);

    // 选第 1 张卡加入卡组，随后不能再选或跳过
    const chosenId = active1.cardOptions[0]!.cardId;
    expect(pickRewardCard(restored1!.controller, chosenId)).toEqual({ ok: true });
    expect(pickRewardCard(restored1!.controller, active1.cardOptions[1]!.cardId).ok).toBe(false);
    expect(skipRewardCard(restored1!.controller).ok).toBe(false);
    expect(restored1!.controller.state.deck.length).toBe(deckBefore + 1);

    // 再次刷新恢复：金币、排练点、已选卡牌状态均已落盘
    const restored2 = RunController.resume(storage)!;
    const active2 = getActiveReward(restored2.controller.state)!;
    expect(active2.goldClaimed).toBe(true);
    expect(active2.rehearsalClaimed).toBe(true);
    expect(active2.pickedCardId).toBe(chosenId);
    expect(restored2.controller.state.gold).toBe(105);
    expect(restored2.controller.state.deck.length).toBe(deckBefore + 1);

    // 返回路线图
    const next = leaveRewardRoom(restored2.controller);
    expect(next).toBe('map');
    expect(restored2.controller.state.phase).toBe('map');
    expect(restored2.controller.state.currentRoom).toBeNull();
  });

  it('未手动点领金币直接离开时自动补领，且 Boss 胜利离开后进入 summary 胜利结算', () => {
    const { run } = createRunAtBattle('BOSS-AUTO-CLAIM', 'boss');
    const rpBefore = run.state.rehearsalPoints;

    const reward = enterBattleReward(run, { turnsUsed: 5 });
    expect(skipRewardCard(run)).toEqual({ ok: true });

    const next = leaveRewardRoom(run);
    expect(next).toBe('summary');
    expect(run.state.phase).toBe('summary');
    expect(run.state.currentRoom?.outcome).toBe('victory');
    expect(run.state.gold).toBe(reward.totalGold);
    expect(run.state.rehearsalPoints).toBe(rpBefore + 2);
  });
});
