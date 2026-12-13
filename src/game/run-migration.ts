/**
 * V5.0 局内卡牌实例生成与 RunState v1 / v2 → v3 无损存档迁移
 * 纯逻辑层：严禁依赖 DOM / 浏览器 API。
 */
import { getMemberBoundCardId, MEMBER_BY_ID, NPC_MEMBERS, STARTER_DECK_IDS } from '../content/catalog';
import type { MemberStar } from '../content/types';
import { MultiStreamRng } from '../core/rng';
import { loadRoomSnapshot, type StorageAdapter } from '../core/save';
import { createDefaultCardPity } from './card-pack';
import { createDefaultCharPity, generateCharPack } from './char-pack';
import { normalizeHistoryList } from './run-history';
import {
  DEFAULT_MAX_STAMINA, type CreateRunOptions, type EventPityState, type RunCardInstance,
  type RunCardOrigin, type RunMemberState, type RunSaveSummary, type RunState, VALID_RUN_PHASES,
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
  const inst: RunCardInstance = { uid: `rc_${seq}`, defId };
  if (typeof opts?.acquiredFloor === 'number') inst.acquiredFloor = opts.acquiredFloor;
  if (opts?.origin) inst.origin = opts.origin;
  if (opts?.permRetain) inst.permRetain = true;
  if (typeof opts?.permBonusScore === 'number' && opts.permBonusScore !== 0) inst.permBonusScore = opts.permBonusScore;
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

function normalizeMemberState(rawMember: unknown, idx: number): RunMemberState | null {
  if (!rawMember || typeof rawMember !== 'object') return null;
  const m = rawMember as Partial<RunMemberState>;
  if (typeof m.defId !== 'string' || m.defId.length === 0) return null;
  const def = MEMBER_BY_ID.get(m.defId);
  const rawStar = typeof m.star === 'number' ? m.star : typeof m.level === 'number' && m.level >= 1 ? m.level : 1;
  const star = (def?.rarity === 'N' ? 1 : Math.max(1, Math.min(3, Math.floor(rawStar)))) as MemberStar;
  const starPoints = def?.rarity === 'N' || star >= 3 ? 0 : Math.max(0, Math.floor(m.starPoints ?? 0));
  const rehearsalPointsSpent =
    typeof m.rehearsalPointsSpent === 'number' && Number.isFinite(m.rehearsalPointsSpent) && m.rehearsalPointsSpent > 0
      ? Math.floor(m.rehearsalPointsSpent)
      : undefined;
  const rehearsalScoreBonus =
    typeof m.rehearsalScoreBonus === 'number' && Number.isFinite(m.rehearsalScoreBonus) && m.rehearsalScoreBonus !== 0
      ? Math.floor(m.rehearsalScoreBonus)
      : undefined;
  return {
    defId: m.defId,
    level: star,
    star,
    starPoints,
    slotIndex: typeof m.slotIndex === 'number' ? m.slotIndex : idx,
    rehearsalPointsSpent,
    rehearsalScoreBonus,
    permBaseScoreBonus: typeof m.permBaseScoreBonus === 'number' ? m.permBaseScoreBonus : undefined,
  };
}

/**
 * 校验并迁移 RunState：
 * - 支持 schemaVersion=3（V5.0 原生格式）
 * - 支持 schemaVersion=1 / 2 旧存档无损升级至 v3
 */
export function migrateAndValidateRunState(candidate: unknown): RunState | null {
  if (!candidate || typeof candidate !== 'object') return null;
  const raw = candidate as Record<string, unknown>;
  const ver = raw.schemaVersion;
  if (ver !== 1 && ver !== 2 && ver !== 3) return null;

  if (typeof raw.runId !== 'string' || typeof raw.seed !== 'string') return null;
  if (typeof raw.phase !== 'string' || !VALID_RUN_PHASES.includes(raw.phase as RunState['phase'])) return null;
  if (raw.act !== 1 && raw.act !== 2 && raw.act !== 3) return null;
  if (typeof raw.floor !== 'number' || typeof raw.gold !== 'number') return null;
  if (!Array.isArray(raw.members) || raw.members.length < 4 || raw.members.length > 5) return null;
  if (raw.members.length === 4 && raw.phase !== 'depart') return null;
  if (!Array.isArray(raw.relicIds)) return null;
  const rngSnap = raw.rngSnapshot as Partial<RunState['rngSnapshot']> | undefined;
  if (!rngSnap || typeof rngSnap.masterSeed !== 'string' || !rngSnap.streams) return null;

  const members: RunMemberState[] = [];
  for (let i = 0; i < raw.members.length; i += 1) {
    const norm = normalizeMemberState(raw.members[i], i);
    if (!norm) return null;
    members.push(norm);
  }

  let deck: RunCardInstance[];
  if (ver === 1) {
    const legacyIds = raw.deckCardIds;
    if (!Array.isArray(legacyIds) || !legacyIds.every((id) => typeof id === 'string' && id.length > 0)) {
      return null;
    }
    deck = legacyIds.map((defId, idx) => ({
      uid: `rc_${idx + 1}`,
      defId,
      acquiredFloor: 0,
      origin: 'migrated',
    }));
  } else {
    if (!Array.isArray(raw.deck) || !raw.deck.every(isRunCardInstance)) return null;
    deck = raw.deck.map((c) => ({ ...c }));
  }

  const nextCardUidSeq =
    typeof raw.nextCardUidSeq === 'number' && raw.nextCardUidSeq >= 1
      ? Math.floor(raw.nextCardUidSeq)
      : computeNextSeqFromDeck(deck);

  const rawCharPity = raw.charPity as Partial<RunState['charPity']> | undefined;
  const charPity = {
    packsSinceSrPlus: Math.max(0, Math.floor(rawCharPity?.packsSinceSrPlus ?? 0)),
    packsSinceSsrPlus: Math.max(0, Math.floor(rawCharPity?.packsSinceSsrPlus ?? 0)),
    silverNStreak: Math.max(0, Math.floor(rawCharPity?.silverNStreak ?? 0)),
  };
  const rawCardPity = raw.cardPity as Partial<RunState['cardPity']> | undefined;
  const cardPity = {
    packsSinceRare: Math.max(
      0,
      Math.floor(rawCardPity?.packsSinceRare ?? Math.floor(Number(raw.rarePityBonus ?? 0) / 4)),
    ),
  };

  const clone: Record<string, unknown> = { ...raw };
  delete clone.deckCardIds;

  const maxStamina =
    typeof raw.maxStamina === 'number' && Number.isFinite(raw.maxStamina) && raw.maxStamina >= 1
      ? Math.floor(raw.maxStamina)
      : DEFAULT_MAX_STAMINA;
  const stamina =
    typeof raw.stamina === 'number' && Number.isFinite(raw.stamina)
      ? Math.max(0, Math.min(maxStamina, Math.floor(raw.stamina)))
      : maxStamina;

  return {
    ...(clone as unknown as RunState),
    schemaVersion: 3,
    stamina,
    maxStamina,
    rehearsalPoints:
      typeof raw.rehearsalPoints === 'number' && Number.isFinite(raw.rehearsalPoints)
        ? Math.max(0, Math.floor(raw.rehearsalPoints))
        : 0,
    shopRemoveCount: typeof raw.shopRemoveCount === 'number' ? raw.shopRemoveCount : 0,
    shopPriceMultiplier:
      typeof raw.shopPriceMultiplier === 'number' && raw.shopPriceMultiplier > 0
        ? raw.shopPriceMultiplier
        : 1,
    members,
    deck,
    nextCardUidSeq,
    charPity,
    cardPity,
    rarePityBonus: cardPity.packsSinceRare * 4,
    relicIds: Array.isArray(raw.relicIds) ? raw.relicIds.filter((id): id is string => typeof id === 'string') : [],
    blessingId: typeof raw.blessingId === 'string' ? raw.blessingId : null,
    starterBlessingOffer:
      raw.starterBlessingOffer && typeof raw.starterBlessingOffer === 'object'
        ? (raw.starterBlessingOffer as RunState['starterBlessingOffer'])
        : null,
    seenEnemyIds: Array.isArray(raw.seenEnemyIds)
      ? raw.seenEnemyIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [],
    lastEventTag: typeof raw.lastEventTag === 'string' ? (raw.lastEventTag as RunState['lastEventTag']) : undefined,
    shunnedMemberIds: Array.isArray(raw.shunnedMemberIds)
      ? [...new Set(raw.shunnedMemberIds.filter((id): id is string => typeof id === 'string' && id.length > 0))]
      : [],
    lastMixedPackGeneralCardIds: Array.isArray(raw.lastMixedPackGeneralCardIds)
      ? [...new Set(raw.lastMixedPackGeneralCardIds.filter((id): id is string => typeof id === 'string' && id.length > 0))]
      : [],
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

/**
 * 创建一局全新的 V5.0 RunState：
 * - 默认：4 名随机 N 卡路人（占 1/2/4/5 号位）+ 12 张通用初始卡 + 4 张 N 工具牌 + 1 包待拆新手招募包（3 选 1 R+ 补入 3 号 C 位）
 * - 显式传入 5 名 memberIds（供测试/沙盒）：直接按指定 5 人（1★ + 对应绑定牌）起步，无需拆新手包
 */
export function createInitialRunState(options: CreateRunOptions): RunState {
  const seed = options.seed.trim() || 'MYGO-ACT1';
  const rng = new MultiStreamRng(seed);
  const now = options.createdAt ?? new Date().toISOString();
  const uidState = { nextCardUidSeq: 1 };
  const deck: RunCardInstance[] = STARTER_DECK_IDS.map((defId) =>
    allocateRunCardInstance(uidState, defId, { origin: 'starter', acquiredFloor: 0 }),
  );

  const members: RunMemberState[] = [];
  const charPity = createDefaultCharPity();
  let starterCharPack = null;

  if (options.memberIds && options.memberIds.length === 5) {
    options.memberIds.forEach((defId, slotIndex) => {
      const def = MEMBER_BY_ID.get(defId);
      if (!def) throw new Error(`Unknown member id: ${defId}`);
      members.push({ defId, level: 1, star: 1, starPoints: 0, slotIndex });
      deck.push(
        allocateRunCardInstance(uidState, getMemberBoundCardId(def, 1), {
          origin: def.rarity === 'N' ? 'member_tool' : 'member_signature',
          acquiredFloor: 0,
        }),
      );
    });
  } else {
    const bandRng = rng.stream('band');
    const pickedNpcs = bandRng.shuffle(NPC_MEMBERS).slice(0, 4);
    const npcSlots = [0, 1, 3, 4];
    pickedNpcs.forEach((def, idx) => {
      members.push({
        defId: def.id,
        level: 1,
        star: 1,
        starPoints: 0,
        slotIndex: npcSlots[idx]!,
      });
      deck.push(
        allocateRunCardInstance(uidState, getMemberBoundCardId(def, 1), {
          origin: 'member_tool',
          acquiredFloor: 0,
        }),
      );
    });
    starterCharPack = generateCharPack({ charPity }, 'starter', bandRng);
  }

  return {
    schemaVersion: 3,
    runId: `run_${seed}_${now.replace(/[^0-9]/g, '').slice(0, 14) || '0'}`,
    seed,
    devMode: Boolean(options.devMode),
    phase: 'depart',
    act: 1,
    floor: 0,
    gold: 0,
    stamina: DEFAULT_MAX_STAMINA,
    maxStamina: DEFAULT_MAX_STAMINA,
    rehearsalPoints: 0,
    shopRemoveCount: 0,
    shopPriceMultiplier: 1,
    members,
    starterCharPack,
    deck,
    nextCardUidSeq: uidState.nextCardUidSeq,
    relicIds: [],
    blessingId: null,
    starterBlessingOffer: null,
    seenEnemyIds: [],
    shunnedMemberIds: [],
    lastMixedPackGeneralCardIds: [],
    charPity,
    cardPity: createDefaultCardPity(),
    rarePityBonus: 0,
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

/** 运行时防御性校验（自动兼容 v1 / v2 迁移） */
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
    stamina: migrated.stamina,
    maxStamina: migrated.maxStamina,
    rehearsalPoints: migrated.rehearsalPoints,
    deckSize: migrated.deck.length,
    relicCount: migrated.relicIds.length,
    updatedAt: migrated.updatedAt,
    recoveredFromBackup: loaded.recoveredFromBackup,
  };
}
