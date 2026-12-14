/**
 * 战斗内原地选牌状态推导与选择处理（手牌区高亮 + 全页变暗遮罩，仅手牌区与引导横幅正常显示）
 */
import { canPushToBackstage, cardMatchesColor } from '../game/backstage';
import { isBrewOrCountdownCard } from '../game/card-effects-v61';
import type { ScryAction } from '../game/battle-scry';
import type { BattleState, CardInstance, PendingBattleChoice } from '../game/battle-types';
import { MOMENTUM_STATUS_ID } from '../game/card-effects';
import {
  buildScryInPlaceView,
  type InPlacePickOutcome,
  type ScryChoiceMode,
  stepConfirmInPlace,
  stepPickInPlaceCard,
} from './in-place-scry';

export { type InPlacePickOutcome, type ScryChoiceMode, stepConfirmInPlace, stepPickInPlaceCard };
export type PreCommitPickerMode = 'discard' | 'discard_retain' | 'put_backstage' | 'grant_retain' | 'copy_hand' | 'exhaust_hand';

export interface PreCostPickerState {
  mode: PreCommitPickerMode;
  card: CardInstance;
  memberSlot?: number;
  discardCount: number;
  position?: 'top' | 'bottom';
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
  if (picker.mode !== 'discard' && picker.mode !== 'discard_retain') return 1;
  if (typeof picker.discardCount === 'number' && Number.isFinite(picker.discardCount) && picker.discardCount > 0) {
    return Math.floor(picker.discardCount);
  }
  const fromCosts = (picker.card.costs ?? []).reduce(
    (sum, c) => (c.type === 'discard_other_hand' || c.type === 'discard_other_hand_retain' ? sum + c.count : sum),
    0,
  );
  return Math.max(1, Math.floor(fromCosts || 1));
}

/** 识别出牌前即可在手牌原地完成的手牌选择（弃置代价 / 纯投入后台 / 创可贴赋予保留） */
export function detectPreCommitPicker(
  state: BattleState,
  card: CardInstance,
  memberSlot?: number,
): PreCostPickerState | null {
  const discardCost = card.costs?.find((c) => c.type === 'discard_other_hand' || c.type === 'discard_other_hand_retain');
  if (discardCost && (discardCost.type === 'discard_other_hand' || discardCost.type === 'discard_other_hand_retain')) {
    return {
      mode: discardCost.type === 'discard_other_hand_retain' ? 'discard_retain' : 'discard',
      card,
      memberSlot,
      discardCount: discardCost.count,
      pickedUids: [],
    };
  }
  const retrievesBeforePut =
    Boolean(card.costs?.some((c) => c.type === 'retrieve_backstage_top')) ||
    Boolean(card.playEffects?.some((e) => e.type === 'retrieve_backstage_up_to'));
  const putEff = card.playEffects?.find((e) => e.type === 'put_hand_card_backstage');
  if (putEff?.type === 'put_hand_card_backstage' && !retrievesBeforePut && state.hand.length >= 2) {
    return {
      mode: 'put_backstage',
      card,
      memberSlot,
      discardCount: 1,
      position: putEff.position,
      pickedUids: [],
    };
  }
  const retainEff = card.playEffects?.find((e) => e.type === 'grant_retain_hand');
  if (retainEff?.type === 'grant_retain_hand' && state.hand.length >= 2) {
    return { mode: 'grant_retain', card, memberSlot, discardCount: 1, pickedUids: [] };
  }
  if (card.playEffects?.some((e) => e.type === 'copy_hand_card') && state.hand.length >= 2) {
    return { mode: 'copy_hand', card, memberSlot, discardCount: 1, pickedUids: [] };
  }
  const exhaustEff = !card.costs?.length && card.playEffects?.[0]?.type === 'exhaust_hand_up_to' ? card.playEffects[0] : undefined;
  if (exhaustEff?.type === 'exhaust_hand_up_to' && state.hand.length >= 2) {
    return { mode: 'exhaust_hand', card, memberSlot, discardCount: exhaustEff.maxCount, pickedUids: [] };
  }
  return null;
}

export function isInPlacePendingChoice(pending?: PendingBattleChoice): boolean {
  if (!pending) return false;
  return pending.kind !== 'scry_backstage';
}

