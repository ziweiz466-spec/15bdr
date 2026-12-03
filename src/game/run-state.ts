/**
 * 全局 RunState 状态机与房间级自动存档/SL 控制器
 * 纯逻辑层：通过 StorageAdapter 注入持久化介质，严禁直接访问浏览器 API。
 */
import { CARD_BY_ID, MEMBER_BY_ID, PHASE1_MEMBERS, STARTER_DECK_IDS } from '../content/catalog';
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
  nodeKindToRunPhase,
  resolveNodeEnemyId,
} from './map-gen';
import type {
  CreateRunOptions,
  EventPityState,
  RunMapNode,
  RunMemberState,
  RunPhase,
  RunRoomPayload,
  RunSaveSummary,
  RunState,
} from './run-types';

const VALID_PHASES: readonly RunPhase[] = [
  'depart',
  'map',
  'battle',
  'reward',
  'rehearsal',
  'shop',
  'event',
  'chest',
  'summary',
];

/** 合法的全局阶段转换白名单 */
export const ALLOWED_RUN_TRANSITIONS: Readonly<Record<RunPhase, readonly RunPhase[]>> = {
  depart: ['map'],
  map: ['battle', 'rehearsal', 'shop', 'event', 'chest', 'summary'],
  battle: ['reward', 'summary', 'map'],
  reward: ['map', 'summary'],
  rehearsal: ['map'],
  shop: ['map'],
  event: ['map', 'battle', 'shop', 'chest', 'summary'],
  chest: ['map'],
  summary: [],
};

export const RUN_PHASE_LABELS: Readonly<Record<RunPhase, string>> = {
  depart: '出发整备',
  map: '巡演路线图',
  battle: 'Live 演出战斗',
  reward: '战后结算奖励',
  rehearsal: '排练室',
  shop: '乐器行商店',
  event: '突发事件',
  chest: '赞助宝箱',
  summary: '巡演战绩结算',
};

/** 升级到下一 LV 所需排练点（1-2-3 梯度，满级累计 6 点） */
export const MEMBER_UPGRADE_COSTS: Readonly<Record<0 | 1 | 2, number>> = {
  0: 1,
  1: 2,
  2: 3,
};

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
  return {
    schemaVersion: 1,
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
    deckCardIds: [...STARTER_DECK_IDS],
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

/** 运行时防御性校验，防止旧版或畸形存档导致启动崩溃 */
export function isValidRunState(candidate: unknown): candidate is RunState {
  if (!candidate || typeof candidate !== 'object') return false;
  const s = candidate as Partial<RunState>;
  if (s.schemaVersion !== 1) return false;
  if (typeof s.runId !== 'string' || typeof s.seed !== 'string') return false;
  if (!s.phase || !VALID_PHASES.includes(s.phase)) return false;
  if (s.act !== 1 && s.act !== 2 && s.act !== 3) return false;
  if (typeof s.floor !== 'number' || typeof s.gold !== 'number' || typeof s.rehearsalPoints !== 'number') {
    return false;
  }
  if (!Array.isArray(s.members) || s.members.length !== 5) return false;
  if (!Array.isArray(s.deckCardIds) || !Array.isArray(s.relicIds)) return false;
  if (!s.rngSnapshot || typeof s.rngSnapshot.masterSeed !== 'string' || !s.rngSnapshot.streams) {
    return false;
  }
  return true;
}

export function canTransitionRunPhase(from: RunPhase, to: RunPhase): boolean {
  return ALLOWED_RUN_TRANSITIONS[from].includes(to);
}

/** 从存储读取可继续的对局摘要（若无存档、已损坏或已进入 summary 终态则返回 null） */
export function inspectSavedRun(storage: StorageAdapter): RunSaveSummary | null {
  const loaded = loadRoomSnapshot<RunState>(storage);
  if (!loaded.data || !isValidRunState(loaded.data)) return null;
  if (loaded.data.phase === 'summary') return null;
  const s = loaded.data;
  return {
    runId: s.runId,
    seed: s.seed,
    act: s.act,
    floor: s.floor,
    phase: s.phase,
    gold: s.gold,
    rehearsalPoints: s.rehearsalPoints,
    deckSize: s.deckCardIds.length,
    relicCount: s.relicIds.length,
    updatedAt: s.updatedAt,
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

  /** 从房间级存档（含自动防坏档回退）恢复对局 */
  static resume(storage: StorageAdapter): { controller: RunController; recoveredFromBackup: boolean } | null {
    const loaded = loadRoomSnapshot<RunState>(storage);
    if (!loaded.data || !isValidRunState(loaded.data)) return null;
    if (loaded.data.phase === 'summary') return null;

    const controller = new RunController(loaded.data, storage);
    controller.replay.record('RUN_RESUME', {
      phase: loaded.data.phase,
      floor: loaded.data.floor,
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

    const nextPhase = nodeKindToRunPhase(node.kind);
    const enemyId = resolveNodeEnemyId(node.kind, this.state.map);
    this.transitionTo(nextPhase, {
      floor: node.floor,
      room: { nodeId: node.id, nodeKind: node.kind, enemyId },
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

  addCardToDeck(cardId: string): void {
    if (!CARD_BY_ID.has(cardId)) {
      throw new Error(`Unknown card id: ${cardId}`);
    }
    this.state.deckCardIds.push(cardId);
    this.state.stats.cardsAdded += 1;
  }

  removeCardFromDeck(deckIndex: number): string | null {
    if (deckIndex < 0 || deckIndex >= this.state.deckCardIds.length) return null;
    const [removed] = this.state.deckCardIds.splice(deckIndex, 1);
    if (removed) {
      this.state.stats.cardsRemoved += 1;
      return removed;
    }
    return null;
  }

  /** 消耗排练点升级角色；升至 LV1 时自动将角色初始卡加入主牌组 */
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
        this.addCardToDeck(def.starterCardId);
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
