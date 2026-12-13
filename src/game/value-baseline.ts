/**
 * D-044 静态价值换算基线（Act 1 / Act 2 / Act 3）
 * 纯逻辑模块，严禁依赖 DOM 或 Math.random。
 */
import { PHASE1_CARDS } from '../content/catalog';
import type { CardCostSpec, CardDef, CardEffectSpec } from '../content/types';
import { getGeneralRewardPool } from './reward-pool';

export interface ActStaticBaseline {
  readonly act: 1 | 2 | 3;
  /** 单回合基准基本分 B_a */
  readonly baseScore: number;
  /** 单回合基准倍率 M_a */
  readonly baseMult: number;
  /** 1 张手牌动作机会成本（通常为负值） */
  readonly handOpportunityCost: number;
  /** +1 抽牌价值 */
  readonly drawOne: number;
  /** +0.1 全队基础倍率价值 */
  readonly teamBaseMultPerTenth: number;
  /** ×1.1 全队独立倍率价值 */
  readonly teamIndepMultPerTenth: number;
  /** 1 次弃置手牌代价（负值） */
  readonly discardCost: number;
  /** 1 次解放后台代价（负值） */
  readonly liberateCost: number;
  /** 1 次消耗后台代价（负值） */
  readonly consumeBackstageCost: number;
  /** 1 层纯净紫牌负面折算（负值） */
  readonly purePurplePenalty: number;
}

export const ACT_STATIC_BASELINES: Readonly<Record<1 | 2 | 3, ActStaticBaseline>> = {
  1: {
    act: 1,
    baseScore: 42,
    baseMult: 1.4,
    handOpportunityCost: -7,
    drawOne: 10,
    teamBaseMultPerTenth: 3.0,
    teamIndepMultPerTenth: 4.2,
    discardCost: -5,
    liberateCost: -6,
    consumeBackstageCost: -10,
    purePurplePenalty: -8,
  },
  2: {
    act: 2,
    baseScore: 140,
    baseMult: 2.2,
    handOpportunityCost: -10,
    drawOne: 13,
    teamBaseMultPerTenth: 6.4,
    teamIndepMultPerTenth: 14.0,
    discardCost: -6,
    liberateCost: -7,
    consumeBackstageCost: -12,
    purePurplePenalty: -11,
  },
  3: {
    act: 3,
    baseScore: 320,
    baseMult: 3.2,
    handOpportunityCost: -13,
    drawOne: 17,
    teamBaseMultPerTenth: 10.0,
    teamIndepMultPerTenth: 32.0,
    discardCost: -8,
    liberateCost: -9,
    consumeBackstageCost: -15,
    purePurplePenalty: -14,
  },
};

export interface StaticCardEvaluation {
  cardId: string;
  name: string;
  rarity: CardDef['rarity'];
  color: CardDef['color'];
  act: 1 | 2 | 3;
  rawGain: number;
  costDelta: number;
  opportunityCost: number;
  netValue: number;
}

function getTargetCount(target?: string): number {
  if (target === 'all') return 5;
  if (target === 'center_trio') return 3;
  if (target === 'edge' || target === 'flank_center') return 2;
  return 1;
}

function estimateCostDelta(costs: readonly CardCostSpec[] | undefined, b: ActStaticBaseline): number {
  if (!costs || costs.length === 0) return 0;
  let total = 0;
  for (const c of costs) {
    switch (c.type) {
      case 'discard_other_hand':
      case 'discard_other_hand_retain':
      case 'discard_random_other_hand':
        total += b.discardCost * c.count;
        break;
      case 'liberate_backstage':
      case 'liberate_backstage_bottom':
      case 'liberate_backstage_color':
        total += b.liberateCost * c.count;
        break;
      case 'consume_backstage':
      case 'consume_backstage_color':
      case 'consume_backstage_color_stack':
        total += b.consumeBackstageCost * c.count;
        break;
      case 'retrieve_backstage_top':
        total += 2 * c.count;
        break;
      case 'spend_gold':
        total -= Math.round(c.amount * 0.4);
        break;
      case 'require_backstage_full':
        total -= 4;
        break;
    }
  }
  return total;
}

