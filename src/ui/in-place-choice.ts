/**
 * 战斗内原地选牌状态推导与选择处理（P2-3a-sts：手牌区 / 后台挂袋原地选牌，零遮挡交互）
 */
import { canPushToBackstage, cardMatchesColor } from '../game/backstage';
import type { ResolveChoiceInput } from '../game/battle-interactive';
import type { BattleState, CardInstance, PendingBattleChoice } from '../game/battle-types';
import { MOMENTUM_STATUS_ID } from '../game/card-effects';

export interface PreCostPickerState {
  card: CardInstance;
  memberSlot?: number;
  discardCount: number;
  pickedUids: string[];
}

export interface HandChoiceMode {
  sourceCardUid?: string;
  candidateUids: Set<string>;
  pickedUids: Set<string>;
  multiSelect: boolean;
}

export interface BackstageChoiceMode {
  candidateUids: Set<string>;
  pickedUids: Set<string>;
  insertHint?: 'top' | 'bottom';
}

export interface InPlaceBannerModel {
  prompt: string;
  warningText?: string;
  confirmLabel?: string;
  canConfirm?: boolean;
  cancellable: boolean;
}

export function resolvePreCostDiscardCount(picker: PreCostPickerState): number {
  if (typeof picker.discardCount === 'number' && Number.isFinite(picker.discardCount) && picker.discardCount > 0) {
    return Math.floor(picker.discardCount);
  }
  const fromCosts = (picker.card.costs ?? []).reduce(
    (sum, c) => (c.type === 'discard_other_hand' ? sum + c.count : sum),
    0,
  );
  return Math.max(1, Math.floor(fromCosts || 1));
}

export function isInPlacePendingChoice(pending?: PendingBattleChoice): boolean {
  if (!pending) return false;
  return pending.kind !== 'scry_backstage';
}

export function buildInPlaceChoiceView(
  state: BattleState,
  preCostPicker: PreCostPickerState | null,
  pendingPickedUids: readonly string[],
): {
  handChoice?: HandChoiceMode;
  backstageChoice?: BackstageChoiceMode;
  banner?: InPlaceBannerModel;
} {
  if (preCostPicker) {
    const count = resolvePreCostDiscardCount(preCostPicker);
    const candidateUids = new Set(state.hand.filter((c) => c.uid !== preCostPicker.card.uid).map((c) => c.uid));
    const pickedUids = new Set(preCostPicker.pickedUids.filter((uid) => candidateUids.has(uid)));
    const prompt =
      count === 1
        ? `前置代价：请在手牌中点击 1 张牌弃置（打出【${preCostPicker.card.name}】 · 右键取消）`
        : `前置代价：请在手牌中点选 ${count} 张牌弃置 (${pickedUids.size}/${count})（右键取消）`;
    return {
      handChoice: {
        sourceCardUid: preCostPicker.card.uid,
        candidateUids,
        pickedUids,
        multiSelect: count > 1,
      },
      banner: {
        prompt,
        confirmLabel: count > 1 ? `确认弃置 (${pickedUids.size}/${count})` : undefined,
        canConfirm: count > 1 ? pickedUids.size === count : false,
        cancellable: true,
      },
    };
  }

  const pending = state.pendingChoice;
  if (!pending || !isInPlacePendingChoice(pending)) return {};
  const allHandUids = new Set(state.hand.map((c) => c.uid));

  if (pending.kind === 'bury_hand') {
    return {
      handChoice: { candidateUids: allHandUids, pickedUids: new Set(), multiSelect: false },
      backstageChoice: { candidateUids: new Set(), pickedUids: new Set(), insertHint: 'bottom' },
      banner: {
        prompt: `【${pending.card.name}】· 请在手牌中点击 1 张牌埋入后台底部`,
        cancellable: false,
      },
    };
  }

  if (pending.kind === 'put_hand_backstage') {
    const posText = pending.position === 'bottom' ? '底部' : '顶部';
    return {
      handChoice: { candidateUids: allHandUids, pickedUids: new Set(), multiSelect: false },
      backstageChoice: { candidateUids: new Set(), pickedUids: new Set(), insertHint: pending.position },
      banner: {
        prompt: `【${pending.card.name}】· 请在手牌中点击 1 张牌投入后台${posText}`,
        cancellable: false,
      },
    };
  }

  if (pending.kind === 'grant_retain_hand') {
    const after = pending.drawAfterCount > 0 ? `，随后抽 ${pending.drawAfterCount} 张` : '';
    return {
      handChoice: { candidateUids: allHandUids, pickedUids: new Set(), multiSelect: false },
      banner: {
        prompt: `【${pending.card.name}】· 请在手牌中点击 1 张牌赋予本场「保留」${after}`,
        cancellable: false,
      },
    };
  }

  if (pending.kind !== 'discard_hand') return {};

  const pickedUids = new Set(pendingPickedUids.filter((uid) => allHandUids.has(uid)));
  const momentumBlocked = !canPushToBackstage(
    state.backstage,
    { defId: MOMENTUM_STATUS_ID, color: 'green' },
    state.backstageCapacity,
    false,
  );
  const pickedRed = state.hand.some((c) => pickedUids.has(c.uid) && cardMatchesColor(c.color, 'red'));
  const warningText =
    pickedRed && momentumBlocked
      ? `后台已满 ${state.backstageCapacity}/${state.backstageCapacity} 且无「气势」，弃红牌产生的「气势」将被阻挡`
      : undefined;

  return {
    handChoice: { candidateUids: allHandUids, pickedUids, multiSelect: true },
    banner: {
      prompt: `【${pending.card.name}】· 请在手牌中点选 ${pending.count} 张牌弃置 (${pickedUids.size}/${pending.count})`,
      warningText,
      confirmLabel: `确认弃置 (${pickedUids.size}/${pending.count})`,
      canConfirm: pickedUids.size === pending.count,
      cancellable: false,
    },
  };
}

