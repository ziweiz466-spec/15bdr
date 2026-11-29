/**
 * 目标选择门面（M2.5 / M2-502）。
 * 统一“当前需要玩家选什么”的读取入口；具体规则仍由引擎执行。
 */
import type { CardInstance, CombatState } from './types';
import { resolvePendingDiscard, resolvePendingMove, resolvePendingRecover } from './engine';

export type SelectionKind = 'discard' | 'recover' | 'move';

export interface PendingSelection {
  kind: SelectionKind;
  count: number;
  /** 可选卡牌所在区域。 */
  zone: 'hand' | 'discard';
  /** 合法 uid 列表；UI 只负责展示与回传。 */
  options: string[];
}

/** 读取当前待选请求；没有则返回 null。 */
export function pendingSelection(state: CombatState): PendingSelection | null {
  const first = state.pendingQueue[0];
  const kind: SelectionKind =
    first?.kind ??
    (state.pendingRecover > 0 ? 'recover' : state.pendingMove > 0 ? 'move' : 'discard');
  const count =
    first?.count ??
    (kind === 'recover'
      ? state.pendingRecover
      : kind === 'move'
        ? state.pendingMove
        : state.pendingDiscard);
  if (count <= 0) return null;
  if (kind === 'recover') {
    return {
      kind,
      count,
      zone: 'discard',
      options: state.discard.map((card) => card.uid),
    };
  }
  return {
    kind,
    count,
    zone: 'hand',
    options: state.hand.map((card) => card.uid),
  };
}

/** 提交一次选择；返回是否被接受。 */
export function applySelection(state: CombatState, uid: string): boolean {
  const pending = pendingSelection(state);
  if (!pending || !pending.options.includes(uid)) return false;
  if (pending.kind === 'recover') return resolvePendingRecover(state, uid);
  if (pending.kind === 'move') return resolvePendingMove(state, uid);
  resolvePendingDiscard(state, [uid]);
  return true;
}

/** 便捷：当前是否阻塞出牌/结束回合。 */
export function hasPendingSelection(state: CombatState): boolean {
  return state.pendingDiscard > 0 || state.pendingRecover > 0 || state.pendingMove > 0;
}

/** 仅供 UI 做空态提示：从区域取实例。 */
export function selectionCards(state: CombatState, selection: PendingSelection): CardInstance[] {
  const zone = selection.zone === 'hand' ? state.hand : state.discard;
  return zone.filter((card) => selection.options.includes(card.uid));
}
