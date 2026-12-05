/**
 * V4.5 数据驱动基础类型定义（严格匹配 GAME_SPEC.md 与议题 D-2C 定稿）
 * 预留卡牌颜色扩展枚举，禁止在数据层写函数或 eval。
 */

/**
 * V4 9 色卡牌枚举：
 * - 三原色：red（红）、blue（蓝）、yellow（黄）
 * - 六扩展色：green（绿·正面后台状态）、purple（紫·负面后台状态）、black（黑·永久诅咒）、
 *   gray（灰·杂音废牌）、white（白·无色中立）、prism（彩·全色）
 */
export type CardColor =
  | 'red'
  | 'blue'
  | 'yellow'
  | 'green'
  | 'purple'
  | 'black'
  | 'gray'
  | 'white'
  | 'prism';

export type CardRarity = 'starter' | 'common' | 'uncommon' | 'rare' | 'status' | 'token';

export type MemberTargetMode =
  | 'selected'
  | 'all'
  | 'leftmost'
  | 'center'
  | 'edge'
  | 'flank_center'
  | 'random'
  | 'member_id'
  | 'left_of_member';

export type BackstageTriggerKind = 'pink_guitar' | 'tea_charge' | 'lifetime_treasure';

/** 数据驱动的卡牌前置代价（无合法目标时禁止打出） */
export type CardCostSpec =
  | { type: 'discard_other_hand'; count: number }
  | { type: 'discard_random_other_hand'; count: number }
  | { type: 'liberate_backstage'; count: number }
  | { type: 'liberate_backstage_color'; color: CardColor; count: number }
  | { type: 'consume_backstage'; count: number }
  | { type: 'retrieve_backstage_top'; count: number }
  | { type: 'require_backstage_full' };

