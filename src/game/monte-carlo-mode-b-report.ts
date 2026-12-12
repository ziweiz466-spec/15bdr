/**
 * D-044 模式 B：整局生态监控看板数据结构与报表聚合辅助（纯逻辑，严禁 DOM / Math.random）
 */
import { ALL_MEMBERS, STARTER_DECK_IDS } from '../content/catalog';
import type { MemberRarity } from '../content/types';
import type { BattleSession } from './battle';
import type { ModeBPuritySliceStats } from './monte-carlo-mode-b-purity';
import type { RunState } from './run-types';

export type ModeBMemberHealth = 'healthy' | 'missing_ammo' | 'below' | 'above' | 'low_sample';
export type ModeBPurpleBandStatus = 'healthy' | 'low' | 'high' | 'low_sample';

export interface ModeBMemberStatRow {
  memberId: string;
  name: string;
  bandId: string;
  rarity: MemberRarity;
  runsOwned: number;
  winsOwned: number;
  ownedWinRate: number;
  runsThreeStar: number;
  winsThreeStar: number;
  threeStarWinRate: number;
  pureRunsThreeStar: number;
  pureWinsThreeStar: number;
  pureThreeStarWinRate: number;
  healthStatus: ModeBMemberHealth;
}

export interface ModeBStarterCategoryRow {
  categoryId: 'starter_red_add' | 'starter_red_mult' | 'starter_blue_ctrl' | 'starter_yellow_mult';
  label: string;
  initialCopiesPerRun: number;
  act2RetentionRate: number;
  act3RetentionRate: number;
}

export interface ModeBStarterCardRow {
  cardId: string;
  name: string;
  initialCopiesPerRun: number;
  act2RetentionRate: number;
  act3RetentionRate: number;
}

export interface ModeBPurpleStats {
  totalDefeats: number;
  purplePresentOnDefeatCount: number;
  purplePresentOnDefeatRate: number;
  purpleCausedDefeatCount: number;
  purpleCausedDefeatRate: number;
  purpleLethalityOverallRate: number;
  purpleArchetypeRuns: number;
  purpleArchetypeWins: number;
  purpleArchetypeWinRate: number;
  purpleWinBandStatus: ModeBPurpleBandStatus;
}

export interface ModeBActDefeatTurn6Stats {
  defeatCount: number;
  medianTurn6Score: number;
  bossDefeatCount: number;
  bossMedianTurn6Score: number;
}

export interface ModeBReport {
  totalRuns: number;
  maxAct: 1 | 2 | 3;
  profile: string;
  act1ClearRate: number;
  act2ClearRate: number;
  act3ClearRate: number;
  avgActReached: number;
  avgTotalFloorReached: number;
  avgDeckSizeOnWin: number;
  avgGoldEarnedOnWin: number;
  avgRelicsOnWin: number;
  avgDeckSizeAll: number;
  avgRelicsAll: number;
  avgIndepMultRelicsAll: number;
  avgRemoveGoldAll: number;
  avgRelicGoldAll: number;
  avgStaminaUsedAll: number;
  act2ReachedRuns: number;
  act3ReachedRuns: number;
  act2DefeatTurn6: ModeBActDefeatTurn6Stats;
  act3DefeatTurn6: ModeBActDefeatTurn6Stats;
  puritySlicesFinal: ModeBPuritySliceStats[];
  puritySlicesAct2Entry: ModeBPuritySliceStats[];
  memberThreeStarStats: ModeBMemberStatRow[];
  lowAmmoMembers: ModeBMemberStatRow[];
  starterCategoryRetention: ModeBStarterCategoryRow[];
  starterCardRetention: ModeBStarterCardRow[];
  purpleStats: ModeBPurpleStats;
}

export const STARTER_INITIAL_COUNTS: Readonly<Record<string, number>> = (() => {
  const counts: Record<string, number> = {};
  for (const id of STARTER_DECK_IDS) counts[id] = (counts[id] ?? 0) + 1;
  return counts;
})();

export const STARTER_CARD_NAMES: Readonly<Record<string, string>> = {
  starter_full_play: '全力弹奏',
  starter_full_strike: '全力一击',
  starter_backstage_prep: '后台筹备',
  starter_backstage_organize: '后台整理',
  starter_backstage_light: '后台打光',
};

export const STARTER_CATEGORIES: readonly {
  categoryId: ModeBStarterCategoryRow['categoryId'];
  label: string;
  cardIds: readonly string[];
}[] = [
  { categoryId: 'starter_red_add', label: '红·加分（全力弹奏×5）', cardIds: ['starter_full_play'] },
  { categoryId: 'starter_red_mult', label: '红·乘区（全力一击×1）', cardIds: ['starter_full_strike'] },
  {
    categoryId: 'starter_blue_ctrl',
    label: '蓝·后台调度（筹备×3+整理×1）',
    cardIds: ['starter_backstage_prep', 'starter_backstage_organize'],
  },
  { categoryId: 'starter_yellow_mult', label: '黄·演出倍率（后台打光×2）', cardIds: ['starter_backstage_light'] },
];

export function classifyMemberThreeStarHealth(runsThreeStar: number, winRate: number): ModeBMemberHealth {
  if (runsThreeStar < 5) return 'low_sample';
  if (winRate < 0.3) return 'missing_ammo';
  if (winRate < 0.45) return 'below';
  if (winRate <= 0.65) return 'healthy';
  return 'above';
}

export function classifyPurpleBand(runs: number, winRate: number): ModeBPurpleBandStatus {
  if (runs < 10) return 'low_sample';
  if (winRate < 0.15) return 'low';
  if (winRate > 0.3) return 'high';
  return 'healthy';
}

