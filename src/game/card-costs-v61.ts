/**
 * V6.1 卡牌前置代价校验与支付扩展（保留弃牌 / 消耗绿状态层数 / 检索过滤 / 合同限制与可打黑牌）
 * 从 card-costs.ts 拆分，严守 350 行红线，严禁依赖 DOM 或浏览器 API。
 */
import type { CardColor, CardCostSpec } from '../content/types';
import { countBackstageColorStacks, isStatusCard, resetCardCountdown } from './backstage';
import type { BattleState, CardInstance, CardPlayTarget } from './battle-types';
import { isCardBlockedAsUnplayable, isContractLimitBlocked } from './card-auras-v61';
import { applyOnDiscardedEffects, type EffectContext } from './card-effects';
import { isBrewOrCountdownCard } from './card-effects-v61';
import { applyEnemyDiscardOrExhaustTrait } from './enemy-traits';
import { advanceBurstCountdownsByTrigger, triggerBrewEvent } from './brew-countdown-v65';
import { onExpPassivesDerivativeTriggered, onExpPassivesDiscardOrSpendGold } from './member-passives-exp';
import { onGbcAndAveDiscard } from './member-passives-flip';
import { hasBackstageOverflowRelic, notifyBackstageLeave, onRelicsDiscardCostPaid } from './relics';
import { onRelicCardExhausted } from './relic-hooks-extra';
import { onBlessingPurpleLeft } from './starter-blessings';

export function checkV61PlayablePreconditions(
  state: BattleState,
  card: CardInstance,
  target: CardPlayTarget | undefined,
  costDelta: number,
  skipPaidBackstageCost: boolean,
): { ok: true } | { ok: false; reason: string } | null {
  if (isCardBlockedAsUnplayable(state, card)) {
    return { ok: false, reason: '诅咒牌无法打出' };
  }
  if (isContractLimitBlocked(state)) {
    return { ok: false, reason: '合同限制：手牌中存在「合同限制」，本回合至多再打出 4 张牌' };
  }
  for (const cost of card.costs ?? []) {
    if (cost.type === 'discard_other_hand_retain') {
      const retainOthers = state.hand.filter((c) => c.uid !== card.uid && Boolean(c.retain));
      if (retainOthers.length < cost.count) {
        return { ok: false, reason: `其他「保留」手牌不足 ${cost.count} 张，无法支付弃置代价` };
      }
      const explicitUids = target?.preCostDiscardUids ?? (target?.discardHandUid ? [target.discardHandUid] : []);
      if (new Set(explicitUids).size !== explicitUids.length) {
        return { ok: false, reason: '不能重复弃置同一张手牌' };
      }
      for (const uid of explicitUids) {
        const match = state.hand.find((c) => c.uid === uid && c.uid !== card.uid);
        if (!match) return { ok: false, reason: '指定的弃置手牌无效' };
        if (!match.retain) return { ok: false, reason: '只能选择带有「保留」的手牌弃置' };
      }
    } else if (cost.type === 'consume_backstage_color_stack' && !skipPaidBackstageCost) {
      const need = cost.count + costDelta;
      const avail = countBackstageColorStacks(state.backstage, [cost.color]);
      if (avail < need) {
        const zh = cost.color === 'green' ? '绿色状态' : cost.color;
        return { ok: false, reason: `需要后台至少 ${need} 层${zh}` };
      }
    }
  }
  if (
    card.playEffects?.some((e) => e.type === 'retrieve_brew_or_countdown_and_draw') &&
    !state.backstage.some(isBrewOrCountdownCard)
  ) {
    return { ok: false, reason: '后台区没有【酝酿】或【倒计时】牌可取回' };
  }
  return null;
}

export function payV61CardCost(
  state: BattleState,
  cost: CardCostSpec,
  target: CardPlayTarget | undefined,
  ctx: EffectContext,
  costDelta: number,
  skipPaidCost: boolean,
  consumedCards: CardInstance[],
): { handled: boolean; paidBackstageDelta: number } {
  const leaveHooks = { drawCards: ctx.drawCards, pickRandomIndex: ctx.pickRandomIndex };
  if (cost.type === 'discard_other_hand_retain') {
    const explicitQueue = target?.preCostDiscardUids
      ? [...target.preCostDiscardUids]
      : target?.discardHandUid
        ? [target.discardHandUid]
        : [];
    const discardedList: CardInstance[] = [];
    for (let i = 0; i < cost.count; i += 1) {
      const wantedUid = explicitQueue[i];
      const idx = wantedUid
        ? state.hand.findIndex((c) => c.uid === wantedUid && Boolean(c.retain))
        : state.hand.findIndex((c) => Boolean(c.retain));
      if (idx < 0) continue;
      const [discarded] = state.hand.splice(idx, 1);
      if (discarded) {
        state.discardPile.push(discarded);
        discardedList.push(discarded);
      }
    }
    for (const discarded of discardedList) applyOnDiscardedEffects(state, discarded, ctx);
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
    return { handled: true, paidBackstageDelta: 0 };
  }

  if (cost.type === 'consume_backstage_color_stack') {
    if (skipPaidCost) return { handled: true, paidBackstageDelta: 0 };
    const total = cost.count + costDelta;
    let paid = 0;
    for (let i = 0; i < total; i += 1) {
      const idx = state.backstage.findIndex((c) => c.color === (cost.color as CardColor));
      if (idx < 0) break;
      const item = state.backstage[idx]!;
      if (isStatusCard(item) && item.stacks > 1) {
        item.stacks -= 1;
        state.turnCounters.liberatedCount += 1;
        paid += 1;
        onRelicCardExhausted(state, 1);
        onExpPassivesDerivativeTriggered(state, 1);
        if (item.color === 'purple') onBlessingPurpleLeft(state, 1, ctx.pickRandomIndex);
      } else {
        state.backstage.splice(idx, 1);
        resetCardCountdown(item);
        if (!isStatusCard(item) && !item.destroyOnLeaveBackstage) state.exhaustPile.push(item);
        state.turnCounters.liberatedCount += 1;
        paid += 1;
        consumedCards.push(item);
        notifyBackstageLeave(state, item, 'consume', leaveHooks);
        applyEnemyDiscardOrExhaustTrait(state, {
          createStatusInstance: ctx.createInstance, createCardById: ctx.createCardById,
          pickRandomIndex: ctx.pickRandomIndex, hasOverflowRelic: () => hasBackstageOverflowRelic(state.relicIds),
          onBackstageEvicted: () => {}, recordEnterBackstage: () => {},
        });
      }
    }
    return { handled: true, paidBackstageDelta: paid };
  }

  return { handled: false, paidBackstageDelta: 0 };
}
