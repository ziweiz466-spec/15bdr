/**
 * 三幕 45 敌人只读查询与数值修正器（纯逻辑，零 DOM 依赖）
 * 涵盖容量/手牌/出牌上限、出牌禁令、红牌/倍率修正、成员结算修正、护盾封顶与时停判定。
 */
import type { CardColor, EnemyDef } from '../content/types';
import { BACKSTAGE_CAPACITY, cardMatchesColor, isStatusCard } from './backstage';
import { getAffixPerformFlatPenalty } from './battle-affixes';
import type { BattleState, CardInstance, MemberSlot } from './battle-types';
import type { PrimaryColor } from './enemy-trait-types';

export const CENTER_SLOT_INDEX = 2;

function matchesPrimary(color: CardColor, primary: PrimaryColor): boolean {
  return cardMatchesColor(color, primary);
}

/** 获取敌人修正后的后台容量（丰川定治 4 格，弗洛洛 5 格，其余 6 格） */
export function getBackstageCapacity(enemy: EnemyDef): number {
  if (enemy.traitId === 'act1_sadaharu') return 4;
  if (enemy.traitId === 'act1_phrolova') return BACKSTAGE_CAPACITY - 1;
  return BACKSTAGE_CAPACITY;
}

/** 获取「解放后台」与「消耗后台」所需张数的额外修正（预留接口，当前 45 敌池默认 0） */
export function getBackstageCostDelta(_enemy: EnemyDef): number {
  return 0;
}

/** 获取敌人修正后的基础手牌上限（丁真 -1 → 9 张，其余 10 张） */
export function getEnemyBaseHandLimit(enemy: EnemyDef): number {
  return enemy.traitId === 'act1_dingzhen' ? 9 : 10;
}

/** 获取每回合最大出牌次数（艾尔登法环·女武神限 5 张，其余不限） */
export function getEnemyMaxPlaysPerTurn(enemy: EnemyDef): number {
  return enemy.traitId === 'act3_malenia' ? 5 : Number.POSITIVE_INFINITY;
}

/** 校验敌人特质是否阻止当前卡牌打出（王境泽偶数回合禁红 / 神曼波 6 牌强制演奏） */
export function canPlayCardByEnemyTrait(
  state: BattleState,
  card: Pick<CardInstance, 'color'>,
): { ok: true } | { ok: false; reason: string } {
  if (state.enemyState?.forceEndTurnPending) {
    return { ok: false, reason: `${state.enemy.name}：曼波节拍已满 6/6，请进入演奏` };
  }
  if (state.enemy.traitId === 'act2_wangjingze' && state.turn % 2 === 0 && cardMatchesColor(card.color, 'red')) {
    return { ok: false, reason: `${state.enemy.name}：偶数回合禁止打出红牌` };
  }
  return { ok: true };
}

/** 校验某张牌是否可指定目标站位（保留接口供兼容扩展） */
export function canTargetMemberSlot(
  _enemy: EnemyDef,
  _card: Pick<CardInstance, 'color'>,
  _slotIndex: number,
): boolean {
  return true;
}

/** 喵帕斯：第 1 回合演奏倍率锁定 ×1.0 */
export function isPerformMultLocked(enemy: EnemyDef, turn: number): boolean {
  return enemy.traitId === 'act1_nyanpasu' && turn === 1;
}

/** 初音未来：单回合未打满 6 张牌时，总演奏倍率上限锁定 ×3.0 */
export function getPerformMultCap(state: BattleState): number | null {
  if (state.enemy.traitId === 'act3_miku' && state.turnCounters.cardsPlayed < 6) {
    return 3.0;
  }
  return null;
}

/** Happy/尖叫猫：奇数回合全队基础倍率上限为 ×2.0 */
export function getPerformBaseMultCap(state: BattleState): number | null {
  if (state.enemy.traitId === 'act2_happycat' && state.turn % 2 === 1) {
    return 2.0;
  }
  return null;
}

/** 判定当前卡牌是否触发大张伟连续同色出牌色锁（彩/白除外） */
export function isDazhangweiColorLockViolation(
  state: BattleState,
  card: Pick<CardInstance, 'color'>,
): boolean {
  if (state.enemy.traitId !== 'act2_dazhangwei') return false;
  if (card.color === 'prism' || card.color === 'white') return false;
  const prev = state.turnCounters.lastCardColor;
  return Boolean(prev && prev === card.color);
}

