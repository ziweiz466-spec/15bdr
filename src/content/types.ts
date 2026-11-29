/**
 * V4 数据驱动基础类型定义（严格匹配 GAME_SPEC.md）
 * 预留卡牌颜色扩展枚举，禁止在数据层写函数或 eval。
 */

export type CardColor = 'red' | 'blue' | 'yellow' | 'prism' | 'colorless' | 'status' | 'curse';

export type CardRarity = 'starter' | 'common' | 'uncommon' | 'rare' | 'status';

export interface CardDef {
  id: string;
  name: string;
  color: CardColor;
  rarity: CardRarity;
  text: string;
  keywords?: string[];
  /** 是否需要在场上存在合法前置目标才可打出 */
  requiresTarget?: boolean;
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
