/**
 * V5.0 全局 RunState 状态机与房间级自动存档/SL 控制器
 * 纯逻辑层：通过 StorageAdapter 注入持久化介质，严禁直接访问浏览器 API。
 */
import { CARD_BY_ID } from '../content/catalog';
import { ReplayRecorder } from '../core/replay';
import { MultiStreamRng } from '../core/rng';
import { clearRoomSnapshots, loadRoomSnapshot, saveRoomSnapshot, type StorageAdapter } from '../core/save';
import { openCharPack, recruitMemberFromCharPack } from './char-pack';
import { resolveMapNodeEntry } from './event';
import { generateActMap, getSelectableNodeIds } from './map-gen';
import { markMetaAct1BossReached } from './meta-progress';
import { addMemberStarPoints } from './member-roster';
import { onRelicAcquired, onRelicDeckCardRemoved } from './relic-hooks-extra';
import {
  recordHistoryCardAdded, recordHistoryCardRemoved, recordHistoryGoldDelta,
  recordHistoryRehearsalDelta, recordHistoryRelicAdded, startNodeHistoryEntry,
} from './run-history';
import {
  allocateRunCardInstance, createDefaultEventPity, createInitialRunState,
  inspectSavedRun, isValidRunState, migrateAndValidateRunState, type CreateRunCardOptions,
} from './run-migration';
import {
  ALLOWED_RUN_TRANSITIONS, canTransitionRunPhase, MEMBER_UPGRADE_COSTS, RUN_PHASE_LABELS,
  type CreateRunOptions, type RunCardInstance, type RunMapNode, type RunPhase,
  type RunRoomPayload, type RunState,
} from './run-types';
import { applyStarterBlessingImmediate, initRunStarterBlessing } from './starter-blessings';
import { rerollStarterSrPack } from './starter-pack';

