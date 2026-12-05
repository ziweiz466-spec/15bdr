/**
 * 排练室房间纯逻辑（P2-1f）
 * - 主休整二选一：获得 +2 排练点 vs 永久移除主牌组 1 张牌（不计入商店递增删牌次数）
 * - 排练点分配：LV0→1（1 点，解锁被动与角色初始卡）、LV1→2（2 点，解锁 LV2 专属池并触发 4 抽 3 三选一）、LV2→3（3 点，质变被动与 LV3 稀有专属池）
 * - 全部操作幂等并触发房间级自动存档，支持刷新 SL 无损恢复
 */
import { CARD_BY_ID, MEMBER_BY_ID, MEMBER_STARTER_CARD_COPIES, PHASE1_CARDS } from '../content/catalog';
import type { CardDef } from '../content/types';
import { recordHistoryCardAdded, recordHistoryNote, syncHistorySnapshot } from './run-history';
import { allocateRunCardInstance } from './run-migration';
import { MEMBER_UPGRADE_COSTS, type RunController } from './run-state';
import type { RehearsalLv2Choice, RehearsalPayload, RunState } from './run-types';

export const REHEARSAL_GAIN_POINTS = 2;
export const MIN_DECK_SIZE_FOR_REMOVE = 1;

export interface RehearsalUpgradeResult {
  ok: boolean;
  reason?: string;
  newLevel?: 1 | 2 | 3;
  costSpent?: number;
  addedStarterCardId?: string;
  addedStarterCardCount?: number;
  lv2Choice?: RehearsalLv2Choice | null;
}

export function getActiveRehearsal(state: RunState): RehearsalPayload | null {
  if (state.phase !== 'rehearsal') return null;
  return state.currentRoom?.rehearsal ?? null;
}

/** 初始化或读取当前排练室载荷（首次进入时锁定房间状态并落盘） */
export function ensureRehearsalRoom(run: RunController): RehearsalPayload | null {
  if (run.state.phase !== 'rehearsal') return null;
  const existing = run.state.currentRoom?.rehearsal;
  if (existing) return existing;

  const rehearsal: RehearsalPayload = {
    nodeKind: run.state.currentRoom?.nodeKind ?? 'rehearsal',
    primaryAction: null,
    pointsGained: 0,
    removedCardId: null,
    pendingLv2Choice: null,
  };

  run.state.currentRoom = {
    ...(run.state.currentRoom ?? { nodeKind: 'rehearsal' }),
    rehearsal,
  };
  run.saveCheckpoint('INIT_REHEARSAL');
  return rehearsal;
}

/** 选择主休整行动 A：获得 +2 排练点（幂等） */
export function claimRehearsalPoints(run: RunController): { ok: boolean; reason?: string; points: number } {
  const room = ensureRehearsalRoom(run);
  if (!room) return { ok: false, reason: '当前不在排练室', points: 0 };
  if (room.primaryAction !== null) {
    return { ok: false, reason: '本排练室主休整行动已完成', points: 0 };
  }

  room.primaryAction = 'gain_points';
  room.pointsGained = REHEARSAL_GAIN_POINTS;
  run.addRehearsalPoints(REHEARSAL_GAIN_POINTS);
  recordHistoryNote(run.state, `主休整：专注排练 +${REHEARSAL_GAIN_POINTS} 排练点`, room.nodeKind);
  run.saveCheckpoint('REHEARSAL_GAIN_POINTS');
  return { ok: true, points: REHEARSAL_GAIN_POINTS };
}

/** 选择主休整行动 B：永久移除主牌组 1 张牌（免费，不影响乐器行删牌递增计数） */
export function removeCardAtRehearsal(
  run: RunController,
  deckIndex: number,
): { ok: boolean; reason?: string; removedCardId?: string } {
  const room = ensureRehearsalRoom(run);
  if (!room) return { ok: false, reason: '当前不在排练室' };
  if (room.primaryAction !== null) {
    return { ok: false, reason: '本排练室主休整行动已完成' };
  }
  if (run.state.deck.length <= MIN_DECK_SIZE_FOR_REMOVE) {
    return { ok: false, reason: `主牌组至少需保留 ${MIN_DECK_SIZE_FOR_REMOVE} 张卡牌` };
  }

  const removed = run.removeCardFromDeck(deckIndex);
  if (!removed) {
    return { ok: false, reason: '无效的卡牌位置' };
  }

  room.primaryAction = 'remove_card';
  room.removedCardId = removed.defId;
  const cardName = CARD_BY_ID.get(removed.defId)?.name ?? removed.defId;
  recordHistoryNote(run.state, `主休整：免费移除【${cardName}】`, room.nodeKind);
  run.saveCheckpoint('REHEARSAL_REMOVE_CARD');
  return { ok: true, removedCardId: removed.defId };
}

/** 获取指定角色在 LV2 解锁的专属卡牌（用于 4 抽 3 三选一） */
export function getMemberLv2ExclusiveCards(
  memberDefId: string,
  cardPool: readonly CardDef[] = PHASE1_CARDS,
): CardDef[] {
  return cardPool.filter((card) => {
    if (card.ownerMemberId !== memberDefId) return false;
    if (card.rarity !== 'common' && card.rarity !== 'uncommon' && card.rarity !== 'rare') return false;
    const req = card.unlockLevel ?? (card.rarity === 'rare' ? 3 : 2);
    return req === 2;
  });
}

