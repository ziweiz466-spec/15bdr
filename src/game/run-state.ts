/**
 * 全局 RunState 状态机与房间级自动存档/SL 控制器
 * 纯逻辑层：通过 StorageAdapter 注入持久化介质，严禁直接访问浏览器 API。
 */
import {
  CARD_BY_ID,
  MEMBER_BY_ID,
  MEMBER_STARTER_CARD_COPIES,
  PHASE1_MEMBERS,
  STARTER_DECK_IDS,
} from '../content/catalog';
import { ReplayRecorder } from '../core/replay';
import { MultiStreamRng } from '../core/rng';
import {
  clearRoomSnapshots,
  loadRoomSnapshot,
  saveRoomSnapshot,
  type StorageAdapter,
} from '../core/save';
import {
  generateActMap,
  getSelectableNodeIds,
} from './map-gen';
import { resolveMapNodeEntry } from './event';
import {
  allocateRunCardInstance,
  type CreateRunCardOptions,
  migrateAndValidateRunState,
} from './run-migration';
import {
  ALLOWED_RUN_TRANSITIONS,
  canTransitionRunPhase,
  MEMBER_UPGRADE_COSTS,
  RUN_PHASE_LABELS,
  VALID_RUN_PHASES,
  type CreateRunOptions,
  type EventPityState,
  type RunCardInstance,
  type RunMapNode,
  type RunMemberState,
  type RunPhase,
  type RunRoomPayload,
  type RunSaveSummary,
  type RunState,
} from './run-types';

export { ALLOWED_RUN_TRANSITIONS, canTransitionRunPhase, MEMBER_UPGRADE_COSTS, RUN_PHASE_LABELS };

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
  const ids = options.memberIds && options.memberIds.length === 5
    ? options.memberIds
    : PHASE1_MEMBERS.map((m) => m.id);

  const members: RunMemberState[] = ids.map((defId, slotIndex) => {
    if (!MEMBER_BY_ID.has(defId)) {
      throw new Error(`Unknown member id: ${defId}`);
    }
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
    rngSnapshot: rng.snapshot(),
    updatedAt: now,
  };
}

/** 运行时防御性校验（仅接受当前 v2 结构；旧版 v1 请经 migrateAndValidateRunState 迁移） */
export function isValidRunState(candidate: unknown): candidate is RunState {
  return migrateAndValidateRunState(candidate) !== null;
}

/** 从存储读取可继续的对局摘要（若无存档、已损坏或已进入 summary 终态则返回 null；自动兼容 v1 迁移） */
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

export class RunController {
  readonly state: RunState;
  readonly rng: MultiStreamRng;
  readonly replay: ReplayRecorder;
  private readonly storage: StorageAdapter;

  private constructor(state: RunState, storage: StorageAdapter) {
    this.state = state;
    this.storage = storage;
    this.rng = new MultiStreamRng(state.seed, state.rngSnapshot);
    this.replay = new ReplayRecorder(state.seed);
  }

  /** 开启新演出并立即写入开局房间存档 */
  static startNew(storage: StorageAdapter, options: CreateRunOptions): RunController {
    const state = createInitialRunState(options);
    const controller = new RunController(state, storage);
    controller.replay.record('RUN_START', { seed: state.seed, act: state.act, devMode: state.devMode });
    controller.saveCheckpoint('RUN_START');
    return controller;
  }

  /** 从房间级存档（含自动防坏档回退与 v1→v2 旧存档迁移）恢复对局 */
  static resume(storage: StorageAdapter): { controller: RunController; recoveredFromBackup: boolean } | null {
    const loaded = loadRoomSnapshot<unknown>(storage);
    const migrated = loaded.data ? migrateAndValidateRunState(loaded.data) : null;
    if (!migrated || migrated.phase === 'summary') return null;

    const controller = new RunController(migrated, storage);
    controller.replay.record('RUN_RESUME', {
      phase: migrated.phase,
      floor: migrated.floor,
      recoveredFromBackup: loaded.recoveredFromBackup,
    });
    return { controller, recoveredFromBackup: loaded.recoveredFromBackup };
  }

  /** 写入房间级自动存档（自动推进主/备双槽，保存当前 RNG 快照以支持精确 SL） */
  saveCheckpoint(reason = 'CHECKPOINT'): void {
    this.state.rngSnapshot = this.rng.snapshot();
    this.state.updatedAt = new Date().toISOString();
    saveRoomSnapshot(this.storage, this.state, this.state.updatedAt);
    this.replay.record('SAVE_CHECKPOINT', { reason, phase: this.state.phase, floor: this.state.floor });
  }

