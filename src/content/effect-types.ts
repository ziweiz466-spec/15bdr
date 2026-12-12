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

/** V5.1 【酝酿】在后台每经过 1 回合自动成长的数值定义 */
export interface BrewSpec {
  kind: 'temp_score' | 'member_mult' | 'perform_base_mult';
  perTurn: number;
}

/** V5.1 【驻场】后台常驻装备光环规格（非演奏期周期/事件触发） */
export type SupportAuraSpec =
  | { type: 'first_red_bonus_score'; amount: number }
  | { type: 'first_retrieve_draw'; count: number }
  | { type: 'turn_end_extra_retain'; count: number }
  | { type: 'turn_start_random_token'; pool: string[] }
  | { type: 'turn_end_add_status'; statusId: string; statusName: string; stacks: number; extraStatusId?: string; extraStatusName?: string; extraStacks?: number }
  | { type: 'turn_start_team_score_and_immune_lock'; amount: number }
  | { type: 'turn_start_draw'; count: number };

/** 数据驱动的卡牌前置代价（无合法目标时禁止打出） */
export type CardCostSpec =
  | { type: 'discard_other_hand'; count: number }
  | { type: 'discard_random_other_hand'; count: number }
  | { type: 'liberate_backstage'; count: number }
  | { type: 'liberate_backstage_bottom'; count: number }
  | { type: 'liberate_backstage_color'; color: CardColor; count: number }
  | { type: 'consume_backstage'; count: number }
  | { type: 'consume_backstage_color'; color: CardColor; count: number }
  | { type: 'retrieve_backstage_top'; count: number }
  | { type: 'require_backstage_full' }
  | { type: 'spend_gold'; amount: number };

/** 数据驱动的卡牌效果描述（严禁函数或 eval） */
export type CardEffectSpec =
  | { type: 'add_member_temp_score'; amount: number; target?: MemberTargetMode; memberDefId?: string }
  | { type: 'add_member_perm_score'; amount: number; target?: MemberTargetMode; memberDefId?: string }
  | { type: 'multiply_member_score'; factor: number; target?: MemberTargetMode; memberDefId?: string }
  | { type: 'lock_member_position'; target?: MemberTargetMode; memberDefId?: string }
  | { type: 'draw_cards'; count: number }
  | { type: 'draw_if_liberated_color'; color: CardColor; count: number }
  | { type: 'draw_if_hand_size_lte'; maxHandSize: number; count: number }
  | { type: 'advance_all_countdowns'; amount: number }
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
  | { type: 'scry_deck'; count: number }
  | { type: 'shuffle_card_to_draw_pile'; cardDefId: string; count: number }
  | { type: 'copy_self_to_draw_pile'; count: number; grantExhaust?: boolean }
  | { type: 'exhaust_hand_up_to'; maxCount: number }
  | { type: 'add_turn_indep_mult_per_exhaust'; divisor: number; mult: number; roundUp?: boolean }
  | { type: 'add_member_temp_score_per_pile'; pile: 'draw' | 'discard'; divisor: number; amountPerUnit: number; target?: MemberTargetMode }
  | { type: 'perform_per_pile_base_mult'; pile: 'draw' | 'discard'; divisor: number; amountPerUnit: number }
  | { type: 'add_member_temp_score_per_hand_retain'; amountPerCard: number; target?: MemberTargetMode }
  | { type: 'perform_slot_encore'; slotIndex: number; encoreCount: number }
  | { type: 'blindbox_draw'; comboThreshold: number; scryCount: number };

