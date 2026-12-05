/**
 * 局内卡牌实例生成与 RunState v1 → v2（deckCardIds → RunCardInstance[]）无损存档迁移
 * 纯逻辑层：严禁依赖 DOM / 浏览器 API。
 */
import { MEMBER_BY_ID, PHASE1_MEMBERS, STARTER_DECK_IDS } from '../content/catalog';
import { MultiStreamRng } from '../core/rng';
import { loadRoomSnapshot, type StorageAdapter } from '../core/save';
import { normalizeHistoryList } from './run-history';
import {
  type CreateRunOptions,
  type EventPityState,
  type RunCardInstance,
  type RunCardOrigin,
  type RunMemberState,
  type RunSaveSummary,
  type RunState,
  VALID_RUN_PHASES,
} from './run-types';

export interface CreateRunCardOptions {
  origin?: RunCardOrigin;
  acquiredFloor?: number;
  permRetain?: boolean;
  permBonusScore?: number;
  craft?: string;
}

/** 确定性分配 uid 并构造一条局内持久卡牌实例 */
export function allocateRunCardInstance(
  state: Pick<RunState, 'nextCardUidSeq'>,
  defId: string,
  opts?: CreateRunCardOptions,
): RunCardInstance {
  const seq = Number.isFinite(state.nextCardUidSeq) && state.nextCardUidSeq >= 1
    ? Math.floor(state.nextCardUidSeq)
    : 1;
  state.nextCardUidSeq = seq + 1;
  const inst: RunCardInstance = {
    uid: `rc_${seq}`,
    defId,
  };
  if (typeof opts?.acquiredFloor === 'number') inst.acquiredFloor = opts.acquiredFloor;
  if (opts?.origin) inst.origin = opts.origin;
  if (opts?.permRetain) inst.permRetain = true;
  if (typeof opts?.permBonusScore === 'number' && opts.permBonusScore !== 0) {
    inst.permBonusScore = opts.permBonusScore;
  }
  if (opts?.craft) inst.craft = opts.craft;
  return inst;
}

function isRunCardInstance(value: unknown): value is RunCardInstance {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<RunCardInstance>;
  return typeof v.uid === 'string' && v.uid.length > 0 && typeof v.defId === 'string' && v.defId.length > 0;
}

