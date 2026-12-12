/**
 * V4.5 扩展卡牌出牌效果（MyGO!!!!! 专属卡、衍生生成、消耗堆计数、后台批消耗、免费打牌库顶）
 * 从 card-effects.ts 拆分，严守单文件 350 行红线，严禁依赖 DOM 或浏览器 API。
 */
import type { CardEffectSpec } from '../content/types';
import { cardMatchesColor, popBackstageBottom, popBackstageTop } from './backstage';
import { syncBattleHandLimit } from './battle-setup';
import type { BattleState, CardInstance, CardPlayTarget } from './battle-types';
import {
  addMemberScore,
  applyCardPlayEffect,
  applyMemberMultiply,
  type EffectContext,
  pushToStateBackstage,
  resolveMemberTargets,
} from './card-effects';
import { advanceAllBackstageCountdowns } from './card-keywords';
import { getWhiteTokenAmpBonuses, isGeneratableWhiteOrTokenDef } from './card-auras-v61';
import { applyEnemyDiscardOrExhaustTrait, getCardMultGainFactor } from './enemy-traits';
import { MAX_HAND_LIMIT } from './member-passives';
import { hasBackstageOverflowRelic, getRelicBackstagePushOptions, notifyBackstageLeave } from './relics';
import { recordPurpleGenerated } from './quest-engine';

/** 查询消耗堆中指定 defId 卡牌的数量（如「抹茶芭菲」） */
export function countCardsInExhaustById(state: BattleState, cardDefId: string): number {
  let count = 0;
  for (const c of state.exhaustPile) {
    if (c.defId === cardDefId) count += 1;
  }
  return count;
}

