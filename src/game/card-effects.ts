/**
 * V4.5 卡牌出牌即时效果与弃牌触发（onDiscarded）结算（纯逻辑，严禁依赖 DOM 或浏览器 API）
 */
import type { CardColor, CardEffectSpec, MemberTargetMode } from '../content/types';
import { cardMatchesColor, getStatusStacks, popBackstageTop, pushToBackstage } from './backstage';
import { getAffixFirstRedBonus } from './battle-affixes';
import { isPurePurpleStatusId } from './battle-purple-mechanics';
import type { BattleState, CardInstance, CardPlayTarget, MemberSlot } from './battle-types';
import { applyExpCardPlayEffect, triggerCardPerformEffectsImmediately } from './card-effects-exp';
import { applyExtraCardPlayEffect } from './card-effects-extra';
import { applyV6CardPlayEffect } from './card-effects-v6';
import { applyV61CardPlayEffect } from './card-effects-v61';
import { getGreenStatusAmpBonuses, getWhiteTokenAmpBonuses, isWhiteOrDerivativeCard, scaleGreenStatusIntYield } from './card-auras-v61';
import { syncBattleHandLimit } from './battle-setup';
import { consumeSupportFirstRedBonus, getBrewedEffectValue, isTeamLockImmuneBySupport } from './card-keywords';
import { applyEnemyGoldDelta, CENTER_SLOT_INDEX, getCardRedScoreModifier, isBackstageTimeStopped } from './enemy-traits';
import { onExpPassivesRedBuffApplied } from './member-passives-exp';
import { DUAL_CENTER_SLOT_INDEX, isDualCenterActive } from './perform-members';
import { recordPurpleGenerated, syncBattleQuests } from './quest-engine';
import { getRelicBackstagePushOptions, hasBackstageOverflowRelic, notifyBackstageLeave, resolveRelicMemberMultiplyFactor } from './relics';
import { getMemberCurrentScore, multiplyMemberScore, recordMemberMultPop } from './scoring';

export const MOMENTUM_STATUS_ID = 'status_momentum';
export const MOMENTUM_BONUS_PER_STACK = 2;

export interface EffectContext {
  drawCards: (count: number) => CardInstance[];
  reshuffleDrawPileIfEmpty: () => void;
  createInstance: (defId: string, name: string, stacks: number) => CardInstance;
  createCardById: (id: string) => CardInstance | null;
  pickRandomIndex: (length: number) => number;
  onEnterBackstage: (card: CardInstance, position: 'top' | 'bottom') => void;
  playTopDeckFree: () => void;
  currentPlayWeight: number;
  isColorChainMatch?: boolean;
  shuffleCardIntoDrawPile?: (card: CardInstance) => void;
  consumedCards: CardInstance[];
  onGoldDelta?: (delta: number) => void;
}

export function resolveMemberTargets(
  state: BattleState,
  mode: MemberTargetMode,
  target?: CardPlayTarget,
  pickRandomIndex?: (length: number) => number,
  memberDefId?: string,
): MemberSlot[] {
  const active = state.members.filter((m) => !m.absent);
  if (mode === 'all') return active;
  if (mode === 'leftmost') return active[0] ? [active[0]] : [];
  if (mode === 'center') {
    const dual = isDualCenterActive(state);
    return active.filter(
      (m) => m.slotIndex === CENTER_SLOT_INDEX || (dual && m.slotIndex === DUAL_CENTER_SLOT_INDEX),
    );
  }
  if (mode === 'edge') {
    return active.filter((m) => m.slotIndex === 0 || m.slotIndex === 4);
  }
  if (mode === 'flank_center') {
    return active.filter((m) => m.slotIndex === 1 || m.slotIndex === 3);
  }
  if (mode === 'center_trio') {
    return active.filter((m) => m.slotIndex === 1 || m.slotIndex === 2 || m.slotIndex === 3);
  }
  if (mode === 'member_id') {
    if (!memberDefId) return [];
    const found = active.find((m) => m.defId === memberDefId);
    return found ? [found] : [];
  }
  if (mode === 'left_of_member') {
    if (!memberDefId) return [];
    const anchor = active.find((m) => m.defId === memberDefId);
    if (!anchor || anchor.slotIndex <= 0) return [];
    const left = state.members[anchor.slotIndex - 1];
    return left && !left.absent ? [left] : [];
  }
  if (mode === 'random') {
    if (active.length === 0) return [];
    const rIdx = pickRandomIndex ? pickRandomIndex(active.length) : 0;
    const picked = active[Math.min(active.length - 1, Math.max(0, rIdx))];
    return picked ? [picked] : [];
  }
  const idx = target?.memberSlot ?? 0;
  const picked = state.members[idx];
  return picked && !picked.absent ? [picked] : [];
}