export function buildInPlaceChoiceView(
  state: BattleState,
  preCostPicker: PreCostPickerState | null,
  pendingPickedUids: readonly string[],
  pendingScryActions: Readonly<Record<string, ScryAction>> = {},
): {
  showBackdrop?: boolean;
  handChoice?: HandChoiceMode;
  backstageChoice?: BackstageChoiceMode;
  scryChoice?: ScryChoiceMode;
  banner?: InPlaceBannerModel;
} {
  if (preCostPicker) {
    const count = resolvePreCostDiscardCount(preCostPicker);
    const candidateUids = new Set(
      state.hand
        .filter((c) => c.uid !== preCostPicker.card.uid && (preCostPicker.mode !== 'discard_retain' || Boolean(c.retain)))
        .map((c) => c.uid),
    );
    const pickedUids = new Set(preCostPicker.pickedUids.filter((uid) => candidateUids.has(uid)));

    if (preCostPicker.mode === 'exhaust_hand') {
      const maxCan = Math.min(Math.max(1, preCostPicker.discardCount), candidateUids.size);
      return {
        showBackdrop: true,
        handChoice: { sourceCardUid: preCostPicker.card.uid, candidateUids, pickedUids, multiSelect: true },
        banner: {
          prompt: `【${preCostPicker.card.name}】· 请在手牌中点选 0–${maxCan} 张牌消耗 (${pickedUids.size}/${maxCan})（右键取消）`,
          confirmLabel: pickedUids.size === 0 ? '不消耗并继续' : `确认消耗 (${pickedUids.size}/${maxCan})`,
          canConfirm: true,
          cancellable: true,
        },
      };
    }

    let prompt: string;
    if (preCostPicker.mode === 'put_backstage') {
      const posText = preCostPicker.position === 'bottom' ? '底部' : '顶部';
      prompt = `【${preCostPicker.card.name}】· 请在手牌中点击 1 张手牌投入后台${posText}（右键取消）`;
    } else if (preCostPicker.mode === 'grant_retain') {
      prompt = `【${preCostPicker.card.name}】· 请在手牌中点击 1 张牌赋予本场「保留」（右键取消）`;
    } else if (preCostPicker.mode === 'copy_hand') {
      prompt = `【${preCostPicker.card.name}】· 请在手牌中点击 1 张牌生成【消耗】复制体（右键取消）`;
    } else if (preCostPicker.mode === 'discard_retain') {
      prompt = `前置代价：请在手牌中点击 ${count} 张「保留」牌弃置（打出【${preCostPicker.card.name}】 · 右键取消）`;
    } else {
      prompt =
        count === 1
          ? `前置代价：请在手牌中点击 1 张牌弃置（打出【${preCostPicker.card.name}】 · 右键取消）`
          : `前置代价：请在手牌中点选 ${count} 张牌弃置 (${pickedUids.size}/${count})（右键取消）`;
    }

    return {
      showBackdrop: true,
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
      showBackdrop: true,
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
      showBackdrop: true,
      handChoice: { candidateUids: allHandUids, pickedUids: new Set(), multiSelect: false },
      backstageChoice: { candidateUids: new Set(), pickedUids: new Set(), insertHint: pending.position },
      banner: {
        prompt: `【${pending.card.name}】· 请在手牌中点击 1 张手牌投入后台${posText}`,
        cancellable: false,
      },
    };
  }

  if (pending.kind === 'grant_retain_hand') {
    const after = pending.drawAfterCount > 0 ? `，随后抽 ${pending.drawAfterCount} 张` : '';
    return {
      showBackdrop: true,
      handChoice: { candidateUids: allHandUids, pickedUids: new Set(), multiSelect: false },
      banner: {
        prompt: `【${pending.card.name}】· 请在手牌中点击 1 张牌赋予本场「保留」${after}`,
        cancellable: false,
      },
    };
  }

  if (pending.kind === 'retrieve_backstage_up_to') {
    const eligible =
      pending.filterKind === 'brew_or_countdown' ? state.backstage.filter(isBrewOrCountdownCard) : state.backstage;
    const candidateUids = new Set(eligible.map((c) => c.uid));
    const pickedUids = new Set(pendingPickedUids.filter((uid) => candidateUids.has(uid)));
    const minCan = pending.minCount ?? 0;
    const maxCan = Math.min(pending.maxCount, eligible.length);
    const tail = pending.thenPutHandBackstage ? '，确认后再选 1 张手牌投入后台' : '';
    const promptPrefix = pending.filterKind === 'brew_or_countdown' ? '【酝酿】或【倒计时】牌' : '牌';
    return {
      showBackdrop: true,
      backstageChoice: { candidateUids, pickedUids },
      banner: {
        prompt: `【${pending.card.name}】· 请在右侧后台点选 ${minCan}–${maxCan} 张${promptPrefix}取回 (${pickedUids.size}/${maxCan})${tail}`,
        confirmLabel: pickedUids.size === 0 ? '不取回并继续' : `确认取回 (${pickedUids.size}/${maxCan})`,
        canConfirm: pickedUids.size >= minCan && pickedUids.size <= maxCan,
        cancellable: false,
      },
    };
  }

  if (pending.kind === 'pick_backstage_countdown') {
    const cdUids = new Set(state.backstage.filter((c) => typeof c.countdown === 'number' && c.countdown > 0).map((c) => c.uid));
    return {
      showBackdrop: true,
      backstageChoice: { candidateUids: cdUids, pickedUids: new Set() },
      banner: {
        prompt: `【${pending.card.name}】· 请在右侧后台点击 1 张【倒计时】牌推进 ${pending.amount} 回合`,
        cancellable: false,
      },
    };
  }

  if (pending.kind === 'distracted_discard') {
    const pickedUids = new Set(pendingPickedUids.filter((uid) => allHandUids.has(uid)));
    return {
      showBackdrop: true,
      handChoice: { candidateUids: allHandUids, pickedUids, multiSelect: true },
      banner: {
        prompt: `【走神 ×${pending.stacks}】· 请在手牌中点选 ${pending.count} 张牌弃置 (${pickedUids.size}/${pending.count})`,
        confirmLabel: `确认弃置 (${pickedUids.size}/${pending.count})`,
        canConfirm: pickedUids.size === pending.count,
        cancellable: false,
      },
    };
  }

  if (pending.kind === 'hand_overflow_discard') {
    const required = Math.min(pending.count, Math.max(0, state.hand.length - state.handLimit));
    const pickedUids = new Set(pendingPickedUids.filter((uid) => allHandUids.has(uid)));
    return {
      showBackdrop: true,
      handChoice: { candidateUids: allHandUids, pickedUids, multiSelect: true },
      banner: {
        prompt: `手牌超过上限 (${state.hand.length}/${pending.handLimit}) · 请点选 ${required} 张牌弃置 (${pickedUids.size}/${required})（不触发弃牌效果）`,
        confirmLabel: `确认弃置 (${pickedUids.size}/${required})`,
        canConfirm: pickedUids.size === required,
        cancellable: false,
      },
    };
  }

  if (pending.kind === 'scry_deck') {
    return buildScryInPlaceView(pending, pendingScryActions);
  }
  if (pending.kind === 'exhaust_hand_up_to') {
    const pickedUids = new Set(pendingPickedUids.filter((uid) => allHandUids.has(uid)));
    const maxCan = Math.min(pending.maxCount, state.hand.length);
    return {
      showBackdrop: true,
      handChoice: { candidateUids: allHandUids, pickedUids, multiSelect: true },
      banner: {
        prompt: `【${pending.card.name}】· 请在手牌中点选 0–${maxCan} 张牌消耗 (${pickedUids.size}/${maxCan})`,
        confirmLabel: pickedUids.size === 0 ? '不消耗并抽牌' : `确认消耗 (${pickedUids.size}/${maxCan})`,
        canConfirm: true,
        cancellable: false,
      },
    };
  }
  if (pending.kind === 'copy_hand_card') {
    return {
      showBackdrop: true,
      handChoice: { candidateUids: allHandUids, pickedUids: new Set(), multiSelect: false },
      banner: { prompt: `【${pending.card.name}】· 请在手牌中点击 1 张牌生成复制体`, cancellable: false },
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
    showBackdrop: true,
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