/** 结算 MyGO 专属与 V4.5 扩展出牌效果；若未处理返回 false */
export function applyExtraCardPlayEffect(
  state: BattleState,
  card: CardInstance,
  eff: CardEffectSpec,
  ctx: EffectContext,
  target?: CardPlayTarget,
): boolean {
  const globalOverflow = hasBackstageOverflowRelic(state.relicIds);
  const leaveHooks = { drawCards: ctx.drawCards, pickRandomIndex: ctx.pickRandomIndex };

  switch (eff.type) {
    case 'generate_card_to_hand': {
      const extra = isGeneratableWhiteOrTokenDef(eff.cardDefId) ? getWhiteTokenAmpBonuses(state).extraGenerate : 0;
      for (let i = 0; i < eff.count + extra; i += 1) {
        if (state.hand.length >= (state.handLimit || MAX_HAND_LIMIT)) break;
        const created = ctx.createCardById(eff.cardDefId);
        if (!created) break;
        state.hand.push(created);
      }
      return true;
    }
    case 'generate_token_backstage': {
      const pos = eff.position ?? 'top';
      const extra = isGeneratableWhiteOrTokenDef(eff.cardDefId) ? getWhiteTokenAmpBonuses(state).extraGenerate : 0;
      for (let i = 0; i < eff.count + extra; i += 1) {
        const token = ctx.createCardById(eff.cardDefId);
        if (!token) break;
        const res = pushToStateBackstage(state, token, pos, eff.allowOverflow, leaveHooks);
        if (res.pushed) {
          if (token.color === 'purple') recordPurpleGenerated(state, Math.max(1, token.stacks));
          ctx.onEnterBackstage(token, pos);
        } else break;
      }
      return true;
    }
    case 'consume_all_backstage_by_id': {
      const removed: CardInstance[] = [];
      for (let i = state.backstage.length - 1; i >= 0; i -= 1) {
        const item = state.backstage[i]!;
        if (item.defId === eff.cardDefId) {
          state.backstage.splice(i, 1);
          if (!item.destroyOnLeaveBackstage) {
            state.exhaustPile.push(item);
          }
          removed.push(item);
        }
      }
      for (const popped of removed) {
        state.turnCounters.liberatedCount += 1;
        notifyBackstageLeave(state, popped, 'consume', leaveHooks);
      }
      const count = removed.length;
      if (count > 0) {
        const targets = resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex, eff.memberDefId);
        if (eff.perCardMode === 'member_temp_score' && eff.amount) {
          for (const m of targets) {
            addMemberScore(state, m, eff.amount * count, card.color, false, false, card.zeroedByEnemy);
          }
        } else if (eff.perCardMode === 'member_multiply' && eff.factor) {
          for (const m of targets) {
            for (let i = 0; i < count; i += 1) {
              applyMemberMultiply(state, m, eff.factor, card);
            }
          }
        } else if (eff.perCardMode === 'member_linear_multiply') {
          const totalFactor = Number((1 + (eff.step ?? 0.4) * count).toFixed(4));
          for (const m of targets) {
            applyMemberMultiply(state, m, totalFactor, card);
          }
        } else if (eff.perCardMode === 'team_and_owner_temp_score') {
          const teamGain = (eff.amount ?? 0) * count;
          const ownerGain = (eff.ownerAmount ?? eff.amount ?? 0) * count;
          for (const m of state.members) {
            if (m.absent) continue;
            const gain = m.defId === eff.memberDefId ? ownerGain : teamGain;
            if (gain !== 0) addMemberScore(state, m, gain, card.color, false, false, card.zeroedByEnemy);
          }
        } else if (eff.perCardMode === 'owner_linear_mult_and_team_score') {
          const teamGain = (eff.amount ?? 0) * count;
          if (teamGain !== 0) {
            for (const m of state.members) {
              if (!m.absent) addMemberScore(state, m, teamGain, card.color, false, false, card.zeroedByEnemy);
            }
          }
          const owner = state.members.find((m) => m.defId === eff.memberDefId && !m.absent);
          if (owner) {
            const totalFactor = Number((1 + (eff.step ?? 0.4) * count).toFixed(4));
            applyMemberMultiply(state, owner, totalFactor, card);
          }
        } else if (eff.perCardMode === 'owner_mult_and_team_score' && eff.factor) {
          const teamGain = (eff.amount ?? 0) * count;
          if (teamGain !== 0) {
            for (const m of state.members) {
              if (!m.absent) addMemberScore(state, m, teamGain, card.color, false, false, card.zeroedByEnemy);
            }
          }
          const owner = state.members.find((m) => m.defId === eff.memberDefId && !m.absent);
          if (owner) {
            const totalFactor = Number(Math.pow(eff.factor, count).toFixed(4));
            applyMemberMultiply(state, owner, totalFactor, card);
          }
        }
      }
      return true;
    }
    case 'add_member_temp_score_if_locked': {
      for (const m of resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex, eff.memberDefId)) {
        const amount = m.locked ? eff.lockedAmount : eff.baseAmount;
        addMemberScore(state, m, amount, card.color, false, false, card.zeroedByEnemy);
      }
      return true;
    }
    case 'add_member_temp_score_if_red_buffed': {
      for (const m of resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex, eff.memberDefId)) {
        const wasRedBuffed = state.turnCounters.redTargetMemberIds.includes(m.defId);
        const amount = wasRedBuffed ? eff.boostedAmount : eff.baseAmount;
        addMemberScore(state, m, amount, card.color, false, false, card.zeroedByEnemy);
      }
      return true;
    }
    case 'equalize_center_trio': {
      const trio = state.members.filter((m) => !m.absent && (m.slotIndex === 1 || m.slotIndex === 2 || m.slotIndex === 3));
      if (trio.length > 0) {
        const maxScore = Math.max(...trio.map((m) => Math.max(0, m.baseScore + m.permBonus + m.tempBonus)));
        for (const m of trio) {
          const cur = Math.max(0, m.baseScore + m.permBonus + m.tempBonus);
          if (maxScore > cur) m.tempBonus += maxScore - cur;
        }
      }
      return true;
    }
    case 'enable_dual_center': {
      state.turnCounters.dualCenterActive = true;
      return true;
    }
    case 'enable_double_card_count': {
      state.turnCounters.doubleCardPlayCount = true;
      return true;
    }
    case 'add_turn_indep_mult': {
      const mf = getCardMultGainFactor(state, card);
      const scaled = mf === 0 ? 1 : Number((1 + (eff.amount - 1) * mf).toFixed(4));
      if (scaled !== 1) state.teamIndepMults.push(scaled);
      return true;
    }
    case 'retrieve_backstage_up_to': {
      if (target?.retrieveBackstageUids) {
        const handLimit = state.handLimit || MAX_HAND_LIMIT;
        for (const uid of target.retrieveBackstageUids.slice(0, eff.maxCount)) {
          const idx = state.backstage.findIndex((c) => c.uid === uid);
          if (idx < 0) continue;
          const [popped] = state.backstage.splice(idx, 1);
          if (!popped) continue;
          const destroyed = popped.color === 'green' || popped.color === 'purple' || Boolean(popped.destroyOnLeaveBackstage);
          if (!destroyed && state.hand.length < handLimit) state.hand.push(popped);
          else if (!destroyed) state.discardPile.push(popped);
          notifyBackstageLeave(state, popped, 'retrieve', leaveHooks);
        }
        return true;
      }
      for (let i = 0; i < eff.maxCount && state.backstage.length > 0; i += 1) {
        const popped = popBackstageTop(state.backstage, 'hand', state.discardPile, state.hand, state.exhaustPile);
        if (popped) {
          notifyBackstageLeave(state, popped, 'retrieve', leaveHooks);
        }
      }
      return true;
    }
    case 'conditional_add_member_temp_score': {
      const weight = state.turnCounters.doubleCardPlayCount ? Math.max(2, ctx.currentPlayWeight) : ctx.currentPlayWeight;
      const effectivePlayed = state.turnCounters.cardsPlayed + weight;
      const amount = effectivePlayed >= eff.minCardsPlayed ? eff.boostedAmount : eff.baseAmount;
      for (const m of resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex, eff.memberDefId)) {
        addMemberScore(state, m, amount, card.color, false, false, card.zeroedByEnemy);
      }
      return true;
    }
    case 'conditional_multiply_member_score': {
      const weight = state.turnCounters.doubleCardPlayCount ? Math.max(2, ctx.currentPlayWeight) : ctx.currentPlayWeight;
      const effectivePlayed = state.turnCounters.cardsPlayed + weight;
      if (effectivePlayed >= eff.minCardsPlayed) {
        for (const m of resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex, eff.memberDefId)) {
          applyMemberMultiply(state, m, eff.factor, card);
        }
      }
      return true;
    }
    case 'add_member_temp_score_per_backstage_left': {
      const total = eff.amountPerLeave * state.turnCounters.backstageLeftCount;
      if (total > 0) {
        for (const m of resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex, eff.memberDefId)) {
          addMemberScore(state, m, total, card.color, false, false, card.zeroedByEnemy);
        }
      }
      return true;
    }
    case 'liberate_all_backstage_draw': {
      let drawMatches = 0;
      while (state.backstage.length > 0) {
        const popped = popBackstageTop(state.backstage, 'discard', state.discardPile, state.hand, state.exhaustPile);
        if (popped) {
          state.turnCounters.liberatedCount += 1;
          if (!eff.drawColors || eff.drawColors.includes(popped.color)) {
            drawMatches += 1;
          }
          notifyBackstageLeave(state, popped, 'liberate', leaveHooks);
        }
      }
      if (drawMatches > 0 && eff.drawPerCard > 0) {
        ctx.drawCards(drawMatches * eff.drawPerCard);
      }
      return true;
    }
    case 'grant_retain_hand': {
      if (state.hand.length > 0) {
        const picked = target?.retainHandUid
          ? state.hand.find((c) => c.uid === target.retainHandUid)
          : state.hand[0];
        if (picked) {
          picked.retain = true;
          if (!picked.keywords.includes('保留')) picked.keywords.unshift('保留');
        }
      }
      if (eff.drawAfterCount && eff.drawAfterCount > 0) {
        ctx.drawCards(eff.drawAfterCount);
      }
      return true;
    }
    case 'add_member_temp_score_per_exhaust_id': {
      const count = countCardsInExhaustById(state, eff.cardDefId);
      if (count > 0) {
        const total = count * eff.amountPerCard;
        for (const m of resolveMemberTargets(state, eff.target ?? 'selected', target, ctx.pickRandomIndex, eff.memberDefId)) {
          addMemberScore(state, m, total, card.color, false, false, card.zeroedByEnemy);
        }
      }
      return true;
    }
    case 'draw_and_if_color_generate': {
      const drawn = ctx.drawCards(eff.drawCount);
      if (drawn.some((c) => cardMatchesColor(c.color, eff.matchColor))) {
        const extra = isGeneratableWhiteOrTokenDef(eff.cardDefId) ? getWhiteTokenAmpBonuses(state).extraGenerate : 0;
        for (let i = 0; i < eff.generateCount + extra; i += 1) {
          if (state.hand.length >= (state.handLimit || MAX_HAND_LIMIT)) break;
          const created = ctx.createCardById(eff.cardDefId);
          if (!created) break;
          state.hand.push(created);
        }
      }
      return true;
    }
    case 'play_top_deck_free': {
      for (let i = 0; i < eff.count; i += 1) {
        ctx.playTopDeckFree();
      }
      return true;
    }
    case 'play_top_deck_free_per_exhaust': {
      const exhaustedCount = countCardsInExhaustById(state, eff.cardDefId);
      const rawTimes = eff.divisor > 0 ? Math.floor(exhaustedCount / eff.divisor) : 0;
      const cap =
        eff.maxFreePlaysPerTurn !== undefined
          ? Math.max(0, eff.maxFreePlaysPerTurn - state.turnCounters.freeTopDeckPlaysUsed)
          : rawTimes;
      const times = Math.min(rawTimes, cap);
      for (let i = 0; i < times; i += 1) {
        state.turnCounters.freeTopDeckPlaysUsed += 1;
        ctx.playTopDeckFree();
      }
      return true;
    }
    case 'draw_if_liberated_color': {
      if (state.turnCounters.lastCostLiberatedColors?.includes(eff.color)) ctx.drawCards(eff.count);
      return true;
    }
    case 'advance_all_countdowns': {
      advanceAllBackstageCountdowns(state, eff.amount, {
        applyEffect: (cdCard, cdEff) => applyCardPlayEffect(state, cdCard, cdEff, ctx, undefined),
        syncHandLimit: () => syncBattleHandLimit(state),
        onBackstageLeave: (c, reason) => notifyBackstageLeave(state, c, reason, leaveHooks),
      });
      return true;
    }
    case 'consume_backstage_bottom_up_to': {
      let consumed = 0;
      for (let i = 0; i < eff.maxCount && state.backstage.length > 0; i += 1) {
        const popped = popBackstageBottom(state.backstage, 'exhaust', state.discardPile, state.hand, state.exhaustPile);
        if (!popped) continue;
        consumed += 1;
        state.turnCounters.liberatedCount += 1;
        notifyBackstageLeave(state, popped, 'consume', leaveHooks);
        applyEnemyDiscardOrExhaustTrait(state, {
          createStatusInstance: ctx.createInstance, createCardById: ctx.createCardById,
          pickRandomIndex: ctx.pickRandomIndex, hasOverflowRelic: () => globalOverflow,
          onBackstageEvicted: () => {}, recordEnterBackstage: () => {},
        });
      }
      if (consumed > 0 && eff.drawPerCard > 0) ctx.drawCards(consumed * eff.drawPerCard);
      return true;
    }
    case 'transform_hand_to_card': {
      const nextHand: CardInstance[] = [];
      for (let i = 0; i < state.hand.length; i += 1) {
        const created = ctx.createCardById(eff.cardDefId);
        if (created) nextHand.push(created);
      }
      state.hand = nextHand;
      return true;
    }
    default:
      return false;
  }
}
