/**
 * 局末战绩结算纯逻辑（P2-1h）
 * - 处理战斗失败进入 summary 时的末场数据累计
 * - 汇总整局统计、最终站位与等级、收集到的遗物清单，供 UI 结算页展示
 */
import { MEMBER_BY_ID, RELIC_BY_ID } from '../content/catalog';
import type { RunController } from './run-state';
import type { RunState, RunStats } from './run-types';

export interface DefeatSummaryInput {
  turnsUsed?: number;
  scoreEarned?: number;
}

export interface SummaryMemberEntry {
  slotIndex: number;
  defId: string;
  name: string;
  role: string;
  level: 0 | 1 | 2 | 3;
  baseScore: number;
}

export interface SummaryRelicEntry {
  id: string;
  name: string;
  effect: string;
}

export interface RunSummaryReport {
  outcome: 'victory' | 'defeat';
  ratingBadge: string;
  headline: string;
  subline: string;
  act: 1 | 2 | 3;
  floorReached: number;
  seed: string;
  goldRemaining: number;
  rehearsalPointsRemaining: number;
  deckSize: number;
  relicCount: number;
  stats: RunStats;
  members: SummaryMemberEntry[];
  relics: SummaryRelicEntry[];
}

/** 演出失败时累计末场数据并受控迁入 summary 结算阶段 */
export function enterDefeatSummary(run: RunController, input?: DefeatSummaryInput): void {
  run.transitionTo('summary', {
    room: { outcome: 'defeat' },
    mutate: (state) => {
      if (typeof input?.turnsUsed === 'number' && input.turnsUsed > 0) {
        state.stats.turnsUsed += Math.floor(input.turnsUsed);
      }
      if (typeof input?.scoreEarned === 'number' && input.scoreEarned > 0) {
        state.stats.totalScore += Math.floor(input.scoreEarned);
      }
    },
  });
}

/** 从 RunState 构建局末战绩结算报告 */
export function buildRunSummaryReport(state: RunState): RunSummaryReport {
  const outcome: 'victory' | 'defeat' =
    state.currentRoom?.outcome === 'victory' || state.stats.bossesWon > 0
      ? 'victory'
      : 'defeat';

  const isVictory = outcome === 'victory';
  const ratingBadge = isVictory
    ? state.stats.elitesWon >= 2
      ? 'ALL PERFECT!! · 传奇巡演'
      : 'LIVE CLEAR · 第一幕通关'
    : 'ENCORE FAILED · 遗憾退场';

  const headline = isVictory
    ? `第 ${state.act} 幕巡演圆满落幕！`
    : `止步于第 ${state.act} 幕 · 第 ${Math.max(1, state.floor)} 层`;

  const subline = isVictory
    ? `全队在 ${state.stats.turnsUsed} 个回合内完成了 ${state.stats.battlesWon} 场演出，成功征服幕底 Boss！`
    : '舞台灯光暂歇，但每一次排练的经验与配合都会成为下次登台的底气。';

  const members: SummaryMemberEntry[] = [...state.members]
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .map((m) => {
      const def = MEMBER_BY_ID.get(m.defId);
      return {
        slotIndex: m.slotIndex,
        defId: m.defId,
        name: def?.name ?? m.defId,
        role: def?.lv1Title ?? '乐队成员',
        level: m.level,
        baseScore: def?.baseScore ?? 0,
      };
    });

  const relics: SummaryRelicEntry[] = state.relicIds.map((id) => {
    const def = RELIC_BY_ID.get(id);
    return {
      id,
      name: def?.name ?? id,
      effect: def?.text ?? '',
    };
  });

  return {
    outcome,
    ratingBadge,
    headline,
    subline,
    act: state.act,
    floorReached: state.floor,
    seed: state.seed,
    goldRemaining: state.gold,
    rehearsalPointsRemaining: state.rehearsalPoints,
    deckSize: state.deckCardIds.length,
    relicCount: relics.length,
    stats: { ...state.stats },
    members,
    relics,
  };
}