function computeNextSeqFromDeck(deck: readonly RunCardInstance[]): number {
  let maxSeq = 0;
  for (const card of deck) {
    const match = /^rc_(\d+)$/.exec(card.uid);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return Math.max(maxSeq + 1, deck.length + 1);
}

/**
 * 校验并迁移 RunState：
 * - 支持 schemaVersion=2（直接校验 deck: RunCardInstance[]）
 * - 支持 schemaVersion=1 旧存档（自动将 deckCardIds: string[] 无损升级为 RunCardInstance[]）
 */
export function migrateAndValidateRunState(candidate: unknown): RunState | null {
  if (!candidate || typeof candidate !== 'object') return null;
  const raw = candidate as Record<string, unknown>;
  const ver = raw.schemaVersion;
  if (ver !== 1 && ver !== 2) return null;

  if (typeof raw.runId !== 'string' || typeof raw.seed !== 'string') return null;
  if (typeof raw.phase !== 'string' || !VALID_RUN_PHASES.includes(raw.phase as RunState['phase'])) return null;
  if (raw.act !== 1 && raw.act !== 2 && raw.act !== 3) return null;
  if (typeof raw.floor !== 'number' || typeof raw.gold !== 'number' || typeof raw.rehearsalPoints !== 'number') {
    return null;
  }
  if (!Array.isArray(raw.members) || raw.members.length !== 5) return null;
  if (!Array.isArray(raw.relicIds)) return null;
  const rngSnap = raw.rngSnapshot as Partial<RunState['rngSnapshot']> | undefined;
  if (!rngSnap || typeof rngSnap.masterSeed !== 'string' || !rngSnap.streams) {
    return null;
  }

  if (ver === 2) {
    if (!Array.isArray(raw.deck) || !raw.deck.every(isRunCardInstance)) return null;
    const deck = raw.deck.map((c) => ({ ...c }));
    const nextCardUidSeq =
      typeof raw.nextCardUidSeq === 'number' && raw.nextCardUidSeq >= 1
        ? Math.floor(raw.nextCardUidSeq)
        : computeNextSeqFromDeck(deck);
    return {
      ...(raw as unknown as RunState),
      schemaVersion: 2,
      shopRemoveCount: typeof raw.shopRemoveCount === 'number' ? raw.shopRemoveCount : 0,
      deck,
      nextCardUidSeq,
      history: normalizeHistoryList(raw.history),
    };
  }

  // schemaVersion === 1 旧存档迁移：deckCardIds: string[] -> deck: RunCardInstance[]
  const legacyIds = raw.deckCardIds;
  if (!Array.isArray(legacyIds) || !legacyIds.every((id) => typeof id === 'string' && id.length > 0)) {
    return null;
  }

  const migratedDeck: RunCardInstance[] = legacyIds.map((defId, idx) => ({
    uid: `rc_${idx + 1}`,
    defId,
    acquiredFloor: 0,
    origin: 'migrated',
  }));
  const clone: Record<string, unknown> = { ...raw };
  delete clone.deckCardIds;

  return {
    ...(clone as unknown as Omit<RunState, 'schemaVersion' | 'deck' | 'nextCardUidSeq' | 'history'>),
    schemaVersion: 2,
    shopRemoveCount: typeof raw.shopRemoveCount === 'number' ? raw.shopRemoveCount : 0,
    deck: migratedDeck,
    nextCardUidSeq: migratedDeck.length + 1,
    history: normalizeHistoryList(raw.history),
  };
}

export function createDefaultEventPity(): EventPityState {
  return {
    eventWeight: 85,
    battleWeight: 10,
    shopWeight: 3,
    chestWeight: 2,
    lastWasShop: false,
  };
}

/** 创建一局全新的 RunState（默认 MyGO!!!!! 5 人 LV0 + 通用 9 张初始卡组 + 开局 1 排练点） */
export function createInitialRunState(options: CreateRunOptions): RunState {
  const seed = options.seed.trim() || 'MYGO-ACT1';
  const rng = new MultiStreamRng(seed);
  const ids =
    options.memberIds && options.memberIds.length === 5
      ? options.memberIds
      : PHASE1_MEMBERS.map((m) => m.id);

  const members: RunMemberState[] = ids.map((defId, slotIndex) => {
    if (!MEMBER_BY_ID.has(defId)) throw new Error(`Unknown member id: ${defId}`);
    return { defId, level: 0, slotIndex };
  });

  const now = options.createdAt ?? new Date().toISOString();
  const uidState = { nextCardUidSeq: 1 };
  const deck: RunCardInstance[] = STARTER_DECK_IDS.map((defId) =>
    allocateRunCardInstance(uidState, defId, { origin: 'starter', acquiredFloor: 0 }),
  );
  return {
    schemaVersion: 2,
    runId: `run_${seed}_${now.replace(/[^0-9]/g, '').slice(0, 14) || '0'}`,
    seed,
    devMode: Boolean(options.devMode),
    phase: 'depart',
    act: 1,
    floor: 0,
    gold: 0,
    rehearsalPoints: 1,
    shopRemoveCount: 0,
    members,
    deck,
    nextCardUidSeq: uidState.nextCardUidSeq,
    relicIds: [],
    map: null,
    eventPity: createDefaultEventPity(),
    currentRoom: null,
    stats: {
      battlesWon: 0,
      elitesWon: 0,
      bossesWon: 0,
      cardsAdded: 0,
      cardsRemoved: 0,
      goldEarned: 0,
      totalScore: 0,
      turnsUsed: 0,
    },
    history: [],
    rngSnapshot: rng.snapshot(),
    updatedAt: now,
  };
}

/** 运行时防御性校验（自动兼容 v1 迁移） */
export function isValidRunState(candidate: unknown): candidate is RunState {
  return migrateAndValidateRunState(candidate) !== null;
}

/** 从存储读取可继续的对局摘要（若无存档、已损坏或已进入 summary 终态则返回 null） */
export function inspectSavedRun(storage: StorageAdapter): RunSaveSummary | null {
  const loaded = loadRoomSnapshot<unknown>(storage);
  const migrated = loaded.data ? migrateAndValidateRunState(loaded.data) : null;
  if (!migrated || migrated.phase === 'summary') return null;
  return {
    runId: migrated.runId,
    seed: migrated.seed,
    act: migrated.act,
    floor: migrated.floor,
    phase: migrated.phase,
    gold: migrated.gold,
    rehearsalPoints: migrated.rehearsalPoints,
    deckSize: migrated.deck.length,
    relicCount: migrated.relicIds.length,
    updatedAt: migrated.updatedAt,
    recoveredFromBackup: loaded.recoveredFromBackup,
  };
}
