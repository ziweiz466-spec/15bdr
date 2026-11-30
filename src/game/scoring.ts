/**
 * V4 演出流计分引擎（小丑牌式：基础分 × 全队基础倍率 × 全队独立倍率乘积）
 * 严格按区块顺序结算：角色区(1→5) → 手牌区 → 牌库/弃牌堆 → 后台区(顶→底) → 敌人效果 → 总分区
 */
import type { CardEffectSpec } from '../content/types';
import type { BattleState, MemberSlot, PerformResult, ScoreStep } from './battle-types';

/** 计算单个角色的结算段：floor((基础分 + 永久成长 + 临时成长) × 个人倍率) */
export function calcMemberSegment(member: MemberSlot): number {
  if (member.absent) return 0;
  const raw = (member.baseScore + member.permBonus + member.tempBonus) * member.personalMult;
  return Math.max(0, Math.floor(raw));
}

/** 计算全队独立倍率乘积（空列表返回 1） */
export function calcTeamIndepMultProduct(mults: readonly number[]): number {
  let product = 1;
  for (const m of mults) {
    product *= m;
  }
  return product;
}

export interface PerformHooks {
  /** 允许敌人机制在「敌人效果」区块注入惩罚或修正 */
  enemyPenalty?: number;
}

function applyPerformEffects(
  effects: readonly CardEffectSpec[] | undefined,
  sourceId: string,
  sourceName: string,
  block: 'hand' | 'backstage',
  state: BattleState,
  steps: ScoreStep[],
  acc: { flatBonus: number },
): void {
  if (!effects || effects.length === 0) return;

  for (const eff of effects) {
    if (eff.type === 'perform_team_base_mult') {
      state.teamBaseMult = Number((state.teamBaseMult + eff.amount).toFixed(4));
      steps.push({
        block,
        sourceId,
        sourceName,
        deltaBaseMult: eff.amount,
        note: `全队基础倍率 +${eff.amount}`,
      });
    } else if (eff.type === 'perform_team_indep_mult') {
      state.teamIndepMults.push(eff.amount);
      steps.push({
        block,
        sourceId,
        sourceName,
        indepMult: eff.amount,
        note: `全队独立倍率 ×${eff.amount}`,
      });
    } else if (eff.type === 'perform_flat_score') {
      acc.flatBonus += eff.amount;
      steps.push({
        block,
        sourceId,
        sourceName,
        deltaScore: eff.amount,
        note: `演出固定分 +${eff.amount}`,
      });
    }
  }
}

/** 执行一次完整【演奏】结算，产出各区块跳字步骤与最终得分 */
export function evaluatePerformance(state: BattleState, hooks?: PerformHooks): PerformResult {
  const steps: ScoreStep[] = [];
  const acc = { flatBonus: 0 };

  // 1. 角色区（1→5 号位从左到右依次结算）
  let sumMemberSegments = 0;
  const orderedMembers = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  for (const member of orderedMembers) {
    const seg = calcMemberSegment(member);
    sumMemberSegments += seg;
    steps.push({
      block: 'members',
      sourceId: member.defId,
      sourceName: member.name,
      deltaScore: seg,
      note: `${member.slotIndex + 1}号位 ${member.name}: ${seg}`,
    });
  }

  // 2. 手牌区（保留牌等在手牌中触发的演出效果）
  for (const card of state.hand) {
    applyPerformEffects(card.performEffects, card.uid, card.name, 'hand', state, steps, acc);
  }

  // 3. 牌库 / 弃牌堆（预留区块，当前无效果时自然跳过）

  // 4. 后台区（顶→底：仅带「后台支援」词条的牌触发常驻演出效果）
  for (const card of state.backstage) {
    if (card.backstageSupport) {
      applyPerformEffects(card.performEffects, card.uid, card.name, 'backstage', state, steps, acc);
    }
  }

  // 5. 敌人效果
  const enemyPenalty = Math.max(0, hooks?.enemyPenalty ?? 0);
  if (enemyPenalty > 0) {
    steps.push({
      block: 'enemy',
      sourceId: state.enemy.id,
      sourceName: state.enemy.name,
      deltaScore: -enemyPenalty,
      note: `${state.enemy.name} 干扰扣分 -${enemyPenalty}`,
    });
  }

  // 6. 总分区汇总
  const indepProduct = calcTeamIndepMultProduct(state.teamIndepMults);
  const rawTotal = (sumMemberSegments + acc.flatBonus - enemyPenalty) * state.teamBaseMult * indepProduct;
  const turnScore = Math.max(0, Math.floor(rawTotal));
  const newTotalScore = state.totalScore + turnScore;
  const victory = newTotalScore >= state.targetScore;

  steps.push({
    block: 'total',
    sourceId: 'total',
    sourceName: '总分区',
    deltaScore: turnScore,
    note: `(${sumMemberSegments + acc.flatBonus - enemyPenalty}) × ${state.teamBaseMult} × ${indepProduct} = ${turnScore}`,
  });

  return {
    turn: state.turn,
    sumMemberSegments,
    performFlatBonus: acc.flatBonus,
    enemyPenalty,
    teamBaseMult: state.teamBaseMult,
    teamIndepMultProduct: indepProduct,
    turnScore,
    newTotalScore,
    victory,
    steps,
  };
}