/** JOJO·迪奥：第 2、4 回合后台驻场/绿牌/倒计时效果时停失效 */
export function isBackstageTimeStopped(state: BattleState): boolean {
  return state.enemy.traitId === 'act3_dio' && (state.turn === 2 || state.turn === 4);
}

/** 初音未来：回合末未打出的手牌直接消耗（无视保留） */
export function isMikuExhaustingUnplayedHand(state: BattleState): boolean {
  return state.enemy.traitId === 'act3_miku';
}

/** 获取单张卡牌对角色加分/乘算的敌方修正（弗洛洛奇红减半 / 五条悟归0 / 阿哈翻倍归零） */
export function getCardRedScoreModifier(
  state: BattleState,
  card: Pick<CardInstance, 'color' | 'zeroedByEnemy'>,
): { mult: number; flatAdd: number } {
  if (card.zeroedByEnemy) return { mult: 0, flatAdd: 0 };
  let mult = 1;
  const flatAdd = 0;
  const trait = state.enemy.traitId;
  if (trait === 'act1_phrolova' && state.turn % 2 === 1 && cardMatchesColor(card.color, 'red')) {
    mult *= 0.5;
  }
  if (trait === 'act3_aha') {
    const dbl = state.enemyState?.ahaDoubleColor;
    const zero = state.enemyState?.ahaZeroColor;
    if (zero && matchesPrimary(card.color, zero)) return { mult: 0, flatAdd: 0 };
    if (dbl && matchesPrimary(card.color, dbl)) mult *= 2;
  }
  return { mult, flatAdd };
}

/** 获取卡牌产生演奏倍率收益时的敌方系数（弗洛洛偶黄减半 / 知更鸟非彩绿 -30% / 阿哈翻倍归零 / 五条悟归0） */
export function getCardMultGainFactor(
  state: BattleState,
  card: Pick<CardInstance, 'color' | 'zeroedByEnemy'>,
): number {
  if (card.zeroedByEnemy) return 0;
  let factor = 1;
  const trait = state.enemy.traitId;
  if (trait === 'act1_phrolova' && state.turn % 2 === 0 && cardMatchesColor(card.color, 'yellow')) {
    factor *= 0.5;
  }
  if (trait === 'act2_robin' && card.color !== 'prism' && card.color !== 'green') {
    factor *= 0.7;
  }
  if (trait === 'act3_aha') {
    const dbl = state.enemyState?.ahaDoubleColor;
    const zero = state.enemyState?.ahaZeroColor;
    if (zero && matchesPrimary(card.color, zero)) return 0;
    if (dbl && matchesPrimary(card.color, dbl)) factor *= 2;
  }
  return factor;
}

/** 获取卡牌演出固定基本分（perform_flat_score）的敌方系数（五条悟归 0 / 阿哈翻倍归零） */
export function getCardFlatPerformScoreFactor(
  state: BattleState,
  card: Pick<CardInstance, 'color' | 'zeroedByEnemy'>,
): number {
  if (card.zeroedByEnemy) return 0;
  if (state.enemy.traitId === 'act3_aha') {
    const dbl = state.enemyState?.ahaDoubleColor;
    const zero = state.enemyState?.ahaZeroColor;
    if (zero && matchesPrimary(card.color, zero)) return 0;
    if (dbl && matchesPrimary(card.color, dbl)) return 2;
  }
  return 1;
}

/** 获取角色区演奏分敌方修正（圆头耄耋 / 庞麦郎 / 芙宁娜荒芒双生） */
export function adjustMemberPerformScoresByEnemy(
  state: BattleState,
  ordered: readonly MemberSlot[],
  scores: readonly number[],
): { scores: number[]; notes: (string | undefined)[] } {
  const trait = state.enemy.traitId;
  const outScores = [...scores];
  const outNotes: (string | undefined)[] = ordered.map(() => undefined);

  if (trait === 'act1_maodie') {
    const maxScore = Math.max(0, ...scores);
    const cScore = scores[CENTER_SLOT_INDEX] ?? 0;
    if (maxScore > 0 && cScore >= maxScore) {
      outScores[CENTER_SLOT_INDEX] = Math.floor(cScore * 0.5);
      outNotes[CENTER_SLOT_INDEX] = `圆头耄耋减半→${outScores[CENTER_SLOT_INDEX]}`;
    }
  } else if (trait === 'act2_pangmailang') {
    const moved = new Set(state.enemyState?.movedMemberIdsThisTurn ?? []);
    ordered.forEach((m, idx) => {
      if (!m.absent && !moved.has(m.defId) && outScores[idx]! > 0) {
        outScores[idx] = Math.max(0, outScores[idx]! - 3);
        outNotes[idx] = `未换位-3→${outScores[idx]}`;
      }
    });
  } else if (trait === 'act2_furina') {
    const odd = state.turn % 2 === 1;
    ordered.forEach((m, idx) => {
      if (m.absent) return;
      const excluded = odd ? m.slotIndex >= 3 : m.slotIndex <= 1;
      if (excluded && outScores[idx]! > 0) {
        outScores[idx] = 0;
        outNotes[idx] = odd ? '荒芒双生·奇仅前3人计分' : '荒芒双生·偶仅后3人计分';
      }
    });
  }

  return { scores: outScores, notes: outNotes };
}

