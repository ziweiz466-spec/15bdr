/**
 * V6.0 扩容通用卡出牌效果原语（预知/洗雷/自复制/手牌消耗/消耗计数/牌堆计数/保留计数/盲盒抽卡）
 * 从 card-effects.ts 拆分，严守单文件 350 行红线，严禁依赖 DOM 或浏览器 API。
 */
import type { CardEffectSpec } from '../content/types';
import { applyScryDeckDecisions, exhaustHandCardsByUids, prepareScryCards } from './battle-scry';
import type { BattleState, CardInstance, CardPlayTarget } from './battle-types';
import { getWhiteTokenAmpBonuses, isGeneratableWhiteOrTokenDef } from './card-auras-v61';
import { addMemberScore, applyOnDiscardedEffects, type EffectContext, resolveMemberTargets } from './card-effects';
import { cloneCardInstance, isColorChainMatch } from './card-encore';
import { getCardMultGainFactor } from './enemy-traits';

/** 结算 V6.0 扩容通用卡出牌效果；若未命中返回 false */
export function applyV6CardPlayEffect(
  state: BattleState,
  card: CardInstance,
  eff: CardEffectSpec,
  ctx: EffectContext,
  target?: CardPlayTarget,
): boolean {
  switch (eff.type) {
    case 'scry_deck': {
      const looked = prepareScryCards(state, eff.count, ctx.reshuffleDrawPileIfEmpty);
      const destroyedCount = applyScryDeckDecisions(
        state,
        looked,
        target?.scryActions,
        (disc) => {
          applyOnDiscardedEffects(state, disc, ctx);
        },
        eff.allowDestroyColors,
        {
          pickRandomIndex: ctx.pickRandomIndex,
          createStatusInstance: ctx.createInstance,
          createCardById: ctx.createCardById,
        },
      );
      if (destroyedCount > 0 && eff.drawIfDestroyedCount && eff.drawIfDestroyedCount > 0) {
        ctx.drawCards(eff.drawIfDestroyedCount);
      }
      return true;
    }
    case 'shuffle_card_to_draw_pile': {
      const extra = isGeneratableWhiteOrTokenDef(eff.cardDefId) ? getWhiteTokenAmpBonuses(state).extraGenerate : 0;
      const totalCount = eff.count + extra;
      for (let i = 0; i < totalCount; i += 1) {
        const created = ctx.createCardById(eff.cardDefId);
        if (!created) break;
        if (ctx.shuffleCardIntoDrawPile) {
          ctx.shuffleCardIntoDrawPile(created);
        } else {
          const pos = ctx.pickRandomIndex(state.drawPile.length + 1);
          state.drawPile.splice(pos, 0, created);
        }
      }
      return true;
    }
    case 'copy_self_to_draw_pile': {
      for (let i = 0; i < eff.count; i += 1) {
        const copy = cloneCardInstance(card, { grantExhaust: eff.grantExhaust ?? false });
        if (ctx.shuffleCardIntoDrawPile) {
          ctx.shuffleCardIntoDrawPile(copy);
        } else {
          const pos = ctx.pickRandomIndex(state.drawPile.length + 1);
          state.drawPile.splice(pos, 0, copy);
        }
      }
      return true;
    }
    case 'exhaust_hand_up_to': {
      const uids = target?.exhaustHandUids ?? [];
      if (uids.length > 0) {
        exhaustHandCardsByUids(state, uids, eff.maxCount, {
          createStatusInstance: ctx.createInstance,
          createCardById: ctx.createCardById,
          pickRandomIndex: ctx.pickRandomIndex,
        });
      }
      return true;
    }
    case 'add_turn_indep_mult_per_exhaust': {
      const exhausted = Number(state.battleCounters.extraFlags?.exhaustedCount ?? 0);
      if (exhausted > 0 && eff.divisor > 0) {
        const units = eff.roundUp ? Math.ceil(exhausted / eff.divisor) : Math.floor(exhausted / eff.divisor);
        if (units > 0) {
          const mf = getCardMultGainFactor(state, card);
          const single = mf === 0 ? 1 : Number((1 + (eff.mult - 1) * mf).toFixed(4));
          const prod = Number(Math.pow(single, units).toFixed(4));
          if (prod !== 1) state.teamIndepMults.push(prod);
        }
      }
      return true;
    }
    case 'add_member_temp_score_per_pile': {
      const pileLen = eff.pile === 'draw' ? state.drawPile.length : state.discardPile.length;
      const units = eff.divisor > 0 ? Math.floor(pileLen / eff.divisor) : 0;
      if (units > 0) {
        const total = units * eff.amountPerUnit * (card.valueMultiplier ?? 1);
        for (const m of resolveMemberTargets(state, eff.target ?? 'all', target, ctx.pickRandomIndex)) {
          addMemberScore(state, m, total, card.color, false, false, card.zeroedByEnemy);
        }
      }
      return true;
    }
    case 'add_member_temp_score_per_hand_retain': {
      const retainCount = state.hand.filter((c) => Boolean(c.retain) && c.uid !== card.uid).length;
      if (retainCount > 0) {
        const total = retainCount * eff.amountPerCard * (card.valueMultiplier ?? 1);
        for (const m of resolveMemberTargets(state, eff.target ?? 'all', target, ctx.pickRandomIndex)) {
          addMemberScore(state, m, total, card.color, false, false, card.zeroedByEnemy);
        }
      }
      return true;
    }
    case 'blindbox_draw': {
      const gojoZeroed = state.enemy.traitId === 'act3_gojo' && state.turnCounters.actualCardsPlayed < 1;
      const effectivePlayed = state.turnCounters.cardsPlayed + ctx.currentPlayWeight;
      const comboMet = eff.useColorChain
        ? !gojoZeroed && !card.zeroedByEnemy && isColorChainMatch(state.turnCounters.lastCardColor, card.color)
        : effectivePlayed >= (eff.comboThreshold ?? 999);
      if (comboMet) {
        const looked = prepareScryCards(state, eff.scryCount, ctx.reshuffleDrawPileIfEmpty);
        applyScryDeckDecisions(
          state,
          looked,
          target?.scryActions,
          (disc) => {
            applyOnDiscardedEffects(state, disc, ctx);
          },
          undefined,
          {
            pickRandomIndex: ctx.pickRandomIndex,
            createStatusInstance: ctx.createInstance,
            createCardById: ctx.createCardById,
          },
        );
      }
      ctx.playTopDeckFree();
      return true;
    }
    default:
      return false;
  }
}
