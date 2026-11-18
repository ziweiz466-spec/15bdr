/**
 * 单局存档：版本化 JSON + 可替换的存储端口。
 *
 * 战斗状态里的 RNG 是类实例，序列化时替换为状态快照，读档时恢复。
 * 测试使用内存存储，与浏览器 localStorage 严格隔离。
 */
import type { RunState } from './types';
import type { MapNode } from './map';
import { content } from '../../content';
import { hashSeed, seedFromNumber } from '../../core/rng';

export const SAVE_VERSION = 3;
export const SAVE_FORMAT = 'V3.2';
export const SAVE_KEY = 'fifteen-yuan-band.run.v1';

export interface RunSaveTeamMember {
  characterId: string;
  level: number;
  currentBaseScore: number;
}

export interface RunSaveDeckCard {
  instanceId: string;
  cardId: string;
  permanentScoreGrowth?: number;
}

export interface RunSaveRelic {
  relicId: string;
  counter?: number;
}

/** 任务书约定的稳定存档契约；extras 保留引擎内部房间状态。 */
export interface RunSaveData {
  version: typeof SAVE_FORMAT;
  timestamp: number;
  masterSeed: string;
  rngStates: {
    cardRngState: number;
    relicRngState: number;
    eventRngState: number;
  };
  progress: {
    act: number;
    floor: number;
    currentRoomType: string;
    currentEnemyId?: string;
    gold: number;
    practicePoints: number;
  };
  team: RunSaveTeamMember[];
  deck: RunSaveDeckCard[];
  relics: RunSaveRelic[];
  map: {
    nodes: MapNode[];
    visitedNodeIds: string[];
    currentNodeId: string | null;
  };
  extras: Record<string, unknown>;
}

/** 存储端口：浏览器用 localStorage，测试用内存实现。 */
export interface RunStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function createMemoryStorage(): RunStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

// 战斗状态里的 rng 已经是可序列化的 RngState 快照，无需额外转换。
type SavedRun = RunState;

interface SaveEnvelope {
  version: number;
  format?: typeof SAVE_FORMAT;
  savedAt: number;
  data?: RunSaveData;
  run?: SavedRun;
}

function buildSaveData(run: RunState, savedAt: number): RunSaveData {
  const node = run.map.flat().find((item) => item.id === run.nodeId) ?? null;
  const team: RunSaveTeamMember[] = run.characterIds.map((characterId) => {
    const char = content.characters.find((item) => item.id === characterId);
    const level = run.levels[characterId] ?? 0;
    return {
      characterId,
      level,
      currentBaseScore: (char?.baseScore ?? 0) + Math.max(0, level),
    };
  });
  const deck: RunSaveDeckCard[] = run.deck.map((card) => ({
    instanceId: card.uid,
    cardId: card.cardId,
    ...(card.upgraded ? { permanentScoreGrowth: 0 } : {}),
  }));
  return {
    version: SAVE_FORMAT,
    timestamp: savedAt,
    masterSeed: run.masterSeed,
    rngStates: {
      cardRngState: run.rngCounters.card,
      relicRngState: run.rngCounters.relic,
      eventRngState: run.rngCounters.event,
    },
    progress: {
      act: 1,
      floor: run.layer + 1,
      currentRoomType: node?.kind ?? run.phase,
      ...(node?.enemyId ? { currentEnemyId: node.enemyId } : {}),
      gold: run.gold,
      practicePoints: run.expPool,
    },
    team,
    deck,
    relics: run.relics.map((relicId) => ({ relicId })),
    map: {
      nodes: run.map.flat(),
      visitedNodeIds: [...(run.visitedPath ?? [])],
      currentNodeId: run.nodeId,
    },
    extras: {
      seed: run.seed,
      phase: run.phase,
      layer: run.layer,
      nodeId: run.nodeId,
      bandId: run.bandId,
      characterIds: run.characterIds,
      rngCounters: run.rngCounters,
      deckCardIds: run.deckCardIds,
      levels: run.levels,
      expPool: run.expPool,
      charExp: run.charExp,
      lv2Chosen: run.lv2Chosen,
      lv3Chosen: run.lv3Chosen,
      unlockedRareCardIds: run.unlockedRareCardIds,
      pendingLevel: run.pendingLevel,
      lv2Offer: run.lv2Offer,
      levelupFrom: run.levelupFrom,
      uidSeq: run.uidSeq,
      upgradedCardIds: run.upgradedCardIds,
      cardIdBonus: run.cardIdBonus,
      characterBaseBonus: run.characterBaseBonus ?? {},
      relicChoice: run.relicChoice ?? null,
      rewardOptions: run.rewardOptions,
      lastRelic: run.lastRelic,
      pendingRelic: run.pendingRelic,
      relicResolved: run.relicResolved,
      lastGold: run.lastGold,
      lastExp: run.lastExp,
      combat: run.combat,
      event: run.event,
      rest: run.rest,
      shop: run.shop,
    },
  };
}

