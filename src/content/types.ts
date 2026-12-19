/**
 * V5.0 数据驱动基础类型定义（严格匹配 GAME_SPEC.md 与派单 D-4 v3 定稿）
 * 效果原语拆分至 ./effect-types.ts，严守 350 行红线，禁止在数据层写函数或 eval。
 */
export type {
  BackstageTriggerKind,
  BrewSpec,
  BrewTriggerKind,
  CardColor,
  CardCostSpec,
  CardEffectSpec,
  CardRarity,
  CountdownAccelTrigger,
  CountdownType,
  MemberTargetMode,
  NegativeQuestSpec,
  QuestId,
  RelicEffectSpec,
  SupportAuraSpec,
} from './effect-types';

import type {
  BackstageTriggerKind,
  BrewSpec,
  CardColor,
  CardCostSpec,
  CardEffectSpec,
  CardRarity,
  CountdownAccelTrigger,
  CountdownType,
  NegativeQuestSpec,
  QuestId,
  RelicEffectSpec,
  SupportAuraSpec,
} from './effect-types';

/** V5.0 角色五档稀有度与星级 */
export type MemberRarity = 'N' | 'R' | 'SR' | 'SSR' | 'UR';
export type MemberStar = 1 | 2 | 3;

export interface MemberStarPassive {
  title: string;
  desc: string;
}

export type CardCraftKind = 'foil' | 'emboss' | 'holo' | 'full_art';
export type CardPackTier = 'common' | 'select' | 'master';
export type CharPackTier = 'starter' | 'normal' | 'high';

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
  /** V6.1 【固有】：第 1 回合必定抓入手牌 */
  innate?: boolean;
  /** 是否带有「消耗」（打出后本场移除出循环） */
  exhaust?: boolean;
  /** 是否带有「后台支援」（在后台时于演奏阶段或事件中生效，常驻后台） */
  backstageSupport?: boolean;
  /** 是否带有「后台演出」（在后台时于演奏阶段生效，结算后自动移入弃牌堆） */
  backstagePerform?: boolean;
  /** 是否在离开后台时直接销毁（不进手牌/弃牌堆/消耗堆，仍触发离场计数与钩子） */
  destroyOnLeaveBackstage?: boolean;
  /** 是否为无法打出的永久诅咒牌（如黑牌「高音啸叫」「催债传单」） */
  unplayable?: boolean;
  /** D-044 抽到时自动触发效果并立即离场，不占出牌动作与手牌位 */
  autoPlayOnDraw?: boolean;
  /** 单次打出计入本回合出牌数的权重（默认 1） */
  playCountValue?: number;
  /** 后台实体计数初始值 */
  initialCounter?: number;
  /** V5.1 【倒计时 N】初始回合数（入后台每回合末 -1，归 0 爆发并离场） */
  initialCountdown?: number;
  cdType?: CountdownType;
  cdAccelOn?: CountdownAccelTrigger;
  countdownEffects?: CardEffectSpec[];
  zeroCountdownPerformEffects?: CardEffectSpec[];
  countsAsThreeColors?: boolean;
  /** V5.1 【酝酿】在后台每经过 1 回合自动成长的规格 */
  brewSpec?: BrewSpec;
  /** V6.3 【手牌酝酿】：回合末仍在手牌时本战永久增加的数值 */
  handBrewPerTurn?: number;
  /** V5.1 【驻场】非演奏期光环效果（每回合初/末或事件触发） */
  supportAura?: SupportAuraSpec;
  /** V5.1 【任务】本卡对应的跨回合任务 ID */
  questId?: QuestId;
  /** D-044 负面任务卡规格（入后台占 1 格，达成条件立即销毁，未达成回合末惩罚） */
  negativeQuest?: NegativeQuestSpec;
  /** 后台常驻事件触发器标识 */
  backstageTrigger?: BackstageTriggerKind;
  /** 角色绑定卡归属（V5.0 进化招牌卡或 N 卡随行工具牌；通用/初始/状态卡为空） */
  ownerMemberId?: string;
  /** V5.0 招牌卡对应星级（1★ / 2★ / 3★，仅 rarity === 'signature' 使用） */
  signatureStar?: MemberStar;
  /** V5.0 3★ 招牌卡默认附带的炫彩工艺 */
  defaultCraft?: CardCraftKind;
  /** 兼容保留字段（V4.5 专属卡解锁等级；V5.0 不再用于常规卡池） */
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
  /** V5.0 五档角色稀有度（N / R / SR / SSR / UR） */
  rarity: MemberRarity;
  /** V5.1 最大星级上限（N 卡硬锁 1，R+ 默认 3） */
  maxStars?: 1 | 3;
  /** 兼容费用档位（1..5） */
  cost: number;
  /** 1★ 基础能力值（等同于 starScores[0]，供兼容读取） */
  baseScore: number;
  /** V5.0 三档星级基础能力值 [1★, 2★, 3★]（N 卡不可升星，三项相同） */
  starScores: [number, number, number];
  /** V5.0 唯一被动主标题 */
  passiveTitle: string;
  /** V5.0 三档星级被动 [1★, 2★, 3★]（N 卡三项相同） */
  starPassives: [MemberStarPassive, MemberStarPassive, MemberStarPassive];
  /** V5.1 Ave Mujica 专属：里·假面代号与三档假面形态被动 */
  maskAlias?: string;
  flipConditionDesc?: string;
  maskPassives?: [MemberStarPassive, MemberStarPassive, MemberStarPassive];
  /** V5.0 非 N 角色三档进化招牌卡 ID 映射 [1★, 2★, 3★] */
  signatureCardIds?: [string, string, string];
  /** V5.0 N 卡路人随行应急工具牌 ID */
  toolCardId?: string;
  /** 兼容字段：等同于非 N 角色的 1★ 招牌卡 ID 或 N 卡工具牌 ID */
  starterCardId: string;
  /** 兼容字段（映射自 1★ / 3★ 被动，供 P3-4 前旧 UI 读取） */
  lv1Title?: string;
  lv1Desc: string;
  lv3Title?: string;
  lv3Desc: string;
}

