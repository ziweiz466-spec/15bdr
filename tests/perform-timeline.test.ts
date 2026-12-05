import { describe, expect, it } from 'vitest';
import type { PerformResult } from '../src/game/battle-types';
import {
  buildPerformPlan,
  calcBoardHeatTier,
  calcFinalPtsRollMs,
  calcFinalSurgeTier,
  calcMemberJuice,
  formatBlueBoostLabel,
  getPerformTiming,
  getStepAccelFactor,
} from '../src/ui/perform-timeline';

describe('V4.5 Live 视听 2.2 时间轴、老虎机长滚与慢热前置锁倍', () => {
  it('三档倍速参数符合 Live 2.2 舒展 1x 定案（起拍400ms / 音符300ms / 单人800ms / 印章950-1100ms）', () => {
    const t1 = getPerformTiming(1);
    const t2 = getPerformTiming(2);
    const t5 = getPerformTiming(5);

    expect(t1.scale).toBe(1.6);
    expect(t2.scale).toBe(0.85);
    expect(t5.scale).toBe(0.25);

    expect(t1.countInMs).toBe(400);
    expect(t2.countInMs).toBe(220);
    expect(t5.countInMs).toBe(55);

    expect(t1.orbFlightMs).toBeGreaterThanOrEqual(280);
    expect(t1.orbFlightMs).toBeLessThanOrEqual(320);

    const normal1x = t1.normalMember.enterMs + t1.normalMember.fireMs + t1.normalMember.holdMs;
    expect(normal1x).toBeGreaterThanOrEqual(750);
    expect(normal1x).toBeLessThanOrEqual(850);
    expect(t1.soloMember.enterMs + t1.soloMember.fireMs + t1.soloMember.holdMs).toBe(1260);

    expect(t1.hitStopMs).toBe(45);
    expect(t5.hitStopMs).toBe(0);
    expect(t1.stampHoldMs).toBe(950);
    expect(t1.allPerfectHoldMs).toBe(1100);
    expect(t1.ptsRollMinMs).toBe(500);
    expect(t1.ptsRollMaxMs).toBe(900);
  });

  it('终结段 PTS 老虎机长滚时长在 1x 下按得分动态落在 500–900ms，5x 瞬落', () => {
    expect(calcFinalPtsRollMs(0, 300, 1)).toBe(0);
    const small = calcFinalPtsRollMs(40, 400, 1);
    const mid = calcFinalPtsRollMs(180, 400, 1);
    const big = calcFinalPtsRollMs(900, 400, 1);
    expect(small).toBeGreaterThanOrEqual(500);
    expect(small).toBeLessThan(mid);
    expect(mid).toBeLessThan(big);
    expect(big).toBeLessThanOrEqual(900);

    const mid2x = calcFinalPtsRollMs(180, 400, 2);
    expect(mid2x).toBeGreaterThanOrEqual(280);
    expect(mid2x).toBeLessThanOrEqual(480);

    expect(calcFinalPtsRollMs(500, 400, 5)).toBe(0);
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

  it('依次有分角色 → 先分后倍 → 轰击进度条，0 分轻带过且慢热前置挂锁绝不先涨后清零', () => {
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
    expect(plan1x.isSlowStartLocked).toBe(false);
    expect(plan1x.memberSteps.map((s) => s.defId)).toEqual([
      'member_anon',
      'member_taki',
      'member_tomori',
      'member_soyo',
      'member_rana',
    ]);
    expect(plan1x.memberSteps[0]!.score).toBe(24);
    expect(plan1x.memberSteps[2]!.isZero).toBe(true);
    expect(plan1x.memberSteps[2]!.holdMs).toBe(95);
    expect(plan1x.soloMemberId).toBe('member_rana');
    expect(plan1x.memberSteps[4]!.isSolo).toBe(true);

    expect(plan1x.multSteps).toHaveLength(5);
    expect(plan1x.multSteps[1]!.kind).toBe('add_mult');
    expect(plan1x.multSteps[1]!.blockedBySlowStart).toBe(false);
    expect(plan1x.multSteps[2]!.kind).toBe('mul_mult');
    expect(plan1x.multSteps[2]!.hitStopMs).toBe(45);

    expect(plan1x.totalBaseFinal).toBe(285);
    expect(plan1x.totalBaseMultFinal).toBe(1.8);
    expect(plan1x.totalIndepMultFinal).toBe(2.25);

    // 慢热锁倍校验：所有倍率步前置标记 blockedBySlowStart，projectedCombinedMult 始终锁死 1
    const slowLockedResult: PerformResult = {
      ...mockResult,
      teamBaseMult: 1,
      teamIndepMultProduct: 1,
      turnScore: 285,
      steps: [
        ...mockResult.steps.slice(0, -1),
        { block: 'enemy', sourceId: 'enemy_cold_crowd', sourceName: '冷场观众', note: '冷场观众【慢热】：前 2 回合演奏倍率锁定 ×1.0' },
        { block: 'total', sourceId: 'total', sourceName: '总分区', note: 'total' },
      ],
    };
    const lockedPlan = buildPerformPlan(slowLockedResult, 1, roster, 1, 1, true);
    expect(lockedPlan.isSlowStartLocked).toBe(true);
    const addStep = lockedPlan.multSteps.find((s) => s.kind === 'add_mult')!;
    const mulStep = lockedPlan.multSteps.find((s) => s.kind === 'mul_mult')!;
    expect(addStep.blockedBySlowStart).toBe(true);
    expect(mulStep.blockedBySlowStart).toBe(true);
    expect(mulStep.hitStopMs).toBe(0);
    for (const ms of lockedPlan.multSteps) {
      expect(ms.projectedCombinedMult).toBe(1);
    }
  });

  it('P2-6b-2 废除 multMaxSteps 合并并启用全因果阶梯加速曲线 getStepAccelFactor', () => {
    // 阶梯公式验证：前 5 步 1.0，第 6 步起每步 -0.08，最低 0.42
    expect(getStepAccelFactor(0)).toBe(1);
    expect(getStepAccelFactor(4)).toBe(1);
    expect(getStepAccelFactor(5)).toBe(0.92);
    expect(getStepAccelFactor(6)).toBe(0.84);
    expect(getStepAccelFactor(11)).toBe(0.44);
    expect(getStepAccelFactor(12)).toBe(0.42);
    expect(getStepAccelFactor(30)).toBe(0.42);

    // 构造 15 条独立倍率/加分步骤：在 1x / 2x / 5x 下均 100% 保留，不合并
    const manySteps = Array.from({ length: 15 }, (_, idx) => ({
      block: 'backstage' as const,
      sourceId: `bs_${idx}`,
      sourceName: `效果_${idx}`,
      deltaBaseMult: idx % 3 === 0 ? 0.5 : undefined,
      indepMult: idx % 3 === 1 ? 1.5 : undefined,
      deltaScore: idx % 3 === 2 ? 20 : undefined,
      note: `step ${idx}`,
    }));
    const bigResult: PerformResult = {
      turn: 3,
      sumMemberSegments: 50,
      performFlatBonus: 100,
      enemyPenalty: 0,
      teamBaseMult: 3.5,
      teamIndepMultProduct: 7.5938,
      turnScore: 3986,
      newTotalScore: 3986,
      victory: true,
      steps: [
        { block: 'members', sourceId: 'member_anon', sourceName: '千早爱音', deltaScore: 50, note: '+50' },
        ...manySteps,
        { block: 'total', sourceId: 'total', sourceName: '总分区', note: 'total' },
      ],
    };

    const plan1x = buildPerformPlan(bigResult, 1);
    const plan2x = buildPerformPlan(bigResult, 2);
    const plan5x = buildPerformPlan(bigResult, 5);

    expect(plan1x.multSteps).toHaveLength(15);
    expect(plan2x.multSteps).toHaveLength(15);
    expect(plan5x.multSteps).toHaveLength(15);

    // 前 5 步原速，第 6 步起阶梯加速至 0.42 封底
    expect(plan1x.multSteps[0]!.accelFactor).toBe(1);
    expect(plan1x.multSteps[4]!.accelFactor).toBe(1);
    expect(plan1x.multSteps[5]!.accelFactor).toBe(0.92);
    expect(plan1x.multSteps[14]!.accelFactor).toBe(0.42);

    // 时长、呼吸间隔与顿帧随 accelFactor 同步缩放
    const t1 = getPerformTiming(1);
    expect(plan1x.multSteps[1]!.durationMs).toBe(t1.multMulStepMs);
    expect(plan1x.multSteps[1]!.hitStopMs).toBe(t1.hitStopMs);
    expect(plan1x.multSteps[13]!.durationMs).toBe(Math.round(t1.multMulStepMs * 0.42));
    expect(plan1x.multSteps[13]!.hitStopMs).toBe(Math.round(t1.hitStopMs * 0.42));
    expect(plan1x.multSteps[14]!.breathMs).toBe(Math.round(t1.stepBreathMs * 0.42));
  });

  it('P2-6b-4 蓝域能力值跃升前奏标签与碰撞合算/红盒滚字节奏参数正确', () => {
    expect(formatBlueBoostLabel(10, 10)).toBeNull();
    expect(formatBlueBoostLabel(10, 8)).toBeNull();
    expect(formatBlueBoostLabel(10, 20)).toBe('×2');
    expect(formatBlueBoostLabel(10, 15)).toBe('×1.5');
    expect(formatBlueBoostLabel(7, 26)).toBe('+19');
    expect(formatBlueBoostLabel(0, 18)).toBe('+18');

    const t1 = getPerformTiming(1);
    const t2 = getPerformTiming(2);
    const t5 = getPerformTiming(5);
    expect(t1.collideMs).toBeGreaterThan(t2.collideMs);
    expect(t2.collideMs).toBeGreaterThan(t5.collideMs);
    expect(t1.multRollMs).toBeGreaterThan(t2.multRollMs);
    expect(t5.multRollMs).toBe(0);

    const rosterWithRaw = [
      { defId: 'member_anon', slotIndex: 2, name: '千早爱音', rawScore: 10 },
      { defId: 'member_rana', slotIndex: 4, name: '要乐奈', rawScore: 20 },
    ];
    const snapResult: PerformResult = {
      turn: 1,
      sumMemberSegments: 40,
      performFlatBonus: 0,
      enemyPenalty: 0,
      teamBaseMult: 1.5,
      teamIndepMultProduct: 1.5,
      turnScore: 90,
      newTotalScore: 90,
      victory: false,
      steps: [
        { block: 'members', sourceId: 'member_anon', sourceName: '千早爱音', deltaScore: 20, note: '圣爱音复制' },
        { block: 'members', sourceId: 'member_rana', sourceName: '要乐奈', deltaScore: 20, note: '20' },
        { block: 'total', sourceId: 'total', sourceName: '总分区', note: 'total' },
      ],
    };
    const plan = buildPerformPlan(snapResult, 1, rosterWithRaw);
    expect(plan.memberSteps[0]!.preRawScore).toBe(10);
    expect(plan.memberSteps[0]!.preBoostLabel).toBe('×2');
    expect(plan.memberSteps[1]!.preRawScore).toBe(20);
    expect(plan.memberSteps[1]!.preBoostLabel).toBeNull();
  });
});