export function serializeRun(run: RunState, savedAt = Date.now()): string {
  const envelope: SaveEnvelope = {
    version: SAVE_VERSION,
    format: SAVE_FORMAT,
    savedAt,
    data: buildSaveData(run, savedAt),
  };
  return JSON.stringify(envelope);
}

export class SaveError extends Error {}

function buildRunFromSaveData(data: RunSaveData): RunState {
  const extras = data.extras as Record<string, unknown>;
  const extra = <T>(key: string, fallback: T): T =>
    (extras[key] as T | undefined) ?? fallback;
  const teamIds = data.team.map((member) => member.characterId);
  const bandId =
    extra('bandId', '') ||
    content.bands.find((band) => teamIds.every((id) => band.characterIds.includes(id)))?.id;
  if (!bandId) throw new SaveError('存档乐队未知');
  const layers: MapNode[][] = [];
  for (const node of data.map.nodes) {
    (layers[node.layer] ??= []).push(node);
  }
  const map: MapNode[][] = Array.from({ length: 10 }, (_, index) => layers[index] ?? []);
  const levels: Record<string, number> = {
    ...(extra('levels', {}) as Record<string, number>),
  };
  for (const member of data.team) levels[member.characterId] = member.level;
  const rngCounters = extra('rngCounters', {
    map: 0,
    card: data.rngStates.cardRngState,
    relic: data.rngStates.relicRngState,
    event: data.rngStates.eventRngState,
    combat: 0,
  });
  const band = content.bands.find((item) => item.id === bandId)!;
  return {
    seed: extra('seed', hashSeed(data.masterSeed)),
    masterSeed: data.masterSeed,
    rngCounters,
    bandId,
    characterIds: teamIds.length === 5 ? teamIds : [...band.characterIds],
    phase: extra('phase', 'map') as RunState['phase'],
    layer: extra('layer', Math.max(0, data.progress.floor - 1)),
    nodeId: data.map.currentNodeId,
    visitedPath: data.map.visitedNodeIds,
    gold: data.progress.gold,
    expPool: data.progress.practicePoints,
    charExp: extra('charExp', {}),
    lv2Chosen: extra('lv2Chosen', []),
    lv3Chosen: extra('lv3Chosen', {}),
    unlockedRareCardIds: extra('unlockedRareCardIds', undefined),
    pendingLevel: extra('pendingLevel', null),
    lv2Offer: extra('lv2Offer', []),
    levelupFrom: extra('levelupFrom', null),
    levels,
    deck: data.deck.map((card) => ({
      uid: card.instanceId,
      cardId: card.cardId,
      ...(card.permanentScoreGrowth !== undefined ? { upgraded: true } : {}),
    })),
    deckCardIds: data.deck.map((card) => card.cardId),
    uidSeq: extra('uidSeq', data.deck.length),
    upgradedCardIds: extra('upgradedCardIds', []),
    cardIdBonus: extra('cardIdBonus', {}),
    characterBaseBonus: extra('characterBaseBonus', {}),
    relicChoice: extra('relicChoice', null),
    relics: data.relics.map((relic) => relic.relicId),
    map,
    rewardOptions: extra('rewardOptions', []),
    lastRelic: extra('lastRelic', null),
    pendingRelic: extra('pendingRelic', null),
    relicResolved: extra('relicResolved', true),
    lastGold: extra('lastGold', 0),
    lastExp: extra('lastExp', 0),
    combat: extra('combat', null),
    event: extra('event', null),
    rest: extra('rest', null),
    shop: extra('shop', null),
  };
}

