/**
 * V6.1 协作链补完卡出牌效果原语与交互选牌扩展（严守 350 行红线，严禁依赖 DOM）
 */
import type { CardEffectSpec } from '../content/types';
import { clearBottomPurpleLayer, popBackstageTop, resetCardCountdown } from './backstage';
import type { BattleState, CardInstance, CardPlayTarget, PendingBattleChoice } from './battle-types';
import type { InteractiveHooks, ResolveChoiceInput } from './battle-interactive';
import { addMemberScore, type EffectContext, resolveMemberTargets } from './card-effects';
import { advanceAllBackstageCountdowns, activateCountdownZeroTurn } from './card-keywords';
import { getCardMultGainFactor } from './enemy-traits';
import { isPlayerBurstCountdown, triggerRandomBrewOrAfterglow } from './brew-countdown-v65';
import { getGreenStatusAmpBonuses } from './card-auras-v61';
import { notifyBackstageLeave } from './relics';

/** 判断后台卡牌是否满足《母带重制》筛选条件（【酝酿】或【倒计时】） */
export function isBrewOrCountdownCard(card: Pick<CardInstance, 'brewSpec' | 'countdown' | 'initialCountdown'>): boolean {
  return Boolean(card.brewSpec) || typeof card.countdown === 'number' || typeof card.initialCountdown === 'number';
}

/** 判断后台卡牌是否“已成长或推进过” */
export function hasCardBrewedOrAdvanced(
  card: Pick<CardInstance, 'brewSpec' | 'brewTurns' | 'brewBonus' | 'initialCountdown' | 'countdown'>,
): boolean {
  if ((card.brewTurns ?? 0) > 0 || (card.brewBonus ?? 0) > 0) return true;
  if (typeof card.initialCountdown === 'number' && typeof card.countdown === 'number' && card.countdown < card.initialCountdown) {
    return true;
  }
  return false;
}

/** 选出最适合推进倒计时的后台卡（V6.5：仅限己方【爆发型倒计时】，绝不误触光环型） */
export function pickBestCountdownUid(state: BattleState): string | undefined {
  const candidates = state.backstage.filter((c) => isPlayerBurstCountdown(c) && typeof c.countdown === 'number' && c.countdown > 0);
  if (candidates.length === 0) return undefined;
  candidates.sort((a, b) => (a.countdown ?? 99) - (b.countdown ?? 99));
  return candidates[0]?.uid;
}

/** 结算单张指定后台倒计时卡牌推进 amount 回合 */
export function advanceSingleCountdownCard(
  state: BattleState,
  uid: string | undefined,
  amount: number,
  ctx: EffectContext,
  applyPlayEffectFn: (c: CardInstance, eff: CardEffectSpec) => void,
  syncHandLimitFn: () => void,
): boolean {
  const targetCard = uid ? state.backstage.find((c) => c.uid === uid) : undefined;
  const cdCard =
    targetCard && typeof targetCard.countdown === 'number' && targetCard.countdown > 0
      ? targetCard
      : state.backstage.find((c) => c.uid === pickBestCountdownUid(state));
  if (!cdCard || typeof cdCard.countdown !== 'number' || cdCard.countdown <= 0) return false;
  cdCard.countdown = Math.max(0, cdCard.countdown - amount);
  if (cdCard.countdown === 0) {
    activateCountdownZeroTurn(state, cdCard, {
      applyEffect: applyPlayEffectFn,
      syncHandLimit: syncHandLimitFn,
    });
  }
  return true;
}

