/**
 * V5.1 拓展机制出牌效果原语（战后金币、本回合倍率、本回合手牌上限、任务激活、按色清空/消耗、牌库顶投入、暗度陈仓即刻触发）
 * 从 card-effects.ts 拆分，严守单文件 350 行红线，严禁依赖 DOM 或浏览器 API。
 */
import type { CardEffectSpec } from '../content/types';
import { countBackstageColorStacks, getBackstageCardEffectiveCount, isDestroyedOnBackstageLeave, popBackstageTop, resetCardCountdown } from './backstage';
import { isPurePurpleStatusId } from './battle-purple-mechanics';
import type { BattleState, CardInstance, CardPlayTarget } from './battle-types';
import { cloneCardInstance, triggerCardPerformEffectsImmediately } from './card-encore';
import { clearBackstageByColor, getBrewedEffectValue, isTeamLockImmuneBySupport } from './card-keywords';
import { advanceBurstCountdownsByTrigger, triggerBrewEvent } from './brew-countdown-v65';
import { getGreenStatusAmpBonuses } from './card-auras-v61';
import { addMemberScore, applyMemberMultiply, applyOnDiscardedEffects, type EffectContext, pushToStateBackstage, resolveMemberTargets } from './card-effects';
import { getCardMultGainFactor } from './enemy-traits';
import { relocateAndLockMember } from './member-passives';
import { getBattleWhiteConsumedCount, isDerivativeCard, onExpPassivesDerivativeTriggered, onExpPassivesDiscardOrSpendGold, onExpPassivesWhiteTriggered } from './member-passives-exp';
import { flipMemberToMask, onGbcAndAveDiscard } from './member-passives-flip';
import { activateBattleQuest, isPurpleInverted, recordPurpleGenerated, syncBattleQuests } from './quest-engine';
import { notifyBackstageLeave } from './relics';
import { onRelicCardExhausted } from './relic-hooks-extra';

export { triggerCardPerformEffectsImmediately };

