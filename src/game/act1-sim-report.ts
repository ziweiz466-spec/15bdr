/**
 * V5.2 第一幕千局模拟器报告类型与商店卡包防套利抽样验算（纯逻辑，零 DOM 依赖）
 * 从 act1-sim.ts 拆分，严守单文件 ≤350 行红线。
 */
import { MultiStreamRng } from '../core/rng';
import type { SimPlayerProfile } from './act1-sim-scoring';
import { generateMixedPack, getSlotRecycleGold, MIXED_PACK_SHOP_PRICES } from './mixed-pack';
import { getRelicPackAbandonBonusGold } from './relic-helpers';

export interface SimBattleBucket {
  fights: number;
  wins: number;
  totalTurns: number;
  totalScore: number;
  fastWins: number;
  overtimeFights: number;
}

export interface SimAttributionRow {
  id: string;
  name: string;
  runs: number;
  wins: number;
  winRate: number;
}

export interface SimPackArbitrageRow {
  tier: 'common' | 'select' | 'character';
  withRadar: boolean;
  samples: number;
  shopPrice: number;
  avgFullRecycleGold: number;
  maxFullRecycleGold: number;
  safeMargin: number;
  isArbitrageFree: boolean;
}

export interface Act1SimBatchReport {
  profile: SimPlayerProfile;
  totalRuns: number;
  wins: number;
  winRate: number;
  avgFloorReached: number;
  avgDeckSizeOnWin: number;
  avgGoldEarnedOnWin: number;
  avgRecycleGoldOnWin: number;
  avgRelicsOnWin: number;
  avgTotalLvOnWin: number;
  avgTotalStarsAllOnWin: number;
  avgTwoStarOnWin: number;
  avgThreeStarOnWin: number;
  avgTurnsOnWin: number;
  avgStaminaUsedAll: number;
  avgStaminaUsedOnWin: number;
  avgStaminaLeftOnWin: number;
  avgRehearsalPointsOnWin: number;
  rehearsalRestRate: number;
  deathByKind: Record<string, number>;
  deathByFloor: Record<number, number>;
  deathByEnemy: Record<string, number>;
  battleBuckets: Record<string, SimBattleBucket>;
  topCards: SimAttributionRow[];
  bottomCards: SimAttributionRow[];
  relicStats: SimAttributionRow[];
}

/**
 * V5.2 商店卡包防套利硬检查：
 * 对白银(1+3)/黄金(1+3)/角色卡包(1枚)分别在无遗物与持有盲盒指南(1+4)下执行 N 次确定性抽样，
 * 验证全回收期望金币严格低于商店首包售价。
 */
export function runShopPackArbitrageCheck(
  samples = 300,
  seed = 'SIM-V52-ANTI-ARB',
): SimPackArbitrageRow[] {
  const n = Math.max(200, Math.floor(samples));
  const rng = new MultiStreamRng(seed).stream('shop');
  const rows: SimPackArbitrageRow[] = [];
  const tiers = ['common', 'select', 'character'] as const;

  for (const withRadar of [false, true]) {
    const relics = withRadar ? ['relic_pack_radar'] : [];
    for (const tier of tiers) {
      const st = {
        relicIds: relics,
        charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 0 },
        shunnedMemberIds: [] as string[],
      };
      let sum = 0;
      let maxVal = 0;
      for (let i = 0; i < n; i += 1) {
        const pack = generateMixedPack(st, tier, rng, { isBattleReward: false });
        const abandonBonus = tier !== 'character' ? getRelicPackAbandonBonusGold(relics) : 0;
        const fullRecycle = pack.slots.reduce((acc, s) => acc + getSlotRecycleGold(s, relics), 0) + abandonBonus;
        sum += fullRecycle;
        if (fullRecycle > maxVal) maxVal = fullRecycle;
      }
      const avg = sum / n;
      const shopPrice = MIXED_PACK_SHOP_PRICES[tier];
      rows.push({
        tier,
        withRadar,
        samples: n,
        shopPrice,
        avgFullRecycleGold: avg,
        maxFullRecycleGold: maxVal,
        safeMargin: shopPrice - avg,
        isArbitrageFree: avg < shopPrice,
      });
    }
  }
  return rows;
}