/** 结算《母带重制》取回后台【酝酿】或【倒计时】牌并在已成长/推进过时抽牌 */
export function executeRetrieveBrewOrCountdown(
  state: BattleState,
  retrieveUids: readonly string[] | undefined,
  drawCount: number,
  leaveHooks: { drawCards: (n: number) => CardInstance[]; pickRandomIndex?: (len: number) => number },
): void {
  const eligible = state.backstage.filter(isBrewOrCountdownCard);
  if (eligible.length === 0) return;

  let chosenUid = retrieveUids?.[0];
  if (!chosenUid || !eligible.some((c) => c.uid === chosenUid)) {
    const advanced = eligible.find(hasCardBrewedOrAdvanced) ?? eligible[0]!;
    chosenUid = advanced.uid;
  }
  const idx = state.backstage.findIndex((c) => c.uid === chosenUid);
  if (idx < 0) return;
  const popped = state.backstage[idx]!;
  const wasAdvanced = hasCardBrewedOrAdvanced(popped);
  state.backstage.splice(idx, 1);
  resetCardCountdown(popped);
  const destroyed = popped.color === 'green' || popped.color === 'purple' || Boolean(popped.destroyOnLeaveBackstage);
  if (!destroyed) state.hand.push(popped);
  notifyBackstageLeave(state, popped, 'retrieve', leaveHooks);
  if (wasAdvanced && drawCount > 0) {
    leaveHooks.drawCards(drawCount);
  }
}

/** 结算 V6.1 协作链补完卡出牌效果；若未命中返回 false */
export function applyV61CardPlayEffect(
  state: BattleState,
  card: CardInstance,
  eff: CardEffectSpec,
  ctx: EffectContext,
  target: CardPlayTarget | undefined,
  applyPlayEffectFn: (c: CardInstance, e: CardEffectSpec) => void,
  syncHandLimitFn: () => void,
): boolean {
  const leaveHooks = { drawCards: ctx.drawCards, pickRandomIndex: ctx.pickRandomIndex };

  switch (eff.type) {
    case 'retrieve_brew_or_countdown_and_draw': {
      executeRetrieveBrewOrCountdown(state, target?.retrieveBackstageUids, eff.drawCount, leaveHooks);
      return true;
    }
    case 'add_turn_indep_mult_per_turn_derivative': {
      const cnt = state.turnCounters.derivativesTriggeredThisTurn ?? 0;
      const units = eff.divisor > 0 ? Math.floor(cnt / eff.divisor) : 0;
      if (units > 0) {
        const mf = getCardMultGainFactor(state, card);
        const single = mf === 0 ? 1 : Number((1 + (eff.mult - 1) * mf).toFixed(4));
        const prod = Number(Math.pow(single, units).toFixed(4));
        if (prod !== 1) state.teamIndepMults.push(prod);
      }
      return true;
    }
    case 'clear_bottom_purple_layer': {
      for (let i = 0; i < eff.count; i += 1) {
        const cleared = clearBottomPurpleLayer(state.backstage, state.discardPile);
        if (cleared.leftCard) {
          notifyBackstageLeave(state, cleared.leftCard, 'evict', leaveHooks);
        }
      }
      return true;
    }
    case 'advance_one_countdown': {
      advanceSingleCountdownCard(state, target?.advanceCountdownUid, eff.amount, ctx, applyPlayEffectFn, syncHandLimitFn);
      return true;
    }
    case 'brew_random_or_afterglow': {
      triggerRandomBrewOrAfterglow(state, eff.fallbackStacks, {
        pickRandomIndex: ctx.pickRandomIndex,
        createStatusInstance: ctx.createInstance,
        recordEnterBackstage: () => ctx.onEnterBackstage(card, 'bottom'),
        extraGreenStacks: getGreenStatusAmpBonuses(state).extraStacks,
      });
      return true;
    }
    case 'retrieve_pick_and_double_next_play': {
      const uid = target?.retrieveBackstageUids?.[0];
      const idx = uid ? state.backstage.findIndex((c) => c.uid === uid) : 0;
      if (idx >= 0 && state.backstage[idx]) {
        const [popped] = state.backstage.splice(idx, 1);
        if (popped) {
          resetCardCountdown(popped);
          const destroyed = popped.color === 'green' || popped.color === 'purple' || Boolean(popped.destroyOnLeaveBackstage);
          if (!destroyed) {
            popped.doubleNextPlay = true;
            state.hand.push(popped);
          }
          notifyBackstageLeave(state, popped, 'retrieve', leaveHooks);
        }
      }
      if (eff.clearBottomPurple && eff.clearBottomPurple > 0) {
        for (let i = 0; i < eff.clearBottomPurple; i += 1) {
          const cleared = clearBottomPurpleLayer(state.backstage, state.discardPile);
          if (cleared.leftCard) notifyBackstageLeave(state, cleared.leftCard, 'evict', leaveHooks);
        }
      }
      return true;
    }
    case 'unlock_and_move_members': {
      const candidatePool =
        eff.targetMode === 'all_or_selected' && target?.memberSlot !== undefined
          ? state.members.filter((m) => m.slotIndex === target.memberSlot && !m.absent && m.locked)
          : state.members.filter((m) => !m.absent && m.locked);
      if (candidatePool.length === 0) return true;
      for (const m of candidatePool) m.locked = false;
      if (eff.drawPerUnlocked > 0) {
        ctx.drawCards(candidatePool.length * eff.drawPerUnlocked);
      }
      if (eff.randomMove) {
        for (const m of candidatePool) {
          const swapTargets = state.members.filter((o) => !o.absent && !o.locked && o.slotIndex !== m.slotIndex);
          if (swapTargets.length === 0) continue;
          const pick = swapTargets[Math.min(swapTargets.length - 1, Math.max(0, ctx.pickRandomIndex(swapTargets.length)))];
          if (!pick) continue;
          const oldSlot = m.slotIndex;
          const newSlot = pick.slotIndex;
          state.members[newSlot] = m;
          state.members[oldSlot] = pick;
          m.slotIndex = newSlot;
          pick.slotIndex = oldSlot;
          if (state.enemyState) {
            for (const movedId of [m.defId, pick.defId]) {
              if (!state.enemyState.movedMemberIdsThisTurn.includes(movedId)) {
                state.enemyState.movedMemberIdsThisTurn.push(movedId);
              }
            }
          }
        }
      }
      return true;
    }
    default:
      return false;
  }
}

