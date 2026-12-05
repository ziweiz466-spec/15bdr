/**
 * 局内详细战绩历程日志（RunHistory）纯逻辑模块（P2-4）
 * 追踪每一层进入的节点、事件具体选择、战斗回合与得分，以及金币/遗物/排练点/卡组/角色升级全量明细。
 * 纯逻辑层：严禁依赖 DOM / 浏览器 API，所有结构均可 JSON 序列化以支持房间级自动存档与 SL。
 */
import type { RunNodeKind, RunState } from './run-types';

export interface RunHistoryMemberUpgrade {
  memberDefId: string;
  fromLevel: 0 | 1 | 2;
  toLevel: 1 | 2 | 3;
  cost: number;
}

export interface RunHistoryDeltas {
  gold: number;
  rehearsalPoints: number;
  cardsAdded: string[];
  cardsRemoved: string[];
  relicsAdded: string[];
  memberUpgrades: RunHistoryMemberUpgrade[];
}

export interface RunHistoryBattleDetail {
  enemyId: string;
  enemyName: string;
  targetScore: number;
  scoreEarned: number;
  turnsUsed: number;
  maxTurns: number;
  outcome: 'victory' | 'defeat';
}

export interface RunHistoryEventDetail {
  eventId: string;
  eventTitle: string;
  choiceId: string;
  choiceLabel: string;
}

export interface RunHistoryEntry {
  id: string;
  act: 1 | 2 | 3;
  floor: number;
  nodeId?: string;
  nodeKind: RunNodeKind | 'depart';
  fromQuestionMark?: boolean;
  title: string;
  battle?: RunHistoryBattleDetail;
  eventChoice?: RunHistoryEventDetail;
  notes: string[];
  deltas: RunHistoryDeltas;
  endGold?: number;
  endDeckSize?: number;
}

export const HISTORY_NODE_LABELS: Readonly<Record<RunNodeKind | 'depart', string>> = {
  depart: '出发整备',
  battle_easy: '普通战',
  battle_hard: '困难战',
  elite: '精英战',
  elite_headliner: '巡演头牌',
  boss: '幕底 Boss',
  rehearsal: '排练室',
  shop: '乐器行商店',
  event: '突发事件',
  chest: '赞助宝箱',
};

export function createEmptyHistoryDeltas(): RunHistoryDeltas {
  return {
    gold: 0,
    rehearsalPoints: 0,
    cardsAdded: [],
    cardsRemoved: [],
    relicsAdded: [],
    memberUpgrades: [],
  };
}

export function ensureHistoryList(state: RunState): RunHistoryEntry[] {
  if (!Array.isArray(state.history)) {
    state.history = [];
  }
  return state.history;
}

/** 步入地图节点时开启一条新的楼层历程记录 */
export function startNodeHistoryEntry(
  state: RunState,
  params: {
    nodeId?: string;
    nodeKind: RunNodeKind;
    floor: number;
    fromQuestionMark?: boolean;
  },
): RunHistoryEntry {
  const list = ensureHistoryList(state);
  const label = HISTORY_NODE_LABELS[params.nodeKind];
  const entry: RunHistoryEntry = {
    id: `h_${list.length + 1}`,
    act: state.act,
    floor: params.floor,
    nodeId: params.nodeId,
    nodeKind: params.nodeKind,
    fromQuestionMark: params.fromQuestionMark || undefined,
    title: params.fromQuestionMark ? `突发奇遇 · ${label}` : label,
    notes: [],
    deltas: createEmptyHistoryDeltas(),
    endGold: state.gold,
    endDeckSize: state.deck.length,
  };
  list.push(entry);
  return entry;
}

/** 获取当前楼层对应的历程记录（若在测试中跳过了 enterMapNode 则自动补建一条） */
export function getOrCreateCurrentHistoryEntry(
  state: RunState,
  fallbackKind?: RunNodeKind | 'depart',
): RunHistoryEntry {
  const list = ensureHistoryList(state);
  const last = list[list.length - 1];
  const roomNodeId = state.currentRoom?.nodeId;
  if (
    last &&
    last.act === state.act &&
    last.floor === state.floor &&
    (!roomNodeId || !last.nodeId || last.nodeId === roomNodeId)
  ) {
    return last;
  }

  const kind: RunNodeKind | 'depart' = fallbackKind ?? state.currentRoom?.nodeKind ?? 'depart';
  const entry: RunHistoryEntry = {
    id: `h_${list.length + 1}`,
    act: state.act,
    floor: state.floor,
    nodeId: roomNodeId,
    nodeKind: kind,
    fromQuestionMark: state.currentRoom?.fromQuestionMark || undefined,
    title: HISTORY_NODE_LABELS[kind],
    notes: [],
    deltas: createEmptyHistoryDeltas(),
    endGold: state.gold,
    endDeckSize: state.deck.length,
  };
  list.push(entry);
  return entry;
}

export function syncHistorySnapshot(state: RunState, entry?: RunHistoryEntry): void {
  const target = entry ?? state.history?.[state.history.length - 1];
  if (!target) return;
  target.endGold = state.gold;
  target.endDeckSize = state.deck.length;
}