/** 解析存档；结构或版本不合法时抛出 SaveError。 */
export function deserializeRun(raw: string): { run: RunState; savedAt: number } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new SaveError('存档不是合法 JSON');
  }
  if (!parsed || typeof parsed !== 'object') throw new SaveError('存档结构错误');
  const envelope = parsed as Partial<SaveEnvelope>;
  if (envelope.version !== 1 && envelope.version !== 2 && envelope.version !== SAVE_VERSION) {
    throw new SaveError(`存档版本不兼容：${String(envelope.version)}`);
  }
  if (envelope.format !== undefined && envelope.format !== SAVE_FORMAT) {
    throw new SaveError(`存档格式不兼容：${String(envelope.format)}`);
  }
  let saved: RunState;
  if (envelope.version === SAVE_VERSION && envelope.data) {
    saved = buildRunFromSaveData(envelope.data);
  } else if (envelope.run) {
    saved = envelope.run;
  } else {
    throw new SaveError('存档缺少单局状态');
  }
  if (!saved || typeof saved !== 'object' || typeof saved.seed !== 'number') {
    throw new SaveError('存档缺少单局状态');
  }
  if (envelope.data && envelope.data.version !== SAVE_FORMAT) {
    throw new SaveError('存档数据契约版本不匹配');
  }
  if (!Array.isArray(saved.deckCardIds) || !Array.isArray(saved.map)) {
    throw new SaveError('存档卡组或路线图缺失');
  }
  // v1 → v2：把按 defId 的强化迁移为卡牌实例。
  if (!Array.isArray(saved.deck) || saved.deck.length === 0) {
    const legacy = new Set(saved.upgradedCardIds ?? []);
    saved.deck = saved.deckCardIds.map((cardId, index) => ({
      uid: `d${index}`,
      cardId,
      ...(legacy.has(cardId) ? { upgraded: true } : {}),
    }));
  }
  if (!['map', 'battle', 'reward', 'event', 'rest', 'shop', 'levelup', 'won', 'lost'].includes(saved.phase)) {
    throw new SaveError('存档阶段不合法');
  }
  if (!saved.event) saved.event = null;
  if (!saved.rest) saved.rest = null;
  if (!saved.shop) saved.shop = null;
  if (!Array.isArray(saved.lv2Chosen)) saved.lv2Chosen = [];
  if (!Array.isArray(saved.visitedPath)) {
    saved.visitedPath = saved.layer >= 0 && saved.nodeId ? [saved.nodeId] : [];
  }
  if (!saved.lv3Chosen || typeof saved.lv3Chosen !== 'object') saved.lv3Chosen = {};
  if (saved.pendingLevel === undefined) saved.pendingLevel = null;
  if (saved.levelupFrom === undefined) saved.levelupFrom = null;
  if (!Array.isArray(saved.upgradedCardIds)) saved.upgradedCardIds = [];
  if (saved.pendingRelic === undefined) saved.pendingRelic = null;
  if (typeof saved.relicResolved !== 'boolean') saved.relicResolved = true;
  if (typeof saved.uidSeq !== 'number') saved.uidSeq = saved.deckCardIds.length;
  if (typeof saved.masterSeed !== 'string') saved.masterSeed = seedFromNumber(saved.seed);
  if (!saved.rngCounters || typeof saved.rngCounters !== 'object') {
    saved.rngCounters = { map: 0, card: 0, relic: 0, event: 0, combat: 0 };
  } else {
    saved.rngCounters = {
      map: saved.rngCounters.map ?? 0,
      card: saved.rngCounters.card ?? 0,
      relic: saved.rngCounters.relic ?? 0,
      event: saved.rngCounters.event ?? 0,
      combat: saved.rngCounters.combat ?? 0,
    };
  }
  // v1 旧存档没有 characterIds：按乐队默认五人补齐。
  const band = content.bands.find((item) => item.id === saved.bandId);
  if (!band) throw new SaveError('存档乐队未知');
  if (!Array.isArray(saved.characterIds) || saved.characterIds.length !== 5) {
    saved.characterIds = [...band.characterIds];
  }
  if (saved.combat && !Array.isArray(saved.combat.exhaust)) saved.combat.exhaust = [];
  if (saved.combat && typeof saved.combat.pendingRecover !== 'number') saved.combat.pendingRecover = 0;
  if (saved.combat && typeof saved.combat.pendingMove !== 'number') saved.combat.pendingMove = 0;
  if (saved.combat && !Array.isArray(saved.combat.gameEvents)) saved.combat.gameEvents = [];
  if (saved.combat && typeof saved.combat.copySeq !== 'number') saved.combat.copySeq = 0;
  if (saved.combat && !Array.isArray(saved.combat.pendingQueue)) {
    const queue: { kind: 'discard' | 'recover'; count: number }[] = [];
    if (saved.combat.pendingRecover > 0) queue.push({ kind: 'recover', count: saved.combat.pendingRecover });
    if (saved.combat.pendingDiscard > 0) queue.push({ kind: 'discard', count: saved.combat.pendingDiscard });
    saved.combat.pendingQueue = queue;
  }
  if (saved.combat && (!Array.isArray(saved.combat.characterIds) || saved.combat.characterIds.length !== 5)) {
    saved.combat.characterIds = [...saved.characterIds];
  }
  return { run: saved as RunState, savedAt: envelope.savedAt ?? 0 };
}

export function saveRun(storage: RunStorage, run: RunState): void {
  storage.setItem(SAVE_KEY, serializeRun(run));
}

/** 读取存档；不存在、损坏或版本不兼容时返回 null，并清理损坏项。 */
export function loadRun(storage: RunStorage): RunState | null {
  const raw = storage.getItem(SAVE_KEY);
  if (!raw) return null;
  try {
    return deserializeRun(raw).run;
  } catch {
    storage.removeItem(SAVE_KEY);
    return null;
  }
}

export function clearRun(storage: RunStorage): void {
  storage.removeItem(SAVE_KEY);
}