export function addMemberScore(
  state: BattleState,
  member: MemberSlot,
  baseAmount: number,
  cardColor: CardColor,
  perm: boolean,
  fromDiscard = false,
  zeroedByEnemy = false,
): void {
  const mod = getCardRedScoreModifier(state, { color: cardColor, zeroedByEnemy });
  if (mod.mult === 0) return;
  const isRed = cardMatchesColor(cardColor, 'red');
  const momentumStacks = isBackstageTimeStopped(state) ? 0 : getStatusStacks(state.backstage, MOMENTUM_STATUS_ID);
  const momentumBonus = isRed ? scaleGreenStatusIntYield(state, momentumStacks * MOMENTUM_BONUS_PER_STACK) : 0;
  const affixBonus =
    isRed && !fromDiscard ? getAffixFirstRedBonus(state.specialAffix, state.turnCounters.redPlayedThisTurn) : 0;
  const rawTotal = baseAmount + momentumBonus + affixBonus + (fromDiscard ? 0 : mod.flatAdd);
  const total = mod.mult === 1 ? rawTotal : Math.floor(rawTotal * mod.mult);
  if (perm) member.permBonus += total;
  else member.tempBonus += total;
  if (isRed && !fromDiscard && total > 0) onExpPassivesRedBuffApplied(state, member, total);
  syncBattleQuests(state);
}

/** 带遗物钩子（超频功放）与敌方修正的角色能力值即时乘算（支持单人或全队同批均匀乘算） */
export function applyMemberMultiply(
  state: BattleState,
  targetOrTargets: MemberSlot | readonly MemberSlot[],
  factor: number,
  card?: Pick<CardInstance, 'color' | 'zeroedByEnemy'>,
): number {
  const list = Array.isArray(targetOrTargets) ? targetOrTargets : [targetOrTargets];
  if (list.length === 0) return 0;
  const mod = card ? getCardRedScoreModifier(state, card) : { mult: 1, flatAdd: 0 };
  if (mod.mult === 0) return getMemberCurrentScore(list[0]!);
  const adjusted = mod.mult === 1 ? factor : Number((1 + (factor - 1) * mod.mult).toFixed(4));
  const resolved = resolveRelicMemberMultiplyFactor(state, adjusted).factor;
  let last = 0;
  for (const m of list) last = multiplyMemberScore(m, resolved, state);
  return last;
}

/** 统一向后台置入卡牌并自动处理魔改机箱紫牌入顶与满格溢出回调 */
export function pushToStateBackstage(
  state: BattleState,
  card: CardInstance,
  position: 'top' | 'bottom',
  extraAllowOverflow: boolean | undefined,
  leaveHooks: { drawCards?: (n: number) => void; pickRandomIndex?: (len: number) => number },
) {
  const pushOpts = getRelicBackstagePushOptions(state.relicIds, Boolean(extraAllowOverflow));
  const res = pushToBackstage(state.backstage, card, position, state.discardPile, state.backstageCapacity, pushOpts);
  if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
  return res;
}

/** 当卡牌因其他牌的弃置代价被弃置时，触发其 onDiscarded 效果（如《废话文学》《摸鱼划水》） */
export function applyOnDiscardedEffects(
  state: BattleState,
  discardedCard: CardInstance,
  ctx: EffectContext,
): void {
  if (!discardedCard.onDiscarded || discardedCard.onDiscarded.length === 0) return;
  const leaveHooks = { drawCards: ctx.drawCards, pickRandomIndex: ctx.pickRandomIndex };

  for (const eff of discardedCard.onDiscarded) {
    if (eff.type === 'put_self_backstage') {
      const idx = state.discardPile.lastIndexOf(discardedCard);
      if (idx >= 0) state.discardPile.splice(idx, 1);
      const res = pushToStateBackstage(state, discardedCard, eff.position, eff.allowOverflow, leaveHooks);
      if (res.pushed) ctx.onEnterBackstage(discardedCard, eff.position);
      else state.discardPile.push(discardedCard);
    } else {
      applyCardPlayEffect(state, discardedCard, eff, ctx, undefined, true);
    }
  }
}