  /** 执行受控状态迁移，并自动落盘房间级存档 */
  transitionTo(
    nextPhase: RunPhase,
    options?: {
      room?: RunRoomPayload | null;
      floor?: number;
      mutate?: (state: RunState) => void;
    },
  ): void {
    const prevPhase = this.state.phase;
    if (!canTransitionRunPhase(prevPhase, nextPhase)) {
      throw new Error(`Illegal RunPhase transition: ${prevPhase} -> ${nextPhase}`);
    }

    options?.mutate?.(this.state);
    if (nextPhase === 'map' && (!this.state.map || this.state.map.act !== this.state.act)) {
      this.state.map = generateActMap(this.state.act, this.rng.stream('map'));
    }
    if (typeof options?.floor === 'number') {
      this.state.floor = options.floor;
    }
    this.state.phase = nextPhase;
    if (options && 'room' in options) {
      this.state.currentRoom = options.room ?? null;
    }

    this.replay.record('RUN_PHASE', { from: prevPhase, to: nextPhase, floor: this.state.floor });
    this.saveCheckpoint(`ENTER_${nextPhase.toUpperCase()}`);
  }

  /** 从当前路线图合法步进到指定节点，自动推进层数、记录路径并落盘房间存档 */
  enterMapNode(nodeId: string): RunMapNode {
    if (this.state.phase !== 'map' || !this.state.map) {
      throw new Error('Cannot enter map node outside map phase');
    }
    const selectable = getSelectableNodeIds(this.state.map);
    if (!selectable.includes(nodeId)) {
      throw new Error(`Map node is not selectable: ${nodeId}`);
    }
    const node = this.state.map.nodes.find((n) => n.id === nodeId);
    if (!node) {
      throw new Error(`Map node not found: ${nodeId}`);
    }

    const entry = resolveMapNodeEntry(
      node.kind,
      this.state.map,
      this.state.eventPity,
      this.rng.stream('event'),
    );

    this.transitionTo(entry.nextPhase, {
      floor: node.floor,
      room: {
        nodeId: node.id,
        nodeKind: entry.targetKind,
        fromQuestionMark: entry.fromQuestionMark,
        enemyId: entry.enemyId,
      },
      mutate: (state) => {
        if (!state.map) return;
        state.map.currentNodeId = node.id;
        if (!state.map.visitedNodeIds.includes(node.id)) {
          state.map.visitedNodeIds.push(node.id);
        }
        node.visited = true;
      },
    });
    return node;
  }

  addGold(amount: number): void {
    if (amount <= 0) return;
    this.state.gold += amount;
    this.state.stats.goldEarned += amount;
  }

  spendGold(amount: number): boolean {
    if (amount < 0 || this.state.gold < amount) return false;
    this.state.gold -= amount;
    return true;
  }

  addCardToDeck(cardId: string, opts?: CreateRunCardOptions): RunCardInstance {
    if (!CARD_BY_ID.has(cardId)) {
      throw new Error(`Unknown card id: ${cardId}`);
    }
    const instance = allocateRunCardInstance(this.state, cardId, {
      acquiredFloor: this.state.floor,
      ...opts,
    });
    this.state.deck.push(instance);
    this.state.stats.cardsAdded += 1;
    return instance;
  }

  removeCardFromDeck(deckIndex: number): RunCardInstance | null {
    if (deckIndex < 0 || deckIndex >= this.state.deck.length) return null;
    const [removed] = this.state.deck.splice(deckIndex, 1);
    if (removed) {
      this.state.stats.cardsRemoved += 1;
      return removed;
    }
    return null;
  }

  removeCardByUid(uid: string): RunCardInstance | null {
    const idx = this.state.deck.findIndex((c) => c.uid === uid);
    return idx >= 0 ? this.removeCardFromDeck(idx) : null;
  }

  getDeckCardIds(): string[] {
    return this.state.deck.map((c) => c.defId);
  }

  /** 消耗排练点升级角色；升至 LV1 时自动将角色初始卡（×2 枚）加入主牌组 */
  upgradeMember(memberDefId: string): { ok: boolean; reason?: string; newLevel?: 1 | 2 | 3 } {
    const member = this.state.members.find((m) => m.defId === memberDefId);
    if (!member) return { ok: false, reason: '未找到该角色' };
    if (member.level === 3) return { ok: false, reason: '该角色已达满级 LV3' };

    const cost = MEMBER_UPGRADE_COSTS[member.level];
    if (this.state.rehearsalPoints < cost) {
      return { ok: false, reason: `排练点不足（需要 ${cost} 点）` };
    }

    this.state.rehearsalPoints -= cost;
    member.level = (member.level + 1) as 1 | 2 | 3;

    if (member.level === 1) {
      const def = MEMBER_BY_ID.get(member.defId);
      if (def) {
        for (let i = 0; i < MEMBER_STARTER_CARD_COPIES; i += 1) {
          this.addCardToDeck(def.starterCardId, {
            origin: 'member_starter',
            acquiredFloor: this.state.floor,
          });
        }
      }
    }

    return { ok: true, newLevel: member.level };
  }

  addRelic(relicId: string): void {
    if (!this.state.relicIds.includes(relicId)) {
      this.state.relicIds.push(relicId);
    }
  }

  /** 结束或放弃当前演出，清除可继续存档 */
  clearSavedRun(): void {
    clearRoomSnapshots(this.storage);
    this.replay.record('RUN_CLEAR_SAVE');
  }
}
