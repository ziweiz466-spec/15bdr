/**
 * D-050 模式 B 扩展：构筑纯度分层切片（单轴强双轴成型 / 半成品双轴 / 三四轴杂烩）
 * 与 Act 2 / Act 3 实战 6 回合得分 P50 / P85 / P90 分位统计（纯逻辑，严禁 DOM / Math.random）。
 */
import { CARD_BY_ID, RELIC_BY_ID, STARTER_DECK_IDS } from '../content/catalog';
import { getCardMechanismTags, type MechanismTag } from './pack-affinity';
import type { RunState } from './run-types';

export type DeckPurityTier = 'pure' | 'semi' | 'hybrid';

export interface DeckPurityMetrics {
  tier: DeckPurityTier;
  top2Tags: MechanismTag[];
  top2Ratio: number;
  taggedCards: number;
  starterRemoved: number;
}

export interface BattleScoreSample {
  score6: number;
  turnsUsed: number;
  isBoss: boolean;
}

export interface QuantileBand {
  count: number;
  p50: number;
  p85: number;
  p90: number;
}

export interface ModeBPuritySliceStats {
  tier: DeckPurityTier;
  label: string;
  runs: number;
  reachedAct2Runs: number;
  reachedAct3Runs: number;
  act2Clears: number;
  act3Clears: number;
  act2ClearRateAll: number;
  act2ClearRateEntered: number;
  act3ClearRateAll: number;
  act3ClearRateEnteredAct2: number;
  act2BattleScores: QuantileBand;
  act2PeakBattleScores: QuantileBand;
  act3BattleScores: QuantileBand;
  act3PeakBattleScores: QuantileBand;
  act3Extrapolated6TScores: QuantileBand;
  avgDeckSize: number;
  avgRelics: number;
  avgIndepMultRelics: number;
  avgRemoveGoldSpent: number;
  avgRelicGoldSpent: number;
}

export interface PurityAccumulator {
  runs: number;
  reachedAct2Runs: number;
  reachedAct3Runs: number;
  act2Clears: number;
  act3Clears: number;
  deckSizeSum: number;
  relicCountSum: number;
  indepMultRelicSum: number;
  removeGoldSum: number;
  relicGoldSum: number;
  act2AllScores: number[];
  act2PeakScores: number[];
  act3AllScores: number[];
  act3PeakScores: number[];
  act3Extrap6TScores: number[];
}

export const PURITY_LABELS: Readonly<Record<DeckPurityTier, string>> = {
  pure: '单轴/强双轴成型 (Top2≥65% & 删白≥2)',
  semi: '半成品双轴 (Top2 45%~65% 或未精简)',
  hybrid: '三/四轴杂烩 (Top2<45% 或无主轴)',
};

const STARTER_ID_SET = new Set<string>(STARTER_DECK_IDS);

/** 评估当前牌组的流派集中度与初始牌删除量，划分三层构筑纯度切片 */
export function evaluateDeckPurity(state: Pick<RunState, 'deck'>): DeckPurityMetrics {
  const tagWeights = new Map<MechanismTag, number>();
  let taggedCards = 0;
  let remainingStarters = 0;

  for (const c of state.deck) {
    if (STARTER_ID_SET.has(c.defId)) {
      remainingStarters += 1;
      continue;
    }
    const def = CARD_BY_ID.get(c.defId);
    if (!def) continue;
    const tags = getCardMechanismTags(def);
    if (tags.length === 0) continue;
    taggedCards += 1;
    const share = 1 / tags.length;
    for (const t of tags) {
      tagWeights.set(t, (tagWeights.get(t) ?? 0) + share);
    }
  }

  const starterRemoved = Math.max(0, STARTER_DECK_IDS.length - remainingStarters);
  const sortedTags = [...tagWeights.entries()].sort((a, b) => b[1] - a[1]);
  const top2Tags = sortedTags.slice(0, 2).map(([tag]) => tag);
  const top1Weight = sortedTags[0]?.[1] ?? 0;
  const top2Weight = (sortedTags[0]?.[1] ?? 0) + (sortedTags[1]?.[1] ?? 0);
  // 统计非初始构筑卡的 Top 2 流派标签集中度（多标签卡均分归属度）
  const top2Ratio = taggedCards > 0 ? top2Weight / taggedCards : 0;
  const top1Ratio = taggedCards > 0 ? top1Weight / taggedCards : 0;

  // 未抓够 4 张带流派构筑卡，或 >=4 个流派平摊（单核 <28%）或 Top2 <45%，均归入三/四轴杂烩
  const noMainAxis = taggedCards < 4 || (sortedTags.length >= 4 && top1Ratio < 0.28);
  let tier: DeckPurityTier = 'hybrid';
  if (!noMainAxis && top2Ratio >= 0.65 && starterRemoved >= 2) {
    tier = 'pure';
  } else if (!noMainAxis && top2Ratio >= 0.45) {
    tier = 'semi';
  }

  return {
    tier,
    top2Tags,
    top2Ratio: Number(top2Ratio.toFixed(4)),
    taggedCards,
    starterRemoved,
  };
}

export function createPurityAccumulators(): Record<DeckPurityTier, PurityAccumulator> {
  const make = (): PurityAccumulator => ({
    runs: 0,
    reachedAct2Runs: 0,
    reachedAct3Runs: 0,
    act2Clears: 0,
    act3Clears: 0,
    deckSizeSum: 0,
    relicCountSum: 0,
    indepMultRelicSum: 0,
    removeGoldSum: 0,
    relicGoldSum: 0,
    act2AllScores: [],
    act2PeakScores: [],
    act3AllScores: [],
    act3PeakScores: [],
    act3Extrap6TScores: [],
  });
  return { pure: make(), semi: make(), hybrid: make() };
}