/** 尝试为 V6.1 卡牌建立后台交互选择（母带重制 / 抢拍切入多倒计时） */
export function tryBeginV61InteractiveEffect(
  state: BattleState,
  card: CardInstance,
  target: CardPlayTarget | undefined,
): PendingBattleChoice | null {
  const eff = card.playEffects?.[0];
  if (!eff) return null;

  if (eff.type === 'retrieve_brew_or_countdown_and_draw' && !target?.retrieveBackstageUids) {
    const eligible = state.backstage.filter(isBrewOrCountdownCard);
    if (eligible.length >= 2) {
      return {
        kind: 'retrieve_backstage_up_to',
        card,
        target,
        maxCount: 1,
        minCount: 1,
        filterKind: 'brew_or_countdown',
        drawIfAdvanced: eff.drawCount,
      };
    }
    return null;
  }

  if (eff.type === 'advance_one_countdown' && !target?.advanceCountdownUid) {
    const cdCards = state.backstage.filter((c) => isPlayerBurstCountdown(c) && typeof c.countdown === 'number' && c.countdown > 0);
    if (cdCards.length >= 2) {
      return { kind: 'pick_backstage_countdown', card, target, amount: eff.amount };
    }
    return null;
  }
  if (eff.type === 'retrieve_pick_and_double_next_play' && !target?.retrieveBackstageUids) {
    if (state.backstage.length >= 1) {
      return { kind: 'retrieve_backstage_up_to', card, target, maxCount: 1, minCount: 1 };
    }
    return null;
  }

  return null;
}

