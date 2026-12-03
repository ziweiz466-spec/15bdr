/**
 * V4 数据驱动基础类型定义（严格匹配 Phase 1 终版策划案与 GAME_SPEC.md）
 * 预留卡牌颜色扩展枚举，禁止在数据层写函数或 eval。
 */

export type CardColor = 'red' | 'blue' | 'yellow' | 'prism' | 'colorless' | 'status' | 'curse';

export type CardRarity = 'starter' | 'common' | 'uncommon' | 'rare' | 'status';

/** 数据驱动的卡牌前置代价（无合法目标时禁止打出） */
export type CardCostSpec =
  | { type: 'discard_other_hand'; count: number }
  | { type: 'liberate_backstage'; count: number }
  | { type: 'consume_backstage'; count: number }
  | { type: 'retrieve_backstage_top'; count: number }
  | { type: 'require_backstage_full' };

/** 数据驱动的卡牌效果描述（严禁函数或 eval） */
export type CardEffectSpec =
  | { type: 'add_member_temp_score'; amount: number; target?: 'selected' | 'all' | 'leftmost' | 'center' }
  | { type: 'add_member_perm_score'; amount: number; target?: 'selected' | 'all' | 'leftmost' | 'center' }
  | { type: 'add_member_personal_mult'; amount: number; mode?: 'add' | 'mul'; target?: 'selected' | 'all' | 'center' }
  | { type: 'draw_cards'; count: number }
  | { type: 'put_self_backstage'; position: 'top' | 'bottom' }
  | { type: 'retrieve_backstage_top'; count: number }
  | { type: 'add_status_backstage'; statusId: string; statusName: string; stacks: number; position?: 'top' | 'bottom' }
  | { type: 'perform_team_base_mult'; amount: number }
  | { type: 'perform_team_indep_mult'; amount: number }
  | { type: 'perform_flat_score'; amount: number }
  | { type: 'perform_per_backstage_base_mult'; amount: number }
  | { type: 'perform_encore_frenzy'; indepMult: number; soloBaseMultBonus: number }
  | { type: 'perform_matcha_parfait'; focusedMult: number; fallbackMult: number }
  | { type: 'spotlight_center'; threshold: number; tempScore: number; personalMultBonus: number }
  | { type: 'combo_red'; tempScore: number; personalMultBonus: number }
  | { type: 'edge_or_score'; tempScore: number; personalMultBonus: number }
  | { type: 'duo_harmony'; baseScore: number; blueComboBonus: number }
  | { type: 'runaway_solo'; otherPenalty: number }
  | { type: 'bury_hand_card'; drawCount: number }
  | { type: 'improv_arrange'; drawCount: number; discardCount: number }
  | { type: 'secret_tuning' }
  | { type: 'full_flood' }
  | { type: 'steal_spotlight_pose'; centerCap: number }
  | { type: 'dusty_notebook'; tempScore: number; centerPermScore: number }
  | { type: 'gentle_smile'; lookCount: number; drawCount: number }
  | { type: 'riki_huh'; baseScore: number; boostedScore: number; boostedMult: number };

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
  /** 是否带有「后台支援」（在后台时于演奏阶段生效，结算后留驻后台） */
  backstageSupport?: boolean;
  /** 是否带有「后台演出」（在后台时于演奏阶段生效，结算后自动移入弃牌堆） */
  backstagePerform?: boolean;
  /** 离开后台时触发的特殊机制标识 */
  leaveBackstageTrigger?: 'echo_blank';
  /** 可试探隐藏机制 ID */
  hiddenMechanicId?: 'secret_tuning' | 'echo_blank';
  /** 角色专属卡归属（为空则为通用/初始/状态卡） */
  ownerMemberId?: string;
  /** 专属卡解锁等级（LV2 解锁普通/罕见，LV3 解锁稀有） */
  unlockLevel?: 2 | 3;
  /** 前置代价（若无合法目标则禁止打出） */
  costs?: CardCostSpec[];
  /** 打出时立即结算的效果（角色区/调度/后台操作） */
  playEffects?: CardEffectSpec[];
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

export interface EnemyDef {
  id: string;
  name: string;
  tier: 'normal' | 'elite' | 'boss';
  act: 1 | 2 | 3;
  targetScore: number;
  maxTurns: number;
  traitId?: 'slow_start' | 'biased_spotlight' | 'compressed_backstage';
  traitTitle?: string;
  traitText: string;
}

export interface RelicDef {
  id: string;
  name: string;
  rarity: 'common' | 'rare' | 'boss';
  text: string;
}
