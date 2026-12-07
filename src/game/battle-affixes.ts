/**
 * V5.0 特殊战斗事件词缀引擎（纯逻辑，严禁依赖 DOM 或浏览器 API）
 * 覆盖派单 D-4 v3 定义的 3 个第一幕特殊战斗事件词缀：
 * 1. record_shop_duel（踢馆！地下音像店的秘密擂台）：前 2 回合手牌上限 -2，但每回合首张红牌能力值额外 +6
 * 2. black_fest_encore（黑市音乐节的加演赌约）：目标分 +20% 强化精英
 * 3. street_speedrun（街头三回合速通悬赏）：限时 3 回合目标分 420，超时脱战不败
 */
import type { EnemyDef } from '../content/types';

export type SpecialBattleAffixId =
  | 'record_shop_duel'
  | 'black_fest_encore'
  | 'street_speedrun';

export interface SpecialBattleAffixDef {
  id: SpecialBattleAffixId;
  eventId: string;
  title: string;
  desc: string;
  targetScoreMultiplier?: number;
  overrideTargetScore?: number;
  overrideMaxTurns?: number;
  retreatOnTimeout?: boolean;
  earlyHandLimitDelta?: { untilTurn: number; delta: number };
  firstRedMemberBonus?: number;
}

export const SPECIAL_BATTLE_AFFIXES: Readonly<Record<SpecialBattleAffixId, SpecialBattleAffixDef>> = {
  record_shop_duel: {
    id: 'record_shop_duel',
    eventId: 'evt_battle_record_shop',
    title: '地下秘密擂台',
    desc: '前 2 回合手牌上限 -2，但每回合首张红牌能力值额外 +6。',
    earlyHandLimitDelta: { untilTurn: 2, delta: -2 },
    firstRedMemberBonus: 6,
  },
  black_fest_encore: {
    id: 'black_fest_encore',
    eventId: 'evt_battle_black_fest',
    title: '加演赌约',
    desc: '强化精英战，目标分提升 +20%。',
    targetScoreMultiplier: 1.2,
  },
  street_speedrun: {
    id: 'street_speedrun',
    eventId: 'evt_battle_speedrun',
    title: '三回合速通悬赏',
    desc: '限时 3 回合、目标分 400；超时安全脱战不判失败。',
    overrideTargetScore: 400,
    overrideMaxTurns: 3,
    retreatOnTimeout: true,
  },
};

export function getSpecialBattleAffix(id?: SpecialBattleAffixId): SpecialBattleAffixDef | undefined {
  return id ? SPECIAL_BATTLE_AFFIXES[id] : undefined;
}

/** 计算特殊战斗词缀对目标分与最大回合数的覆盖结果 */
export function resolveAffixBattleSetup(
  enemy: EnemyDef,
  affixId?: SpecialBattleAffixId,
): { targetScore: number; maxTurns: number } {
  const affix = getSpecialBattleAffix(affixId);
  if (!affix) {
    return { targetScore: enemy.targetScore, maxTurns: enemy.maxTurns };
  }
  const targetScore =
    affix.overrideTargetScore !== undefined
      ? affix.overrideTargetScore
      : affix.targetScoreMultiplier !== undefined
        ? Math.round(enemy.targetScore * affix.targetScoreMultiplier)
        : enemy.targetScore;
  const maxTurns = affix.overrideMaxTurns ?? enemy.maxTurns;
  return { targetScore, maxTurns };
}

/** 计算当前回合由特殊词缀引起的手牌上限修正（如秘密擂台前 2 回合 -2） */
export function getAffixHandLimitDelta(affixId: SpecialBattleAffixId | undefined, turn: number): number {
  const affix = getSpecialBattleAffix(affixId);
  if (!affix?.earlyHandLimitDelta) return 0;
  return turn <= affix.earlyHandLimitDelta.untilTurn ? affix.earlyHandLimitDelta.delta : 0;
}

/** 计算特殊词缀对每回合首张红牌的额外角色能力值加成（如秘密擂台 +6） */
export function getAffixFirstRedBonus(
  affixId: SpecialBattleAffixId | undefined,
  redPlayedThisTurn: boolean,
): number {
  if (redPlayedThisTurn) return 0;
  return getSpecialBattleAffix(affixId)?.firstRedMemberBonus ?? 0;
}

/** 判断该特殊战斗词缀在回合耗尽未达标时是否应「脱战不败」 */
export function shouldRetreatOnTimeout(affixId?: SpecialBattleAffixId): boolean {
  return Boolean(getSpecialBattleAffix(affixId)?.retreatOnTimeout);
}
