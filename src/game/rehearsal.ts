/**
 * D-026 排练室节点重定位（纯成员成长 3 选 1，绝不提供删牌与工艺附魔）+ 非战斗 HUD 随时排练升级纯逻辑
 * 严禁依赖 DOM 或浏览器 API；全部操作幂等并自动写入房间级存档。
 */
import { CARD_BY_ID, MEMBER_BY_ID, MEMBER_STARTER_CARD_COPIES, PHASE1_CARDS } from '../content/catalog';
import type { CardDef } from '../content/types';
import { recordHistoryCardAdded, recordHistoryNote, syncHistorySnapshot } from './run-history';
import { allocateRunCardInstance } from './run-migration';
import { MEMBER_UPGRADE_COSTS, type RunController } from './run-state';
import type { RehearsalLv2Choice, RehearsalPayload, RunState } from './run-types';

export const REHEARSAL_GAIN_POINTS = 2;
export const REHEARSAL_MEMBER_BASE_BUFF = 4;
export const REHEARSAL_FALLBACK_GOLD = 20;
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

export function ensureRehearsalRoom(run: RunController): RehearsalPayload | null {
  if (run.state.phase !== 'rehearsal') return null;
  const existing = run.state.currentRoom?.rehearsal;
  if (existing) return existing;

  const rehearsal: RehearsalPayload = {
    nodeKind: run.state.currentRoom?.nodeKind ?? 'rehearsal',
    primaryAction: null,
    pointsGained: 0,
    removedCardId: null,
    buffedMemberId: null,
    pendingExclusiveChoice: null,
    pendingLv2Choice: null,
  };
  run.state.currentRoom = { ...(run.state.currentRoom ?? { nodeKind: 'rehearsal' }), rehearsal };
  run.saveCheckpoint('INIT_REHEARSAL');
  return rehearsal;
}

/** 排练室选项 ①：高强度合奏（+2 排练点） */
export function claimRehearsalPoints(run: RunController): { ok: boolean; reason?: string; points: number } {
  const room = ensureRehearsalRoom(run);
  if (!room) return { ok: false, reason: '当前不在排练室', points: 0 };
  if (room.primaryAction !== null) return { ok: false, reason: '本排练室主休整行动已完成', points: 0 };

  room.primaryAction = 'gain_points';
  room.pointsGained = REHEARSAL_GAIN_POINTS;
  run.addRehearsalPoints(REHEARSAL_GAIN_POINTS);
  recordHistoryNote(run.state, `排练室·高强度合奏：+${REHEARSAL_GAIN_POINTS} 排练点`, room.nodeKind);
  run.saveCheckpoint('REHEARSAL_GAIN_POINTS');
  return { ok: true, points: REHEARSAL_GAIN_POINTS };
}

/** 排练室选项 ②：基本功打磨（选择 1 名成员，本局永久基础分 +4） */
export function buffMemberBaseScoreAtRehearsal(
  run: RunController,
  memberDefId: string,
): { ok: boolean; reason?: string; memberName?: string; bonus?: number } {
  const room = ensureRehearsalRoom(run);
  if (!room) return { ok: false, reason: '当前不在排练室' };
  if (room.primaryAction !== null) return { ok: false, reason: '本排练室主休整行动已完成' };
  const member = run.state.members.find((m) => m.defId === memberDefId);
  if (!member) return { ok: false, reason: '未找到指定成员' };

  member.permBaseScoreBonus = (member.permBaseScoreBonus ?? 0) + REHEARSAL_MEMBER_BASE_BUFF;
  room.primaryAction = 'member_base_buff';
  room.buffedMemberId = memberDefId;
  const memberName = MEMBER_BY_ID.get(memberDefId)?.name ?? memberDefId;
  recordHistoryNote(run.state, `排练室·基本功打磨：${memberName} 永久基础分 +${REHEARSAL_MEMBER_BASE_BUFF}`, room.nodeKind);
  run.saveCheckpoint('REHEARSAL_MEMBER_BASE_BUFF');
  return { ok: true, memberName, bonus: REHEARSAL_MEMBER_BASE_BUFF };
}

/** 获取当前已解锁 LV1+ 成员的专属卡候选池 */
export function getUnlockedMemberExclusiveCardsForRehearsal(
  state: Pick<RunState, 'members'>,
  cardPool: readonly CardDef[] = PHASE1_CARDS,
): CardDef[] {
  const unlockedIds = new Set(state.members.filter((m) => m.level >= 1).map((m) => m.defId));
  if (unlockedIds.size === 0) return [];
  return cardPool.filter((c) => Boolean(c.ownerMemberId && unlockedIds.has(c.ownerMemberId)));
}