/** 数据驱动的卡牌效果描述（严禁函数或 eval） */
export type CardEffectSpec =
  | { type: 'add_member_temp_score'; amount: number; target?: MemberTargetMode; memberDefId?: string }
  | { type: 'add_member_perm_score'; amount: number; target?: MemberTargetMode; memberDefId?: string }
  | { type: 'multiply_member_score'; factor: number; target?: MemberTargetMode; memberDefId?: string }
  | { type: 'lock_member_position'; target?: MemberTargetMode; memberDefId?: string }
  | { type: 'draw_cards'; count: number }
  | { type: 'draw_until_hand_size'; targetSize: number }
  | { type: 'put_self_backstage'; position: 'top' | 'bottom'; allowOverflow?: boolean }
  | { type: 'put_hand_card_backstage'; position: 'top' | 'bottom'; allowOverflow?: boolean }
  | { type: 'retrieve_backstage_top'; count: number }
  | { type: 'add_status_backstage'; statusId: string; statusName: string; stacks: number; position?: 'top' | 'bottom'; allowOverflow?: boolean }
  | { type: 'generate_card_to_hand'; cardDefId: string; count: number }
  | { type: 'generate_token_backstage'; cardDefId: string; count: number; position?: 'top' | 'bottom'; allowOverflow?: boolean }
  | {
      type: 'consume_all_backstage_by_id';
      cardDefId: string;
      perCardMode: 'member_temp_score' | 'member_multiply' | 'member_linear_multiply';
      amount?: number;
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
  | { type: 'enable_dual_center' }
  | { type: 'enable_double_card_count' }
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
  | { type: 'liberate_all_backstage_draw'; drawPerCard: number }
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
  | { type: 'play_top_deck_free_per_exhaust'; cardDefId: string; divisor: number }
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
  | { type: 'perform_rule_note'; note: string }
  | { type: 'spotlight_center'; threshold: number; tempScore: number; multiplyFactor: number }
  | { type: 'combo_red'; tempScore: number; multiplyFactor: number }
  | { type: 'edge_or_score'; tempScore: number; multiplyFactor: number }
  | { type: 'duo_harmony'; baseScore: number; blueComboBonus: number }
  | { type: 'runaway_solo'; otherPenalty: number }
  | { type: 'bury_hand_card'; drawCount: number; allowOverflow?: boolean }
  | { type: 'improv_arrange'; drawCount: number; discardCount: number }
  | { type: 'full_flood' };

export interface CardDef {
  id: string;
  name: string;
  color: CardColor;
  rarity: CardRarity;
  text: string;
  tooltip?: string;
  keywords?: string[];
  /** 是否需要在场上存在合法前置目标才可打出 */
  requiresTarget?: boolean;
  /** 是否带有「保留」（回合结束不弃置） */
  retain?: boolean;
  /** 是否带有「消耗」（打出后本场移除出循环） */
  exhaust?: boolean;
  /** 是否带有「后台支援」（在后台时于演奏阶段或事件中生效，常驻后台） */
  backstageSupport?: boolean;
  /** 是否带有「后台演出」（在后台时于演奏阶段生效，结算后自动移入弃牌堆） */
  backstagePerform?: boolean;
  /** 是否在离开后台时直接销毁（不进手牌/弃牌堆/消耗堆，仍触发离场计数与钩子） */
  destroyOnLeaveBackstage?: boolean;
  /** 是否为无法打出的永久诅咒牌（如黑牌「高音啸叫」） */
  unplayable?: boolean;
  /** 单次打出计入本回合出牌数的权重（默认 1，如《双踩加速》为 2） */
  playCountValue?: number;
  /** 后台实体计数初始值（如《红茶蓄力》初始化为 0） */
  initialCounter?: number;
  /** 后台常驻事件触发器标识（粉红电吉他 / 红茶蓄力 / 一辈子的宝物） */
  backstageTrigger?: BackstageTriggerKind;
  /** 角色专属卡归属（为空则为通用/初始/状态卡） */
  ownerMemberId?: string;
  /** 专属卡解锁等级（LV2 解锁普通/进阶，LV3 解锁稀有） */
  unlockLevel?: 2 | 3;
  /** 前置代价（若无合法目标则禁止打出） */
  costs?: CardCostSpec[];
  /** 打出时立即结算的效果（角色区/调度/后台操作） */
  playEffects?: CardEffectSpec[];
  /** 因其他牌的弃置代价被弃置时触发的效果 */
  onDiscarded?: CardEffectSpec[];
  /** 演奏阶段触发的效果（手牌保留、后台支援或后台演出时结算） */
  performEffects?: CardEffectSpec[];
}

export interface MemberDef {
  id: string;
  name: string;
  bandId: string;
  cost: number;
  baseScore: number;
  starterCardId: string;
  lv1Title?: string;
  lv1Desc: string;
  lv3Title?: string;
  lv3Desc: string;
}

export type EnemyTraitId =
  | 'slow_start'
  | 'mic_feedback'
  | 'edge_lock_hand_7'
  | 'strict_opener'
  | 'biased_spotlight'
  | 'noise_pressure'
  | 'compressed_backstage'
  | 'capital_kpi';

export interface EnemyDef {
  id: string;
  name: string;
  tier: 'normal' | 'elite' | 'boss';
  act: 1 | 2 | 3;
  targetScore: number;
  maxTurns: number;
  traitId?: EnemyTraitId;
  traitTitle?: string;
  traitText: string;
}

export type RelicRarity = 'common' | 'uncommon' | 'rare' | 'boss';
export type RelicPool = 'common' | 'elite' | 'boss' | 'event';

/** 数据驱动的遗物钩子效果（严禁函数或 eval） */
export type RelicEffectSpec =
  | { type: 'battle_start_draw'; count: number }
  | { type: 'battle_start_status'; statusId: string; statusName: string; stacks: number; position?: 'top' | 'bottom' }
  | { type: 'battle_start_token_backstage'; cardId: string; position?: 'top' | 'bottom' }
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
  | { type: 'post_perform_clear_status'; statusId: string; stacks: number }
  | { type: 'on_liberate_status_bonus'; drawCount: number; teamBaseMult: number }
  | { type: 'backstage_capacity_bonus'; amount: number }
  | { type: 'backstage_allow_overflow' }
  | { type: 'override_first_member_mult'; fromFactor?: number; toFactor: number }
  | { type: 'bonus_first_member_mult'; addFactor: number }
  | { type: 'turn_start_member_temp'; amount: number; target: 'all' | 'center' }
  | { type: 'turn_start_member_multiply'; factor: number; target: 'all' | 'center' }
  | { type: 'on_card_played_threshold'; every: number; reward: 'member_temp_all'; amount: number }
  | { type: 'on_backstage_enter_bonus'; target: 'center' | 'all'; amount: number; oncePerTurn?: boolean }
  | { type: 'on_backstage_leave_bonus'; reward: 'team_base_mult'; amount: number; oncePerTurn?: boolean }
  | { type: 'perform_bonus_base_mult'; amount: number; condition: 'always' | 'backstage_nonempty' | 'no_nervous_penalty' }
  | { type: 'perform_bonus_indep_mult'; amount: number; condition: 'backstage_full_or_center_cap'; centerThreshold?: number }
  | { type: 'perform_per_crafted_card_score'; amount: number }
  | { type: 'perform_per_run_counter_score'; counterKey: string; amountPerStack: number }
  | { type: 'turn1_indep_mult_if_lv2_member'; mult: number }
  | { type: 'post_battle_bonus_gold'; amount: number }
  | { type: 'pack_extra_card'; count: number }
  | { type: 'pack_recycle_bonus_gold'; amount: number }
  | { type: 'pack_craft_rate_bonus'; bonus: number }
  | { type: 'on_member_lv2_plus_team_perm_bonus'; amount: number };

export interface RelicDef {
  id: string;
  name: string;
  rarity: RelicRarity;
  relicPool?: RelicPool;
  act?: 1 | 2 | 3;
  icon?: string;
  text: string;
  effects?: RelicEffectSpec[];
}

export type CardCraftKind = 'foil' | 'emboss' | 'holo' | 'full_art';
export type MemberCraftKind = 'prism_standee' | 'full_art_stage';
export type CardPackTier = 'common' | 'select' | 'master';

/** 数据驱动的突发事件效果原语（严禁函数或 eval） */
export type EventEffectSpec =
  | { type: 'gain_gold'; amount: number }
  | { type: 'lose_gold'; amount: number }
  | { type: 'gain_rehearsal_points'; amount: number }
  | { type: 'add_random_card'; rarity?: 'common' | 'uncommon' | 'rare' }
  | { type: 'add_card_by_id'; cardId: string; craft?: CardCraftKind }
  | { type: 'add_random_relic'; rarities?: ('common' | 'uncommon' | 'rare')[] }
  | { type: 'add_relic_by_id'; relicId: string }
  | { type: 'remove_deck_card'; count: number }
  | { type: 'add_next_battle_nervous'; stacks: number }
  | { type: 'apply_random_card_craft'; craft: CardCraftKind }
  | { type: 'pick_card_craft'; crafts: CardCraftKind[] }
  | { type: 'grant_pack_reward'; tier: 'common' | 'select' }
  | { type: 'set_flag'; key: string; value: string | number | boolean };

export interface EventChoiceCondition {
  minGold?: number;
  minDeckSize?: number;
}

export interface EventChoiceDef {
  id: string;
  label: string;
  resultHint: string;
  requires?: EventChoiceCondition;
  effects: EventEffectSpec[];
}

export type EventKind =
  | 'standard'
  | 'minigame_flip'
  | 'minigame_rhythm'
  | 'minigame_knob'
  | 'dynamic_ring'
  | 'chain_bassist_2'
  | 'chain_letter_2';

export interface EventDef {
  id: string;
  title: string;
  act: 1 | 2 | 3;
  kind?: EventKind;
  minFloor?: number;
  maxFloor?: number;
  requiresFlag?: string;
  icon?: string;
  narrative: string;
  choices: EventChoiceDef[];
}