export { ALLOWED_RUN_TRANSITIONS, canTransitionRunPhase, createDefaultEventPity, createInitialRunState, inspectSavedRun, isValidRunState, MEMBER_UPGRADE_COSTS, RUN_PHASE_LABELS };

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
    initRunStarterBlessing(controller, storage, options);
    controller.replay.record('RUN_START', { seed: state.seed, act: state.act, devMode: state.devMode });
    controller.saveCheckpoint('RUN_START');
    return controller;
  }

  static resume(storage: StorageAdapter): { controller: RunController; recoveredFromBackup: boolean } | null {
    const loaded = loadRoomSnapshot<unknown>(storage);
    const migrated = loaded.data ? migrateAndValidateRunState(loaded.data) : null;
    if (!migrated || migrated.phase === 'summary') return null;
    const controller = new RunController(migrated, storage);
    controller.replay.record('RUN_RESUME', { phase: migrated.phase, floor: migrated.floor, recoveredFromBackup: loaded.recoveredFromBackup });
    return { controller, recoveredFromBackup: loaded.recoveredFromBackup };
  }

  saveCheckpoint(reason = 'CHECKPOINT'): void {
    this.state.rngSnapshot = this.rng.snapshot();
    this.state.updatedAt = new Date().toISOString();
    saveRoomSnapshot(this.storage, this.state, this.state.updatedAt);
    this.replay.record('SAVE_CHECKPOINT', { reason, phase: this.state.phase, floor: this.state.floor });
  }

  pickStarterBlessing(blessingId: string): { ok: boolean; reason?: string; summary: string } {
    const res = applyStarterBlessingImmediate(this, blessingId);
    if (res.ok) this.saveCheckpoint('PICK_STARTER_BLESSING');
    return res;
  }

  markAct1BossReached(): void {
    markMetaAct1BossReached(this.storage);
  }

  openStarterCharPack(): boolean {
    const pack = this.state.starterCharPack;
    if (!pack || !openCharPack(pack)) return false;
    this.saveCheckpoint('OPEN_STARTER_CHAR_PACK');
    return true;
  }

  rerollStarterCharPack(): { ok: boolean; reason?: string; rerollsRemaining?: number } {
    const pack = this.state.starterCharPack;
    if (!pack) return { ok: false, reason: '当前没有开局新手招募包' };
    const res = rerollStarterSrPack(pack, this.rng.stream('band'));
    if (!res.ok) return { ok: false, reason: res.reason };
    this.saveCheckpoint('REROLL_STARTER_CHAR_PACK');
    return { ok: true, rerollsRemaining: res.rerollsRemaining };
  }

  pickStarterMember(memberDefId: string): { ok: boolean; reason?: string; summary?: string } {
    const pack = this.state.starterCharPack;
    if (!pack) return { ok: false, reason: '当前没有开局新手招募包' };
    if (!pack.opened) openCharPack(pack);
    const res = recruitMemberFromCharPack(this, pack, memberDefId);
    if (!res.ok) return { ok: false, reason: res.reason };
    this.saveCheckpoint('PICK_STARTER_MEMBER');
    return { ok: true, summary: res.summary };
  }

  /** 计算商店商品折后/涨价后的实际售价 */
  getShopPrice(basePrice: number): number {
    const mult = this.state.shopPriceMultiplier > 0 ? this.state.shopPriceMultiplier : 1;
    return Math.round(basePrice * mult);
  }

  /** 乘算提高后续商店价格倍率（如高利贷事件 ×1.25） */
  multiplyShopPrices(factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    this.state.shopPriceMultiplier = Number(((this.state.shopPriceMultiplier || 1) * factor).toFixed(4));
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

    // 兜底：若调用方绕过 depart 界面直接进地图且新手包/祝福未选，自动选首槽确保完整开局
    if (prevPhase === 'depart' && nextPhase === 'map') {
      if (this.state.starterBlessingOffer && !this.state.starterBlessingOffer.resolved && this.state.starterBlessingOffer.optionIds[0]) {
        this.pickStarterBlessing(this.state.starterBlessingOffer.optionIds[0]);
      }
      if (this.state.members.length < 5 && this.state.starterCharPack?.options[0]) {
        this.pickStarterMember(this.state.starterCharPack.options[0].memberDefId);
      }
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
      this.state.seenEnemyIds,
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
        if (entry.enemyId) {
          const prevSeen = state.seenEnemyIds ?? [];
          state.seenEnemyIds = [...prevSeen.filter((id) => id !== entry.enemyId), entry.enemyId];
        }
        if (state.act === 1 && (node.floor === 10 || node.kind === 'boss')) {
          markMetaAct1BossReached(this.storage);
        }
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
    this.state.rehearsalPoints += Math.floor(amount);
    if (this.state.floor > 0) recordHistoryRehearsalDelta(this.state, Math.floor(amount));
  }

  /** V5.2 消耗局外体力（如战斗超时续打 1 回合） */
  consumeStamina(amount = 1): boolean {
    const cost = Math.max(1, Math.floor(amount));
    if (this.state.stamina < cost) return false;
    this.state.stamina -= cost;
    return true;
  }

  /** V5.2 恢复局外体力（不超过 maxStamina，返回实际恢复点数） */
  restoreStamina(amount = 1): number {
    const add = Math.max(0, Math.floor(amount));
    const before = this.state.stamina;
    this.state.stamina = Math.min(this.state.maxStamina, before + add);
    return this.state.stamina - before;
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

  removeCardFromDeck(deckIndex: number, opts?: { triggerRelics?: boolean }): RunCardInstance | null {
    if (deckIndex < 0 || deckIndex >= this.state.deck.length) return null;
    const [removed] = this.state.deck.splice(deckIndex, 1);
    if (!removed) return null;
    this.state.stats.cardsRemoved += 1;
    if (this.state.floor > 0) recordHistoryCardRemoved(this.state, removed.defId);
    if (opts?.triggerRelics !== false) onRelicDeckCardRemoved(this);
    return removed;
  }

  removeCardByUid(uid: string): RunCardInstance | null {
    const idx = this.state.deck.findIndex((c) => c.uid === uid);
    return idx >= 0 ? this.removeCardFromDeck(idx) : null;
  }

  /** 移除主牌组中所有属于指定 defId 列表的绑定卡牌（角色替换离队时调用） */
  removeCardsByDefIds(defIds: readonly string[]): RunCardInstance[] {
    const idSet = new Set(defIds);
    const removed: RunCardInstance[] = [];
    for (let i = this.state.deck.length - 1; i >= 0; i -= 1) {
      if (idSet.has(this.state.deck[i]!.defId)) {
        const card = this.removeCardFromDeck(i, { triggerRelics: false });
        if (card) removed.push(card);
      }
    }
    return removed;
  }

  getDeckCardIds(): string[] {
    return this.state.deck.map((c) => c.defId);
  }

  /** 兼容方法：供过渡期调用直接增加 1 点升星进度 */
  upgradeMember(memberDefId: string): { ok: boolean; reason?: string; newLevel?: 1 | 2 | 3 } {
    const res = addMemberStarPoints(this, memberDefId, 1);
    return { ok: res.ok, reason: res.reason, newLevel: res.newStar };
  }

  addRelic(relicId: string): void {
    if (!this.state.relicIds.includes(relicId)) {
      this.state.relicIds.push(relicId);
      if (this.state.floor > 0) recordHistoryRelicAdded(this.state, relicId);
      onRelicAcquired(this, relicId);
    }
  }

  /** 消耗或移除指定遗物（如奇迹安可券） */
  removeRelic(relicId: string): boolean {
    const idx = this.state.relicIds.indexOf(relicId);
    if (idx < 0) return false;
    this.state.relicIds.splice(idx, 1);
    return true;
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