/** 结算 V5.1 拓展出牌效果；若未命中返回 false */
export function applyExpCardPlayEffect(
  state: BattleState,
  card: CardInstance,
  eff: CardEffectSpec,
  ctx: EffectContext,
  target?: CardPlayTarget,
): boolean {
  const leaveHooks = { drawCards: ctx.drawCards, pickRandomIndex: ctx.pickRandomIndex };

  switch (eff.type) {
    case 'add_post_battle_gold': if (eff.amount > 0) state.battleCounters.postBattleBonusGold += eff.amount; return true;
    case 'add_turn_base_mult': {
      let raw = getBrewedEffectValue(card, 'perform_base_mult', eff.amount);
      if (card.color === 'purple' && raw < 0 && isPurpleInverted(state)) raw = -raw;
      const mf = raw < 0 ? 1 : getCardMultGainFactor(state, card);
      const gain = Number((raw * mf).toFixed(4));
      if (gain !== 0) state.teamBaseMult = Number((state.teamBaseMult + gain).toFixed(4));
      return true;
    }
    case 'add_turn_hand_limit': state.turnCounters.turnHandLimitDelta += eff.amount; return true;
    case 'activate_quest': activateBattleQuest(state, eff.questId); return true;
    case 'clear_backstage_by_color': {
      clearBackstageByColor(state, eff.color, (popped, reason) => {
        notifyBackstageLeave(state, popped, reason, leaveHooks);
      });
      syncBattleQuests(state);
      return true;
    }
    case 'add_member_temp_score_per_backstage_color': {
      const count = countBackstageColorStacks(state.backstage, eff.colors);
      if (count > 0) {
        const total = count * eff.amountPerCard;
        for (const m of resolveMemberTargets(state, eff.target ?? 'all', target, ctx.pickRandomIndex, eff.memberDefId)) {
          addMemberScore(state, m, total, card.color, false, false, card.zeroedByEnemy);
        }
      }
      return true;
    }
    case 'consume_all_backstage_by_colors': {
      const removedBs: CardInstance[] = [];
      for (let i = state.backstage.length - 1; i >= 0; i -= 1) {
        const item = state.backstage[i]!;
        if (eff.colors.includes(item.color)) {
          state.backstage.splice(i, 1);
          resetCardCountdown(item);
          if (!isDestroyedOnBackstageLeave(item)) {
            state.exhaustPile.push(item);
          }
          removedBs.push(item);
        }
      }
      for (const popped of removedBs) {
        state.turnCounters.liberatedCount += 1;
        notifyBackstageLeave(state, popped, 'consume', leaveHooks);
      }
      let removedHandCount = 0;
      let removedHandWhiteCount = 0;
      let removedHandDerivCount = 0;
      if (eff.alsoIncludeHand) {
        for (let i = state.hand.length - 1; i >= 0; i -= 1) {
          const h = state.hand[i]!;
          if (eff.colors.includes(h.color)) {
            state.hand.splice(i, 1);
            state.exhaustPile.push(h);
            removedHandCount += 1;
            if (h.color === 'white') removedHandWhiteCount += 1;
            if (isDerivativeCard(h)) removedHandDerivCount += 1;
          }
        }
        if (removedHandCount > 0) onRelicCardExhausted(state, removedHandCount);
      }
      if (removedHandWhiteCount > 0) onExpPassivesWhiteTriggered(state, removedHandWhiteCount);
      if (removedHandDerivCount > 0) onExpPassivesDerivativeTriggered(state, removedHandDerivCount);
      const removedBsCount = removedBs.reduce((sum, item) => sum + getBackstageCardEffectiveCount(item), 0);
      const totalCount = removedBsCount + removedHandCount;
      if (totalCount > 0) {
        if (eff.perCardMode === 'member_temp_score' && eff.amount) {
          for (const m of resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex, eff.memberDefId)) {
            addMemberScore(state, m, eff.amount * totalCount, card.color, false, false, card.zeroedByEnemy);
          }
        } else if (eff.perCardMode === 'member_multiply' && eff.factor) {
          const factor = Number(Math.pow(eff.factor, totalCount).toFixed(4));
          const targets = resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex, eff.memberDefId);
          applyMemberMultiply(state, targets, factor, card);
        } else if (eff.perCardMode === 'team_indep_mult' && eff.factor) {
          const mf = getCardMultGainFactor(state, card);
          const single = mf === 0 ? 1 : Number((1 + (eff.factor - 1) * mf).toFixed(4));
          const prod = Number(Math.pow(single, totalCount).toFixed(4));
          if (prod !== 1) state.teamIndepMults.push(prod);
        } else if (eff.perCardMode === 'team_base_mult' && eff.amount) {
          const mf = getCardMultGainFactor(state, card);
          const gain = Number((eff.amount * totalCount * mf).toFixed(4));
          if (gain !== 0) state.teamBaseMult = Number((state.teamBaseMult + gain).toFixed(4));
        }
      }
      syncBattleQuests(state);
      return true;
    }
    case 'multiply_member_score_per_exhaust': {
      const raw = eff.colorFilter === 'white'
        ? getBattleWhiteConsumedCount(state)
        : eff.colorFilter
          ? state.exhaustPile.filter((c) => c.color === eff.colorFilter).length
          : state.exhaustPile.length;
      const computed = eff.divisor > 0 ? (eff.roundUp ? Math.ceil(raw / eff.divisor) : Math.floor(raw / eff.divisor)) : 0;
      const units = Math.max(eff.minUnits ?? 0, computed);
      if (units > 0) {
        const totalFactor = Number(Math.pow(eff.factor, units).toFixed(4));
        const targets = resolveMemberTargets(state, eff.target ?? 'all', target, ctx.pickRandomIndex, eff.memberDefId);
        applyMemberMultiply(state, targets, totalFactor, card);
        syncBattleQuests(state);
      }
      return true;
    }
    case 'put_top_deck_backstage': {
      for (let i = 0; i < eff.count; i += 1) {
        ctx.reshuffleDrawPileIfEmpty();
        const top = state.drawPile.shift();
        if (!top) break;
        const res = pushToStateBackstage(state, top, 'top', eff.allowOverflow, leaveHooks);
        if (res.pushed) ctx.onEnterBackstage(top, 'top');
        else state.discardPile.push(top);
      }
      return true;
    }
    case 'relocate_and_lock_member': {
      relocateAndLockMember(state, eff.memberDefId, eff.targetSlot);
      return true;
    }
    case 'retrieve_top_and_double_values': {
      const popped = popBackstageTop(state.backstage, 'hand', state.discardPile, state.hand, state.exhaustPile);
      if (popped) {
        popped.valueMultiplier = (popped.valueMultiplier ?? 1) * 2;
        notifyBackstageLeave(state, popped, 'retrieve', leaveHooks);
      }
      return true;
    }
    case 'retrieve_top_and_grant_encore': {
      const popped = popBackstageTop(state.backstage, 'hand', state.discardPile, state.hand, state.exhaustPile);
      if (popped) {
        popped.encoreBonus = (popped.encoreBonus ?? 0) + eff.encoreAmount;
        notifyBackstageLeave(state, popped, 'retrieve', leaveHooks);
      }
      return true;
    }
    case 'add_turn_scaling_indep_mult': {
      const flags = (state.battleCounters.extraFlags ??= {});
      const prevCount = Number(flags[eff.counterKey] ?? 0);
      flags[eff.counterKey] = prevCount + 1;
      const rawMult = Number((eff.baseMult + prevCount * eff.stepBonus).toFixed(4));
      const mf = getCardMultGainFactor(state, card);
      const scaled = mf === 0 ? 1 : Number((1 + (rawMult - 1) * mf).toFixed(4));
      if (scaled !== 1) state.teamIndepMults.push(scaled);
      return true;
    }
    case 'copy_hand_card': {
      const source =
        (target?.copyHandUid ? state.hand.find((c) => c.uid === target.copyHandUid) : undefined) ?? state.hand[0];
      if (source) {
        const copy = cloneCardInstance(source, { grantExhaust: eff.grantExhaust });
        state.hand.push(copy);
      }
      return true;
    }
    case 'add_next_turn_draw': {
      state.battleCounters.nextTurnDrawBonus += eff.count;
      return true;
    }
    case 'add_member_temp_score_center_and_self': {
      const targets = new Map<string, typeof state.members[number]>();
      for (const m of resolveMemberTargets(state, 'center')) targets.set(m.defId, m);
      for (const m of resolveMemberTargets(state, 'member_id', undefined, undefined, eff.memberDefId)) targets.set(m.defId, m);
      for (const m of targets.values()) {
        addMemberScore(state, m, eff.amount * (card.valueMultiplier ?? 1), card.color, false, false, card.zeroedByEnemy);
      }
      return true;
    }
    case 'multiply_center_and_flanks': {
      for (const m of resolveMemberTargets(state, 'center_trio')) {
        applyMemberMultiply(state, m, eff.factor, card);
      }
      syncBattleQuests(state);
      return true;
    }
    case 'draw_if_hand_size_lte': {
      if (state.hand.length <= eff.maxHandSize) {
        ctx.drawCards(eff.count);
      }
      return true;
    }
    case 'discard_all_hand_bonus': {
      const discarded = [...state.hand];
      state.hand = [];
      for (const d of discarded) state.discardPile.push(d);
      for (const d of discarded) applyOnDiscardedEffects(state, d, ctx);
      const count = discarded.length;
      if (count > 0) {
        triggerBrewEvent(state, 'discard', count);
        advanceBurstCountdownsByTrigger(state, 'discard', count, (c) => { c.countdownReady = true; });
        onExpPassivesDiscardOrSpendGold(state, count);
        onGbcAndAveDiscard(state, count, ctx.pickRandomIndex);
        if (eff.drawPerCard) ctx.drawCards(eff.drawPerCard * count);
        if (eff.teamScorePerCard) {
          for (const m of state.members) {
            if (!m.absent) addMemberScore(state, m, eff.teamScorePerCard * count, card.color, false, false, card.zeroedByEnemy);
          }
        }
        if (eff.selfScorePerCard && eff.memberDefId) {
          for (const m of resolveMemberTargets(state, 'member_id', undefined, undefined, eff.memberDefId)) {
            addMemberScore(state, m, eff.selfScorePerCard * count, card.color, false, false, card.zeroedByEnemy);
          }
        }
      }
      if (eff.selfMult && eff.memberDefId) {
        for (const m of resolveMemberTargets(state, 'member_id', undefined, undefined, eff.memberDefId)) {
          applyMemberMultiply(state, m, eff.selfMult, card);
        }
      }
      if (eff.indepMult) {
        const mf = getCardMultGainFactor(state, card);
        const scaled = mf === 0 ? 1 : Number((1 + (eff.indepMult - 1) * mf).toFixed(4));
        if (scaled !== 1) state.teamIndepMults.push(scaled);
      }
      if (eff.flipMemberDefId) flipMemberToMask(state, eff.flipMemberDefId);
      syncBattleQuests(state);
      return true;
    }
    case 'unlock_all_members': {
      let unlocked = 0;
      for (const m of state.members) {
        if (!m.absent && m.locked) {
          m.locked = false;
          unlocked += 1;
        }
      }
      if (unlocked > 0 && eff.teamScorePerUnlocked) {
        for (const m of state.members) {
          if (!m.absent) addMemberScore(state, m, eff.teamScorePerUnlocked * unlocked, card.color, false, false, card.zeroedByEnemy);
        }
      }
      return true;
    }
    case 'add_member_score_per_missing_hand': {
      const missing = Math.max(0, eff.baseline - state.hand.length);
      if (missing > 0) {
        for (const m of resolveMemberTargets(state, 'member_id', undefined, undefined, eff.memberDefId)) {
          addMemberScore(state, m, missing * eff.amountPerMissing, card.color, false, false, card.zeroedByEnemy);
        }
      }
      return true;
    }
    case 'consume_backstage_up_to': {
      for (let i = 0; i < eff.maxCount && state.backstage.length > 0; i += 1) {
        const popped = popBackstageTop(state.backstage, 'exhaust', state.discardPile, state.hand, state.exhaustPile);
        if (popped) {
          state.turnCounters.liberatedCount += 1;
          notifyBackstageLeave(state, popped, 'consume', leaveHooks);
        }
      }
      return true;
    }
    case 'flip_member': {
      flipMemberToMask(state, eff.memberDefId);
      return true;
    }
    case 'lock_random_members': {
      if (isTeamLockImmuneBySupport(state)) return true;
      const pool = state.members.filter((m) => !m.absent && !m.locked);
      for (let i = 0; i < eff.count && pool.length > 0; i += 1) {
        const idx = Math.min(pool.length - 1, Math.max(0, ctx.pickRandomIndex(pool.length)));
        const [picked] = pool.splice(idx, 1);
        if (picked) picked.locked = true;
      }
      return true;
    }
    case 'liberate_backstage_effect': {
      for (let i = 0; i < eff.count && state.backstage.length > 0; i += 1) {
        const popped = popBackstageTop(state.backstage, 'discard', state.discardPile, state.hand, state.exhaustPile);
        if (popped) {
          state.turnCounters.liberatedCount += 1;
          notifyBackstageLeave(state, popped, 'liberate', leaveHooks);
        }
      }
      return true;
    }
    case 'grant_retain_all_hand': {
      for (const h of state.hand) {
        h.retain = true;
        if (!h.keywords.includes('保留')) h.keywords.unshift('保留');
      }
      return true;
    }
    case 'liberate_or_add_status_backstage': {
      if (state.backstage.length > 0) {
        for (let i = 0; i < eff.count && state.backstage.length > 0; i += 1) {
          const popped = popBackstageTop(state.backstage, 'discard', state.discardPile, state.hand, state.exhaustPile);
          if (popped) {
            state.turnCounters.liberatedCount += 1;
            notifyBackstageLeave(state, popped, 'liberate', leaveHooks);
          }
        }
      } else {
        const isPurple = isPurePurpleStatusId(eff.statusId);
        const stacks = isPurple ? eff.stacks : eff.stacks + getGreenStatusAmpBonuses(state).extraStacks;
        const statusCard = ctx.createInstance(eff.statusId, eff.statusName, stacks);
        const pos = statusCard.color === 'green' || isPurple ? 'bottom' : (eff.position ?? 'top');
        const res = pushToStateBackstage(state, statusCard, pos, false, leaveHooks);
        if (res.pushed) {
          if (statusCard.color === 'purple') recordPurpleGenerated(state, stacks);
          ctx.onEnterBackstage(statusCard, pos);
        }
      }
      return true;
    }
    default:
      return false;
  }
}