function estimateSingleEffectGain(eff: CardEffectSpec, b: ActStaticBaseline): number {
  const avgSingleBase = Math.max(8, Math.round(b.baseScore * 0.3));
  switch (eff.type) {
    case 'add_member_temp_score':
    case 'add_member_perm_score':
      return eff.amount * getTargetCount(eff.target) * (eff.type === 'add_member_perm_score' ? 1.8 : 1);
    case 'add_member_temp_score_center_and_self':
      return eff.amount * 2;
    case 'add_member_temp_score_if_locked':
      return ((eff.baseAmount + eff.lockedAmount) * 0.5) * getTargetCount(eff.target);
    case 'add_member_temp_score_if_red_buffed':
      return ((eff.baseAmount + eff.boostedAmount) * 0.5) * getTargetCount(eff.target);
    case 'conditional_add_member_temp_score':
      return ((eff.baseAmount + eff.boostedAmount) * 0.5) * getTargetCount(eff.target);
    case 'multiply_member_score':
    case 'conditional_multiply_member_score':
      return avgSingleBase * (eff.factor - 1) * getTargetCount(eff.target);
    case 'multiply_member_score_per_exhaust':
      return avgSingleBase * (eff.factor - 1) * 2 * getTargetCount(eff.target);
    case 'multiply_center_and_flanks':
      return avgSingleBase * 2 * (eff.factor - 1);
    case 'draw_cards':
      return b.drawOne * eff.count;
    case 'draw_if_liberated_color':
    case 'draw_if_hand_size_lte':
      return b.drawOne * eff.count * 0.5;
    case 'draw_until_hand_size':
      return b.drawOne * Math.max(1, eff.targetSize - 3);
    case 'add_next_turn_draw':
      return b.drawOne * eff.count * 0.85;
    case 'perform_flat_score':
      return eff.amount;
    case 'perform_team_base_mult':
    case 'add_turn_base_mult':
      return eff.amount * 10 * b.teamBaseMultPerTenth;
    case 'perform_team_indep_mult':
    case 'add_turn_indep_mult':
      return (eff.amount - 1) * 10 * b.teamIndepMultPerTenth;
    case 'add_turn_scaling_indep_mult':
      return (eff.baseMult - 1) * 10 * b.teamIndepMultPerTenth;
    case 'perform_per_backstage_base_mult':
    case 'perform_per_distinct_color_base_mult':
      return eff.amount * 3 * 10 * b.teamBaseMultPerTenth;
    case 'perform_per_backstage_color_base_mult':
      return eff.amount * 2 * 10 * b.teamBaseMultPerTenth;
    case 'perform_per_backstage_color_indep_mult':
      return (eff.multPerCard - 1) * 2 * 10 * b.teamIndepMultPerTenth;
    case 'perform_per_backstage_crafted_indep_mult':
      return (eff.multPerCard - 1) * 2 * 10 * b.teamIndepMultPerTenth;
    case 'perform_per_backstage_pair_indep_mult':
      return (eff.multPerPair - 1) * 2 * 10 * b.teamIndepMultPerTenth;
    case 'perform_per_cards_played_base_mult':
      return eff.amount * 2 * 10 * b.teamBaseMultPerTenth;
    case 'add_status_backstage': {
      const isPurple =
        eff.statusId === 'status_nervous' ||
        eff.statusId === 'status_off_pitch' ||
        eff.statusId === 'status_distracted' ||
        eff.statusId === 'status_stiff';
      return isPurple ? b.purePurplePenalty * eff.stacks : 4.5 * eff.stacks;
    }
    case 'put_self_backstage':
      return 3;
    case 'put_hand_card_backstage':
      return eff.triggerPerformOnce ? 8 : 3.5;
    case 'retrieve_backstage_top':
      return 4 * eff.count;
    case 'retrieve_backstage_up_to':
      return 4 * Math.min(2, eff.maxCount);
    case 'consume_backstage_bottom_up_to':
      return eff.maxCount * (Math.abs(b.purePurplePenalty) * 0.5 + b.drawOne * eff.drawPerCard * 0.8);
    case 'advance_all_countdowns':
      return 5 * eff.amount;
    case 'grant_retain_hand':
      return 4 + b.drawOne * (eff.drawAfterCount ?? 0);
    case 'grant_retain_all_hand':
      return 8;
    case 'generate_card_to_hand':
      return 5 * eff.count;
    case 'generate_token_backstage':
      return 4 * eff.count;
    case 'liberate_all_backstage_draw':
      return 2 * b.drawOne * eff.drawPerCard;
    case 'add_member_temp_score_per_backstage_left':
      return eff.amountPerLeave * 2.5;
    case 'add_member_temp_score_per_backstage_color':
      return eff.amountPerCard * 2;
    case 'consume_all_backstage_by_colors':
      return eff.perCardMode === 'team_indep_mult'
        ? ((eff.factor ?? 1.1) - 1) * 2 * 10 * b.teamIndepMultPerTenth
        : (eff.amount ?? 8) * 2;
    case 'activate_quest':
      return 18;
    case 'scry_deck':
      return 4 * eff.count;
    case 'shuffle_card_to_draw_pile':
      return 7 * eff.count;
    case 'copy_self_to_draw_pile':
      return 9 * eff.count;
    case 'exhaust_hand_up_to':
      return 6 * eff.maxCount;
    case 'add_turn_indep_mult_per_exhaust':
      return (eff.mult - 1) * 2.5 * 10 * b.teamIndepMultPerTenth;
    case 'add_member_temp_score_per_pile':
      return eff.amountPerUnit * 3 * getTargetCount(eff.target);
    case 'perform_per_pile_base_mult':
      return eff.amountPerUnit * 2.5 * 10 * b.teamBaseMultPerTenth;
    case 'add_member_temp_score_per_hand_retain':
      return eff.amountPerCard * 1.5 * getTargetCount(eff.target);
    case 'perform_slot_encore':
      return Math.round(b.baseScore * 0.45 * eff.encoreCount);
    case 'blindbox_draw':
      return 16;
    case 'copy_hand_card':
      return 18 * eff.count;
    case 'retrieve_brew_or_countdown_and_draw':
      return 6 + b.drawOne * eff.drawCount * 0.7;
    case 'add_turn_indep_mult_per_turn_derivative':
      return (eff.mult - 1) * 2 * 10 * b.teamIndepMultPerTenth;
    case 'clear_bottom_purple_layer':
      return Math.abs(b.purePurplePenalty) * eff.count * 0.8;
    case 'advance_one_countdown':
      return 6 * eff.amount;
    case 'perform_team_flat_per_member':
      return eff.amount * 5;
    case 'perform_scaling_indep_mult':
      return (eff.baseMult - 1) * 10 * b.teamIndepMultPerTenth;
    case 'perform_uika_mourning_stardust':
      return (eff.baseMultPerUnit * 3 * 10 * b.teamBaseMultPerTenth) + ((eff.indepMultPerUnit - 1) * 3 * 10 * b.teamIndepMultPerTenth);
    case 'unlock_and_move_members':
      return 8 + b.drawOne * eff.drawPerUnlocked;
    default:
      return 0;
  }
}

