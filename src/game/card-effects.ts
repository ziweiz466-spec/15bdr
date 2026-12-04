/**
 * V4 卡牌前置代价支付与出牌即时效果结算（纯逻辑，严禁依赖 DOM 或浏览器 API）
 */
import type { CardColor, CardEffectSpec } from '../content/types';
import { cardMatchesColor, getStatusStacks, popBackstageTop, pushToBackstage } from './backstage';
import type { BattleState, CardInstance, CardPlayTarget, MemberSlot } from './battle-types';
import { CENTER_SLOT_INDEX, getBackstageCostDelta } from './enemy-traits';
import { onMemberPassivesBackstagePaid } from './member-passives';
import { notifyBackstageLeave } from './relics';
import { getMemberCurrentScore, multiplyMemberScore } from './scoring';

export const MOMENTUM_STATUS_ID = 'status_momentum';
export const MOMENTUM_BONUS_PER_STACK = 2;

export interface EffectContext {
  drawCards: (count: number) => void;
  reshuffleDrawPileIfEmpty: () => void;
  createInstance: (defId: string, name: string, stacks: number) => CardInstance;
  pickRandomIndex: (length: number) => number;
  onEnterBackstage: (card: CardInstance, position: 'top' | 'bottom') => void;
  consumedCards: CardInstance[];
}

function resolveMemberTargets(
  state: BattleState,
  mode: 'selected' | 'all' | 'leftmost' | 'center' | 'edge',
  target?: CardPlayTarget,
): MemberSlot[] {
  if (mode === 'all') return state.members.filter((m) => !m.absent);
  if (mode === 'leftmost') {
    const first = state.members.find((m) => !m.absent);
    return first ? [first] : [];
  }
  if (mode === 'center') {
    const center = state.members[CENTER_SLOT_INDEX];
    return center && !center.absent ? [center] : [];
  }
  if (mode === 'edge') {
    return state.members.filter((m) => !m.absent && (m.slotIndex === 0 || m.slotIndex === 4));
  }
  const idx = target?.memberSlot ?? 0;
  const picked = state.members[idx];
  return picked && !picked.absent ? [picked] : [];
}

function addMemberScore(state: BattleState, member: MemberSlot, baseAmount: number, cardColor: CardColor, perm: boolean): void {
  const momentumStacks = getStatusStacks(state.backstage, MOMENTUM_STATUS_ID);
  const momentumBonus = cardMatchesColor(cardColor, 'red') ? momentumStacks * MOMENTUM_BONUS_PER_STACK : 0;
  const total = baseAmount + momentumBonus;
  if (perm) member.permBonus += total;
  else member.tempBonus += total;
}

/** 支付卡牌前置代价，并触发离场/被动联动 */
export function payCardCosts(
  state: BattleState,
  card: CardInstance,
  target: CardPlayTarget | undefined,
): CardInstance[] {
  const consumedCards: CardInstance[] = [];
  const skipBackstageCost = cardMatchesColor(card.color, 'yellow') && state.turnCounters.nextYellowSkipBackstageCost;
  let usedSkip = false;
  let paidBackstageCount = 0;
  const costDelta = getBackstageCostDelta(state.enemy);

  for (const cost of card.costs ?? []) {
    if (cost.type === 'discard_other_hand') {
      for (let i = 0; i < cost.count; i += 1) {
        const idx = target?.discardHandUid ? state.hand.findIndex((c) => c.uid === target.discardHandUid) : 0;
        const [discarded] = state.hand.splice(idx >= 0 ? idx : 0, 1);
        if (discarded) state.discardPile.push(discarded);
      }
    } else if (cost.type === 'liberate_backstage') {
      if (skipBackstageCost) { usedSkip = true; continue; }
      const total = cost.count + costDelta;
      for (let i = 0; i < total; i += 1) {
        const popped = popBackstageTop(state.backstage, 'discard', state.discardPile, state.hand, state.exhaustPile);
        if (popped) {
          state.turnCounters.liberatedCount += 1;
          paidBackstageCount += 1;
          notifyBackstageLeave(state, popped, 'liberate');
        }
      }
    } else if (cost.type === 'consume_backstage') {
      if (skipBackstageCost) { usedSkip = true; continue; }
      const total = cost.count + costDelta;
      for (let i = 0; i < total; i += 1) {
        const popped = popBackstageTop(state.backstage, 'exhaust', state.discardPile, state.hand, state.exhaustPile);
        if (popped) {
          state.turnCounters.liberatedCount += 1;
          paidBackstageCount += 1;
          consumedCards.push(popped);
          notifyBackstageLeave(state, popped, 'consume');
        }
      }
    } else if (cost.type === 'retrieve_backstage_top') {
      for (let i = 0; i < cost.count; i += 1) {
        const popped = popBackstageTop(state.backstage, 'hand', state.discardPile, state.hand, state.exhaustPile);
        if (popped) {
          notifyBackstageLeave(state, popped, 'retrieve');
        }
      }
    }
  }

  if (usedSkip) state.turnCounters.nextYellowSkipBackstageCost = false;
  if (paidBackstageCount > 0) onMemberPassivesBackstagePaid(state, paidBackstageCount);
  return consumedCards;
}

