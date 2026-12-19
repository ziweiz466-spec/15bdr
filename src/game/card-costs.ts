/**
 * V4.5 卡牌前置代价校验与支付（含多张弃牌、弃牌触发 onDiscarded、紫牌解放与遗物钩子）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import type { CardColor } from '../content/types';
import {
  cardMatchesColor,
  getCardBackstageBlockedReason,
  popBackstageBottom,
  popBackstageByColor,
  popBackstageTop,
} from './backstage';
import type { BattleState, CardInstance, CardPlayTarget } from './battle-types';
import { applyOnDiscardedEffects, type EffectContext } from './card-effects';
import {
  applyEnemyDiscardOrExhaustTrait,
  canPlayCardByEnemyTrait,
  canTargetMemberSlot,
  getBackstageCostDelta,
  getEnemyMaxPlaysPerTurn,
} from './enemy-traits';
import { advanceBurstCountdownsByTrigger, triggerBrewEvent } from './brew-countdown-v65';
import { onMemberPassivesBackstagePaid } from './member-passives';
import { onExpPassivesDiscardOrSpendGold } from './member-passives-exp';
import { onGbcAndAveDiscard } from './member-passives-flip';
import {
  hasBackstageOverflowRelic,
  notifyBackstageLeave,
  onRelicsDiscardCostPaid,
} from './relics';
import { getRelicTurnPlayCap } from './relic-hooks-extra';
import { hasOverloadProtocolRelic } from './relic-hooks-v6';
import { checkV61PlayablePreconditions, payV61CardCost } from './card-costs-v61';

const COLOR_ZH: Partial<Record<CardColor, string>> = {
  red: '红',
  blue: '蓝',
  yellow: '黄',
  green: '绿',
  purple: '紫',
  black: '黑',
  white: '白',
  prism: '彩',
};

/** 校验单张手牌当前是否满足所有前置代价、后台容量与目标约束（禁止空放） */
export function validateCardPlayable(
  state: BattleState,
  card: CardInstance,
  target?: CardPlayTarget,
): { ok: true } | { ok: false; reason: string } {
  const skipBackstageCost =
    cardMatchesColor(card.color, 'yellow') && state.turnCounters.nextYellowSkipBackstageCost;
  const overloadSkip = hasOverloadProtocolRelic(state.relicIds);
  const skipPaidBackstageCost = skipBackstageCost || overloadSkip;
  const costDelta = getBackstageCostDelta(state.enemy);
  const v61Check = checkV61PlayablePreconditions(state, card, target, costDelta, skipPaidBackstageCost);
  if (v61Check && !v61Check.ok) return v61Check;
  const enemyCheck = canPlayCardByEnemyTrait(state, card);
  if (!enemyCheck.ok) return enemyCheck;
  const enemyCap = getEnemyMaxPlaysPerTurn(state.enemy);
  const relicCap = getRelicTurnPlayCap(state.relicIds);
  const maxPlays = Math.min(enemyCap, relicCap);
  if (state.turnCounters.actualCardsPlayed >= maxPlays) {
    const sourceLabel = relicCap < enemyCap ? '遗物限制' : state.enemy.name;
    return { ok: false, reason: `${sourceLabel}：本回合已达出牌上限（${maxPlays} 张）` };
  }

  for (const cost of card.costs ?? []) {
    if (cost.type === 'discard_other_hand') {
      if (state.hand.length - 1 < cost.count) {
        return { ok: false, reason: `其他手牌不足 ${cost.count} 张，无法支付弃置代价` };
      }
      const explicitUids = target?.preCostDiscardUids ?? (target?.discardHandUid ? [target.discardHandUid] : []);
      if (new Set(explicitUids).size !== explicitUids.length) {
        return { ok: false, reason: '不能重复弃置同一张手牌' };
      }
      for (const uid of explicitUids) {
        if (!state.hand.some((c) => c.uid === uid && c.uid !== card.uid)) {
          return { ok: false, reason: '指定的弃置手牌无效' };
        }
      }
    } else if (cost.type === 'discard_random_other_hand') {
      if (state.hand.length - 1 < cost.count) {
        return { ok: false, reason: `其他手牌不足 ${cost.count} 张，无法支付随机弃置代价` };
      }
    } else if (cost.type === 'liberate_backstage' || cost.type === 'liberate_backstage_bottom' || cost.type === 'consume_backstage') {
      if (!skipPaidBackstageCost && state.backstage.length < cost.count + costDelta) {
        return { ok: false, reason: `需要后台至少 ${cost.count + costDelta} 张牌` };
      }
    } else if (cost.type === 'liberate_backstage_color' || cost.type === 'consume_backstage_color') {
      if (!skipPaidBackstageCost) {
        const need = cost.count + costDelta;
        const matchCount = state.backstage.filter((c) => c.color === cost.color).length;
        if (matchCount < need) {
          return { ok: false, reason: `需要后台至少 ${need} 张${COLOR_ZH[cost.color] ?? cost.color}牌` };
        }
      }
    } else if (cost.type === 'retrieve_backstage_top') {
      if (state.backstage.length < cost.count) return { ok: false, reason: '后台区为空，无法取回' };
    } else if (cost.type === 'require_backstage_full') {
      if (state.backstage.length < state.backstageCapacity) {
        return { ok: false, reason: `后台区未满 ${state.backstageCapacity} 格` };
      }
    } else if (cost.type === 'spend_gold') {
      const gold = state.enemyState?.availableGold ?? 0;
      if (gold < cost.amount) {
        return { ok: false, reason: `金币不足（需要 ${cost.amount} 金，当前 ${gold} 金）` };
      }
    }
  }

  const retrievesBeforePut =
    Boolean(card.costs?.some((c) => c.type === 'retrieve_backstage_top')) ||
    (Boolean(card.playEffects?.some((e) => e.type === 'retrieve_backstage_up_to')) && state.backstage.length > 0);
  const putEff = card.playEffects?.find((e) => e.type === 'put_hand_card_backstage');
  if (putEff && putEff.type === 'put_hand_card_backstage') {
    const discardCostCount = (card.costs ?? []).reduce(
      (sum, c) => sum + (c.type === 'discard_other_hand' || c.type === 'discard_random_other_hand' ? c.count : 0),
      0,
    );
    const eligibleOthers = state.hand.filter((c) => c.uid !== card.uid);
    const needOthers = retrievesBeforePut ? 0 : discardCostCount + 1;
    if (eligibleOthers.length < needOthers) {
      return {
        ok: false,
        reason: `需要至少 ${needOthers} 张其他手牌才能完成弃置与投入后台`,
      };
    }
    if (target?.putBackstageHandUid) {
      const chosen = state.hand.find((c) => c.uid === target.putBackstageHandUid && c.uid !== card.uid);
      if (!chosen) return { ok: false, reason: '指定投入后台的手牌无效' };
    }
  }

  const globalOverflow = hasBackstageOverflowRelic(state.relicIds);
  const backstageBlocked = getCardBackstageBlockedReason(state, card, skipBackstageCost, costDelta, globalOverflow, overloadSkip);
  if (backstageBlocked) return { ok: false, reason: backstageBlocked };
  if (card.playEffects?.some((e) => e.type === 'consume_backstage_bottom_up_to') && state.backstage.length === 0) {
    return { ok: false, reason: '后台为空，无法消耗' };
  }
  if (card.playEffects?.some((e) => e.type === 'copy_hand_card')) {
    const others = state.hand.filter((c) => c.uid !== card.uid);
    if (others.length === 0) return { ok: false, reason: '需要至少 1 张其他手牌才能复制' };
    if (target?.copyHandUid && !others.some((c) => c.uid === target.copyHandUid)) {
      return { ok: false, reason: '指定复制的手牌无效' };
    }
  }

  const needsMember =
    Boolean(card.requiresTarget) ||
    Boolean(card.playEffects?.some((e) => 'target' in e && e.target === 'selected'));
  if (needsMember) {
    const idx = target?.memberSlot;
    const member = idx !== undefined ? state.members[idx] : undefined;
    if (!member || member.absent) return { ok: false, reason: '需要指定一位在场角色作为目标' };
    if (!canTargetMemberSlot(state.enemy, card, member.slotIndex)) {
      return { ok: false, reason: `${state.enemy.name}：3 号位无法被指定为红牌目标` };
    }
  }

  return { ok: true };
}

