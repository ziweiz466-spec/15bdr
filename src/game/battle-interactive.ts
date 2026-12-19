/**
 * V4.5 交互式选牌辅助（检视/弃牌/埋入/投入后台/创可贴保留）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import { createCardInstance, createCardInstanceFromRun } from './card-instance';
import { isCardBlockedAsUnplayable } from './card-auras-v61';
import { cardMatchesColor, popBackstageTop, pushToBackstage, resetCardCountdown } from './backstage';
import { isPurePurpleStatusId, resolveDistractedDiscardChoice, resolveHandOverflowDiscardChoice } from './battle-purple-mechanics';
import { applyV6PendingChoice, type ScryAction, tryBeginV6InteractiveEffect } from './battle-scry';
import { applyV61PendingChoice, tryBeginV61InteractiveEffect } from './card-effects-v61';
import { syncBattleHandLimit } from './battle-setup';
import type { BattleState, CardInstance, CardPlayTarget, PendingBattleChoice } from './battle-types';
import { advanceBurstCountdownsByTrigger, triggerBrewEvent } from './brew-countdown-v65';
import { applyCardPlayEffect, MOMENTUM_STATUS_ID } from './card-effects';
import { triggerCardPerformEffectsImmediately } from './card-effects-exp';
import { getRelicBackstagePushOptions, hasBackstageOverflowRelic, notifyBackstageLeave } from './relics';

export { createCardInstance, createCardInstanceFromRun };

export interface InteractiveHooks {
  drawCards: (count: number) => CardInstance[];
  reshuffleDrawPileIfEmpty: () => void;
  createStatusInstance: (id: string, name: string, stacks: number) => CardInstance;
  createCardById: (id: string) => CardInstance | null;
  recordEnterBackstage: (card?: CardInstance) => void;
  pickRandomIndex?: (length: number) => number;
  onScryDiscard?: (card: CardInstance) => void;
}

/** 尝试进入抽牌/手牌交互选择状态；若无需交互或无可选项则直接完成 */
export function tryBeginInteractiveEffect(
  state: BattleState,
  card: CardInstance,
  target: CardPlayTarget | undefined,
  hooks: InteractiveHooks,
): PendingBattleChoice | null {
  if (isCardBlockedAsUnplayable(state, card)) return null;
  const v6Pending = tryBeginV6InteractiveEffect(state, card, target, hooks);
  if (v6Pending) return v6Pending;
  const v61Pending = tryBeginV61InteractiveEffect(state, card, target);
  if (v61Pending) return v61Pending;

  const eff = card.playEffects?.[0];
  if (!eff) return null;

  if (eff.type === 'improv_arrange' && !target?.discardHandUids) {
    hooks.drawCards(eff.drawCount);
    const count = Math.min(eff.discardCount, state.hand.length);
    if (count <= 0) return null;
    return { kind: 'discard_hand', card, target, count };
  }

  if (eff.type === 'bury_hand_card' && !target?.buryHandUid) {
    hooks.drawCards(eff.drawCount);
    if (state.hand.length === 0) return null;
    return { kind: 'bury_hand', card, target };
  }

  if (eff.type === 'retrieve_backstage_up_to') {
    const nextEff = card.playEffects?.[1];
    const thenPutHandBackstage =
      nextEff?.type === 'put_hand_card_backstage'
        ? { position: nextEff.position, allowOverflow: nextEff.allowOverflow }
        : undefined;
    const drawAfterCount = nextEff?.type === 'draw_cards' ? nextEff.count : undefined;
    if (state.backstage.length > 0 && !target?.retrieveBackstageUids) {
      return { kind: 'retrieve_backstage_up_to', card, target, maxCount: eff.maxCount, drawAfterCount, thenPutHandBackstage };
    }
    if (thenPutHandBackstage && !target?.putBackstageHandUid) {
      if (state.hand.length === 0) return null;
      return { kind: 'put_hand_backstage', card, target, position: thenPutHandBackstage.position, allowOverflow: thenPutHandBackstage.allowOverflow };
    }
  }

  if (eff.type === 'add_status_backstage' && card.playEffects?.[1]?.type === 'put_hand_card_backstage' && !target?.putBackstageHandUid) {
    const putEff = card.playEffects[1];
    const statusCard = hooks.createStatusInstance(eff.statusId, eff.statusName, eff.stacks);
    const pos = eff.position ?? (isPurePurpleStatusId(eff.statusId) ? 'bottom' : 'top');
    const res = pushToBackstage(
      state.backstage,
      statusCard,
      pos,
      state.discardPile,
      state.backstageCapacity,
      getRelicBackstagePushOptions(state.relicIds, Boolean(eff.allowOverflow)),
    );
    if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', { drawCards: hooks.drawCards, pickRandomIndex: hooks.pickRandomIndex });
    if (res.pushed) hooks.recordEnterBackstage();
    if (state.hand.length === 0) return null;
    return { kind: 'put_hand_backstage', card, target, position: putEff.position, allowOverflow: putEff.allowOverflow, triggerPerformOnce: putEff.triggerPerformOnce };
  }

  if (eff.type === 'put_hand_card_backstage' && !target?.putBackstageHandUid) {
    const nextEff = card.playEffects?.[1];
    const drawAfterCount = nextEff?.type === 'draw_cards' ? nextEff.count : 0;
    if (state.hand.length === 0) {
      if (drawAfterCount > 0) hooks.drawCards(drawAfterCount);
      return null;
    }
    return { kind: 'put_hand_backstage', card, target, position: eff.position, allowOverflow: eff.allowOverflow, drawAfterCount: drawAfterCount > 0 ? drawAfterCount : undefined, triggerPerformOnce: eff.triggerPerformOnce };
  }

  if (eff.type === 'grant_retain_hand' && !target?.retainHandUid) {
    if (state.hand.length === 0) {
      if (eff.drawAfterCount && eff.drawAfterCount > 0) hooks.drawCards(eff.drawAfterCount);
      return null;
    }
    return { kind: 'grant_retain_hand', card, target, drawAfterCount: eff.drawAfterCount ?? 0 };
  }

  return null;
}