export type EnemyPoolKind = 'easy' | 'hard' | 'elite' | 'boss';

export const ALL_ENEMY_TRAIT_IDS = [
  'act1_nyanpasu',
  'act1_dingzhen',
  'act1_lanlanlu',
  'act1_bolange',
  'act1_maodie',
  'act1_teio',
  'act1_mianjin',
  'act1_xuewang',
  'act1_leijun',
  'act1_tiancan',
  'act1_sadaharu',
  'act1_viola',
  'act1_phrolova',
  'act1_venti',
  'act1_mambo',
  'act2_dashima',
  'act2_wangjingze',
  'act2_zhiyin',
  'act2_jinkela',
  'act2_frieren',
  'act2_pangmailang',
  'act2_happycat',
  'act2_dazhangwei',
  'act2_laoba',
  'act2_tiger',
  'act2_huaqiang',
  'act2_zhuge',
  'act2_furina',
  'act2_aventurine',
  'act2_robin',
  'act3_coffin',
  'act3_rickroll',
  'act3_gojo',
  'act3_kafka',
  'act3_dio',
  'act3_kanna',
  'act3_okabe',
  'act3_madara',
  'act3_treesentinel',
  'act3_wukong',
  'act3_bainan',
  'act3_malenia',
  'act3_miku',
  'act3_aha',
  'act3_flandre',
] as const;

export type EnemyTraitId = (typeof ALL_ENEMY_TRAIT_IDS)[number];

export interface EnemyDef {
  id: string;
  name: string;
  tier: 'normal' | 'elite' | 'boss';
  pool?: EnemyPoolKind;
  act: 1 | 2 | 3;
  targetScore: number;
  maxTurns: number;
  traitId?: EnemyTraitId;
  traitTitle?: string;
  traitText: string;
}

export type RelicRarity = 'common' | 'uncommon' | 'rare' | 'boss';
export type RelicPool = 'common' | 'elite' | 'boss' | 'event';

export interface RelicDef {
  id: string;
  name: string;
  rarity: RelicRarity;
  relicPool?: RelicPool;
  act?: 1 | 2 | 3;
  minAct?: 1 | 2 | 3;
  /** 仅通过联动/剧情等指定路径授予，不进入随机遗物抽池 */
  excludeFromRandomRoll?: boolean;
  icon?: string;
  text: string;
  effects?: RelicEffectSpec[];
}

