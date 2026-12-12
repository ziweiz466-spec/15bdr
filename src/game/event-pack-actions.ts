/**
 * V6.2 事件房间内卡包 / 混搭包 / 角色包结算包装函数（拆自 event-effects.ts 以严守 350 行红线）
 */
import { confirmCardPackAllocation, recycleAllPackCards, setPackCardDecision } from './card-pack';
import { abandonCharPack, recruitMemberFromCharPack, type RecruitMemberResult } from './char-pack';
import { isEventPayloadResolved } from './event-effects';
import {
  abandonMixedPack,
  confirmMixedPack,
  recycleMixedPackSlot,
  type ConfirmMixedPackOptions,
  type ConfirmMixedPackResult,
  type RecycleMixedPackSlotResult,
} from './mixed-pack';
import type { RunController } from './run-state';

export function decideEventPackCard(run: RunController, slotIndex: number, decision: 'keep' | 'recycle'): { ok: boolean } {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activePack || !setPackCardDecision(payload.activePack, slotIndex, decision)) return { ok: false };
  return { ok: true };
}

export function recycleAllEventPackCards(run: RunController): { ok: boolean } {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activePack || !recycleAllPackCards(payload.activePack)) return { ok: false };
  return { ok: true };
}

export function confirmEventPack(run: RunController): { ok: boolean; reason?: string; keptCount: number; recycledGold: number } {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activePack) return { ok: false, reason: '当前没有待分配事件卡包', keptCount: 0, recycledGold: 0 };
  const res = confirmCardPackAllocation(run, payload.activePack, 'event', payload.nodeKind);
  if (!res.ok) return res;
  payload.addedCardIds.push(...payload.activePack.keptCardIds);
  payload.goldDelta += res.recycledGold;
  payload.activePack = null;
  payload.resolved = isEventPayloadResolved(payload);
  run.saveCheckpoint('EVENT_CONFIRM_PACK');
  return res;
}

export function recycleEventMixedPackSlot(run: RunController, slotIndex: number): RecycleMixedPackSlotResult {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activeMixedPack) return { ok: false, reason: '当前没有待结算事件混搭包', recycleGold: 0 };
  return recycleMixedPackSlot(payload.activeMixedPack, slotIndex, run.state.relicIds);
}

export function confirmEventMixedPack(run: RunController, replaceTarget?: string | ConfirmMixedPackOptions): ConfirmMixedPackResult {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activeMixedPack) {
    return { ok: false, reason: '当前没有待结算事件混搭包', keptCardIds: [], recycledGold: 0, replaceRecycleGold: 0, abandonBonusGold: 0, totalGoldGained: 0 };
  }
  const res = confirmMixedPack(run, payload.activeMixedPack, replaceTarget, { origin: 'event', nodeKind: payload.nodeKind });
  if (res.ok) {
    if (res.keptCardIds.length > 0) payload.addedCardIds.push(...res.keptCardIds);
    payload.goldDelta += res.totalGoldGained;
    if (res.summary) payload.resultLines.push(res.summary);
    payload.activeMixedPack = null;
    payload.resolved = isEventPayloadResolved(payload);
    run.saveCheckpoint('EVENT_CONFIRM_MIXED_PACK');
  }
  return res;
}

export function abandonEventMixedPack(run: RunController): { ok: boolean; reason?: string; goldGained: number } {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activeMixedPack) return { ok: false, reason: '当前没有待结算事件混搭包', goldGained: 0 };
  const res = abandonMixedPack(run, payload.activeMixedPack, payload.nodeKind);
  if (res.ok) {
    payload.resultLines.push(res.goldGained > 0 ? `全回收混搭包（+${res.goldGained} 金）` : '全回收混搭包（0 金）');
    payload.goldDelta += res.goldGained;
    payload.activeMixedPack = null;
    payload.resolved = isEventPayloadResolved(payload);
    run.saveCheckpoint('EVENT_CONFIRM_MIXED_PACK');
  }
  return res;
}

export function pickEventCharPackMember(run: RunController, memberDefId: string, replaceSlotIndex?: number): RecruitMemberResult {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activeCharPack) return { ok: false, reason: '当前没有待选事件角色包', goldGained: 0 };
  const res = recruitMemberFromCharPack(run, payload.activeCharPack, memberDefId, replaceSlotIndex);
  if (res.ok) {
    if (res.summary) payload.resultLines.push(res.summary);
    payload.goldDelta += res.goldGained;
    payload.activeCharPack = null;
    payload.resolved = isEventPayloadResolved(payload);
    run.saveCheckpoint('EVENT_PICK_CHAR_PACK');
  }
  return res;
}

export function abandonEventCharPack(run: RunController): { ok: boolean; reason?: string; goldGained: number } {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activeCharPack) return { ok: false, reason: '当前没有待选事件角色包', goldGained: 0 };
  const res = abandonCharPack(run, payload.activeCharPack);
  if (res.ok) {
    payload.resultLines.push(`放弃角色包候选，回收 +${res.goldGained} 金币`);
    payload.goldDelta += res.goldGained;
    payload.activeCharPack = null;
    payload.resolved = isEventPayloadResolved(payload);
    run.saveCheckpoint('EVENT_ABANDON_CHAR_PACK');
  }
  return res;
}
