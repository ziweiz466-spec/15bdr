/**
 * V5.0 卡牌与遗物数据驱动效果原语定义（从 types.ts 拆分，严守 350 行红线）
 * 严禁在数据层写函数或 eval。
 */

/**
 * V6.0 8 色卡牌枚举（已合并灰/白为 white）：
 * - 三原色：red（红）、blue（蓝）、yellow（黄）
 * - 五扩展色：green（绿·正面后台状态）、purple（紫·负面后台状态）、black（黑·永久诅咒）、
 *   white（白·衍生/杂音/无色）、prism（彩·全色）
 */
export type CardColor =
  | 'red'
  | 'blue'
  | 'yellow'
  | 'green'
  | 'purple'
  | 'black'
  | 'white'
  | 'prism';

export type CardRarity =
  | 'starter'
  | 'common'
  | 'uncommon'
  | 'rare'
  | 'status'
  | 'token'
  | 'signature'
  | 'npc_tool';

export type MemberTargetMode =
  | 'selected'
  | 'all'
  | 'leftmost'
  | 'center'
  | 'edge'
  | 'flank_center'
  | 'center_trio'
  | 'random'
  | 'member_id'
  | 'left_of_member';

export type BackstageTriggerKind = 'pink_guitar' | 'tea_charge' | 'lifetime_treasure';

/** D-044 负面任务卡条件与回合末未达成惩罚规格 */
export interface NegativeQuestSpec {
  condition: 'turn_red_cards_played';
  target: number;
  penaltyEffects: CardEffectSpec[];
}

/** V5.1 跨回合终局任务 ID */
export type QuestId =
  | 'quest_guitar_hero'
  | 'quest_speed_beat'
  | 'quest_colorful_live'
  | 'quest_middle_finger'
  | 'quest_minimalism'
  | 'quest_perfect_combo'
  | 'quest_quiet_watch';

/** V6.5 【酝酿】触发事件类型（条件即刻触发，本战永久保留，防无限单回合限 4 次） */
export type BrewTriggerKind =
  | 'discard'
  | 'liberate'
  | 'exhaust'
  | 'play_yellow'
  | 'derivative_enter_backstage'
  | 'end_turn_retained_count';

/** V6.5 【酝酿】规格（保留 perTurn 数值步长与可选事件触发/单回合上限） */
export interface BrewSpec {
  kind: 'temp_score' | 'member_mult' | 'perform_base_mult';
  perTurn: number;
  triggers?: BrewTriggerKind[];
  maxPerTurn?: number;
  persistBattle?: boolean;
}

/** V6.5 【倒计时】两极化类型：光环型（持续强增益，不受加速） vs 爆发型（可条件推进） */
export type CountdownType = 'aura' | 'burst';
export type CountdownAccelTrigger = 'discard' | 'liberate' | 'every_3_plays' | 'every_2_red_or_blue';

/** V5.1 【驻场】后台常驻装备光环规格（非演奏期周期/事件触发） */
export type SupportAuraSpec =
  | { type: 'first_red_bonus_score'; amount: number }
  | { type: 'first_retrieve_draw'; count: number }
  | { type: 'turn_end_extra_retain'; count: number }
  | { type: 'turn_start_random_token'; pool: string[] }
  | { type: 'turn_end_add_status'; statusId: string; statusName: string; stacks: number; extraStatusId?: string; extraStatusName?: string; extraStacks?: number }
  | { type: 'turn_start_team_score_and_immune_lock'; amount: number }
  | { type: 'turn_start_draw'; count: number }
  | { type: 'brew_extra_tick_and_retrieve_draw'; extraBrewTicks?: number; gainMult?: number; drawOnBrewRetrieve: number }
  | { type: 'white_token_amp'; bonusScore: number; extraGenerate: number }
  | { type: 'green_status_amp'; pctBonus: number; extraStacks: number }
  | { type: 'countdown_burst_encore'; encoreCount: number }
  | { type: 'turn_start_per_locked_team_score'; amount: number }
  | { type: 'turn_end_per_retained_extra_draw'; maxExtra: number }
  | { type: 'black_card_indep_mult_and_playable'; indepMultPerBlack: number };

