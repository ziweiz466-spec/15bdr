/**
 * V4 演出流计分引擎（小丑牌式：基础分 × 全队基础倍率 × 全队独立倍率乘积）
 * 严格按区块顺序结算：角色区(1→5) → 手牌区 → 牌库/弃牌堆 → 后台区(顶→底) → 敌人效果 → 总分区
 */
import type { CardEffectSpec } from '../content/types';
import { getStatusStacks } from './backstage';
import type { BattleState, MemberSlot, PerformResult, ScoreStep } from './battle-types';
import { CENTER_SLOT_INDEX, isPerformMultLocked } from './enemy-traits';
import { getAnonCenterMultBonus } from './member-passives';

export const NERVOUS_STATUS_ID = 'status_nervous';
export const NERVOUS_PENALTY_PER_STACK = 6;

/** 计算单个角色的结算段：floor((基础分 + 永久成长 + 临时成长) × 个人倍率) */
export function calcMemberSegment(member: MemberSlot): number {
  if (member.absent) return 0;
  const effectiveMult = member.personalMult + getAnonCenterMultBonus(member);
  const raw = (member.baseScore + member.permBonus + member.tempBonus) * effectiveMult;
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
  /** 允许外部测试或特殊效果注入额外惩罚 */
  enemyPenalty?: number;
}

function addBaseMult(
  state: BattleState,
  steps: ScoreStep[],
  block: 'members' | 'hand' | 'backstage',
  sourceId: string,
  sourceName: string,
  amount: number,
): void {
  state.teamBaseMult = Number((state.teamBaseMult + amount).toFixed(4));
  steps.push({
    block,
    sourceId,
    sourceName,
    deltaBaseMult: amount,
    note: `演奏倍率 +${amount}`,
  });
}

function addIndepMult(
  state: BattleState,
  steps: ScoreStep[],
  block: 'members' | 'hand' | 'backstage',
  sourceId: string,
  sourceName: string,
  amount: number,
): void {
  state.teamIndepMults.push(amount);
  steps.push({
    block,
    sourceId,
    sourceName,
    indepMult: amount,
    note: `演奏倍率 ×${amount}`,
  });
}

function applyPerformEffects(
  effects: readonly CardEffectSpec[] | undefined,
  sourceId: string,
  sourceName: string,
  block: 'hand' | 'backstage',
  state: BattleState,
  steps: ScoreStep[],
  acc: { flatBonus: number; backstageSnapshotLen: number },
): void {
  if (!effects || effects.length === 0) return;

  for (const eff of effects) {
    if (eff.type === 'perform_team_base_mult') {
      addBaseMult(state, steps, block, sourceId, sourceName, eff.amount);
    } else if (eff.type === 'perform_team_indep_mult') {
      addIndepMult(state, steps, block, sourceId, sourceName, eff.amount);
    } else if (eff.type === 'perform_flat_score') {
      acc.flatBonus += eff.amount;
      steps.push({ block, sourceId, sourceName, deltaScore: eff.amount, note: `演出固定分 +${eff.amount}` });
    } else if (eff.type === 'perform_per_backstage_base_mult') {
      const count = state.backstage.length;
      if (count > 0) {
        addBaseMult(state, steps, block, sourceId, sourceName, Number((eff.amount * count).toFixed(4)));
      }
    } else if (eff.type === 'perform_encore_frenzy') {
      addIndepMult(state, steps, block, sourceId, sourceName, eff.indepMult);
      if (acc.backstageSnapshotLen === 1) {
        addBaseMult(state, steps, block, sourceId, sourceName, eff.soloBaseMultBonus);
      }
    } else if (eff.type === 'perform_matcha_parfait') {
      const uniqueTargets = new Set(state.turnCounters.redTargetMemberIds);
      const mult = uniqueTargets.size <= 1 ? eff.focusedMult : eff.fallbackMult;
      addIndepMult(state, steps, block, sourceId, sourceName, mult);
    }
  }
}

