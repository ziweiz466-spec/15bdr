/**
 * V5.0 排练室纯逻辑（D-027 二选一：免费拆 1 包普通角色包 vs 付费定向升星）
 * 严禁依赖 DOM 或浏览器 API；全部操作幂等并自动写入房间级存档。
 */
import { MEMBER_BY_ID } from '../content/catalog';
import type { CardDef } from '../content/types';
import {
  abandonCharPack,
  addMemberStarPoints,
  generateCharPack,
  getMemberStarUpCost,
  openCharPack,
  recruitMemberFromCharPack,
  type AddStarPointsResult,
  type RecruitMemberResult,
} from './char-pack';
import { recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type { RehearsalLv2Choice, RehearsalPayload, RunState } from './run-types';

export const REHEARSAL_GAIN_POINTS = 0;
export const REHEARSAL_MEMBER_BASE_BUFF = 4;
export const REHEARSAL_FALLBACK_GOLD = 20;
export const MIN_DECK_SIZE_FOR_REMOVE = 1;

export interface RehearsalUpgradeResult extends AddStarPointsResult {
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
    activeCharPack: null,
    starUpCount: 0,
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

/** V5.0 排练室选项 ①：免费拆 1 包普通角色包（与付费定向升星互斥） */
export function chooseRehearsalFreeCharPack(
  run: RunController,
): { ok: boolean; reason?: string } {
  const room = ensureRehearsalRoom(run);
  if (!room) return { ok: false, reason: '当前不在排练室' };
  if (room.primaryAction !== null) return { ok: false, reason: '本排练室已选定其他排练方案' };

  const pack = generateCharPack(run.state, 'normal', run.rng.stream('band'));
  openCharPack(pack);
  room.primaryAction = 'free_char_pack';
  room.activeCharPack = pack;
  recordHistoryNote(run.state, '排练室·免费试音招募：开启 1 包普通角色包', room.nodeKind);
  run.saveCheckpoint('REHEARSAL_FREE_CHAR_PACK');
  return { ok: true };
}

export function pickRehearsalCharPackMember(
  run: RunController,
  memberDefId: string,
  replaceSlotIndex?: number,
): RecruitMemberResult {
  const room = ensureRehearsalRoom(run);
  if (!room?.activeCharPack) return { ok: false, reason: '当前没有待处理角色卡包', goldGained: 0 };
  const res = recruitMemberFromCharPack(run, room.activeCharPack, memberDefId, replaceSlotIndex);
  if (res.ok) run.saveCheckpoint('REHEARSAL_PICK_CHAR_PACK');
  return res;
}

export function abandonRehearsalCharPack(
  run: RunController,
): { ok: boolean; reason?: string; goldGained: number } {
  const room = ensureRehearsalRoom(run);
  if (!room?.activeCharPack) return { ok: false, reason: '当前没有待处理角色卡包', goldGained: 0 };
  const res = abandonCharPack(run, room.activeCharPack);
  if (res.ok) run.saveCheckpoint('REHEARSAL_ABANDON_CHAR_PACK');
  return res;
}

/** V5.0 排练室选项 ②：付费定向升星（R 45 / SR 70 / SSR 105 / UR 150 金，每 1 点；N 不可升星） */
export function buyRehearsalStarPoint(
  run: RunController,
  memberDefId: string,
): RehearsalUpgradeResult {
  const room = ensureRehearsalRoom(run);
  if (!room) return { ok: false, reason: '当前不在排练室' };
  if (room.primaryAction !== null && room.primaryAction !== 'paid_star_up') {
    return { ok: false, reason: '本排练室已选择免费拆角色包，无法再进行付费升星' };
  }
  const member = run.state.members.find((m) => m.defId === memberDefId);
  const def = MEMBER_BY_ID.get(memberDefId);
  if (!member || !def) return { ok: false, reason: '未找到该成员' };
  if (def.rarity === 'N') return { ok: false, reason: 'N 卡路人无法升星' };
  if (member.star >= 3) return { ok: false, reason: `${def.name} 已达满星 3★` };

  const price = getMemberStarUpCost(def.rarity);
  if (price === null) return { ok: false, reason: '该稀有度无法定向升星' };
  if (!run.spendGold(price)) return { ok: false, reason: `金币不足（需要 ${price} 金币）` };

  const res = addMemberStarPoints(run, memberDefId, 1, `排练室特训（-${price} 金）`);
  if (!res.ok) {
    run.addGold(price);
    return { ok: false, reason: res.reason };
  }
  room.primaryAction = 'paid_star_up';
  room.starUpCount = (room.starUpCount ?? 0) + 1;
  run.saveCheckpoint('REHEARSAL_PAID_STAR_UP');
  return { ...res, newLevel: res.newStar, costSpent: price, lv2Choice: null };
}

/** 过渡期兼容包装（将在 P3-4/P3-7 清理旧调用点后移除） */
export function claimRehearsalPoints(run: RunController): { ok: boolean; reason?: string; points: number } {
  const res = chooseRehearsalFreeCharPack(run);
  return { ok: res.ok, reason: res.reason, points: 0 };
}

export function buffMemberBaseScoreAtRehearsal(
  run: RunController,
  memberDefId: string,
): { ok: boolean; reason?: string; memberName?: string; bonus?: number } {
  const res = buyRehearsalStarPoint(run, memberDefId);
  return { ok: res.ok, reason: res.reason, memberName: MEMBER_BY_ID.get(memberDefId)?.name, bonus: 0 };
}

export function getUnlockedMemberExclusiveCardsForRehearsal(_state?: unknown, _cardPool?: readonly CardDef[]): CardDef[] {
  return [];
}

export function startRehearsalExclusiveChoice(
  run: RunController,
  _cardPool?: readonly CardDef[],
): { ok: boolean; reason?: string; fallbackGranted?: boolean; candidateCardIds?: string[] } {
  const res = chooseRehearsalFreeCharPack(run);
  return { ok: res.ok, reason: res.reason };
}

export function pickRehearsalExclusiveCard(_run: RunController, _cardId: string): { ok: boolean; reason?: string } {
  return { ok: false, reason: 'V5.0 已改版为角色卡包与定向升星' };
}

export function skipRehearsalExclusiveCard(_run: RunController): { ok: boolean } {
  return { ok: true };
}

export function allocateRehearsalUpgrade(
  run: RunController,
  memberDefId: string,
  _cardPool?: readonly CardDef[],
): RehearsalUpgradeResult {
  return buyRehearsalStarPoint(run, memberDefId);
}

export function pickLv2ExclusiveCard(_run: RunController, _cardId: string): { ok: boolean; reason?: string } {
  return { ok: false, reason: 'V5.0 已废除 LV2 专属三选一' };
}

export function skipLv2ExclusiveCard(run: RunController): { ok: boolean; reason?: string } {
  run.state.pendingGlobalLv2Choice = null;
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