/** 数据驱动的卡牌前置代价（无合法目标时禁止打出） */
export type CardCostSpec =
  | { type: 'discard_other_hand'; count: number }
  | { type: 'discard_other_hand_retain'; count: number }
  | { type: 'discard_random_other_hand'; count: number }
  | { type: 'liberate_backstage'; count: number }
  | { type: 'liberate_backstage_bottom'; count: number }
  | { type: 'liberate_backstage_color'; color: CardColor; count: number }
  | { type: 'consume_backstage'; count: number }
  | { type: 'consume_backstage_color'; color: CardColor; count: number }
  | { type: 'consume_backstage_color_stack'; color: CardColor; count: number }
  | { type: 'retrieve_backstage_top'; count: number }
  | { type: 'require_backstage_full' }
  | { type: 'spend_gold'; amount: number };

/** 数据驱动的卡牌效果描述（严禁函数或 eval） */
export type CardEffectSpec =
  | { type: 'add_member_temp_score'; amount: number; target?: MemberTargetMode; memberDefId?: string }
  | { type: 'add_member_perm_score'; amount: number; target?: MemberTargetMode; memberDefId?: string }
  | { type: 'multiply_member_score'; factor: number; target?: MemberTargetMode; memberDefId?: string }
  | { type: 'multiply_member_score_per_exhaust'; divisor: number; factor: number; roundUp?: boolean; minUnits?: number; colorFilter?: CardColor; target?: MemberTargetMode; memberDefId?: string }
  | { type: 'lock_member_position'; target?: MemberTargetMode; memberDefId?: string }
  | { type: 'draw_cards'; count: number }
  | { type: 'draw_if_liberated_color'; color: CardColor; count: number }
  | { type: 'draw_if_hand_size_lte'; maxHandSize: number; count: number }
  | { type: 'advance_all_countdowns'; amount: number; comboAmount?: number }
  | { type: 'brew_random_or_afterglow'; fallbackStacks: number }
  | { type: 'retrieve_pick_and_double_next_play'; clearBottomPurple?: number }
  | { type: 'consume_backstage_bottom_up_to'; maxCount: number; drawPerCard: number }
  | { type: 'draw_until_hand_size'; targetSize: number }
  | { type: 'put_self_backstage'; position: 'top' | 'bottom'; allowOverflow?: boolean }
  | { type: 'put_hand_card_backstage'; position: 'top' | 'bottom'; allowOverflow?: boolean; triggerPerformOnce?: boolean }
  | { type: 'retrieve_backstage_top'; count: number }
  | { type: 'retrieve_backstage_up_to'; maxCount: number }
  | { type: 'add_status_backstage'; statusId: string; statusName: string; stacks: number; comboColorStacks?: number; position?: 'top' | 'bottom'; allowOverflow?: boolean }
  | { type: 'generate_card_to_hand'; cardDefId: string; count: number }
  | { type: 'generate_token_backstage'; cardDefId: string; count: number; position?: 'top' | 'bottom'; allowOverflow?: boolean }
  | {
      type: 'consume_all_backstage_by_id';
      cardDefId: string;
      perCardMode:
        | 'member_temp_score'
        | 'member_multiply'
        | 'member_linear_multiply'
        | 'team_and_owner_temp_score'
        | 'owner_linear_mult_and_team_score'
        | 'owner_mult_and_team_score';
      amount?: number;
      ownerAmount?: number;
      factor?: number;
      step?: number;
      target?: MemberTargetMode;
      memberDefId?: string;
    }
  | {
      type: 'add_member_temp_score_if_locked';
      baseAmount: number;
      lockedAmount: number;
      target?: MemberTargetMode;
      memberDefId?: string;
    }
  | {
      type: 'add_member_temp_score_if_red_buffed';
      baseAmount: number;
      boostedAmount: number;
      target?: MemberTargetMode;
      memberDefId?: string;
    }
  | { type: 'equalize_center_trio' }
  | { type: 'enable_dual_center' }
  | { type: 'enable_double_card_count' }
  | { type: 'add_turn_indep_mult'; amount: number }
  | {
      type: 'conditional_add_member_temp_score';
      baseAmount: number;
      boostedAmount: number;
      minCardsPlayed: number;
      target?: MemberTargetMode;
      memberDefId?: string;
    }
  | {
      type: 'conditional_multiply_member_score';
      factor: number;
      minCardsPlayed: number;
      target?: MemberTargetMode;
      memberDefId?: string;
    }
  | { type: 'add_member_temp_score_per_backstage_left'; amountPerLeave: number; target?: MemberTargetMode; memberDefId?: string }
  | { type: 'liberate_all_backstage_draw'; drawPerCard: number; drawColors?: CardColor[] }
  | { type: 'grant_retain_hand'; drawAfterCount?: number }
  | { type: 'add_member_temp_score_per_exhaust_id'; cardDefId: string; amountPerCard: number; target?: MemberTargetMode; memberDefId?: string }
  | {
      type: 'draw_and_if_color_generate';
      drawCount: number;
      matchColor: 'red' | 'blue' | 'yellow';
      cardDefId: string;
      generateCount: number;
    }
  | { type: 'play_top_deck_free'; count: number }
  | { type: 'play_top_deck_free_per_exhaust'; cardDefId: string; divisor: number; maxFreePlaysPerTurn?: number }
  | { type: 'transform_hand_to_card'; cardDefId: string }
  | { type: 'perform_team_base_mult'; amount: number }
  | { type: 'perform_team_indep_mult'; amount: number }
  | { type: 'perform_flat_score'; amount: number }
  | { type: 'perform_team_flat_per_member'; amount: number }
  | { type: 'perform_scaling_indep_mult'; counterKey: string; baseMult: number; stepBonus: number }
  | { type: 'perform_uika_mourning_stardust'; baseMultPerUnit: number; indepMultPerUnit: number }
  | { type: 'perform_per_backstage_base_mult'; amount: number }
  | { type: 'perform_encore_frenzy'; indepMult: number; soloBaseMultBonus: number }
  | { type: 'perform_if_member_center_base_mult'; memberDefId: string; amount: number }
  | { type: 'perform_per_cards_played_base_mult'; every: number; amount: number }
  | { type: 'perform_per_backstage_card_base_mult'; cardDefId: string; amount: number }
  | { type: 'perform_rule_dual_center' }
  | { type: 'perform_rule_anon_tokyo' }
  | { type: 'perform_rule_anon_tokyo_half' }
  | { type: 'perform_rule_note'; note: string }
  | { type: 'spotlight_center'; threshold: number; tempScore: number; multiplyFactor: number }
  | { type: 'combo_red'; tempScore: number; multiplyFactor: number }
  | { type: 'edge_or_score'; tempScore: number; multiplyFactor: number }
  | { type: 'duo_harmony'; baseScore: number; blueComboBonus: number }
  | { type: 'runaway_solo'; otherPenalty: number }
  | { type: 'bury_hand_card'; drawCount: number; allowOverflow?: boolean }
  | { type: 'improv_arrange'; drawCount: number; discardCount: number }
  | { type: 'full_flood' }
  | { type: 'mimic_chest_gamble'; gold: number; handLimitDelta: number }
  | { type: 'add_post_battle_gold'; amount: number }
  | { type: 'add_turn_base_mult'; amount: number }
  | { type: 'add_turn_hand_limit'; amount: number }
  | { type: 'activate_quest'; questId: QuestId }
  | { type: 'clear_backstage_by_color'; color: CardColor }
  | { type: 'perform_per_distinct_color_base_mult'; amount: number }
  | { type: 'perform_per_backstage_pair_indep_mult'; multPerPair: number }
  | { type: 'perform_per_backstage_crafted_indep_mult'; multPerCard: number }
  | { type: 'perform_per_backstage_color_indep_mult'; colors: CardColor[]; multPerCard: number }
  | { type: 'perform_per_backstage_color_base_mult'; colors: CardColor[]; amount: number }
  | { type: 'add_member_temp_score_per_backstage_color'; colors: CardColor[]; amountPerCard: number; target?: MemberTargetMode; memberDefId?: string }
  | {
      type: 'consume_all_backstage_by_colors';
      colors: CardColor[];
      perCardMode: 'member_temp_score' | 'member_multiply' | 'team_indep_mult' | 'team_base_mult';
      amount?: number;
      factor?: number;
      target?: MemberTargetMode;
      memberDefId?: string;
      alsoIncludeHand?: boolean;
    }
  | { type: 'put_top_deck_backstage'; count: number; allowOverflow?: boolean }
  | { type: 'relocate_and_lock_member'; memberDefId: string; targetSlot: number }
  | { type: 'retrieve_top_and_double_values' }
  | { type: 'retrieve_top_and_grant_encore'; encoreAmount: number }
  | { type: 'add_turn_scaling_indep_mult'; counterKey: string; baseMult: number; stepBonus: number }
  | { type: 'copy_hand_card'; count: number; grantExhaust?: boolean }
  | { type: 'add_next_turn_draw'; count: number }
  | { type: 'add_member_temp_score_center_and_self'; amount: number; memberDefId: string }
  | { type: 'multiply_center_and_flanks'; factor: number }
  | {
      type: 'discard_all_hand_bonus';
      drawPerCard?: number;
      teamScorePerCard?: number;
      selfScorePerCard?: number;
      memberDefId?: string;
      selfMult?: number;
      indepMult?: number;
      flipMemberDefId?: string;
    }
  | { type: 'unlock_all_members'; teamScorePerUnlocked?: number }
  | { type: 'add_member_score_per_missing_hand'; baseline: number; amountPerMissing: number; memberDefId: string }
  | { type: 'consume_backstage_up_to'; maxCount: number }
  | { type: 'flip_member'; memberDefId: string }
  | { type: 'lock_random_members'; count: number }
  | { type: 'liberate_backstage_effect'; count: number }
  | { type: 'grant_retain_all_hand' }
  | { type: 'liberate_or_add_status_backstage'; count: number; statusId: string; statusName: string; stacks: number; position?: 'top' | 'bottom' }
  | { type: 'scry_deck'; count: number; allowDestroyColors?: CardColor[]; drawIfDestroyedCount?: number }
  | { type: 'shuffle_card_to_draw_pile'; cardDefId: string; count: number }
  | { type: 'copy_self_to_draw_pile'; count: number; grantExhaust?: boolean }
  | { type: 'exhaust_hand_up_to'; maxCount: number }
  | { type: 'add_turn_indep_mult_per_exhaust'; divisor: number; mult: number; roundUp?: boolean }
  | { type: 'add_member_temp_score_per_pile'; pile: 'draw' | 'discard'; divisor: number; amountPerUnit: number; target?: MemberTargetMode }
  | { type: 'perform_per_pile_base_mult'; pile: 'draw' | 'discard'; divisor: number; amountPerUnit: number }
  | { type: 'add_member_temp_score_per_hand_retain'; amountPerCard: number; target?: MemberTargetMode }
  | { type: 'perform_slot_encore'; slotIndex: number; encoreCount: number }
  | { type: 'blindbox_draw'; comboThreshold?: number; scryCount: number; useColorChain?: boolean }
  | { type: 'retrieve_brew_or_countdown_and_draw'; drawCount: number }
  | { type: 'add_turn_indep_mult_per_turn_derivative'; divisor: number; mult: number }
  | { type: 'clear_bottom_purple_layer'; count: number }
  | { type: 'advance_one_countdown'; amount: number }
  | { type: 'unlock_and_move_members'; targetMode: 'all_or_selected'; drawPerUnlocked: number; randomMove: boolean };

export type { RelicEffectSpec } from './relic-effect-types';
