/**
 * V4 数据驱动基础类型定义（严格匹配 GAME_SPEC.md）
 * 预留卡牌颜色扩展枚举，禁止在数据层写函数或 eval。
 */

export type CardColor = 'red' | 'blue' | 'yellow' | 'prism' | 'colorless' | 'status' | 'curse';

export type CardRarity = 'starter' | 'common' | 'uncommon' | 'rare' | 'status';

/** 数据驱动的卡牌前置代价（无合法目标时禁止打出） */
export type CardCostSpec =
  | { type: 'discard_other_hand'; count: number }
  | { type: 'liberate_backstage'; count: number }
  | { type: 'consume_backstage'; count: number };

/** 数据驱动的卡牌效果描述（严禁函数或 eval） */
export type CardEffectSpec =
  | { type: 'add_member_temp_score'; amount: number; target?: 'selected' | 'all' | 'leftmost' }
  | { type: 'add_member_perm_score'; amount: number; target?: 'selected' | 'all' | 'leftmost' }
  | { type: 'add_member_personal_mult'; amount: number; target?: 'selected' | 'all' }
  | { type: 'draw_cards'; count: number }
  | { type: 'put_self_backstage'; position: 'top' | 'bottom' }
  | { type: 'retrieve_backstage_top'; count: number }
  | { type: 'add_status_backstage'; statusId: string; statusName: string; stacks: number; position?: 'top' | 'bottom' }
  | { type: 'perform_team_base_mult'; amount: number }
  | { type: 'perform_team_indep_mult'; amount: number }
  | { type: 'perform_flat_score'; amount: number };

export interface CardDef {
  id: string;
  name: string;
  color: CardColor;
  rarity: CardRarity;
  text: string;
  keywords?: string[];
  /** 是否需要在场上存在合法前置目标才可打出 */
  requiresTarget?: boolean;
  /** 是否带有「保留」（回合结束不弃置） */
  retain?: boolean;
  /** 是否带有「消耗」（打出后本场移除出循环） */
  exhaust?: boolean;
  /** 是否带有「后台支援」（在后台时于演奏阶段生效） */
  backstageSupport?: boolean;
  /** 前置代价（若无合法目标则禁止打出） */
  costs?: CardCostSpec[];
  /** 打出时立即结算的效果（角色区/调度/后台操作） */
  playEffects?: CardEffectSpec[];
  /** 演奏阶段触发的效果（手牌保留或后台支援时结算） */
  performEffects?: CardEffectSpec[];
}

export interface MemberDef {
  id: string;
  name: string;
  bandId: string;
  cost: number;
  baseScore: number;
  starterCardId: string;
  lv1Desc: string;
  lv3Desc: string;
}

export interface EnemyDef {
  id: string;
  name: string;
  tier: 'normal' | 'elite' | 'boss';
  act: 1 | 2 | 3;
  targetScore: number;
  maxTurns: number;
  traitText: string;
}

export interface RelicDef {
  id: string;
  name: string;
  rarity: 'common' | 'rare' | 'boss';
  text: string;
}