/** 执行一次完整【演奏】结算，产出各区块跳字步骤与最终得分 */
export function evaluatePerformance(state: BattleState, hooks?: PerformHooks): PerformResult {
  const steps: ScoreStep[] = [];
  const acc = { flatBonus: 0, backstageSnapshotLen: state.backstage.length };

  // 1. 角色区（1→5 号位从左到右依次结算）
  let sumMemberSegments = 0;
  const orderedMembers = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const memberRawByDefId = new Map<string, number>();

  for (const member of orderedMembers) {
    const seg = calcMemberSegment(member);
    sumMemberSegments += seg;
    memberRawByDefId.set(member.defId, member.baseScore + member.permBonus + member.tempBonus);
    steps.push({
      block: 'members',
      sourceId: member.defId,
      sourceName: member.name,
      deltaScore: seg,
      note: `${member.slotIndex + 1}号位 ${member.name}: ${seg}`,
    });
  }

  // 角色 LV3 演奏阶段被动（椎名立希 / 要乐奈）
  const taki = orderedMembers.find((m) => m.defId === 'member_taki' && !m.absent);
  if (taki && taki.level >= 3 && state.turnCounters.cardsPlayed >= 6) {
    addBaseMult(state, steps, 'members', taki.defId, taki.name, 0.4);
  }
  const rana = orderedMembers.find((m) => m.defId === 'member_rana' && !m.absent);
  const center = orderedMembers[CENTER_SLOT_INDEX];
  if (rana && rana.level >= 3 && center && !center.absent && rana.slotIndex !== CENTER_SLOT_INDEX) {
    const ranaCap = memberRawByDefId.get(rana.defId) ?? 0;
    const centerCap = memberRawByDefId.get(center.defId) ?? 0;
    if (ranaCap > centerCap) {
      addIndepMult(state, steps, 'members', rana.defId, rana.name, 1.25);
    }
  }

  // 2. 手牌区（仅手牌演出/保留生效；后台支援/后台演出牌未入后台时不触发）
  for (const card of state.hand) {
    if (!card.backstageSupport && !card.backstagePerform) {
      applyPerformEffects(card.performEffects, card.uid, card.name, 'hand', state, steps, acc);
    }
  }

  // 3. 牌库 / 弃牌堆（预留区块）

  // 4. 后台区（顶→底：后台支援保留，后台演出触发后自动移入弃牌堆）
  const backstageSnapshot = [...state.backstage];
  const remainingBackstage: typeof state.backstage = [];
  for (const card of backstageSnapshot) {
    if (card.backstageSupport || card.backstagePerform) {
      applyPerformEffects(card.performEffects, card.uid, card.name, 'backstage', state, steps, acc);
    }
    if (card.backstagePerform) {
      state.discardPile.push(card);
    } else {
      remainingBackstage.push(card);
    }
  }
  state.backstage = remainingBackstage;

  // 5. 敌人效果（含「紧张」状态惩罚与「慢热」锁定倍率；紧张结算后自动 -1 层）
  const nervousStacks = getStatusStacks(state.backstage, NERVOUS_STATUS_ID);
  const enemyPenalty = Math.max(0, (hooks?.enemyPenalty ?? 0) + nervousStacks * NERVOUS_PENALTY_PER_STACK);
  if (enemyPenalty > 0) {
    steps.push({
      block: 'enemy',
      sourceId: state.enemy.id,
      sourceName: state.enemy.name,
      deltaScore: -enemyPenalty,
      note: `${state.enemy.name} 干扰扣分 -${enemyPenalty}`,
    });
  }
  if (nervousStacks > 0) {
    state.backstage = state.backstage.filter((c) => {
      if (c.defId !== NERVOUS_STATUS_ID) return true;
      c.stacks -= 1;
      return c.stacks > 0;
    });
  }

  const locked = isPerformMultLocked(state.enemy, state.turn);
  const finalBaseMult = locked ? 1.0 : state.teamBaseMult;
  const finalIndepProduct = locked ? 1.0 : calcTeamIndepMultProduct(state.teamIndepMults);
  if (locked) {
    steps.push({
      block: 'enemy',
      sourceId: state.enemy.id,
      sourceName: state.enemy.name,
      note: `${state.enemy.name}【慢热】：前 2 回合演奏倍率锁定 ×1.0`,
    });
  }

  // 6. 总分区汇总
  const rawTotal = (sumMemberSegments + acc.flatBonus - enemyPenalty) * finalBaseMult * finalIndepProduct;
  const turnScore = Math.max(0, Math.floor(rawTotal));
  const newTotalScore = state.totalScore + turnScore;
  const victory = newTotalScore >= state.targetScore;

  steps.push({
    block: 'total',
    sourceId: 'total',
    sourceName: '总分区',
    deltaScore: turnScore,
    note: `(${sumMemberSegments + acc.flatBonus - enemyPenalty}) × ${finalBaseMult} × ${finalIndepProduct} = ${turnScore}`,
  });

  return {
    turn: state.turn,
    sumMemberSegments,
    performFlatBonus: acc.flatBonus,
    enemyPenalty,
    teamBaseMult: finalBaseMult,
    teamIndepMultProduct: finalIndepProduct,
    turnScore,
    newTotalScore,
    victory,
    steps,
  };
}
