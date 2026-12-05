/**
 * 全局 RunState 状态机与房间级自动存档/SL 控制器
 * 纯逻辑层：通过 StorageAdapter 注入持久化介质，严禁直接访问浏览器 API。
 */
import { CARD_BY_ID, MEMBER_BY_ID, MEMBER_STARTER_CARD_COPIES } from '../content/catalog';
import { ReplayRecorder } from '../core/replay';
import { MultiStreamRng } from '../core/rng';
import { clearRoomSnapshots, loadRoomSnapshot, saveRoomSnapshot, type StorageAdapter } from '../core/save';
import { resolveMapNodeEntry } from './event';
import { generateActMap, getSelectableNodeIds } from './map-gen';
import { getRelicMemberLv2PlusTeamPermBonus } from './relics';
import {
  recordHistoryCardAdded,
  recordHistoryCardRemoved,
  recordHistoryGoldDelta,
  recordHistoryMemberUpgrade,
  recordHistoryRehearsalDelta,
  recordHistoryRelicAdded,
  startNodeHistoryEntry,
} from './run-history';
import {
  allocateRunCardInstance,
  createDefaultEventPity,
  createInitialRunState,
  inspectSavedRun,
  isValidRunState,
  migrateAndValidateRunState,
  type CreateRunCardOptions,
} from './run-migration';
import {
  ALLOWED_RUN_TRANSITIONS,
  canTransitionRunPhase,
  MEMBER_UPGRADE_COSTS,
  RUN_PHASE_LABELS,
  type CreateRunOptions,
  type RunCardInstance,
  type RunMapNode,
  type RunPhase,
  type RunRoomPayload,
  type RunState,
} from './run-types';

export {
  ALLOWED_RUN_TRANSITIONS,
  canTransitionRunPhase,
  createDefaultEventPity,
  createInitialRunState,
  inspectSavedRun,
  isValidRunState,
  MEMBER_UPGRADE_COSTS,
  RUN_PHASE_LABELS,
};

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
      node.floor,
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
        if (
          state.relicIds.includes('relic_konbini_stamp') &&
          (entry.targetKind === 'shop' || entry.targetKind === 'event')
        ) {
          state.relicCounters = state.relicCounters ?? {};
          state.relicCounters.konbiniStamps = (state.relicCounters.konbiniStamps ?? 0) + 1;
        }
        startNodeHistoryEntry(state, {
          nodeId: node.id,
          nodeKind: entry.targetKind,
          floor: node.floor,
          fromQuestionMark: entry.fromQuestionMark,
        });
      },
    });
    return node;
  }

  addGold(amount: number): void {
    if (amount <= 0) return;
    this.state.gold += amount;
    this.state.stats.goldEarned += amount;
    if (this.state.floor > 0) recordHistoryGoldDelta(this.state, amount);
  }

  spendGold(amount: number): boolean {
    if (amount < 0 || this.state.gold < amount) return false;
    this.state.gold -= amount;
    if (amount > 0 && this.state.floor > 0) recordHistoryGoldDelta(this.state, -amount);
    return true;
  }

  addRehearsalPoints(amount: number): void {
    if (amount <= 0) return;
    this.state.rehearsalPoints += amount;
    if (this.state.floor > 0) recordHistoryRehearsalDelta(this.state, amount);
  }

  addCardToDeck(cardId: string, opts?: CreateRunCardOptions): RunCardInstance {
    if (!CARD_BY_ID.has(cardId)) throw new Error(`Unknown card id: ${cardId}`);
    const instance = allocateRunCardInstance(this.state, cardId, {
      acquiredFloor: this.state.floor,
      ...opts,
    });
    this.state.deck.push(instance);
    this.state.stats.cardsAdded += 1;
    if (this.state.floor > 0) recordHistoryCardAdded(this.state, cardId);
    return instance;
  }

  removeCardFromDeck(deckIndex: number): RunCardInstance | null {
    if (deckIndex < 0 || deckIndex >= this.state.deck.length) return null;
    const [removed] = this.state.deck.splice(deckIndex, 1);
    if (!removed) return null;
    this.state.stats.cardsRemoved += 1;
    if (this.state.floor > 0) recordHistoryCardRemoved(this.state, removed.defId);
    return removed;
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

    const fromLevel = member.level;
    const cost = MEMBER_UPGRADE_COSTS[fromLevel];
    if (this.state.rehearsalPoints < cost) {
      return { ok: false, reason: `排练点不足（需要 ${cost} 点）` };
    }

    this.state.rehearsalPoints -= cost;
    member.level = (fromLevel + 1) as 1 | 2 | 3;
    if (this.state.floor > 0) {
      recordHistoryMemberUpgrade(this.state, {
        memberDefId,
        fromLevel,
        toLevel: member.level,
        cost,
      });
    }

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
    } else if (member.level >= 2) {
      const teamBonus = getRelicMemberLv2PlusTeamPermBonus(this.state.relicIds);
      if (teamBonus > 0) {
        for (const m of this.state.members) {
          m.permBaseScoreBonus = (m.permBaseScoreBonus ?? 0) + teamBonus;
        }
      }
    }
    return { ok: true, newLevel: member.level };
  }

  addRelic(relicId: string): void {
    if (!this.state.relicIds.includes(relicId)) {
      this.state.relicIds.push(relicId);
      if (this.state.floor > 0) recordHistoryRelicAdded(this.state, relicId);
    }
  }

  /** 按战斗结束时的 1–5 号位顺序同步全局阵容站位（仅当输入是当前阵容的合法全排列时生效） */
  syncMemberOrder(orderedDefIds: readonly string[]): boolean {
    if (orderedDefIds.length !== this.state.members.length) return false;
    const byId = new Map(this.state.members.map((m) => [m.defId, m]));
    const seen = new Set<string>();
    for (const defId of orderedDefIds) {
      if (!byId.has(defId) || seen.has(defId)) return false;
      seen.add(defId);
    }
    orderedDefIds.forEach((defId, idx) => {
      const m = byId.get(defId);
      if (m) m.slotIndex = idx;
    });
    this.state.members.sort((a, b) => a.slotIndex - b.slotIndex);
    return true;
  }

  /** 结束或放弃当前演出，清除可继续存档 */
  clearSavedRun(): void {
    clearRoomSnapshots(this.storage);
    this.replay.record('RUN_CLEAR_SAVE');
  }
}
