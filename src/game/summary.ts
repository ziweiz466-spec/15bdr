/**
 * 局末战绩结算纯逻辑（P2-1h / P2-4 历程日志升级）
 * - 处理战斗失败进入 summary 时的末场数据累计与战败历程落盘
 * - 汇总整局统计、逐层历程时间线（节点/事件选择/资源与卡组变动明细）、最终站位与遗物清单
 */
import { CARD_BY_ID, MEMBER_BY_ID, RELIC_BY_ID } from '../content/catalog';
import { resolveRunBattleEnemy } from './battle-scaling';
import {
  HISTORY_NODE_LABELS,
  recordHistoryBattleOutcome,
  type RunHistoryEntry,
} from './run-history';
import type { RunController } from './run-state';
import type { RunNodeKind, RunState, RunStats } from './run-types';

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

export interface SummaryDeltaChip {
  kind: 'gold' | 'rp' | 'card_add' | 'card_remove' | 'relic' | 'upgrade';
  label: string;
  tone: 'pos' | 'neg' | 'neutral';
}

export type SummaryHistoryCategory = 'battle' | 'event' | 'growth';

export interface SummaryHistoryRow {
  id: string;
  floor: number;
  nodeKind: RunNodeKind | 'depart';
  nodeLabel: string;
  category: SummaryHistoryCategory;
  fromQuestionMark: boolean;
  title: string;
  subtitle?: string;
  outcome?: 'victory' | 'defeat';
  notes: string[];
  chips: SummaryDeltaChip[];
  endGold?: number;
  endDeckSize?: number;
}

export interface SummaryJourneyTotals {
  nodesVisited: number;
  eventsVisited: number;
  shopsVisited: number;
  rehearsalsVisited: number;
  goldSpent: number;
  rehearsalPointsEarned: number;
  rehearsalPointsSpent: number;
  upgradesCount: number;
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
  totals: SummaryJourneyTotals;
  members: SummaryMemberEntry[];
  relics: SummaryRelicEntry[];
  history: SummaryHistoryRow[];
}

function classifyHistoryCategory(kind: RunNodeKind | 'depart'): SummaryHistoryCategory {
  if (
    kind === 'battle_easy' ||
    kind === 'battle_hard' ||
    kind === 'elite' ||
    kind === 'elite_headliner' ||
    kind === 'boss'
  ) {
    return 'battle';
  }
  if (kind === 'event') return 'event';
  return 'growth';
}

function buildChipsFromEntry(entry: RunHistoryEntry): SummaryDeltaChip[] {
  const chips: SummaryDeltaChip[] = [];
  const d = entry.deltas;
  if (d.gold !== 0) {
    chips.push({
      kind: 'gold',
      label: d.gold > 0 ? `+${d.gold} 金` : `${d.gold} 金`,
      tone: d.gold > 0 ? 'pos' : 'neg',
    });
  }
  if (d.rehearsalPoints !== 0) {
    chips.push({
      kind: 'rp',
      label: d.rehearsalPoints > 0 ? `+${d.rehearsalPoints} 排练点` : `${d.rehearsalPoints} 排练点`,
      tone: d.rehearsalPoints > 0 ? 'pos' : 'neg',
    });
  }
  for (const up of d.memberUpgrades) {
    const mName = MEMBER_BY_ID.get(up.memberDefId)?.name ?? up.memberDefId;
    chips.push({
      kind: 'upgrade',
      label: `${mName} LV${up.fromLevel}→${up.toLevel}`,
      tone: 'pos',
    });
  }
  for (const relicId of d.relicsAdded) {
    const rName = RELIC_BY_ID.get(relicId)?.name ?? relicId;
    chips.push({ kind: 'relic', label: `+遗物【${rName}】`, tone: 'pos' });
  }
  for (const cardId of d.cardsAdded) {
    const cName = CARD_BY_ID.get(cardId)?.name ?? cardId;
    chips.push({ kind: 'card_add', label: `+【${cName}】`, tone: 'pos' });
  }
  for (const cardId of d.cardsRemoved) {
    const cName = CARD_BY_ID.get(cardId)?.name ?? cardId;
    chips.push({ kind: 'card_remove', label: `-【${cName}】`, tone: 'neg' });
  }
  return chips;
}

function formatHistoryRow(entry: RunHistoryEntry): SummaryHistoryRow {
  const nodeLabel = HISTORY_NODE_LABELS[entry.nodeKind] ?? '节点';
  let subtitle: string | undefined;
  if (entry.battle) {
    const b = entry.battle;
    const statusText = b.outcome === 'victory' ? '胜利' : '失利';
    subtitle = `${statusText} · 得分 ${b.scoreEarned.toLocaleString('zh-CN')} / ${b.targetScore.toLocaleString('zh-CN')} · ${b.turnsUsed}/${b.maxTurns} 回合`;
  } else if (entry.eventChoice) {
    subtitle = `抉择：「${entry.eventChoice.choiceLabel}」`;
  }
  return {
    id: entry.id,
    floor: entry.floor,
    nodeKind: entry.nodeKind,
    nodeLabel,
    category: classifyHistoryCategory(entry.nodeKind),
    fromQuestionMark: Boolean(entry.fromQuestionMark),
    title: entry.title,
    subtitle,
    outcome: entry.battle?.outcome,
    notes: [...entry.notes],
    chips: buildChipsFromEntry(entry),
    endGold: entry.endGold,
    endDeckSize: entry.endDeckSize,
  };
}

