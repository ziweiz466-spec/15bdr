/**
 * 数据驱动的遗物钩子效果（从 effect-types.ts 拆分，严守 350 行红线，严禁函数或 eval）
 */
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
  | { type: 'first_color_chain_buff_and_draw'; bonusScore: number; drawCount: number }
  | { type: 'perform_per_purple_flat_score'; amount: number }
  | { type: 'perform_min_floor_early_turns'; minTotalFloor: number; maxTurn: number; baseMult: number; flatScore: number }
  | { type: 'turn_start_burst_countdown_on_turns'; turns: number[]; amount: number }
  | { type: 'first_brew_extra_tick_per_turn' }
  | { type: 'perform_distinct_colors_base_mult'; minColors: number; amount: number }
  | { type: 'on_deck_card_removed_flat_score'; amount: number }
  | { type: 'perform_flipped_tiered'; singleBaseMult: number; multiIndepMult: number; minMulti: number }
  | { type: 'turn1_warmup_score_pct'; pct: number; maxScore: number }
  | { type: 'perform_blindfold_bonus'; baseMult: number; minRegularCards: number; indepMult: number }
  | { type: 'on_member_star_up_self_perm_bonus'; star2Bonus: number; star3Bonus: number }
  | { type: 'perform_early_turns_indep_mult'; maxTurn: number; mult: number }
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
  | { type: 'perform_soft_decay_indep_mult'; baseMult: number; decayStartAtPlay: number; decayPerPlay: number; minMult: number }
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
  | { type: 'overtime_turn_indep_mult'; mult: number }
  | { type: 'on_first_hand_discard_random_member_score'; amount: number }
  | { type: 'on_purple_backstage_leave_random_member_score'; amount: number };