export function buildMemberStatRows(
  ownedMap: ReadonlyMap<string, { runs: number; wins: number }>,
  threeStarMap: ReadonlyMap<string, { runs: number; wins: number }>,
  pureThreeStarMap?: ReadonlyMap<string, { runs: number; wins: number }>,
): ModeBMemberStatRow[] {
  return ALL_MEMBERS.filter((m) => m.rarity !== 'N').map((m) => {
    const owned = ownedMap.get(m.id) ?? { runs: 0, wins: 0 };
    const star3 = threeStarMap.get(m.id) ?? { runs: 0, wins: 0 };
    const pure3 = pureThreeStarMap?.get(m.id) ?? { runs: 0, wins: 0 };
    const threeStarWinRate = star3.runs > 0 ? star3.wins / star3.runs : 0;
    const pureThreeStarWinRate = pure3.runs > 0 ? pure3.wins / pure3.runs : 0;
    return {
      memberId: m.id,
      name: m.name,
      bandId: m.bandId,
      rarity: m.rarity,
      runsOwned: owned.runs,
      winsOwned: owned.wins,
      ownedWinRate: owned.runs > 0 ? Number((owned.wins / owned.runs).toFixed(4)) : 0,
      runsThreeStar: star3.runs,
      winsThreeStar: star3.wins,
      threeStarWinRate: Number(threeStarWinRate.toFixed(4)),
      pureRunsThreeStar: pure3.runs,
      pureWinsThreeStar: pure3.wins,
      pureThreeStarWinRate: Number(pureThreeStarWinRate.toFixed(4)),
      healthStatus: classifyMemberThreeStarHealth(star3.runs, threeStarWinRate),
    };
  });
}

const PURPLE_CARD_IDS = new Set([
  'status_nervous',
  'status_off_pitch',
  'status_distracted',
  'token_audio_feedback',
  'token_stage_fright',
]);

export function snapshotStarterCounts(state: RunState): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const id of Object.keys(STARTER_INITIAL_COUNTS)) counts[id] = 0;
  for (const c of state.deck) {
    if (c.defId in counts) counts[c.defId] = (counts[c.defId] ?? 0) + 1;
  }
  return counts;
}

export function inspectDefeatPurpleImpact(session: BattleSession): { purplePresent: boolean; purpleCaused: boolean } {
  const s = session.state;
  const purpleCards = s.backstage.filter((c) => PURPLE_CARD_IDS.has(c.defId) || c.color === 'purple');
  if (purpleCards.length === 0) return { purplePresent: false, purpleCaused: false };

  let totalStacks = 0;
  let estDrag = 0;
  for (const c of purpleCards) {
    const stacks = Math.max(1, c.stacks || 1);
    totalStacks += stacks;
    if (c.defId === 'status_nervous') estDrag += stacks * 8 * Math.max(1, s.turn || 1);
    else if (c.defId === 'status_off_pitch') estDrag += stacks * 12 * Math.max(1, s.turn || 1);
    else estDrag += 14 * stacks;
  }
  const deficit = Math.max(0, s.targetScore - s.totalScore);
  const purpleCaused = totalStacks >= 2 || (deficit > 0 && estDrag >= deficit);
  return { purplePresent: true, purpleCaused };
}

export function buildStarterRetentionRows(
  act2StarterSums: Readonly<Record<string, number>>,
  act3StarterSums: Readonly<Record<string, number>>,
  act2ReachedRuns: number,
  act3ReachedRuns: number,
): {
  starterCategoryRetention: ModeBStarterCategoryRow[];
  starterCardRetention: ModeBStarterCardRow[];
} {
  const starterCardRetention = Object.entries(STARTER_INITIAL_COUNTS).map(([cardId, initCount]) => ({
    cardId,
    name: STARTER_CARD_NAMES[cardId] ?? cardId,
    initialCopiesPerRun: initCount,
    act2RetentionRate: act2ReachedRuns > 0 ? Number(((act2StarterSums[cardId] ?? 0) / (act2ReachedRuns * initCount)).toFixed(4)) : 0,
    act3RetentionRate: act3ReachedRuns > 0 ? Number(((act3StarterSums[cardId] ?? 0) / (act3ReachedRuns * initCount)).toFixed(4)) : 0,
  }));
  const starterCategoryRetention = STARTER_CATEGORIES.map((cat) => {
    const initSum = cat.cardIds.reduce((s, id) => s + (STARTER_INITIAL_COUNTS[id] ?? 0), 0);
    const a2Sum = cat.cardIds.reduce((s, id) => s + (act2StarterSums[id] ?? 0), 0);
    const a3Sum = cat.cardIds.reduce((s, id) => s + (act3StarterSums[id] ?? 0), 0);
    return {
      categoryId: cat.categoryId,
      label: cat.label,
      initialCopiesPerRun: initSum,
      act2RetentionRate: act2ReachedRuns > 0 ? Number((a2Sum / (act2ReachedRuns * initSum)).toFixed(4)) : 0,
      act3RetentionRate: act3ReachedRuns > 0 ? Number((a3Sum / (act3ReachedRuns * initSum)).toFixed(4)) : 0,
    };
  });
  return { starterCategoryRetention, starterCardRetention };
}

export function computeMedianScore(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return Math.round(sorted[mid]!);
  return Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

export function buildActDefeatTurn6Stats(
  allScores: readonly number[],
  bossScores: readonly number[],
): ModeBActDefeatTurn6Stats {
  return {
    defeatCount: allScores.length,
    medianTurn6Score: computeMedianScore(allScores),
    bossDefeatCount: bossScores.length,
    bossMedianTurn6Score: computeMedianScore(bossScores),
  };
}