export type StarterBlessingSlot = 'A' | 'B' | 'C';

export interface StarterBlessingDef extends RelicDef {
  slot: StarterBlessingSlot;
}

export type EventTag =
  | 'relic'
  | 'thin'
  | 'curse'
  | 'combat'
  | 'member'
  | 'chain'
  | 'negative'
  | 'minigame'
  | 'economy'
  | 'rehearsal';

/** 数据驱动的突发事件效果原语（严禁函数或 eval） */
export type EventEffectSpec =
  | { type: 'gain_gold'; amount: number }
  | { type: 'lose_gold'; amount: number }
  | { type: 'gain_rehearsal_points'; amount: number }
  | { type: 'lose_stamina'; amount: number }
  | { type: 'restore_stamina'; amount: number }
  | { type: 'add_random_card'; rarity?: 'common' | 'uncommon' | 'rare' }
  | { type: 'add_card_by_id'; cardId: string; altCardId?: string; craft?: CardCraftKind; count?: number }
  | { type: 'remove_card_by_id'; cardId: string; count?: number }
  | { type: 'pick_rare_card_choice'; count: number }
  | { type: 'add_random_relic'; rarities?: ('common' | 'uncommon' | 'rare')[] }
  | { type: 'add_random_event_relic' }
  | {
      type: 'add_relic_by_id';
      relicId: string;
      fallbackRelicId?: string;
      fallbackGold?: number;
      fallbackRemoveCount?: number;
    }
  | { type: 'remove_relic_by_id'; relicId: string }
  | { type: 'pick_relic_from_list'; relicIds: string[]; fallbackGold?: number }
  | { type: 'remove_deck_card'; count: number; filter?: 'starter' | 'black' | 'non_locked'; upTo?: boolean }
  | { type: 'remove_random_card_by_rarity'; rarities: ('uncommon' | 'rare')[] }
  | { type: 'remove_random_non_starter_card' }
  | { type: 'remove_all_black_cards' }
  | { type: 'copy_deck_card'; count: number }
  | { type: 'craft_and_copy_deck_card'; craft: CardCraftKind }
  | { type: 'add_next_battle_nervous'; stacks: number }
  | { type: 'apply_random_card_craft'; craft: CardCraftKind }
  | { type: 'pick_card_craft'; crafts: CardCraftKind[] }
  | { type: 'grant_pack_reward'; tier: 'common' | 'select' | 'master' }
  | { type: 'grant_char_pack_reward'; tier: CharPackTier }
  | { type: 'multiply_shop_prices'; factor: number }
  | { type: 'team_perm_base_score'; amount: number }
  | { type: 'demote_random_non_n_or_curses'; fallbackCardId: string; fallbackCount: number }
  | { type: 'recruit_random_replace_n_or_points'; ssrChance: number; fallbackPoints: number }
  | { type: 'noop'; message?: string }
  | { type: 'set_flag'; key: string; value: string | number | boolean };

export interface EventChoiceCondition {
  minGold?: number;
  maxGold?: number;
  minStamina?: number;
  minDeckSize?: number;
  minStarterCount?: number;
  minBlackCount?: number;
  minRarityCount?: { rarities: ('common' | 'uncommon' | 'rare')[]; count: number };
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
  | 'minigame_itabag'
  | 'minigame_scratch'
  | 'minigame_roulette'
  | 'special_battle'
  | 'dynamic_ring'
  | 'dynamic_night_gig'
  | 'dynamic_member_crisis'
  | 'chain_bassist_2'
  | 'chain_letter_2';

export interface EventDef {
  id: string;
  title: string;
  act: 1 | 2 | 3;
  tag?: EventTag;
  kind?: EventKind;
  minFloor?: number;
  maxFloor?: number;
  requiresFlag?: string;
  requiresCardId?: string;
  requiresRelicId?: string;
  requiresMinNonNMembers?: number;
  highWeightIfHasNMember?: boolean;
  icon?: string;
  narrative: string;
  choices: EventChoiceDef[];
}
