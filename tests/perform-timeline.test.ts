import { describe, expect, it } from 'vitest';
import type { PerformResult } from '../src/game/battle-types';
import { buildPerformPlan, calcMemberDrainDuration, getPerformTiming } from '../src/ui/perform-timeline';

describe('V4.5 Live 演出时间轴与齐奏/Solo 漏斗曲线', () => {
  it('三档倍速参数严格符合定案表', () => {
    const t1 = getPerformTiming(1);
    const t2 = getPerformTiming(2);
    const t5 = getPerformTiming(5);
    expect(t1.scale).toBe(1.35);
    expect(t2.scale).toBe(0.78);
    expect(t5.scale).toBe(0.24);
    expect(t5.allowRollTicks).toBe(false);
    expect(t1.countInMs).toBe(340);
    expect(t2.countInMs).toBe(190);
    expect(t5.countInMs).toBe(70);
  });

  it('50 倍分差下低分小弟 450~600ms 退场，单核主 C 获得 Solo 尾段延展', () => {
    const dLow = calcMemberDrainDuration(4, 200, 4);
    const dMvp = calcMemberDrainDuration(200, 200, 4);
    expect(dLow).toBeGreaterThanOrEqual(420);
    expect(dLow).toBeLessThanOrEqual(620);
    expect(dMvp).toBeGreaterThanOrEqual(1300);
    expect(dMvp).toBeLessThanOrEqual(1420);
    expect(dMvp - dLow).toBeGreaterThan(700);
  });

  it('buildPerformPlan 正确重排区块顺序并保持与 PerformResult 数值 100% 等价', () => {
    const mockResult: PerformResult = {
      turn: 1,
      sumMemberSegments: 214,
      performFlatBonus: 35,
      enemyPenalty: 6,
      teamBaseMult: 1.6,
      teamIndepMultProduct: 1.5,
      turnScore: Math.floor((214 + 35 - 6) * 1.6 * 1.5),
      newTotalScore: 583,
      victory: false,
      steps: [
        { block: 'members', sourceId: 'member_anon', sourceName: '千早爱音', deltaScore: 4, note: '4' },
        { block: 'members', sourceId: 'member_rana', sourceName: '要乐奈', deltaScore: 200, note: '200' },
        { block: 'members', sourceId: 'member_soyo', sourceName: '长崎素世', deltaScore: 10, note: '10' },
        { block: 'backstage', sourceId: 'bs1', sourceName: '全场打Call', deltaScore: 35, note: '+35' },
        { block: 'backstage', sourceId: 'bs2', sourceName: '全开麦', deltaBaseMult: 0.6, note: '+0.6' },
        { block: 'backstage', sourceId: 'bs3', sourceName: '灯光拉满', indepMult: 1.5, note: '×1.5' },
        { block: 'enemy', sourceId: 'enemy_1', sourceName: '紧张', deltaScore: -6, note: '-6' },
        { block: 'total', sourceId: 'total', sourceName: '总分区', note: 'total' },
      ],
    };

    const plan1x = buildPerformPlan(mockResult, 1);
    expect(plan1x.memberFinalScores.get('member_rana')).toBe(200);
    expect(plan1x.soloEligibleId).toBe('member_rana');
    expect(plan1x.prepSteps).toHaveLength(4);
    expect(plan1x.totalBaseFinal).toBe(243);
    expect(plan1x.totalBaseMultFinal).toBe(1.6);
    expect(plan1x.totalIndepMultFinal).toBe(1.5);

    const plan5x = buildPerformPlan(mockResult, 5);
    expect(plan5x.prepSteps).toHaveLength(1);
    expect(plan5x.prepSteps[0]!.deltaScore).toBe(29);
    expect(plan5x.prepSteps[0]!.deltaBaseMult).toBe(0.6);
    expect(plan5x.prepSteps[0]!.indepMult).toBe(1.5);
  });
});