function computeJourneyTotals(state: RunState): SummaryJourneyTotals {
  const entries = state.history ?? [];
  let eventsVisited = 0;
  let shopsVisited = 0;
  let rehearsalsVisited = 0;
  let rehearsalPointsEarned = 1; // 开局自带 1 排练点
  let rehearsalPointsSpent = 0;
  let upgradesCount = 0;

  for (const e of entries) {
    if (e.nodeKind === 'event' || e.fromQuestionMark) eventsVisited += 1;
    if (e.nodeKind === 'shop') shopsVisited += 1;
    if (e.nodeKind === 'rehearsal') rehearsalsVisited += 1;
    let spentHere = 0;
    for (const up of e.deltas.memberUpgrades) {
      upgradesCount += 1;
      spentHere += up.cost;
    }
    rehearsalPointsSpent += spentHere;
    const grossEarned = e.deltas.rehearsalPoints + spentHere;
    if (grossEarned > 0) rehearsalPointsEarned += grossEarned;
  }

  return {
    nodesVisited: entries.length,
    eventsVisited,
    shopsVisited,
    rehearsalsVisited,
    goldSpent: Math.max(0, state.stats.goldEarned - state.gold),
    rehearsalPointsEarned,
    rehearsalPointsSpent,
    upgradesCount,
  };
}

/** 演出失败时累计末场数据、写入战败历程并受控迁入 summary 结算阶段 */
export function enterDefeatSummary(run: RunController, input?: DefeatSummaryInput): void {
  const enemy = resolveRunBattleEnemy(run.state);
  const nodeKind = run.state.currentRoom?.nodeKind ?? 'battle_easy';
  const turnsUsed =
    typeof input?.turnsUsed === 'number' && input.turnsUsed > 0
      ? Math.floor(input.turnsUsed)
      : enemy.maxTurns;
  const scoreEarned =
    typeof input?.scoreEarned === 'number' && input.scoreEarned > 0
      ? Math.floor(input.scoreEarned)
      : 0;

  run.transitionTo('summary', {
    room: { outcome: 'defeat' },
    mutate: (state) => {
      if (typeof input?.turnsUsed === 'number' && input.turnsUsed > 0) {
        state.stats.turnsUsed += turnsUsed;
      }
      if (scoreEarned > 0) {
        state.stats.totalScore += scoreEarned;
      }
      recordHistoryBattleOutcome(
        state,
        {
          enemyId: enemy.id,
          enemyName: enemy.name,
          targetScore: enemy.targetScore,
          scoreEarned,
          turnsUsed,
          maxTurns: enemy.maxTurns,
          outcome: 'defeat',
        },
        nodeKind,
      );
    },
  });
}

/** 从 RunState 构建局末战绩结算报告（含完整逐层历程明细） */
export function buildRunSummaryReport(state: RunState): RunSummaryReport {
  const outcome: 'victory' | 'defeat' =
    state.currentRoom?.outcome === 'victory' || state.stats.bossesWon > 0 ? 'victory' : 'defeat';

  const isVictory = outcome === 'victory';
  const ratingBadge = isVictory
    ? state.stats.elitesWon >= 2
      ? 'ALL PERFECT!! · 传奇巡演'
      : `LIVE CLEAR · 第 ${state.act} 幕通关`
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
    return { id, name: def?.name ?? id, effect: def?.text ?? '' };
  });

  const history = (state.history ?? []).map(formatHistoryRow);
  const totals = computeJourneyTotals(state);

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
    deckSize: state.deck.length,
    relicCount: relics.length,
    stats: { ...state.stats },
    totals,
    members,
    relics,
    history,
  };
}

/** 导出纯文本巡演战绩与逐层日志（用于复制分享或数据复盘） */
export function formatSummaryReportAsText(report: RunSummaryReport): string {
  const lines: string[] = [
    `《15块组乐队》战绩报告 | ${report.outcome === 'victory' ? '胜利' : '败北'} | 种子 ${report.seed}`,
    `进度：第 ${report.act} 幕 第 ${report.floorReached}/10 层 | 胜场：${report.stats.battlesWon}（精英 ${report.stats.elitesWon} / Boss ${report.stats.bossesWon}）| 累计分：${report.stats.totalScore}`,
    `经济与构筑：金币 +${report.stats.goldEarned} / -${report.totals.goldSpent}（余 ${report.goldRemaining}）| 排练点 +${report.totals.rehearsalPointsEarned} / -${report.totals.rehearsalPointsSpent}（余 ${report.rehearsalPointsRemaining}）| 卡组 ${report.deckSize} 张（+${report.stats.cardsAdded}/-${report.stats.cardsRemoved}）`,
    `阵容：${report.members.map((m) => `${m.slotIndex + 1}.${m.name}(LV${m.level})`).join(' / ')}`,
    `遗物(${report.relicCount})：${report.relics.length > 0 ? report.relics.map((r) => r.name).join('、') : '无'}`,
    '--- 巡演历程 ---',
  ];
  for (const row of report.history) {
    const prefix = `F${row.floor} [${row.fromQuestionMark ? '?→' : ''}${row.nodeLabel}] ${row.title}`;
    const sub = row.subtitle ? ` | ${row.subtitle}` : '';
    const chips = row.chips.length > 0 ? ` | 变动: ${row.chips.map((c) => c.label).join(' ')}` : '';
    lines.push(`${prefix}${sub}${chips}`);
  }
  return lines.join('\n');
}