/** 支付卡牌前置代价，触发弃牌回调（onDiscarded）、二手调音器与离场/被动联动 */
export function payCardCosts(
  state: BattleState,
  card: CardInstance,
  target: CardPlayTarget | undefined,
  ctx: EffectContext,
): CardInstance[] {
  const consumedCards: CardInstance[] = [];
  const skipBackstageCost =
    cardMatchesColor(card.color, 'yellow') && state.turnCounters.nextYellowSkipBackstageCost;
  const overloadSkip = hasOverloadProtocolRelic(state.relicIds);
  let usedSkip = false;
  let paidBackstageCount = 0;
  const costDelta = getBackstageCostDelta(state.enemy);
  const leaveHooks = { drawCards: ctx.drawCards, pickRandomIndex: ctx.pickRandomIndex };
  state.turnCounters.lastCostLiberatedColors = [];

  for (const cost of card.costs ?? []) {
    const v61Paid = payV61CardCost(state, cost, target, ctx, costDelta, skipBackstageCost || overloadSkip, consumedCards);
    if (v61Paid.handled) {
      paidBackstageCount += v61Paid.paidBackstageDelta;
      continue;
    }
    if (cost.type === 'discard_other_hand') {
      const explicitQueue = target?.preCostDiscardUids
        ? [...target.preCostDiscardUids]
        : target?.discardHandUid
          ? [target.discardHandUid]
          : [];
      const discardedList: CardInstance[] = [];
      for (let i = 0; i < cost.count; i += 1) {
        const wantedUid = explicitQueue[i];
        const idx = wantedUid ? state.hand.findIndex((c) => c.uid === wantedUid) : 0;
        const [discarded] = state.hand.splice(idx >= 0 ? idx : 0, 1);
        if (discarded) {
          state.discardPile.push(discarded);
          discardedList.push(discarded);
        }
      }
      for (const discarded of discardedList) {
        applyOnDiscardedEffects(state, discarded, ctx);
      }
      if (discardedList.length > 0) {
        triggerBrewEvent(state, 'discard', discardedList.length);
        advanceBurstCountdownsByTrigger(state, 'discard', discardedList.length, (c) => { c.countdownReady = true; });
        onExpPassivesDiscardOrSpendGold(state, discardedList.length);
        onGbcAndAveDiscard(state, discardedList.length, ctx.pickRandomIndex);
        onRelicsDiscardCostPaid(state, ctx.drawCards);
        applyEnemyDiscardOrExhaustTrait(state, {
          createStatusInstance: ctx.createInstance, createCardById: ctx.createCardById,
          pickRandomIndex: ctx.pickRandomIndex, hasOverflowRelic: () => hasBackstageOverflowRelic(state.relicIds),
          onBackstageEvicted: () => {}, recordEnterBackstage: () => {},
        });
      }
    } else if (cost.type === 'discard_random_other_hand') {
      const discardedList: CardInstance[] = [];
      for (let i = 0; i < cost.count && state.hand.length > 0; i += 1) {
        const idx = ctx.pickRandomIndex(state.hand.length);
        const [discarded] = state.hand.splice(Math.min(state.hand.length - 1, Math.max(0, idx)), 1);
        if (discarded) {
          state.discardPile.push(discarded);
          discardedList.push(discarded);
        }
      }
      for (const discarded of discardedList) {
        applyOnDiscardedEffects(state, discarded, ctx);
      }
      if (discardedList.length > 0) {
        triggerBrewEvent(state, 'discard', discardedList.length);
        advanceBurstCountdownsByTrigger(state, 'discard', discardedList.length, (c) => { c.countdownReady = true; });
        onExpPassivesDiscardOrSpendGold(state, discardedList.length);
        onGbcAndAveDiscard(state, discardedList.length, ctx.pickRandomIndex);
        onRelicsDiscardCostPaid(state, ctx.drawCards);
        applyEnemyDiscardOrExhaustTrait(state, {
          createStatusInstance: ctx.createInstance, createCardById: ctx.createCardById,
          pickRandomIndex: ctx.pickRandomIndex, hasOverflowRelic: () => hasBackstageOverflowRelic(state.relicIds),
          onBackstageEvicted: () => {}, recordEnterBackstage: () => {},
        });
      }
    } else if (cost.type === 'liberate_backstage' || cost.type === 'liberate_backstage_bottom') {
      if (overloadSkip) continue;
      if (skipBackstageCost) {
        usedSkip = true;
        continue;
      }
      const total = cost.count + costDelta;
      for (let i = 0; i < total; i += 1) {
        const popped =
          cost.type === 'liberate_backstage_bottom'
            ? popBackstageBottom(state.backstage, 'discard', state.discardPile, state.hand, state.exhaustPile)
            : popBackstageTop(state.backstage, 'discard', state.discardPile, state.hand, state.exhaustPile);
        if (popped) {
          state.turnCounters.liberatedCount += 1;
          paidBackstageCount += 1;
          state.turnCounters.lastCostLiberatedColors?.push(popped.color);
          notifyBackstageLeave(state, popped, 'liberate', leaveHooks);
        }
      }
    } else if (cost.type === 'liberate_backstage_color') {
      if (overloadSkip) continue;
      if (skipBackstageCost) {
        usedSkip = true;
        continue;
      }
      const total = cost.count + costDelta;
      for (let i = 0; i < total; i += 1) {
        const popped = popBackstageByColor(state.backstage, cost.color, state.discardPile);
        if (popped) {
          state.turnCounters.liberatedCount += 1;
          paidBackstageCount += 1;
          notifyBackstageLeave(state, popped, 'liberate', leaveHooks);
        }
      }
    } else if (cost.type === 'consume_backstage_color') {
      if (overloadSkip) continue;
      if (skipBackstageCost) {
        usedSkip = true;
        continue;
      }
      const total = cost.count + costDelta;
      for (let i = 0; i < total; i += 1) {
        const popped = popBackstageByColor(state.backstage, cost.color, state.discardPile, 'exhaust', state.exhaustPile);
        if (popped) {
          state.turnCounters.liberatedCount += 1;
          paidBackstageCount += 1;
          consumedCards.push(popped);
          notifyBackstageLeave(state, popped, 'consume', leaveHooks);
          applyEnemyDiscardOrExhaustTrait(state, {
            createStatusInstance: ctx.createInstance, createCardById: ctx.createCardById,
            pickRandomIndex: ctx.pickRandomIndex, hasOverflowRelic: () => hasBackstageOverflowRelic(state.relicIds),
            onBackstageEvicted: () => {}, recordEnterBackstage: () => {},
          });
        }
      }
    } else if (cost.type === 'consume_backstage') {
      if (overloadSkip) continue;
      if (skipBackstageCost) {
        usedSkip = true;
        continue;
      }
      const total = cost.count + costDelta;
      for (let i = 0; i < total; i += 1) {
        const popped = popBackstageTop(state.backstage, 'exhaust', state.discardPile, state.hand, state.exhaustPile);
        if (popped) {
          state.turnCounters.liberatedCount += 1;
          paidBackstageCount += 1;
          consumedCards.push(popped);
          notifyBackstageLeave(state, popped, 'consume', leaveHooks);
          applyEnemyDiscardOrExhaustTrait(state, {
            createStatusInstance: ctx.createInstance, createCardById: ctx.createCardById,
            pickRandomIndex: ctx.pickRandomIndex, hasOverflowRelic: () => hasBackstageOverflowRelic(state.relicIds),
            onBackstageEvicted: () => {}, recordEnterBackstage: () => {},
          });
        }
      }
    } else if (cost.type === 'retrieve_backstage_top') {
      for (let i = 0; i < cost.count; i += 1) {
        const popped = popBackstageTop(state.backstage, 'hand', state.discardPile, state.hand, state.exhaustPile);
        if (popped) {
          notifyBackstageLeave(state, popped, 'retrieve', leaveHooks);
        }
      }
    } else if (cost.type === 'spend_gold') {
      if (state.enemyState) {
        state.enemyState.availableGold = Math.max(0, (state.enemyState.availableGold ?? 0) - cost.amount);
        state.enemyState.battleGoldDelta -= cost.amount;
      }
      ctx.onGoldDelta?.(-cost.amount);
      onExpPassivesDiscardOrSpendGold(state, 1);
    }
  }

  if (usedSkip) state.turnCounters.nextYellowSkipBackstageCost = false;
  if (paidBackstageCount > 0) onMemberPassivesBackstagePaid(state, paidBackstageCount);
  return consumedCards;
}
