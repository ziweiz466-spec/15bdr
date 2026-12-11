import { describe, expect, it } from 'vitest';
import { runAct1SimulationBatch, runShopPackArbitrageCheck } from '../src/game/act1-sim';
import { ACT1_TARGET_SCORE_BASELINE, getAct1TargetScore } from '../src/game/battle-scaling';
import { RECYCLE_BASE_GOLD } from '../src/game/card-pack';
import { MEMBER_RECYCLE_GOLD } from '../src/game/member-roster';
import { MIXED_PACK_SHOP_PRICES } from '../src/game/mixed-pack';
import { SHOP_PACK_PRICE_STEP } from '../src/game/shop';

describe('P3-9j V5.2 千局校准防套利硬检查与模拟器闭环验收', () => {
  it('1. 商店 3 档卡包 300 次抽样防套利（含盲盒指南 1+4 与全回收遗物补助）严格低于售价', () => {
    expect(MIXED_PACK_SHOP_PRICES).toEqual({ common: 55, select: 85, character: 50 });
    expect(SHOP_PACK_PRICE_STEP).toEqual({ common: 15, select: 20, character: 15 });
    expect(RECYCLE_BASE_GOLD).toEqual({ common: 5, uncommon: 10, rare: 18 });
    expect(MEMBER_RECYCLE_GOLD).toEqual({ N: 0, R: 15, SR: 25, SSR: 40, UR: 60 });

    const rows = runShopPackArbitrageCheck(300, 'P39J-ARB-TEST');
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      expect(row.isArbitrageFree).toBe(true);
      expect(row.avgFullRecycleGold).toBeLessThan(row.shopPrice);
      expect(row.safeMargin).toBeGreaterThan(2);
    }
  });

  it('2. V5.2 第一幕目标分曲线严格单调且消除困难/精英倒挂', () => {
    const b = ACT1_TARGET_SCORE_BASELINE;
    expect(b.easyF1).toBe(240);
    expect(b.easyF1).toBeLessThan(b.easyF2);
    expect(b.easyF2).toBeLessThan(b.easyF3Plus);
    expect(b.easyF3Plus).toBeLessThan(b.hardF4);
    expect(b.hardF4).toBeLessThan(b.hardEarly);
    expect(b.hardEarly).toBeLessThan(b.hardMid);
    expect(b.hardMid).toBeLessThan(b.hardLate);
    // 消除旧版 F8 困难 > 精英的倒挂
    expect(b.hardLate).toBeLessThan(b.eliteLate);
    expect(b.eliteEarly).toBeLessThan(b.eliteLate);
    expect(b.eliteLate).toBeLessThan(b.eliteHeadlinerLate);
    expect(getAct1TargetScore('boss', 10)).toBe(520);
  });

  it('3. V5.2 模拟器完整输出体力/排练点/回收金/死因统计且同种子 100% 可复现', () => {
    const runA = runAct1SimulationBatch({ count: 24, profile: 'balanced', seedPrefix: 'P39J-DET' });
    const runB = runAct1SimulationBatch({ count: 24, profile: 'balanced', seedPrefix: 'P39J-DET' });

    expect(runA.wins).toBe(runB.wins);
    expect(runA.avgFloorReached).toBe(runB.avgFloorReached);
    expect(runA.avgStaminaUsedAll).toBe(runB.avgStaminaUsedAll);
    expect(runA.avgRecycleGoldOnWin).toBe(runB.avgRecycleGoldOnWin);
    expect(runA.avgRehearsalPointsOnWin).toBe(runB.avgRehearsalPointsOnWin);
    expect(runA.rehearsalRestRate).toBe(runB.rehearsalRestRate);

    // 核心统计字段有效
    expect(runA.battleBuckets.F1_easy?.wins).toBe(runA.battleBuckets.F1_easy?.fights);
    expect(runA.avgStaminaUsedAll).toBeGreaterThan(0);
    expect(runA.wins).toBeGreaterThan(0);
    expect(runA.avgRecycleGoldOnWin).toBeGreaterThan(0);
    expect(runA.avgDeckSizeOnWin).toBeGreaterThanOrEqual(16);
    expect(runA.avgDeckSizeOnWin).toBeLessThanOrEqual(26);
  });
});
