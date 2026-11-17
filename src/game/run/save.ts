/**
 * 单局存档：版本化 JSON + 可替换的存储端口。
 *
 * 战斗状态里的 RNG 是类实例，序列化时替换为状态快照，读档时恢复。
 * 测试使用内存存储，与浏览器 localStorage 严格隔离。
 */
import type { RunState } from './types';
import { content } from '../../content';

export const SAVE_VERSION = 2;
export const SAVE_KEY = 'fifteen-yuan-band.run.v1';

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
  savedAt: number;
  run: SavedRun;
}

export function serializeRun(run: RunState, savedAt = Date.now()): string {
  const envelope: SaveEnvelope = {
    version: SAVE_VERSION,
    savedAt,
    run,
  };
  return JSON.stringify(envelope);
}

export class SaveError extends Error {}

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
  if (envelope.version !== 1 && envelope.version !== SAVE_VERSION) {
    throw new SaveError(`存档版本不兼容：${String(envelope.version)}`);
  }
  const saved = envelope.run;
  if (!saved || typeof saved !== 'object' || typeof saved.seed !== 'number') {
    throw new SaveError('存档缺少单局状态');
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