/** 结算单条出牌即时效果 */
export function applyCardPlayEffect(
  state: BattleState,
  card: CardInstance,
  eff: CardEffectSpec,
  ctx: EffectContext,
  target?: CardPlayTarget,
  fromDiscard = false,
): void {
  if (applyExpCardPlayEffect(state, card, eff, ctx, target)) return;
  if (applyExtraCardPlayEffect(state, card, eff, ctx, target)) return;
  if (applyV6CardPlayEffect(state, card, eff, ctx, target)) return;
  if (applyV61CardPlayEffect(state, card, eff, ctx, target, (c, e) => applyCardPlayEffect(state, c, e, ctx, undefined), () => syncBattleHandLimit(state))) return;

  const globalOverflow = hasBackstageOverflowRelic(state.relicIds);
  const leaveHooks = { drawCards: ctx.drawCards, pickRandomIndex: ctx.pickRandomIndex };

  switch (eff.type) {
    case 'add_member_temp_score':
    case 'add_member_perm_score': {
      const vm = card.valueMultiplier ?? 1;
      const whiteAmp = isWhiteOrDerivativeCard(card) ? getWhiteTokenAmpBonuses(state).bonusScore : 0;
      const brewed = (eff.type === 'add_member_temp_score' ? getBrewedEffectValue(card, 'temp_score', eff.amount) : eff.amount) + whiteAmp;
      const supportBonus = cardMatchesColor(card.color, 'red') && !fromDiscard ? consumeSupportFirstRedBonus(state) : 0;
      const targets = resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex, eff.memberDefId);
      targets.forEach((m, idx) => {
        const amt = brewed * vm + (idx === 0 ? supportBonus : 0);
        addMemberScore(state, m, amt, card.color, eff.type === 'add_member_perm_score', fromDiscard, card.zeroedByEnemy);
      });
      break;
    }
    case 'multiply_member_score': {
      const factor = getBrewedEffectValue(card, 'member_mult', eff.factor);
      const targets = resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex, eff.memberDefId);
      applyMemberMultiply(state, targets, factor, card);
      syncBattleQuests(state);
      break;
    }
    case 'lock_member_position': {
      if (isTeamLockImmuneBySupport(state)) break;
      for (const m of resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex, eff.memberDefId)) {
        m.locked = true;
      }
      break;
    }
    case 'draw_cards':
      ctx.drawCards(eff.count);
      break;
    case 'draw_until_hand_size': {
      const need = Math.max(0, eff.targetSize - state.hand.length);
      if (need > 0) ctx.drawCards(need);
      break;
    }
    case 'add_status_backstage': {
      const rawStacks = eff.comboColorStacks && ctx.isColorChainMatch ? eff.comboColorStacks : eff.stacks;
      const isPurple = isPurePurpleStatusId(eff.statusId);
      const stacks = isPurple ? rawStacks : rawStacks + getGreenStatusAmpBonuses(state).extraStacks;
      const statusCard = ctx.createInstance(eff.statusId, eff.statusName, stacks);
      const pos = statusCard.color === 'green' || isPurple ? 'bottom' : (eff.position ?? 'top');
      const res = pushToStateBackstage(state, statusCard, pos, eff.allowOverflow, leaveHooks);
      if (res.pushed) {
        if (statusCard.color === 'purple') recordPurpleGenerated(state, stacks);
        ctx.onEnterBackstage(statusCard, pos);
      }
      break;
    }
    case 'put_hand_card_backstage': {
      if (state.hand.length === 0) break;
      const explicitIdx = target?.putBackstageHandUid ? state.hand.findIndex((c) => c.uid === target.putBackstageHandUid) : -1;
      const idx = explicitIdx >= 0 ? explicitIdx : 0;
      const [picked] = state.hand.splice(idx, 1);
      if (picked) {
        const res = pushToStateBackstage(state, picked, eff.position, eff.allowOverflow, leaveHooks);
        if (res.pushed) {
          ctx.onEnterBackstage(picked, eff.position);
          if (eff.triggerPerformOnce) triggerCardPerformEffectsImmediately(state, picked);
        } else state.hand.splice(idx, 0, picked);
      }
      break;
    }
    case 'spotlight_center': {
      for (const center of resolveMemberTargets(state, 'center')) {
        if (getMemberCurrentScore(center) >= eff.threshold) {
          applyMemberMultiply(state, center, eff.multiplyFactor);
        } else {
          addMemberScore(state, center, eff.tempScore, card.color, false);
        }
      }
      break;
    }
    case 'combo_red': {
      for (const m of resolveMemberTargets(state, 'selected', target)) {
        addMemberScore(state, m, eff.tempScore, card.color, false);
        if (state.turnCounters.lastCardColor && cardMatchesColor(state.turnCounters.lastCardColor, 'red')) {
          applyMemberMultiply(state, m, eff.multiplyFactor);
        }
      }
      break;
    }
    case 'edge_or_score': {
      for (const m of resolveMemberTargets(state, 'selected', target)) {
        if (m.slotIndex === 0 || m.slotIndex === 4) applyMemberMultiply(state, m, eff.multiplyFactor);
        else addMemberScore(state, m, eff.tempScore, card.color, false);
      }
      break;
    }
    case 'duo_harmony': {
      const idx = target?.memberSlot ?? 0;
      const bonus = state.turnCounters.lastCardColor && cardMatchesColor(state.turnCounters.lastCardColor, 'blue') ? eff.blueComboBonus : 0;
      for (const slot of [idx - 1, idx, idx + 1]) {
        const m = state.members[slot];
        if (m && !m.absent) addMemberScore(state, m, eff.baseScore + bonus, card.color, false);
      }
      break;
    }
    case 'runaway_solo': {
      for (const m of state.members) {
        if (m.absent) continue;
        if (m.slotIndex === CENTER_SLOT_INDEX) {
          m.tempBonus += getMemberCurrentScore(m);
          recordMemberMultPop(state, m.defId, 2);
        } else {
          const minTemp = -(m.baseScore + m.permBonus);
          m.tempBonus = Math.max(minTemp, m.tempBonus - eff.otherPenalty);
        }
      }
      break;
    }
    case 'bury_hand_card': {
      ctx.drawCards(eff.drawCount);
      if (state.hand.length > 0) {
        const idx = target?.buryHandUid ? state.hand.findIndex((c) => c.uid === target.buryHandUid) : 0;
        const [buried] = state.hand.splice(idx >= 0 ? idx : 0, 1);
        if (buried) {
          const res = pushToStateBackstage(state, buried, 'bottom', eff.allowOverflow, leaveHooks);
          if (res.pushed) ctx.onEnterBackstage(buried, 'bottom');
          else state.hand.splice(Math.max(0, idx), 0, buried);
        }
      }
      break;
    }
    case 'improv_arrange': {
      ctx.drawCards(eff.drawCount);
      let redDiscarded = 0;
      for (let i = 0; i < eff.discardCount && state.hand.length > 0; i += 1) {
        const preferredUid = target?.discardHandUids?.[i];
        const idx = preferredUid ? state.hand.findIndex((c) => c.uid === preferredUid) : 0;
        const [discarded] = state.hand.splice(idx >= 0 ? idx : 0, 1);
        if (discarded) {
          if (cardMatchesColor(discarded.color, 'red')) redDiscarded += 1;
          state.discardPile.push(discarded);
        }
      }
      if (redDiscarded > 0) {
        const momentum = ctx.createInstance(MOMENTUM_STATUS_ID, '气势', redDiscarded);
        const res = pushToStateBackstage(state, momentum, 'bottom', false, leaveHooks);
        if (res.pushed) ctx.onEnterBackstage(momentum, 'bottom');
      }
      break;
    }
    case 'full_flood': {
      while (state.backstage.length > 0) {
        const popped = popBackstageTop(state.backstage, 'discard', state.discardPile, state.hand, state.exhaustPile);
        if (popped) { state.turnCounters.liberatedCount += 1; notifyBackstageLeave(state, popped, 'liberate', leaveHooks); }
      }
      state.turnCounters.nextYellowSkipBackstageCost = true;
      break;
    }
    case 'mimic_chest_gamble': {
      if (state.enemyState) {
        state.enemyState.handLimitDelta += eff.handLimitDelta;
        applyEnemyGoldDelta(state, eff.gold, {
          createStatusInstance: ctx.createInstance, createCardById: ctx.createCardById, pickRandomIndex: ctx.pickRandomIndex,
          hasOverflowRelic: () => globalOverflow, onBackstageEvicted: () => {}, recordEnterBackstage: () => {}, onGoldDelta: ctx.onGoldDelta,
        });
      }
      break;
    }
    default: break;
  }
}