/** 结算 V6.1 后台交互选择（母带重制过滤 / 抢拍切入指定倒计时） */
export function applyV61PendingChoice(
  state: BattleState,
  pending: PendingBattleChoice,
  input: ResolveChoiceInput,
  hooks: InteractiveHooks,
  ctxBuilder: (card: CardInstance) => EffectContext,
  applyPlayEffectFn: (c: CardInstance, e: CardEffectSpec) => void,
  syncHandLimitFn: () => void,
): { ok: true; fullTarget: CardPlayTarget } | { ok: false; reason: string } | null {
  if (
    pending.kind === 'retrieve_backstage_up_to' &&
    input.kind === 'retrieve_backstage_up_to' &&
    pending.card.playEffects?.some((e) => e.type === 'retrieve_pick_and_double_next_play')
  ) {
    const eff = pending.card.playEffects.find((e) => e.type === 'retrieve_pick_and_double_next_play')!;
    const uniqueUids = Array.from(new Set(input.retrieveUids));
    if (uniqueUids.length !== 1) return { ok: false, reason: '请选择 1 张后台牌取回' };
    const chosenIdx = state.backstage.findIndex((c) => c.uid === uniqueUids[0]);
    if (chosenIdx < 0) return { ok: false, reason: '所选卡牌不在后台中' };
    const [popped] = state.backstage.splice(chosenIdx, 1);
    if (popped) {
      resetCardCountdown(popped);
      const destroyed = popped.color === 'green' || popped.color === 'purple' || Boolean(popped.destroyOnLeaveBackstage);
      if (!destroyed) {
        popped.doubleNextPlay = true;
        state.hand.push(popped);
      }
      notifyBackstageLeave(state, popped, 'retrieve', { drawCards: hooks.drawCards, pickRandomIndex: hooks.pickRandomIndex });
    }
    if (eff.clearBottomPurple && eff.clearBottomPurple > 0) {
      for (let i = 0; i < eff.clearBottomPurple; i += 1) {
        const cleared = clearBottomPurpleLayer(state.backstage, state.discardPile);
        if (cleared.leftCard) notifyBackstageLeave(state, cleared.leftCard, 'evict', { drawCards: hooks.drawCards, pickRandomIndex: hooks.pickRandomIndex });
      }
    }
    return { ok: true, fullTarget: { ...(pending.target ?? {}), retrieveBackstageUids: uniqueUids } };
  }

  if (
    pending.kind === 'retrieve_backstage_up_to' &&
    input.kind === 'retrieve_backstage_up_to' &&
    pending.filterKind === 'brew_or_countdown'
  ) {
    const uniqueUids = Array.from(new Set(input.retrieveUids));
    if (uniqueUids.length !== 1) return { ok: false, reason: '请选择 1 张【酝酿】或【倒计时】牌取回' };
    const chosen = state.backstage.find((c) => c.uid === uniqueUids[0]);
    if (!chosen || !isBrewOrCountdownCard(chosen)) {
      return { ok: false, reason: '只能取回【酝酿】或【倒计时】牌' };
    }
    executeRetrieveBrewOrCountdown(state, uniqueUids, pending.drawIfAdvanced ?? 0, {
      drawCards: hooks.drawCards,
      pickRandomIndex: hooks.pickRandomIndex,
    });
    return { ok: true, fullTarget: { ...(pending.target ?? {}), retrieveBackstageUids: uniqueUids } };
  }

  if (pending.kind === 'pick_backstage_countdown' && input.kind === 'pick_backstage_countdown') {
    const uid = input.countdownUid;
    const cdCard = uid ? state.backstage.find((c) => c.uid === uid) : undefined;
    if (!cdCard || typeof cdCard.countdown !== 'number' || cdCard.countdown <= 0) {
      return { ok: false, reason: '请选择 1 张【倒计时】牌推进' };
    }
    const ctx = ctxBuilder(pending.card);
    advanceSingleCountdownCard(state, uid, pending.amount, ctx, applyPlayEffectFn, syncHandLimitFn);
    for (const extraEff of pending.card.playEffects ?? []) {
      if (extraEff.type === 'advance_one_countdown') continue;
      if (extraEff.type === 'add_member_temp_score') {
        for (const m of resolveMemberTargets(state, extraEff.target ?? 'selected', pending.target, ctx.pickRandomIndex, extraEff.memberDefId)) {
          addMemberScore(state, m, extraEff.amount * (pending.card.valueMultiplier ?? 1), pending.card.color, false, false, pending.card.zeroedByEnemy);
        }
      }
    }
    return { ok: true, fullTarget: { ...(pending.target ?? {}), advanceCountdownUid: uid } };
  }

  return null;
}

export { advanceAllBackstageCountdowns, popBackstageTop };