/** 分配排练点提升角色等级（可在排练室随时使用当前持有的排练点） */
export function allocateRehearsalUpgrade(
  run: RunController,
  memberDefId: string,
  cardPool: readonly CardDef[] = PHASE1_CARDS,
): RehearsalUpgradeResult {
  const room = getActiveRehearsal(run.state);
  if (room?.pendingLv2Choice) {
    return { ok: false, reason: '请先完成当前的 LV2 专属卡牌三选一' };
  }

  const member = run.state.members.find((m) => m.defId === memberDefId);
  if (!member) return { ok: false, reason: '未找到该角色' };
  if (member.level === 3) return { ok: false, reason: '该角色已达满级 LV3' };

  const costSpent = MEMBER_UPGRADE_COSTS[member.level];
  const res = run.upgradeMember(memberDefId);
  if (!res.ok || !res.newLevel) {
    return { ok: false, reason: res.reason };
  }

  const def = MEMBER_BY_ID.get(memberDefId);
  const addedStarterCardId = res.newLevel === 1 ? def?.starterCardId : undefined;
  const addedStarterCardCount = res.newLevel === 1 && addedStarterCardId ? MEMBER_STARTER_CARD_COPIES : undefined;
  recordHistoryNote(
    run.state,
    `排练升级：${def?.name ?? memberDefId} 升至 LV${res.newLevel}（-${costSpent} 排练点）`,
    room?.nodeKind ?? 'rehearsal',
  );

  let lv2Choice: RehearsalLv2Choice | null = null;
  if (res.newLevel === 2) {
    const lv2Pool = getMemberLv2ExclusiveCards(memberDefId, cardPool);
    if (lv2Pool.length > 0) {
      const shuffled = run.rng.stream('rehearsal').shuffle(lv2Pool);
      const candidateCardIds = shuffled.slice(0, 3).map((c) => c.id);
      lv2Choice = {
        memberDefId,
        candidateCardIds,
        pickedCardId: null,
        skipped: false,
      };
      if (room) {
        room.pendingLv2Choice = lv2Choice;
      }
    }
  }

  run.saveCheckpoint('REHEARSAL_UPGRADE_MEMBER');
  return {
    ok: true,
    newLevel: res.newLevel,
    costSpent,
    addedStarterCardId,
    addedStarterCardCount,
    lv2Choice,
  };
}

/** 完成 LV2 升阶时的专属卡牌三选一 */
export function pickLv2ExclusiveCard(
  run: RunController,
  cardId: string,
  cardPool?: readonly CardDef[],
): { ok: boolean; reason?: string } {
  const room = ensureRehearsalRoom(run);
  const choice = room?.pendingLv2Choice;
  if (!room || !choice) {
    return { ok: false, reason: '当前没有待处理的 LV2 专属三选一' };
  }
  if (!choice.candidateCardIds.includes(cardId)) {
    return { ok: false, reason: '无效的专属卡牌选项' };
  }

  if (cardPool && !cardPool.some((c) => c.id === cardId)) {
    return { ok: false, reason: '卡牌不在当前卡池中' };
  }

  if (cardPool) {
    run.state.deck.push(
      allocateRunCardInstance(run.state, cardId, {
        origin: 'rehearsal_lv2',
        acquiredFloor: run.state.floor,
      }),
    );
    run.state.stats.cardsAdded += 1;
    if (run.state.floor > 0) recordHistoryCardAdded(run.state, cardId, room.nodeKind);
  } else {
    run.addCardToDeck(cardId, { origin: 'rehearsal_lv2', acquiredFloor: run.state.floor });
  }
  const pickedName = cardPool?.find((c) => c.id === cardId)?.name ?? CARD_BY_ID.get(cardId)?.name ?? cardId;
  recordHistoryNote(run.state, `LV2 专属三选一：选取【${pickedName}】`, room.nodeKind);
  room.pendingLv2Choice = null;
  run.saveCheckpoint('REHEARSAL_PICK_LV2_CARD');
  return { ok: true };
}

/** 跳过 LV2 升阶时的专属卡牌三选一 */
export function skipLv2ExclusiveCard(run: RunController): { ok: boolean; reason?: string } {
  const room = ensureRehearsalRoom(run);
  if (!room?.pendingLv2Choice) {
    return { ok: false, reason: '当前没有待处理的 LV2 专属三选一' };
  }

  recordHistoryNote(run.state, 'LV2 专属三选一：跳过', room.nodeKind);
  room.pendingLv2Choice = null;
  run.saveCheckpoint('REHEARSAL_SKIP_LV2_CARD');
  return { ok: true };
}

/** 离开排练室并返回路线图 */
export function leaveRehearsalRoom(run: RunController): void {
  const room = ensureRehearsalRoom(run);
  if (room) {
    room.pendingLv2Choice = null;
  }
  run.transitionTo('map', { room: null, mutate: (state) => syncHistorySnapshot(state) });
}