export type ResolveChoiceInput =
  | { kind: 'scry_backstage'; scryPickIndex: number }
  | { kind: 'discard_hand'; discardHandUids: string[] }
  | { kind: 'distracted_discard'; discardHandUids: string[] }
  | { kind: 'hand_overflow_discard'; discardHandUids: string[] }
  | { kind: 'bury_hand'; buryHandUid: string }
  | { kind: 'put_hand_backstage'; putBackstageHandUid: string }
  | { kind: 'grant_retain_hand'; retainHandUid: string }
  | { kind: 'retrieve_backstage_up_to'; retrieveUids: string[] }
  | { kind: 'scry_deck'; actions: Record<string, ScryAction> }
  | { kind: 'exhaust_hand_up_to'; exhaustHandUids: string[] }
  | { kind: 'copy_hand_card'; copyHandUid: string }
  | { kind: 'pick_backstage_countdown'; countdownUid: string };

/** 结算待处理交互选择，返回补全后的 CardPlayTarget（支持多步连锁 nextPending） */
export function applyPendingChoice(
  state: BattleState,
  pending: PendingBattleChoice,
  input: ResolveChoiceInput,
  hooks: InteractiveHooks,
): {
  ok: true;
  fullTarget: CardPlayTarget;
  nextPending?: PendingBattleChoice;
  skipFinalizeCard?: boolean;
  playTopDeckFreeAfter?: boolean;
  copyHandUid?: string;
} | { ok: false; reason: string } {
  if (pending.kind !== input.kind) {
    return { ok: false, reason: '选择类型与当前待处理卡牌不匹配' };
  }
  if (
    pending.kind !== 'distracted_discard' &&
    pending.kind !== 'hand_overflow_discard' &&
    'card' in pending &&
    isCardBlockedAsUnplayable(state, pending.card)
  ) {
    return { ok: false, reason: '诅咒牌无法打出' };
  }
  if (input.kind === 'scry_deck' || input.kind === 'exhaust_hand_up_to' || input.kind === 'copy_hand_card') {
    const v6Res = applyV6PendingChoice(state, pending, input, hooks);
    if (v6Res) return v6Res;
  }
  const v61Res = applyV61PendingChoice(
    state, pending, input, hooks,
    (c) => ({
      drawCards: hooks.drawCards, reshuffleDrawPileIfEmpty: hooks.reshuffleDrawPileIfEmpty,
      createInstance: hooks.createStatusInstance, createCardById: hooks.createCardById,
      pickRandomIndex: hooks.pickRandomIndex ?? (() => 0), onEnterBackstage: hooks.recordEnterBackstage,
      playTopDeckFree: () => {}, currentPlayWeight: 1, consumedCards: [],
    }),
    (c, e) => applyCardPlayEffect(state, c, e, {
      drawCards: hooks.drawCards, reshuffleDrawPileIfEmpty: hooks.reshuffleDrawPileIfEmpty,
      createInstance: hooks.createStatusInstance, createCardById: hooks.createCardById,
      pickRandomIndex: hooks.pickRandomIndex ?? (() => 0), onEnterBackstage: hooks.recordEnterBackstage,
      playTopDeckFree: () => {}, currentPlayWeight: 1, consumedCards: [],
    }, undefined),
    () => syncBattleHandLimit(state),
  );
  if (v61Res) return v61Res;
  const pushOpts = getRelicBackstagePushOptions(state.relicIds);
  const leaveHooks = { drawCards: hooks.drawCards, pickRandomIndex: hooks.pickRandomIndex };

  if (pending.kind === 'scry_backstage' && input.kind === 'scry_backstage') {
    const list = [...pending.lookedCards];
    const idx = input.scryPickIndex;
    if (idx < 0 || idx >= list.length) return { ok: false, reason: '无效的检视卡牌索引' };
    const [picked] = list.splice(idx, 1);
    if (picked) {
      const res = pushToBackstage(state.backstage, picked, 'top', state.discardPile, state.backstageCapacity, pushOpts);
      if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
      if (res.pushed) hooks.recordEnterBackstage();
      else state.discardPile.push(picked);
    }
    state.discardPile.push(...list);
    hooks.drawCards(pending.drawAfterCount);
    return { ok: true, fullTarget: { ...(pending.target ?? {}), scryPickIndex: idx } };
  }

  if (pending.kind === 'discard_hand' && input.kind === 'discard_hand') {
    const uniqueUids = Array.from(new Set(input.discardHandUids));
    if (uniqueUids.length !== pending.count) {
      return { ok: false, reason: `请选择 ${pending.count} 张手牌弃置` };
    }
    for (const uid of uniqueUids) {
      if (!state.hand.some((c) => c.uid === uid)) return { ok: false, reason: '所选弃置手牌不在手牌中' };
    }
    let redDiscarded = 0;
    for (const uid of uniqueUids) {
      const idx = state.hand.findIndex((c) => c.uid === uid);
      const [discarded] = state.hand.splice(idx, 1);
      if (discarded) {
        if (cardMatchesColor(discarded.color, 'red')) redDiscarded += 1;
        state.discardPile.push(discarded);
      }
    }
    if (uniqueUids.length > 0) {
      triggerBrewEvent(state, 'discard', uniqueUids.length);
      advanceBurstCountdownsByTrigger(state, 'discard', uniqueUids.length, (c) => { c.countdownReady = true; });
    }
    if (redDiscarded > 0) {
      const momentum = hooks.createStatusInstance(MOMENTUM_STATUS_ID, '气势', redDiscarded);
      const res = pushToBackstage(state.backstage, momentum, 'top', state.discardPile, state.backstageCapacity, pushOpts);
      if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
      if (res.pushed) hooks.recordEnterBackstage();
    }
    return { ok: true, fullTarget: { ...(pending.target ?? {}), discardHandUids: uniqueUids } };
  }

  if (pending.kind === 'bury_hand' && input.kind === 'bury_hand') {
    const idx = state.hand.findIndex((c) => c.uid === input.buryHandUid);
    if (idx < 0) return { ok: false, reason: '所选埋入手牌不在手牌中' };
    const [buried] = state.hand.splice(idx, 1);
    if (buried) {
      const buryEff = pending.card.playEffects?.find((e) => e.type === 'bury_hand_card');
      const buryOpts = getRelicBackstagePushOptions(state.relicIds, buryEff?.type === 'bury_hand_card' && Boolean(buryEff.allowOverflow));
      const res = pushToBackstage(state.backstage, buried, 'bottom', state.discardPile, state.backstageCapacity, buryOpts);
      if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
      if (res.pushed) hooks.recordEnterBackstage();
      else state.hand.splice(idx, 0, buried);
    }
    return { ok: true, fullTarget: { ...(pending.target ?? {}), buryHandUid: input.buryHandUid } };
  }

  if (pending.kind === 'put_hand_backstage' && input.kind === 'put_hand_backstage') {
    const idx = state.hand.findIndex((c) => c.uid === input.putBackstageHandUid);
    if (idx < 0) return { ok: false, reason: '所选手牌不在手牌中' };
    const [picked] = state.hand.splice(idx, 1);
    if (picked) {
      const putOpts = getRelicBackstagePushOptions(state.relicIds, Boolean(pending.allowOverflow));
      const res = pushToBackstage(state.backstage, picked, pending.position, state.discardPile, state.backstageCapacity, putOpts);
      if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
      if (res.pushed) {
        hooks.recordEnterBackstage();
        if (pending.triggerPerformOnce) triggerCardPerformEffectsImmediately(state, picked);
      } else state.hand.splice(idx, 0, picked);
    }
    if (pending.drawAfterCount && pending.drawAfterCount > 0) {
      hooks.drawCards(pending.drawAfterCount);
    }
    return {
      ok: true,
      fullTarget: { ...(pending.target ?? {}), putBackstageHandUid: input.putBackstageHandUid },
    };
  }

  if (pending.kind === 'grant_retain_hand' && input.kind === 'grant_retain_hand') {
    const picked = state.hand.find((c) => c.uid === input.retainHandUid);
    if (!picked) return { ok: false, reason: '所选手牌不在手牌中' };
    picked.retain = true;
    if (!picked.keywords.includes('保留')) picked.keywords.unshift('保留');
    if (pending.drawAfterCount > 0) hooks.drawCards(pending.drawAfterCount);
    return {
      ok: true,
      fullTarget: { ...(pending.target ?? {}), retainHandUid: input.retainHandUid },
    };
  }

  if (pending.kind === 'retrieve_backstage_up_to' && input.kind === 'retrieve_backstage_up_to') {
    const uniqueUids = Array.from(new Set(input.retrieveUids));
    if (uniqueUids.length > pending.maxCount) {
      return { ok: false, reason: `至多只能从后台取回 ${pending.maxCount} 张牌` };
    }
    for (const uid of uniqueUids) {
      if (!state.backstage.some((c) => c.uid === uid)) return { ok: false, reason: '所选卡牌不在后台中' };
    }
    for (const uid of uniqueUids) {
      const idx = state.backstage.findIndex((c) => c.uid === uid);
      if (idx < 0) continue;
      const [popped] = state.backstage.splice(idx, 1);
      if (!popped) continue;
      resetCardCountdown(popped);
      const destroyed = popped.color === 'green' || popped.color === 'purple' || Boolean(popped.destroyOnLeaveBackstage);
      if (!destroyed) state.hand.push(popped);
      notifyBackstageLeave(state, popped, 'retrieve', leaveHooks);
    }
    const fullTarget: CardPlayTarget = { ...(pending.target ?? {}), retrieveBackstageUids: uniqueUids };
    const nextPut = pending.thenPutHandBackstage;
    if (
      nextPut &&
      state.hand.length > 0 &&
      (state.backstage.length < state.backstageCapacity || Boolean(nextPut.allowOverflow) || Boolean(pushOpts.allowOverflow))
    ) {
      return {
        ok: true,
        fullTarget,
        nextPending: {
          kind: 'put_hand_backstage',
          card: pending.card,
          target: fullTarget,
          position: nextPut.position,
          allowOverflow: nextPut.allowOverflow,
        },
      };
    }
    if (pending.drawAfterCount && pending.drawAfterCount > 0) {
      hooks.drawCards(pending.drawAfterCount);
    }
    return { ok: true, fullTarget };
  }

  if (pending.kind === 'distracted_discard' && input.kind === 'distracted_discard') {
    const res = resolveDistractedDiscardChoice(state, pending, input.discardHandUids, hooks);
    return res.ok ? { ok: true, fullTarget: {}, skipFinalizeCard: true } : res;
  }

  if (pending.kind === 'hand_overflow_discard' && input.kind === 'hand_overflow_discard') {
    const res = resolveHandOverflowDiscardChoice(state, pending, input.discardHandUids);
    return res.ok ? { ok: true, fullTarget: {}, skipFinalizeCard: true } : res;
  }

  return { ok: false, reason: '无法结算当前选择' };
}