/** 统计持有遗物中带全队独立乘区（indep_mult）效果的数量 */
export function countIndepMultRelics(relicIds: readonly string[]): number {
  let count = 0;
  for (const id of relicIds) {
    const def = RELIC_BY_ID.get(id);
    if (!def) continue;
    const hasIndep = (def.effects ?? []).some(
      (e) => e.type.includes('indep_mult') || 'indepMult' in e || 'overtimeIndepMult' in e,
    );
    if (hasIndep) count += 1;
  }
  return count;
}

export function computePercentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * Math.max(0, Math.min(1, p));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return Math.round(sorted[lo]!);
  const frac = pos - lo;
  return Math.round(sorted[lo]! + (sorted[hi]! - sorted[lo]!) * frac);
}

export function buildQuantileBand(values: readonly number[]): QuantileBand {
  return {
    count: values.length,
    p50: computePercentile(values, 0.5),
    p85: computePercentile(values, 0.85),
    p90: computePercentile(values, 0.9),
  };
}

export function recordPurityRun(
  accMap: Record<DeckPurityTier, PurityAccumulator>,
  tier: DeckPurityTier,
  data: {
    reachedAct2: boolean;
    reachedAct3: boolean;
    clearedAct2: boolean;
    clearedAct3: boolean;
    act2Battles: readonly BattleScoreSample[];
    act3Battles: readonly BattleScoreSample[];
    deckSize: number;
    relicCount: number;
    indepMultRelicCount: number;
    removeGoldSpent: number;
    relicGoldSpent: number;
  },
): void {
  const acc = accMap[tier];
  acc.runs += 1;
  if (data.reachedAct2) acc.reachedAct2Runs += 1;
  if (data.reachedAct3) acc.reachedAct3Runs += 1;
  if (data.clearedAct2) acc.act2Clears += 1;
  if (data.clearedAct3) acc.act3Clears += 1;
  acc.deckSizeSum += data.deckSize;
  acc.relicCountSum += data.relicCount;
  acc.indepMultRelicSum += data.indepMultRelicCount;
  acc.removeGoldSum += data.removeGoldSpent;
  acc.relicGoldSum += data.relicGoldSpent;

  if (data.act2Battles.length > 0) {
    let peak2 = 0;
    for (const b of data.act2Battles) {
      acc.act2AllScores.push(b.score6);
      if (b.score6 > peak2) peak2 = b.score6;
    }
    acc.act2PeakScores.push(peak2);
  }
  if (data.act3Battles.length > 0) {
    let peak3 = 0;
    let peakExtrap = 0;
    for (const b of data.act3Battles) {
      acc.act3AllScores.push(b.score6);
      if (b.score6 > peak3) peak3 = b.score6;
      const used = Math.max(1, Math.min(6, b.turnsUsed));
      const extrap = Math.round((b.score6 / used) * 6);
      if (extrap > peakExtrap) peakExtrap = extrap;
    }
    acc.act3PeakScores.push(peak3);
    acc.act3Extrap6TScores.push(peakExtrap);
  }
}

export function finalizePuritySliceStats(
  accMap: Readonly<Record<DeckPurityTier, PurityAccumulator>>,
): ModeBPuritySliceStats[] {
  const tiers: DeckPurityTier[] = ['pure', 'semi', 'hybrid'];
  return tiers.map((tier) => {
    const a = accMap[tier];
    return {
      tier,
      label: PURITY_LABELS[tier],
      runs: a.runs,
      reachedAct2Runs: a.reachedAct2Runs,
      reachedAct3Runs: a.reachedAct3Runs,
      act2Clears: a.act2Clears,
      act3Clears: a.act3Clears,
      act2ClearRateAll: a.runs > 0 ? Number((a.act2Clears / a.runs).toFixed(4)) : 0,
      act2ClearRateEntered: a.reachedAct2Runs > 0 ? Number((a.act2Clears / a.reachedAct2Runs).toFixed(4)) : 0,
      act3ClearRateAll: a.runs > 0 ? Number((a.act3Clears / a.runs).toFixed(4)) : 0,
      act3ClearRateEnteredAct2: a.reachedAct2Runs > 0 ? Number((a.act3Clears / a.reachedAct2Runs).toFixed(4)) : 0,
      act2BattleScores: buildQuantileBand(a.act2AllScores),
      act2PeakBattleScores: buildQuantileBand(a.act2PeakScores),
      act3BattleScores: buildQuantileBand(a.act3AllScores),
      act3PeakBattleScores: buildQuantileBand(a.act3PeakScores),
      act3Extrapolated6TScores: buildQuantileBand(a.act3Extrap6TScores),
      avgDeckSize: a.runs > 0 ? Number((a.deckSizeSum / a.runs).toFixed(1)) : 0,
      avgRelics: a.runs > 0 ? Number((a.relicCountSum / a.runs).toFixed(2)) : 0,
      avgIndepMultRelics: a.runs > 0 ? Number((a.indepMultRelicSum / a.runs).toFixed(2)) : 0,
      avgRemoveGoldSpent: a.runs > 0 ? Number((a.removeGoldSum / a.runs).toFixed(1)) : 0,
      avgRelicGoldSpent: a.runs > 0 ? Number((a.relicGoldSum / a.runs).toFixed(1)) : 0,
    };
  });
}