/** 蓝蓝路（第4张起扣20） / 丰川定治（基本分 -18，每红牌减6） / 特殊词缀固定减免 */
export function getEnemyPerformFlatPenalty(state: BattleState): number {
  let pen = getAffixPerformFlatPenalty(state.specialAffix);
  if (state.enemy.traitId === 'act1_lanlanlu') {
    pen += Math.max(0, state.enemyState?.lanlanluPenaltyThisTurn ?? 0);
  } else if (state.enemy.traitId === 'act1_sadaharu') {
    pen += Math.max(0, 18 - state.turnCounters.redCardsPlayedThisTurn * 6);
  }
  return pen;
}

/** Happy/尖叫猫：偶数回合全队基础分额外 +20 */
export function getEnemyPerformFlatBonus(state: BattleState): number {
  if (state.enemy.traitId === 'act2_happycat' && state.turn % 2 === 0) {
    return 20;
  }
  return 0;
}

/** 敌方固定扣分步骤说明文案 */
export function getEnemyPerformFlatPenaltyNote(state: BattleState, penalty: number): string {
  if (state.enemy.traitId === 'act1_sadaharu') {
    return `家族施压（本回合红牌 ${state.turnCounters.redCardsPlayedThisTurn} 张）：基本分 -${penalty}`;
  }
  if (getAffixPerformFlatPenalty(state.specialAffix) > 0 && state.enemy.traitId !== 'act1_lanlanlu') {
    return `地狱试音减免：基本分 -${penalty}`;
  }
  return `${state.enemy.name} 连打扣分 -${penalty}`;
}

/** 统计金坷垃【衍生物】（含绿/白/紫：状态牌按层数计，token 按张计） */
export function countJinkelaBackstageDerivatives(backstage: readonly CardInstance[]): number {
  let count = 0;
  for (const c of backstage) {
    if (c.color !== 'green' && c.color !== 'white' && c.color !== 'purple') continue;
    const isDeriv =
      c.rarity === 'status' ||
      c.rarity === 'token' ||
      c.defId.startsWith('token_') ||
      c.defId.startsWith('status_');
    if (!isDeriv) continue;
    count += isStatusCard(c) ? Math.max(1, c.stacks) : 1;
  }
  return count;
}

/** 获取敌方特质在演奏阶段提供的全队基础倍率加成（王境泽蓄力 / 金坷垃衍生物） */
export function getEnemyPerformBonusBaseMult(
  state: BattleState,
  backstageSnapshot: readonly CardInstance[],
): number {
  let bonus = 0;
  if (state.enemy.traitId === 'act2_wangjingze') {
    bonus += state.enemyState?.currentTurnBaseMultBonus ?? 0;
  } else if (state.enemy.traitId === 'act2_jinkela') {
    bonus += countJinkelaBackstageDerivatives(backstageSnapshot) * 0.1;
  }
  return Number(bonus.toFixed(4));
}

/** 芙兰朵露四重存在：单回合最多击破 1 段护盾（上限 ceil(targetScore / 4)） */
export function capTurnScoreByEnemyTrait(
  state: BattleState,
  rawTurnScore: number,
): { turnScore: number; capped: boolean; cap: number } {
  if (state.enemy.traitId !== 'act3_flandre') {
    return { turnScore: rawTurnScore, capped: false, cap: rawTurnScore };
  }
  const cap = state.enemyState?.flandreShieldCap ?? Math.max(1, Math.ceil(state.targetScore / 4));
  if (rawTurnScore > cap) {
    return { turnScore: cap, capped: true, cap };
  }
  return { turnScore: rawTurnScore, capped: false, cap };
}

/** 兼容导出（保留给仍调用旧签名的预览逻辑） */
export function getEnemyPerformMemberFactor(_enemy: EnemyDef, _turn: number, _slotIndex: number): number {
  return 1;
}
