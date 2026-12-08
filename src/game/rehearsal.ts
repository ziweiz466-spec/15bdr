/**
 * V5.2 排练室纯逻辑（D-037 #5：免费互斥二选一）
 * - 选项 A【休息回体】：恢复 1 点局外体力（不超过 maxStamina）
 * - 选项 B【专项排练】：获得 +1 排练点（进入待分配池，不设上限）
 * 彻底移除旧版删牌与工艺附魔逻辑；严禁依赖 DOM 或浏览器 API；全部操作幂等并落盘自动存档。
 */
import { onRelicLeaveRehearsal } from './relic-hooks-extra';
import { recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type { RehearsalPayload, RunState } from './run-types';

export const REHEARSAL_REST_STAMINA = 1;
export const REHEARSAL_GAIN_POINTS = 1;

export interface RehearsalRestResult {
  ok: boolean;
  reason?: string;
  restored: number;
  stamina: number;
  maxStamina: number;
}

export interface RehearsalGainPointResult {
  ok: boolean;
  reason?: string;
  pointsGained: number;
  totalRehearsalPoints: number;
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
    staminaRestored: 0,
    pointsGained: 0,
    removedCardId: null,
    pendingLv2Choice: null,
  };
  run.state.currentRoom = { ...(run.state.currentRoom ?? { nodeKind: 'rehearsal' }), rehearsal };
  run.saveCheckpoint('INIT_REHEARSAL');
  return rehearsal;
}

/** 选项 A【休息回体】：免费恢复 1 点体力（不超过 maxStamina），与选项 B 互斥 */
export function chooseRehearsalRestStamina(run: RunController): RehearsalRestResult {
  const room = ensureRehearsalRoom(run);
  if (!room) {
    return {
      ok: false,
      reason: '当前不在排练室',
      restored: 0,
      stamina: run.state.stamina,
      maxStamina: run.state.maxStamina,
    };
  }
  if (room.primaryAction !== null) {
    return {
      ok: false,
      reason: '本排练室已完成休整项目，不可重复选择',
      restored: 0,
      stamina: run.state.stamina,
      maxStamina: run.state.maxStamina,
    };
  }

  const restored = run.restoreStamina(REHEARSAL_REST_STAMINA);
  room.primaryAction = 'rest_stamina';
  room.staminaRestored = restored;
  recordHistoryNote(
    run.state,
    `排练室·休息回体（免费）：体力 +${restored}（当前 ${run.state.stamina}/${run.state.maxStamina}）`,
    room.nodeKind,
  );
  run.saveCheckpoint('REHEARSAL_REST_STAMINA');
  return {
    ok: true,
    restored,
    stamina: run.state.stamina,
    maxStamina: run.state.maxStamina,
  };
}

/** 选项 B【专项排练】：免费获得 +1 排练点（待分配池不设上限），与选项 A 互斥 */
export function chooseRehearsalGainPoint(run: RunController): RehearsalGainPointResult {
  const room = ensureRehearsalRoom(run);
  if (!room) {
    return {
      ok: false,
      reason: '当前不在排练室',
      pointsGained: 0,
      totalRehearsalPoints: run.state.rehearsalPoints,
    };
  }
  if (room.primaryAction !== null) {
    return {
      ok: false,
      reason: '本排练室已完成休整项目，不可重复选择',
      pointsGained: 0,
      totalRehearsalPoints: run.state.rehearsalPoints,
    };
  }

  run.addRehearsalPoints(REHEARSAL_GAIN_POINTS);
  room.primaryAction = 'gain_rehearsal_point';
  room.pointsGained = REHEARSAL_GAIN_POINTS;
  recordHistoryNote(
    run.state,
    `排练室·专项排练（免费）：获得 +${REHEARSAL_GAIN_POINTS} 排练点（当前待分配 ${run.state.rehearsalPoints} 点）`,
    room.nodeKind,
  );
  run.saveCheckpoint('REHEARSAL_GAIN_POINT');
  return {
    ok: true,
    pointsGained: REHEARSAL_GAIN_POINTS,
    totalRehearsalPoints: run.state.rehearsalPoints,
  };
}

export function leaveRehearsalRoom(run: RunController): { bonusGold: number } {
  if (run.state.phase !== 'rehearsal') return { bonusGold: 0 };
  const room = ensureRehearsalRoom(run);
  if (room) {
    room.pendingLv2Choice = null;
    room.pendingExclusiveChoice = null;
  }
  const bonusGold = onRelicLeaveRehearsal(run);
  run.transitionTo('map', { room: null, mutate: (state) => syncHistorySnapshot(state) });
  return { bonusGold };
}