function estimateSupportGain(def: CardDef, b: ActStaticBaseline): number {
  const aura = def.supportAura;
  if (!aura) return 0;
  switch (aura.type) {
    case 'first_red_bonus_score':
      return aura.amount * 3;
    case 'first_retrieve_draw':
      return b.drawOne * aura.count * 2.5;
    case 'turn_end_extra_retain':
      return 5 * aura.count * 2;
    case 'turn_start_random_token':
      return 12;
    case 'turn_end_add_status':
      return 12;
    case 'turn_start_team_score_and_immune_lock':
      return aura.amount * 5 * 2.5;
    case 'turn_start_draw':
      return b.drawOne * aura.count * 3;
    case 'brew_extra_tick_and_retrieve_draw':
      return 14;
    case 'white_token_amp':
      return 15;
    case 'green_status_amp':
      return 16;
    case 'countdown_burst_encore':
      return 16;
    case 'turn_start_per_locked_team_score':
      return aura.amount * 5 * 2;
    case 'turn_end_per_retained_extra_draw':
      return b.drawOne * aura.maxExtra * 1.5;
    case 'black_card_indep_mult_and_playable':
      return 18;
  }
}

/** 根据 D-044 §8.2 静态换算基线估算单张卡牌在指定幕数的净价值 */
export function evaluateCardStaticValue(def: CardDef, act: 1 | 2 | 3 = 1): StaticCardEvaluation {
  const b = ACT_STATIC_BASELINES[act];
  let rawGain = 0;
  for (const eff of def.playEffects ?? []) rawGain += estimateSingleEffectGain(eff, b);
  for (const eff of def.performEffects ?? []) rawGain += estimateSingleEffectGain(eff, b);
  for (const eff of def.countdownEffects ?? []) rawGain += estimateSingleEffectGain(eff, b);
  rawGain += estimateSupportGain(def, b);
  if (def.brewSpec) rawGain += def.brewSpec.kind === 'temp_score' ? def.brewSpec.perTurn * 2 : 9;
  if (def.retain) rawGain += 2;
  if (def.exhaust) rawGain -= 1.5;

  const costDelta = estimateCostDelta(def.costs, b);
  const opportunityCost = def.autoPlayOnDraw || def.unplayable ? 0 : b.handOpportunityCost;
  const netValue = Number((rawGain + costDelta + opportunityCost).toFixed(2));
  return {
    cardId: def.id,
    name: def.name,
    rarity: def.rarity,
    color: def.color,
    act,
    rawGain: Number(rawGain.toFixed(2)),
    costDelta: Number(costDelta.toFixed(2)),
    opportunityCost,
    netValue,
  };
}

/** 评估当前 54 张通用卡池在指定幕数下的静态价值并按净值排序 */
export function evaluateAllCommonCardsStatic(act: 1 | 2 | 3 = 1): StaticCardEvaluation[] {
  return getGeneralRewardPool(PHASE1_CARDS)
    .map((c) => evaluateCardStaticValue(c, act))
    .sort((a, b) => b.netValue - a.netValue);
}
