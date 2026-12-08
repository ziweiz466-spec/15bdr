/**
 * V5.1 拓展机制出牌效果原语（战后金币、本回合倍率、本回合手牌上限、任务激活、按色清空后台）
 * 从 card-effects.ts 拆分，严守单文件 350 行红线，严禁依赖 DOM 或浏览器 API。
 */
import type { CardEffectSpec } from '../content/types';
import type { BattleState, CardInstance, CardPlayTarget } from './battle-types';
import { clearBackstageByColor, getBrewedEffectValue } from './card-keywords';
import type { EffectContext } from './card-effects';
import { getCardMultGainFactor } from './enemy-traits';
import { activateBattleQuest, syncBattleQuests } from './quest-engine';
import { notifyBackstageLeave } from './relics';

/** 结算 V5.1 拓展出牌效果；若未命中返回 false */
export function applyExpCardPlayEffect(
  state: BattleState,
  card: CardInstance,
  eff: CardEffectSpec,
  ctx: EffectContext,
  _target?: CardPlayTarget,
): boolean {
  const leaveHooks = { drawCards: ctx.drawCards, pickRandomIndex: ctx.pickRandomIndex };

  switch (eff.type) {
    case 'add_post_battle_gold': {
      if (eff.amount > 0) {
        state.battleCounters.postBattleBonusGold += eff.amount;
      }
      return true;
    }
    case 'add_turn_base_mult': {
      const raw = getBrewedEffectValue(card, 'perform_base_mult', eff.amount);
      const mf = getCardMultGainFactor(state, card);
      const gain = Number((raw * mf).toFixed(4));
      if (gain !== 0) {
        state.teamBaseMult = Number((state.teamBaseMult + gain).toFixed(4));
      }
      return true;
    }
    case 'add_turn_hand_limit': {
      state.turnCounters.turnHandLimitDelta += eff.amount;
      return true;
    }
    case 'activate_quest': {
      activateBattleQuest(state, eff.questId);
      return true;
    }
    case 'clear_backstage_by_color': {
      clearBackstageByColor(state, eff.color, (popped, reason) => {
        notifyBackstageLeave(state, popped, reason, leaveHooks);
      });
      syncBattleQuests(state);
      return true;
    }
    default:
      return false;
  }
}