/** 排练室选项 ③：专属曲目排练（从 LV1+ 成员专属池 3 选 1；若全员 LV0 则改为 +1 排练点 + 20 金币） */
export function startRehearsalExclusiveChoice(
  run: RunController,
  cardPool: readonly CardDef[] = PHASE1_CARDS,
): { ok: boolean; reason?: string; fallbackGranted?: boolean; candidateCardIds?: string[] } {
  const room = ensureRehearsalRoom(run);
  if (!room) return { ok: false, reason: '当前不在排练室' };
  if (room.primaryAction !== null) return { ok: false, reason: '本排练室主休整行动已完成' };

  const pool = getUnlockedMemberExclusiveCardsForRehearsal(run.state, cardPool);
  if (pool.length === 0) {
    room.primaryAction = 'exclusive_card';
    room.pointsGained = 1;
    run.addRehearsalPoints(1);
    run.addGold(REHEARSAL_FALLBACK_GOLD);
    recordHistoryNote(run.state, `排练室·热身合奏（全员LV0保底）：+1 排练点 + ${REHEARSAL_FALLBACK_GOLD} 金币`, room.nodeKind);
    run.saveCheckpoint('REHEARSAL_EXCLUSIVE_FALLBACK');
    return { ok: true, fallbackGranted: true };
  }

  const candidateCardIds = run.rng.stream('rehearsal').shuffle(pool).slice(0, 3).map((c) => c.id);
  room.primaryAction = 'exclusive_card';
  room.pendingExclusiveChoice = { candidateCardIds, pickedCardId: null, skipped: false };
  run.saveCheckpoint('REHEARSAL_START_EXCLUSIVE');
  return { ok: true, candidateCardIds };
}

export function pickRehearsalExclusiveCard(run: RunController, cardId: string): { ok: boolean; reason?: string } {
  const room = ensureRehearsalRoom(run);
  const choice = room?.pendingExclusiveChoice;
  if (!room || !choice) return { ok: false, reason: '当前没有待选专属曲目' };
  if (!choice.candidateCardIds.includes(cardId)) return { ok: false, reason: '无效的专属卡选项' };

  run.addCardToDeck(cardId, { origin: 'rehearsal_lv2', acquiredFloor: run.state.floor });
  choice.pickedCardId = cardId;
  room.pendingExclusiveChoice = null;
  const name = CARD_BY_ID.get(cardId)?.name ?? cardId;
  recordHistoryNote(run.state, `排练室·专属曲目：加入【${name}】`, room.nodeKind);
  run.saveCheckpoint('REHEARSAL_PICK_EXCLUSIVE');
  return { ok: true };
}

export function skipRehearsalExclusiveCard(run: RunController): { ok: boolean } {
  const room = ensureRehearsalRoom(run);
  if (!room?.pendingExclusiveChoice) return { ok: false };
  room.pendingExclusiveChoice = null;
  run.saveCheckpoint('REHEARSAL_SKIP_EXCLUSIVE');
  return { ok: true };
}

export function getMemberLv2ExclusiveCards(memberDefId: string, cardPool: readonly CardDef[] = PHASE1_CARDS): CardDef[] {
  return cardPool.filter((card) => {
    if (card.ownerMemberId !== memberDefId) return false;
    if (card.rarity !== 'common' && card.rarity !== 'uncommon' && card.rarity !== 'rare') return false;
    const req = card.unlockLevel ?? (card.rarity === 'rare' ? 3 : 2);
    return req === 2;
  });
}

function getActivePendingLv2(state: RunState): RehearsalLv2Choice | null {
  return getActiveRehearsal(state)?.pendingLv2Choice ?? state.pendingGlobalLv2Choice ?? null;
}