export function recordHistoryNote(state: RunState, note: string, fallbackKind?: RunNodeKind): void {
  const trimmed = note.trim();
  if (!trimmed) return;
  const entry = getOrCreateCurrentHistoryEntry(state, fallbackKind);
  entry.notes.push(trimmed);
  syncHistorySnapshot(state, entry);
}

export function recordHistoryGoldDelta(state: RunState, delta: number, fallbackKind?: RunNodeKind): void {
  if (!delta) return;
  const entry = getOrCreateCurrentHistoryEntry(state, fallbackKind);
  entry.deltas.gold += delta;
  syncHistorySnapshot(state, entry);
}

export function recordHistoryRehearsalDelta(state: RunState, delta: number, fallbackKind?: RunNodeKind): void {
  if (!delta) return;
  const entry = getOrCreateCurrentHistoryEntry(state, fallbackKind);
  entry.deltas.rehearsalPoints += delta;
  syncHistorySnapshot(state, entry);
}

export function recordHistoryCardAdded(state: RunState, cardId: string, fallbackKind?: RunNodeKind): void {
  const entry = getOrCreateCurrentHistoryEntry(state, fallbackKind);
  entry.deltas.cardsAdded.push(cardId);
  syncHistorySnapshot(state, entry);
}

export function recordHistoryCardRemoved(state: RunState, cardId: string, fallbackKind?: RunNodeKind): void {
  const entry = getOrCreateCurrentHistoryEntry(state, fallbackKind);
  entry.deltas.cardsRemoved.push(cardId);
  syncHistorySnapshot(state, entry);
}

export function recordHistoryRelicAdded(state: RunState, relicId: string, fallbackKind?: RunNodeKind): void {
  const entry = getOrCreateCurrentHistoryEntry(state, fallbackKind);
  if (!entry.deltas.relicsAdded.includes(relicId)) {
    entry.deltas.relicsAdded.push(relicId);
  }
  syncHistorySnapshot(state, entry);
}

export function recordHistoryMemberUpgrade(
  state: RunState,
  upgrade: RunHistoryMemberUpgrade,
  fallbackKind?: RunNodeKind,
): void {
  const entry = getOrCreateCurrentHistoryEntry(state, fallbackKind);
  entry.deltas.memberUpgrades.push(upgrade);
  entry.deltas.rehearsalPoints -= upgrade.cost;
  syncHistorySnapshot(state, entry);
}

export function recordHistoryBattleOutcome(
  state: RunState,
  detail: RunHistoryBattleDetail,
  fallbackKind?: RunNodeKind,
): void {
  const entry = getOrCreateCurrentHistoryEntry(state, fallbackKind);
  entry.battle = { ...detail };
  const baseLabel = HISTORY_NODE_LABELS[entry.nodeKind];
  entry.title = entry.fromQuestionMark
    ? `突发奇遇 · ${baseLabel}（${detail.enemyName}）`
    : `${baseLabel}（${detail.enemyName}）`;
  syncHistorySnapshot(state, entry);
}

export function recordHistoryEventChoice(
  state: RunState,
  detail: RunHistoryEventDetail,
): void {
  const entry = getOrCreateCurrentHistoryEntry(state, 'event');
  entry.eventChoice = { ...detail };
  entry.title = `突发事件 · ${detail.eventTitle}`;
  syncHistorySnapshot(state, entry);
}

export function normalizeHistoryList(raw: unknown): RunHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is RunHistoryEntry => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `h_${idx + 1}`,
      act: item.act === 2 || item.act === 3 ? item.act : 1,
      floor: typeof item.floor === 'number' ? item.floor : 0,
      nodeId: typeof item.nodeId === 'string' ? item.nodeId : undefined,
      nodeKind: item.nodeKind ?? 'event',
      fromQuestionMark: item.fromQuestionMark ? true : undefined,
      title: typeof item.title === 'string' ? item.title : '巡演节点',
      battle: item.battle ? { ...item.battle } : undefined,
      eventChoice: item.eventChoice ? { ...item.eventChoice } : undefined,
      notes: Array.isArray(item.notes) ? item.notes.filter((n) => typeof n === 'string') : [],
      deltas: {
        gold: typeof item.deltas?.gold === 'number' ? item.deltas.gold : 0,
        rehearsalPoints:
          typeof item.deltas?.rehearsalPoints === 'number' ? item.deltas.rehearsalPoints : 0,
        cardsAdded: Array.isArray(item.deltas?.cardsAdded) ? [...item.deltas.cardsAdded] : [],
        cardsRemoved: Array.isArray(item.deltas?.cardsRemoved) ? [...item.deltas.cardsRemoved] : [],
        relicsAdded: Array.isArray(item.deltas?.relicsAdded) ? [...item.deltas.relicsAdded] : [],
        memberUpgrades: Array.isArray(item.deltas?.memberUpgrades)
          ? item.deltas.memberUpgrades.map((u) => ({ ...u }))
          : [],
      },
      endGold: typeof item.endGold === 'number' ? item.endGold : undefined,
      endDeckSize: typeof item.endDeckSize === 'number' ? item.endDeckSize : undefined,
    }));
}