export type InPlacePickOutcome =
  | { action: 'none' }
  | { action: 'toggle' }
  | { action: 'commit_precost'; cardUid: string; memberSlot?: number; discardUids: string[] }
  | { action: 'resolve_pending'; input: ResolveChoiceInput };

export function stepPickInPlaceCard(
  uid: string,
  preCostPicker: PreCostPickerState | null,
  pending: PendingBattleChoice | undefined,
  pendingPickedUids: string[],
): InPlacePickOutcome {
  if (preCostPicker) {
    const count = resolvePreCostDiscardCount(preCostPicker);
    if (count === 1) {
      return {
        action: 'commit_precost',
        cardUid: preCostPicker.card.uid,
        memberSlot: preCostPicker.memberSlot,
        discardUids: [uid],
      };
    }
    const idx = preCostPicker.pickedUids.indexOf(uid);
    if (idx >= 0) preCostPicker.pickedUids.splice(idx, 1);
    else if (preCostPicker.pickedUids.length < count) preCostPicker.pickedUids.push(uid);
    return { action: 'toggle' };
  }

  if (!pending) return { action: 'none' };
  if (pending.kind === 'bury_hand') return { action: 'resolve_pending', input: { kind: 'bury_hand', buryHandUid: uid } };
  if (pending.kind === 'put_hand_backstage') {
    return { action: 'resolve_pending', input: { kind: 'put_hand_backstage', putBackstageHandUid: uid } };
  }
  if (pending.kind === 'grant_retain_hand') {
    return { action: 'resolve_pending', input: { kind: 'grant_retain_hand', retainHandUid: uid } };
  }
  if (pending.kind === 'discard_hand') {
    const idx = pendingPickedUids.indexOf(uid);
    if (idx >= 0) pendingPickedUids.splice(idx, 1);
    else if (pendingPickedUids.length < pending.count) pendingPickedUids.push(uid);
    return { action: 'toggle' };
  }
  return { action: 'none' };
}

export function stepConfirmInPlace(
  preCostPicker: PreCostPickerState | null,
  pending: PendingBattleChoice | undefined,
  pendingPickedUids: string[],
): InPlacePickOutcome {
  if (preCostPicker) {
    const count = resolvePreCostDiscardCount(preCostPicker);
    if (preCostPicker.pickedUids.length !== count) return { action: 'none' };
    return {
      action: 'commit_precost',
      cardUid: preCostPicker.card.uid,
      memberSlot: preCostPicker.memberSlot,
      discardUids: [...preCostPicker.pickedUids],
    };
  }
  if (pending?.kind === 'discard_hand' && pendingPickedUids.length === pending.count) {
    return {
      action: 'resolve_pending',
      input: { kind: 'discard_hand', discardHandUids: [...pendingPickedUids] },
    };
  }
  return { action: 'none' };
}