/** 结算单条出牌即时效果 */
export function applyCardPlayEffect(
  state: BattleState,
  card: CardInstance,
  eff: CardEffectSpec,
  ctx: EffectContext,
  target?: CardPlayTarget,
): void {
  switch (eff.type) {
    case 'add_member_temp_score':
    case 'add_member_perm_score': {
      for (const m of resolveMemberTargets(state, eff.target ?? 'selected', target)) {
        addMemberScore(state, m, eff.amount, card.color, eff.type === 'add_member_perm_score');
      }
      break;
    }
    case 'multiply_member_score': {
      for (const m of resolveMemberTargets(state, eff.target ?? 'selected', target)) {
        multiplyMemberScore(m, eff.factor);
      }
      break;
    }
    case 'lock_member_position': {
      for (const m of resolveMemberTargets(state, eff.target ?? 'selected', target)) {
        m.locked = true;
      }
      break;
    }
    case 'draw_cards':
      ctx.drawCards(eff.count);
      break;
    case 'add_status_backstage': {
      const statusCard = ctx.createInstance(eff.statusId, eff.statusName, eff.stacks);
      const res = pushToBackstage(
        state.backstage,
        statusCard,
        eff.position ?? 'top',
        state.discardPile,
        state.backstageCapacity,
        { allowOverflow: eff.allowOverflow },
      );
      if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict');
      if (res.pushed) ctx.onEnterBackstage(statusCard, eff.position ?? 'top');
      break;
    }
    case 'spotlight_center': {
      const center = state.members[CENTER_SLOT_INDEX];
      if (!center || center.absent) break;
      const currentCap = getMemberCurrentScore(center);
      if (currentCap >= eff.threshold) {
        multiplyMemberScore(center, eff.multiplyFactor);
      } else {
        addMemberScore(state, center, eff.tempScore, card.color, false);
      }
      break;
    }
    case 'combo_red': {
      for (const m of resolveMemberTargets(state, 'selected', target)) {
        addMemberScore(state, m, eff.tempScore, card.color, false);
        if (state.turnCounters.lastCardColor && cardMatchesColor(state.turnCounters.lastCardColor, 'red')) {
          multiplyMemberScore(m, eff.multiplyFactor);
        }
      }
      break;
    }
    case 'edge_or_score': {
      for (const m of resolveMemberTargets(state, 'selected', target)) {
        if (m.slotIndex === 0 || m.slotIndex === 4) {
          multiplyMemberScore(m, eff.multiplyFactor);
        } else {
          addMemberScore(state, m, eff.tempScore, card.color, false);
        }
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
          const currentCap = m.baseScore + m.permBonus + m.tempBonus;
          m.tempBonus += currentCap;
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
          const res = pushToBackstage(state.backstage, buried, 'bottom', state.discardPile, state.backstageCapacity, {
            allowOverflow: eff.allowOverflow,
          });
          if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict');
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
        const res = pushToBackstage(state.backstage, momentum, 'top', state.discardPile, state.backstageCapacity);
        if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict');
        if (res.pushed) ctx.onEnterBackstage(momentum, 'top');
      }
      break;
    }
    case 'full_flood': {
      let liberated = 0;
      while (state.backstage.length > 0) {
        const popped = popBackstageTop(state.backstage, 'discard', state.discardPile, state.hand, state.exhaustPile);
        if (popped) {
          state.turnCounters.liberatedCount += 1;
          liberated += 1;
          notifyBackstageLeave(state, popped, 'liberate');
        }
      }
      if (liberated > 0) onMemberPassivesBackstagePaid(state, liberated);
      state.turnCounters.nextYellowSkipBackstageCost = true;
      break;
    }
    case 'dusty_notebook': {
      for (const m of resolveMemberTargets(state, 'selected', target)) {
        if (m.slotIndex === CENTER_SLOT_INDEX) {
          addMemberScore(state, m, eff.centerPermScore, card.color, true);
        } else {
          addMemberScore(state, m, eff.tempScore, card.color, false);
        }
      }
      break;
    }
    case 'gentle_smile': {
      const looked: CardInstance[] = [];
      for (let i = 0; i < eff.lookCount; i += 1) {
        ctx.reshuffleDrawPileIfEmpty();
        const top = state.drawPile.shift();
        if (!top) break;
        looked.push(top);
      }
      if (looked.length > 0) {
        const pickIdx = Math.min(looked.length - 1, Math.max(0, target?.scryPickIndex ?? 0));
        const [picked] = looked.splice(pickIdx, 1);
        if (picked) {
          const res = pushToBackstage(state.backstage, picked, 'top', state.discardPile, state.backstageCapacity);
          if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict');
          if (res.pushed) ctx.onEnterBackstage(picked, 'top');
          else state.discardPile.push(picked);
        }
        state.discardPile.push(...looked);
      }
      ctx.drawCards(eff.drawCount);
      break;
    }
    case 'riki_huh': {
      for (const m of resolveMemberTargets(state, 'selected', target)) {
        if (state.turnCounters.backstageLeftThisTurn) {
          addMemberScore(state, m, eff.boostedScore, card.color, false);
          multiplyMemberScore(m, eff.boostedFactor);
        } else {
          addMemberScore(state, m, eff.baseScore, card.color, false);
        }
      }
      break;
    }
    default:
      break;
  }
}
