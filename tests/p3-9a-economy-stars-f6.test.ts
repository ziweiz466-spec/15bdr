import { describe, expect, it } from 'vitest';
import { buildStarterDeck, ENEMY_BY_ID, MYGO_MEMBERS, NPC_MEMBERS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { BattleSession } from '../src/game/battle';
import { getInitialBlankPrepForFloor } from '../src/game/battle-scaling';
import { generateActMap } from '../src/game/map-gen';
import {
  addMemberStarPoints,
  getMemberMaxStars,
  getMemberRecycleGold,
  getMemberStarUpCost,
  getRequiredPointsForNextStar,
  STAR_UP_REQUIRED_POINTS,
} from '../src/game/member-roster';
import {
  calcRemainingTurnBonusGold,
  generateBattleReward,
  getBaseGoldForNode,
  GOLD_PER_REMAINING_TURN,
  MAX_TURN_BONUS_GOLD,
} from '../src/game/reward';
import { RunController } from '../src/game/run-state';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

describe('P3-9a V5.1 经济大瘦身、2+3 升星曲线、N 卡锁死 1★、删除 F6 宝箱与 F6+ 空白筹备注入', () => {
  it('战斗底薪严格为 20/28/38/48/60，剩余回合奖为 min(rem*5, 10)', () => {
    expect(getBaseGoldForNode('battle_easy')).toBe(20);
    expect(getBaseGoldForNode('battle_hard')).toBe(28);
    expect(getBaseGoldForNode('elite')).toBe(38);
    expect(getBaseGoldForNode('elite_headliner')).toBe(48);
    expect(getBaseGoldForNode('boss')).toBe(60);

    expect(GOLD_PER_REMAINING_TURN).toBe(5);
    expect(MAX_TURN_BONUS_GOLD).toBe(10);
    expect(calcRemainingTurnBonusGold(0)).toBe(0);
    expect(calcRemainingTurnBonusGold(1)).toBe(5);
    expect(calcRemainingTurnBonusGold(2)).toBe(10);
    expect(calcRemainingTurnBonusGold(5)).toBe(10);

    const members = MYGO_MEMBERS.map((m, i) => ({
      defId: m.id,
      level: 1 as const,
      star: 1 as const,
      starPoints: 0,
      slotIndex: i,
    }));
    const reward = generateBattleReward(
      { members, floor: 4, currentRoom: { nodeKind: 'battle_hard', enemyId: 'enemy_front_row_scalper' } },
      { turnsUsed: 1 },
      new MultiStreamRng('P39A-GOLD').stream('reward'),
    );
    expect(reward.baseGold).toBe(28);
    expect(reward.remainingTurns).toBe(5);
    expect(reward.turnBonusGold).toBe(10);
    expect(reward.totalGold).toBe(38);
  });

  it('2+3 升星曲线（累计 5 点满 3★）、商店排练台定价与 N 卡硬锁 maxStars=1、零回收金', () => {
    expect(STAR_UP_REQUIRED_POINTS).toEqual({ 1: 2, 2: 3 });
    expect(getRequiredPointsForNextStar(1)).toBe(2);
    expect(getRequiredPointsForNextStar(2)).toBe(3);
    expect(getRequiredPointsForNextStar(3)).toBe(0);
    expect(getMemberMaxStars('N')).toBe(1);
    expect(getMemberMaxStars('R')).toBe(3);
    expect(getMemberStarUpCost('N')).toBeNull();
    expect(getMemberStarUpCost('R')).toBe(45);
    expect(getMemberStarUpCost('SR')).toBe(65);
    expect(getMemberStarUpCost('SSR')).toBe(95);
    expect(getMemberStarUpCost('UR')).toBe(140);
    expect(getMemberRecycleGold('N')).toBe(0);
    expect(getMemberRecycleGold('R')).toBe(15);
    expect(getMemberRecycleGold('SR')).toBe(25);
    expect(getMemberRecycleGold('SSR')).toBe(40);
    expect(getMemberRecycleGold('UR')).toBe(60);

    const run = RunController.startNew(createMemoryStorage(), {
      seed: 'P39A-N-LOCK',
      memberIds: [NPC_MEMBERS[0]!.id, ...MYGO_MEMBERS.slice(0, 4).map((m) => m.id)],
    });
    const npcRes = addMemberStarPoints(run, NPC_MEMBERS[0]!.id, 1);
    expect(npcRes.ok).toBe(false);
    expect(run.state.members[0]!.star).toBe(1);

    // 累计 5 点将 R 角色从 1★ 升至满星 3★，第 6 点（V5.2 满星重复）直接赋予 +4 永久能力值且 0 折现
    expect(addMemberStarPoints(run, 'member_anon', 1).newStar).toBe(1);
    expect(addMemberStarPoints(run, 'member_anon', 1).newStar).toBe(2);
    expect(addMemberStarPoints(run, 'member_anon', 2).newStar).toBe(2);
    expect(addMemberStarPoints(run, 'member_anon', 1).newStar).toBe(3);
    const overflow = addMemberStarPoints(run, 'member_anon', 1);
    expect(overflow.ok).toBe(true);
    expect(overflow.maxStarScoreBonus).toBe(4);
    expect(overflow.cashoutGold).toBe(0);
    expect(run.state.members.find((m) => m.defId === 'member_anon')?.permBaseScoreBonus).toBe(4);
    expect(run.state.gold).toBe(0);
  });

  it('V5.2 回归第 6 层固定纯遗物宝箱，且 F6+ 战斗初始在后台注入 1 张「空白筹备」', () => {
    for (let i = 0; i < 30; i += 1) {
      const map = generateActMap(1, new MultiStreamRng(`P39A-MAP-${i}`).stream('map'));
      const f6Nodes = map.nodes.filter((n) => n.floor === 6);
      expect(f6Nodes.length).toBeGreaterThan(0);
      for (const node of f6Nodes) {
        expect(node.kind).toBe('chest');
      }
    }

    expect(getInitialBlankPrepForFloor(5)).toBe(0);
    expect(getInitialBlankPrepForFloor(6)).toBe(1);
    expect(getInitialBlankPrepForFloor(10)).toBe(1);

    const enemy = { ...ENEMY_BY_ID.get('enemy_cold_crowd')!, traitId: undefined };
    const f5Battle = new BattleSession({
      enemy,
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      initialBlankPrepCount: getInitialBlankPrepForFloor(5),
      rng: new MultiStreamRng('P39A-B5'),
    });
    expect(f5Battle.state.backstage.filter((c) => c.defId === 'token_blank_prep')).toHaveLength(0);

    const f6Battle = new BattleSession({
      enemy,
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      initialBlankPrepCount: getInitialBlankPrepForFloor(6),
      rng: new MultiStreamRng('P39A-B6'),
    });
    expect(f6Battle.state.backstage.filter((c) => c.defId === 'token_blank_prep')).toHaveLength(1);
  });
});