/** 分配排练点提升角色等级（支持排练室内与非战斗任意界面 HUD 随时点击升星！） */
export function allocateRehearsalUpgrade(
  run: RunController,
  memberDefId: string,
  cardPool: readonly CardDef[] = PHASE1_CARDS,
): RehearsalUpgradeResult {
  if (run.state.phase === 'battle') return { ok: false, reason: '战斗中无法分配排练点' };
  if (getActivePendingLv2(run.state)) return { ok: false, reason: '请先完成当前的 LV2 专属卡牌三选一' };

  const member = run.state.members.find((m) => m.defId === memberDefId);
  if (!member) return { ok: false, reason: '未找到该角色' };
  if (member.level === 3) return { ok: false, reason: '该角色已达满级 LV3' };

  const costSpent = MEMBER_UPGRADE_COSTS[member.level];
  const res = run.upgradeMember(memberDefId);
  if (!res.ok || !res.newLevel) return { ok: false, reason: res.reason };

  const room = getActiveRehearsal(run.state);
  const def = MEMBER_BY_ID.get(memberDefId);
  const addedStarterCardId = res.newLevel === 1 ? def?.starterCardId : undefined;
  const addedStarterCardCount = res.newLevel === 1 && addedStarterCardId ? MEMBER_STARTER_CARD_COPIES : undefined;
  recordHistoryNote(
    run.state,
    `排练升级：${def?.name ?? memberDefId} 升至 LV${res.newLevel}（-${costSpent} 排练点）`,
    room?.nodeKind ?? run.state.currentRoom?.nodeKind,
  );

  let lv2Choice: RehearsalLv2Choice | null = null;
  if (res.newLevel === 2) {
    const lv2Pool = getMemberLv2ExclusiveCards(memberDefId, cardPool);
    if (lv2Pool.length > 0) {
      const candidateCardIds = run.rng.stream('rehearsal').shuffle(lv2Pool).slice(0, 3).map((c) => c.id);
      lv2Choice = { memberDefId, candidateCardIds, pickedCardId: null, skipped: false };
      if (room) room.pendingLv2Choice = lv2Choice;
      else run.state.pendingGlobalLv2Choice = lv2Choice;
    }
  }

  run.saveCheckpoint('REHEARSAL_UPGRADE_MEMBER');
  return { ok: true, newLevel: res.newLevel, costSpent, addedStarterCardId, addedStarterCardCount, lv2Choice };
}

export function pickLv2ExclusiveCard(
  run: RunController,
  cardId: string,
  cardPool?: readonly CardDef[],
): { ok: boolean; reason?: string } {
  const room = getActiveRehearsal(run.state);
  const choice = room?.pendingLv2Choice ?? run.state.pendingGlobalLv2Choice ?? null;
  if (!choice) return { ok: false, reason: '当前没有待处理的 LV2 专属三选一' };
  if (!choice.candidateCardIds.includes(cardId)) return { ok: false, reason: '无效的专属卡牌选项' };
  if (cardPool && !cardPool.some((c) => c.id === cardId)) return { ok: false, reason: '卡牌不在当前卡池中' };

  if (cardPool) {
    run.state.deck.push(allocateRunCardInstance(run.state, cardId, { origin: 'rehearsal_lv2', acquiredFloor: run.state.floor }));
    run.state.stats.cardsAdded += 1;
    if (run.state.floor > 0) recordHistoryCardAdded(run.state, cardId, room?.nodeKind);
  } else {
    run.addCardToDeck(cardId, { origin: 'rehearsal_lv2', acquiredFloor: run.state.floor });
  }
  const pickedName = cardPool?.find((c) => c.id === cardId)?.name ?? CARD_BY_ID.get(cardId)?.name ?? cardId;
  recordHistoryNote(run.state, `LV2 专属三选一：选取【${pickedName}】`, room?.nodeKind);
  if (room?.pendingLv2Choice) room.pendingLv2Choice = null;
  else run.state.pendingGlobalLv2Choice = null;
  run.saveCheckpoint('REHEARSAL_PICK_LV2_CARD');
  return { ok: true };
}

export function skipLv2ExclusiveCard(run: RunController): { ok: boolean; reason?: string } {
  const room = getActiveRehearsal(run.state);
  const hasChoice = Boolean(room?.pendingLv2Choice || run.state.pendingGlobalLv2Choice);
  if (!hasChoice) return { ok: false, reason: '当前没有待处理的 LV2 专属三选一' };
  recordHistoryNote(run.state, 'LV2 专属三选一：跳过', room?.nodeKind);
  if (room?.pendingLv2Choice) room.pendingLv2Choice = null;
  else run.state.pendingGlobalLv2Choice = null;
  run.saveCheckpoint('REHEARSAL_SKIP_LV2_CARD');
  return { ok: true };
}

export function leaveRehearsalRoom(run: RunController): void {
  const room = ensureRehearsalRoom(run);
  if (room) {
    room.pendingLv2Choice = null;
    room.pendingExclusiveChoice = null;
  }
  run.transitionTo('map', { room: null, mutate: (state) => syncHistorySnapshot(state) });
}