/** 数据驱动的遗物钩子效果（严禁函数或 eval） */
export type RelicEffectSpec =
  | { type: 'battle_start_draw'; count: number }
  | { type: 'battle_start_status'; statusId: string; statusName: string; stacks: number; position?: 'top' | 'bottom' }
  | { type: 'battle_start_token_backstage'; cardId: string; position?: 'top' | 'bottom'; count?: number }
  | { type: 'battle_start_edge_perm_score'; amount: number }
  | { type: 'battle_start_shuffle_card'; cardId: string; count: number }
  | { type: 'on_first_discard_cost_draw'; count: number }
  | { type: 'on_first_yellow_played_status'; statusId: string; statusName: string; stacks: number; position?: 'top' | 'bottom' }
  | { type: 'on_first_color_played_base_mult'; color: 'red' | 'blue' | 'yellow'; amount: number }
  | { type: 'on_first_same_color_streak'; streak: number; drawCount: number; indepMult: number }
  | { type: 'on_swap_members_buff'; amount: number; maxPerTurn: number }
  | { type: 'turn_draw_bonus'; count: number }
  | { type: 'hand_limit_bonus'; amount: number }
  | { type: 'turn_end_extra_retain_and_buff'; retainCount: number; bonusScore: number }
  | { type: 'double_first_backstage_perform_yellow' }
  | { type: 'remaining_turn_bonus_gold'; amountPerTurn: number }
  | { type: 'remaining_turn_threshold_bonus_gold'; minRemainingTurns: number; amount: number }
  | { type: 'post_perform_clear_status'; statusId: string; stacks: number }
  | { type: 'on_liberate_status_bonus'; drawCount: number; teamBaseMult: number }
  | { type: 'on_consume_status_bonus'; teamBaseMult: number }
  | { type: 'backstage_capacity_bonus'; amount: number }
  | { type: 'backstage_allow_overflow' }
  | { type: 'backstage_purple_enter_top' }
  | { type: 'override_first_member_mult'; fromFactor?: number; toFactor: number }
  | { type: 'bonus_first_member_mult'; addFactor: number }
  | { type: 'turn_start_member_temp'; amount: number; target: 'all' | 'center' }
  | { type: 'turn_start_member_multiply'; factor: number; target: 'all' | 'center' }
  | { type: 'on_card_played_threshold'; every: number; reward: 'member_temp_all'; amount: number }
  | { type: 'on_backstage_enter_bonus'; target: 'center' | 'all'; amount: number; oncePerTurn?: boolean }
  | { type: 'on_backstage_leave_bonus'; reward: 'team_base_mult'; amount: number; oncePerTurn?: boolean }
  | { type: 'perform_bonus_base_mult'; amount: number; condition: 'always' | 'backstage_nonempty' | 'no_nervous_penalty' }
  | { type: 'perform_bonus_indep_mult'; amount: number; condition: 'always' | 'backstage_full_or_center_cap'; centerThreshold?: number }
  | { type: 'perform_per_crafted_card_score'; amount: number }
  | { type: 'perform_per_backstage_crafted_indep_mult'; multPerCard: number }
  | { type: 'on_deck_removed_scaling_indep_mult'; minRemovals: number; multPerExtra: number }
  | { type: 'on_derivative_triggered_battle_score'; amount: number }
  | { type: 'battle_start_target_score_mult'; factor: number }
  | { type: 'turn_end_per_retained_next_base_mult'; amount: number }
  | { type: 'first_color_chain_encore_per_turn' }
  | { type: 'miracle_stamina_ticket'; restoreStamina: number; overtimeIndepMult: number }
  | { type: 'overload_skip_backstage_cost_and_exhaust' }
  | { type: 'hide_backstage_ui' }
  | { type: 'perform_per_run_counter_score'; counterKey: string; amountPerStack: number }
  | { type: 'turn1_indep_mult_if_lv2_member'; mult: number }
  | { type: 'post_battle_bonus_gold'; amount: number }
  | { type: 'pack_extra_card'; count: number }
  | { type: 'pack_recycle_bonus_gold'; amount: number }
  | { type: 'pack_abandon_bonus_gold'; amount: number }
  | { type: 'pack_craft_rate_bonus'; bonus: number }
  | { type: 'on_member_lv2_plus_team_perm_bonus'; amount: number }
  | { type: 'rehearsal_point_score_bonus'; amount: number }
  | { type: 'perform_early_turns_flat_score'; maxTurn: number; amount: number }
  | { type: 'on_card_exhausted_battle_score'; amount: number }
  | { type: 'perform_per_purple_team_member_score'; amount: number }
  | { type: 'on_leave_rehearsal_full_stamina_gold'; amount: number }
  | { type: 'shop_remove_discount_factor'; factor: number }
  | { type: 'perform_locked_member_score'; amount: number }
  | { type: 'perform_min_floor_base_mult'; minTotalFloor: number; amount: number }
  | { type: 'turn_start_extra_countdown_tick'; amount: number }
  | { type: 'turn_start_extra_brew_tick'; amount: number }
  | { type: 'on_purple_generated_base_mult'; amount: number }
  | { type: 'perform_distinct_colors_indep_mult'; minColors: number; mult: number }
  | { type: 'on_deck_card_removed_team_perm_score'; amount: number }
  | { type: 'perform_per_flipped_member_indep_mult'; multPerMember: number }
  | { type: 'perform_cards_played_threshold_indep_mult'; minCards: number; mult: number }
  | { type: 'turn_max_plays_cap'; maxPlays: number }
  | { type: 'on_acquire_gold'; amount: number }
  | { type: 'on_acquire_shop_price_mult'; factor: number }
  | { type: 'disable_post_battle_gold' }
  | { type: 'first_card_echo_per_turn' }
  | { type: 'perform_low_stamina_indep_mult'; maxStamina: number; mult: number }
  | { type: 'on_acquire_max_stamina_delta'; delta: number }
  | { type: 'perform_per_npc_tool_or_white_score'; amount: number }
  | { type: 'perform_battle_start_low_gold_base_mult'; maxGold: number; amount: number }
  | { type: 'perform_member_threshold_mult'; minScore: number; factor: number }
  | { type: 'overtime_turn_indep_mult'; mult: number };
