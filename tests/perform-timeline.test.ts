import { describe, expect, it } from 'vitest';
import type { PerformResult } from '../src/game/battle-types';
import {
  buildPerformPlan,
  calcBoardHeatTier,
  calcFinalSurgeTier,
  calcMemberJuice,
  getPerformTiming,
} from '../src/ui/perform-timeline';

describe('V4.5 Live 视听 2.1 时间轴与 4 级爽快感矩阵', () => {
  it('三档倍速参数严格符合 2.1 定案表', () => {
    const t1 = getPerformTiming(1);
    const t2 = getPerformTiming(2);
    const t5 = getPerformTiming(5);

    expect(t1.scale).toBe(1.6);
    expect(t2.scale).toBe(0.85);
    expect(t5.scale).toBe(0.25);

    expect(t1.countInMs).toBe(280);
    expect(t2.countInMs).toBe(150);
    expect(t5.countInMs).toBe(50);

    expect(t1.normalMember.enterMs + t1.normalMember.fireMs + t1.normalMember.holdMs).toBe(620);
    expect(t1.soloMember.enterMs + t1.soloMember.fireMs + t1.soloMember.holdMs).toBe(1100);
    expect(t2.normalMember.enterMs + t2.normalMember.fireMs + t2.normalMember.holdMs).toBe(330);
    expect(t2.soloMember.enterMs + t2.soloMember.fireMs + t2.soloMember.holdMs).toBe(560);
    expect(t5.normalMember.enterMs + t5.normalMember.fireMs + t5.normalMember.holdMs).toBe(95);
    expect(t5.soloMember.enterMs + t5.soloMember.fireMs + t5.soloMember.holdMs).toBe(150);

    expect(t1.multAddStepMs).toBe(320);
    expect(t1.multMulStepMs).toBe(420);
    expect(t1.hitStopMs).toBe(45);
    expect(t5.hitStopMs).toBe(0);
    expect(t1.surgeFlightMs + t1.stampHoldMs).toBe(750);
    expect(t1.surgeFlightMs + t1.allPerfectHoldMs).toBe(950);
    expect(t2.surgeFlightMs + t2.stampHoldMs).toBe(420);
    expect(t2.surgeFlightMs + t2.allPerfectHoldMs).toBe(520);
    expect(t5.surgeFlightMs + t5.stampHoldMs).toBe(150);
  });

  it('4 级爽快感矩阵正确分级角色发弹、算分板热度与终局斩杀', () => {
    expect(calcMemberJuice(0, 0, 1)).toEqual({ isSolo: false, juiceTier: 1, orbCount: 0 });

    const tier1 = calcMemberJuice(8, 0.1, 1);
    expect(tier1.juiceTier).toBe(1);
    expect(tier1.isSolo).toBe(false);
    expect(tier1.orbCount).toBeGreaterThanOrEqual(2);
    expect(tier1.orbCount).toBeLessThanOrEqual(3);

    const tier2 = calcMemberJuice(28, 0.3, 1);
    expect(tier2.juiceTier).toBe(2);
    expect(tier2.orbCount).toBeGreaterThanOrEqual(4);
    expect(tier2.orbCount).toBeLessThanOrEqual(6);

    const tier3 = calcMemberJuice(200, 0.72, 1);
    expect(tier3.isSolo).toBe(true);
    expect(tier3.juiceTier).toBe(3);
    expect(tier3.orbCount).toBeGreaterThanOrEqual(8);
    expect(tier3.orbCount).toBeLessThanOrEqual(14);

    expect(calcBoardHeatTier(1.0)).toBe(0);
    expect(calcBoardHeatTier(1.6)).toBe(1);
    expect(calcBoardHeatTier(2.5)).toBe(2);
    expect(calcBoardHeatTier(5.5)).toBe(3);
    expect(calcBoardHeatTier(10.5)).toBe(4);

    expect(calcFinalSurgeTier('all-perfect', false)).toBe(4);
    expect(calcFinalSurgeTier('good', true)).toBe(4);
    expect(calcFinalSurgeTier('perfect', false)).toBe(3);
    expect(calcFinalSurgeTier('great', false)).toBe(2);
  });

  it('恢复“依次有分角色 → 先分后倍 → 轰击进度条”，0 分跳过且数值 100% 等价', () => {
    const roster = [
      { defId: 'member_anon', slotIndex: 0, name: '千早爱音' },
      { defId: 'member_taki', slotIndex: 1, name: '椎名立希' },
      { defId: 'member_tomori', slotIndex: 2, name: '高松灯' },
      { defId: 'member_soyo', slotIndex: 3, name: '长崎素世' },
      { defId: 'member_rana', slotIndex: 4, name: '要乐奈' },
    ];
    const mockResult: PerformResult = {
      turn: 2,
      sumMemberSegments: 256,
      performFlatBonus: 35,
      enemyPenalty: 6,
      teamBaseMult: 1.8,
      teamIndepMultProduct: 2.25,
      turnScore: Math.floor((256 + 35 - 6) * 1.8 * 2.25),
      newTotalScore: 1154,
      victory: true,
      steps: [
        { block: 'members', sourceId: 'member_anon', sourceName: '千早爱音', deltaScore: 12, note: '12' },
        { block: 'members', sourceId: 'member_taki', sourceName: '椎名立希', deltaScore: 18, note: '18' },
        // 立希 LV3 连锁再结算左侧爱音
        { block: 'members', sourceId: 'member_anon', sourceName: '千早爱音', deltaScore: 12, note: '再结算 +12' },
        { block: 'members', sourceId: 'member_soyo', sourceName: '长崎素世', deltaScore: 14, note: '14' },
        { block: 'members', sourceId: 'member_rana', sourceName: '要乐奈', deltaScore: 200, note: '200' },
        { block: 'backstage', sourceId: 'bs1', sourceName: '全场打Call', deltaScore: 35, note: '+35' },
        { block: 'backstage', sourceId: 'bs2', sourceName: '全开麦', deltaBaseMult: 0.8, note: '+0.8' },
        { block: 'backstage', sourceId: 'bs3', sourceName: '灯光拉满', indepMult: 1.5, note: '×1.5' },
        { block: 'backstage', sourceId: 'bs4', sourceName: '安可返场', indepMult: 1.5, note: '×1.5' },
        { block: 'enemy', sourceId: 'enemy_1', sourceName: '紧张', deltaScore: -6, note: '-6' },
        { block: 'total', sourceId: 'total', sourceName: '总分区', note: 'total' },
      ],
    };

    const plan1x = buildPerformPlan(mockResult, 1, roster);
    // 严格按站位 0→4 顺序
    expect(plan1x.memberSteps.map((s) => s.defId)).toEqual([
      'member_anon',
      'member_taki',
      'member_tomori',
      'member_soyo',
      'member_rana',
    ]);
    // 爱音合并连锁分 12 + 12 = 24
    expect(plan1x.memberSteps[0]!.score).toBe(24);
    // 高松灯 0 分 90ms 轻带过
    expect(plan1x.memberSteps[2]!.isZero).toBe(true);
    expect(plan1x.memberSteps[2]!.holdMs).toBe(90);
    // 要乐奈 200/256 >= 50% 触发大核 Solo 1100ms
    expect(plan1x.soloMemberId).toBe('member_rana');
    expect(plan1x.memberSteps[4]!.isSolo).toBe(true);
    expect(plan1x.memberSteps[4]!.enterMs + plan1x.memberSteps[4]!.fireMs + plan1x.memberSteps[4]!.holdMs).toBe(1100);

    // 阶段 3 倍率轰炸：×X 具备 45ms hitStop
    expect(plan1x.multSteps).toHaveLength(5);
    expect(plan1x.multSteps[1]!.kind).toBe('add_mult');
    expect(plan1x.multSteps[1]!.hitStopMs).toBe(0);
    expect(plan1x.multSteps[2]!.kind).toBe('mul_mult');
    expect(plan1x.multSteps[2]!.hitStopMs).toBe(45);

    // 数值等价校验
    expect(plan1x.totalBaseFinal).toBe(285);
    expect(plan1x.totalBaseMultFinal).toBe(1.8);
    expect(plan1x.totalIndepMultFinal).toBe(2.25);

    // 三档耗时预期校验（1x: 4.5s~6.2s, 2x: 2.3s~3.2s, 5x: 0.70s~1.05s）
    expect(plan1x.estimatedTotalMs).toBeGreaterThanOrEqual(4500);
    expect(plan1x.estimatedTotalMs).toBeLessThanOrEqual(6200);

    const plan2x = buildPerformPlan(mockResult, 2, roster);
    expect(plan2x.estimatedTotalMs).toBeGreaterThanOrEqual(2300);
    expect(plan2x.estimatedTotalMs).toBeLessThanOrEqual(3200);

    const plan5x = buildPerformPlan(mockResult, 5, roster);
    expect(plan5x.multSteps.length).toBeLessThanOrEqual(2);
    expect(plan5x.estimatedTotalMs).toBeGreaterThanOrEqual(650);
    expect(plan5x.estimatedTotalMs).toBeLessThanOrEqual(1050);
  });
});
