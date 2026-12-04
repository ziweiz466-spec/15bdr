/**
 * V4.5 卡牌出牌即时效果与弃牌触发（onDiscarded）结算（纯逻辑，严禁依赖 DOM 或浏览器 API）
 */
import type { CardColor, CardEffectSpec } from '../content/types';
import { cardMatchesColor, getStatusStacks, popBackstageTop, pushToBackstage } from './backstage';
import type { BattleState, CardInstance, CardPlayTarget, MemberSlot } from './battle-types';
import { CENTER_SLOT_INDEX } from './enemy-traits';
import { onMemberPassivesBackstagePaid } from './member-passives';
import {
  hasBackstageOverflowRelic,
  notifyBackstageLeave,
  resolveRelicMemberMultiplyFactor,
} from './relics';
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

export function resolveMemberTargets(
  state: BattleState,
  mode: 'selected' | 'all' | 'leftmost' | 'center' | 'edge' | 'random' | 'member_id',
  target?: CardPlayTarget,
  pickRandomIndex?: (length: number) => number,
  memberDefId?: string,
): MemberSlot[] {
  const active = state.members.filter((m) => !m.absent);
  if (mode === 'all') return active;
  if (mode === 'leftmost') return active[0] ? [active[0]] : [];
  if (mode === 'center') {
    const center = state.members[CENTER_SLOT_INDEX];
    return center && !center.absent ? [center] : [];
  }
  if (mode === 'edge') {
    return active.filter((m) => m.slotIndex === 0 || m.slotIndex === 4);
  }
  if (mode === 'member_id') {
    if (!memberDefId) return [];
    const found = active.find((m) => m.defId === memberDefId);
    return found ? [found] : [];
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

function addMemberScore(
  state: BattleState,
  member: MemberSlot,
  baseAmount: number,
  cardColor: CardColor,
  perm: boolean,
): void {
  const momentumStacks = getStatusStacks(state.backstage, MOMENTUM_STATUS_ID);
  const momentumBonus = cardMatchesColor(cardColor, 'red') ? momentumStacks * MOMENTUM_BONUS_PER_STACK : 0;
  const total = baseAmount + momentumBonus;
  if (perm) member.permBonus += total;
  else member.tempBonus += total;
}

/** 带遗物钩子（超频功放）的角色能力值即时乘算 */
export function applyMemberMultiply(state: BattleState, member: MemberSlot, factor: number): number {
  const resolved = resolveRelicMemberMultiplyFactor(state, factor);
  return multiplyMemberScore(member, resolved.factor);
}

/** 当卡牌因其他牌的弃置代价被弃置时，触发其 onDiscarded 效果（如《废话文学》《摸鱼划水》） */
export function applyOnDiscardedEffects(
  state: BattleState,
  discardedCard: CardInstance,
  ctx: EffectContext,
): void {
  if (!discardedCard.onDiscarded || discardedCard.onDiscarded.length === 0) return;
  const globalOverflow = hasBackstageOverflowRelic(state.relicIds);
  const leaveHooks = { drawCards: ctx.drawCards };

  for (const eff of discardedCard.onDiscarded) {
    if (eff.type === 'put_self_backstage') {
      const idx = state.discardPile.lastIndexOf(discardedCard);
      if (idx >= 0) state.discardPile.splice(idx, 1);
      const res = pushToBackstage(
        state.backstage,
        discardedCard,
        eff.position,
        state.discardPile,
        state.backstageCapacity,
        { allowOverflow: Boolean(eff.allowOverflow) || globalOverflow },
      );
      if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
      if (res.pushed) {
        ctx.onEnterBackstage(discardedCard, eff.position);
      } else {
        state.discardPile.push(discardedCard);
      }
    } else {
      applyCardPlayEffect(state, discardedCard, eff, ctx);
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
): void {
  const globalOverflow = hasBackstageOverflowRelic(state.relicIds);
  const leaveHooks = { drawCards: ctx.drawCards };

  switch (eff.type) {
    case 'add_member_temp_score':
    case 'add_member_perm_score': {
      for (const m of resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex)) {
        addMemberScore(state, m, eff.amount, card.color, eff.type === 'add_member_perm_score');
      }
      break;
    }
    case 'multiply_member_score': {
      const targets = resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex, eff.memberDefId);
      for (const m of targets) {
        applyMemberMultiply(state, m, eff.factor);
      }
      break;
    }
    case 'lock_member_position': {
      for (const m of resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex)) {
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
      const statusCard = ctx.createInstance(eff.statusId, eff.statusName, eff.stacks);
      const res = pushToBackstage(
        state.backstage,
        statusCard,
        eff.position ?? 'top',
        state.discardPile,
        state.backstageCapacity,
        { allowOverflow: Boolean(eff.allowOverflow) || globalOverflow },
      );
      if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
      if (res.pushed) ctx.onEnterBackstage(statusCard, eff.position ?? 'top');
      break;
    }
    case 'put_hand_card_backstage': {
      if (state.hand.length === 0) break;
      const idx = target?.putBackstageHandUid
        ? state.hand.findIndex((c) => c.uid === target.putBackstageHandUid)
        : 0;
      const [picked] = state.hand.splice(idx >= 0 ? idx : 0, 1);
      if (picked) {
        const res = pushToBackstage(
          state.backstage,
          picked,
          eff.position,
          state.discardPile,
          state.backstageCapacity,
          { allowOverflow: Boolean(eff.allowOverflow) || globalOverflow },
        );
        if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
        if (res.pushed) ctx.onEnterBackstage(picked, eff.position);
        else state.hand.splice(Math.max(0, idx), 0, picked);
      }
      break;
    }
    case 'spotlight_center': {
      const center = state.members[CENTER_SLOT_INDEX];
      if (!center || center.absent) break;
      if (getMemberCurrentScore(center) >= eff.threshold) {
        applyMemberMultiply(state, center, eff.multiplyFactor);
      } else {
        addMemberScore(state, center, eff.tempScore, card.color, false);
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
            allowOverflow: Boolean(eff.allowOverflow) || globalOverflow,
          });
          if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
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
        const res = pushToBackstage(state.backstage, momentum, 'top', state.discardPile, state.backstageCapacity, {
          allowOverflow: globalOverflow,
        });
        if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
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
          notifyBackstageLeave(state, popped, 'liberate', leaveHooks);
        }
      }
      if (liberated > 0) onMemberPassivesBackstagePaid(state, liberated);
      state.turnCounters.nextYellowSkipBackstageCost = true;
      break;
    }
    case 'dusty_notebook': {
      for (const m of resolveMemberTargets(state, 'selected', target)) {
        addMemberScore(state, m, m.slotIndex === CENTER_SLOT_INDEX ? eff.centerPermScore : eff.tempScore, card.color, m.slotIndex === CENTER_SLOT_INDEX);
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
          const res = pushToBackstage(state.backstage, picked, 'top', state.discardPile, state.backstageCapacity, {
            allowOverflow: globalOverflow,
          });
          if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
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
          applyMemberMultiply(state, m, eff.boostedFactor);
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
