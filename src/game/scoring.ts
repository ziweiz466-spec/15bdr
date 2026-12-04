/**
 * V4 演出流计分引擎（小丑牌式：基础分 × 全队基础倍率 × 全队独立倍率乘积）
 * 严格按区块顺序结算：角色区(1→5) → 手牌区 → 牌库/弃牌堆 → 后台区(顶→底) → 敌人效果 → 总分区
 */
import type { CardEffectSpec } from '../content/types';
import type { BattleState, MemberSlot, PerformResult, ScoreStep } from './battle-types';
import { CENTER_SLOT_INDEX, isPerformMultLocked } from './enemy-traits';
import { collectRelicPerformModifiers, getRelicPostPerformStatusClear } from './relics';

export const NERVOUS_STATUS_ID = 'status_nervous';
export const NERVOUS_PENALTY_PER_STACK = 6;

/** 获取角色当前即时能力值（由基础分 + 永久成长 + 本回合即时加减/乘算构成，最低为 0） */
export function getMemberCurrentScore(member: MemberSlot): number {
  return Math.max(0, member.baseScore + member.permBonus + member.tempBonus);
}

/** 立即对角色当前能力值乘以指定系数（向下取整，结果即时写回 tempBonus，凸显先加再乘） */
export function multiplyMemberScore(member: MemberSlot, factor: number): number {
  if (member.absent) return 0;
  const current = getMemberCurrentScore(member);
  const next = Math.max(0, Math.floor(current * factor));
  member.tempBonus += next - current;
  return next;
}

/** 计算单个角色的演奏结算段分（立即计算原则：直接取操作阶段演算后的能力值） */
export function calcMemberSegment(member: MemberSlot): number {
  if (member.absent) return 0;
  const current = getMemberCurrentScore(member);
  if (member.defId === 'member_anon' && member.level >= 3 && member.slotIndex === CENTER_SLOT_INDEX) {
    return Math.floor(current * 1.5);
  }
  return current;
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
  acc: { flatBonus: number; nervousPenalty: number; backstageSnapshotLen: number },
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
  const acc = { flatBonus: 0, nervousPenalty: 0, backstageSnapshotLen: state.backstage.length };

  // 1. 角色区（1→5 号位从左到右依次结算）
  let sumMemberSegments = 0;
  const orderedMembers = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const memberRawByDefId = new Map<string, number>();

  for (const member of orderedMembers) {
    const seg = calcMemberSegment(member);
    sumMemberSegments += seg;
    memberRawByDefId.set(member.defId, getMemberCurrentScore(member));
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

  // 4. 后台区（顶→底：后台支援保留，后台演出触发后自动移入弃牌堆，紫色「紧张」扣基础分并 -1 层）
  const backstageSnapshot = [...state.backstage];
  const remainingBackstage: typeof state.backstage = [];
  for (const card of backstageSnapshot) {
    if (card.defId === NERVOUS_STATUS_ID && card.stacks > 0) {
      const penalty = card.stacks * NERVOUS_PENALTY_PER_STACK;
      const extraClear = getRelicPostPerformStatusClear(state.relicIds, NERVOUS_STATUS_ID);
      const decay = 1 + extraClear;
      acc.nervousPenalty += penalty;
      steps.push({
        block: 'backstage',
        sourceId: card.uid,
        sourceName: card.name,
        deltaScore: -penalty,
        note: `「紧张」×${card.stacks} 层：基础分 -${penalty}（结算后 -${decay} 层）`,
      });
      card.stacks -= decay;
      if (card.stacks > 0) remainingBackstage.push(card);
      continue;
    }
    if (card.backstageSupport || card.backstagePerform) {
      applyPerformEffects(card.performEffects, card.uid, card.name, 'backstage', state, steps, acc);
    }
    if (card.backstagePerform) {
      if (card.exhaust) state.exhaustPile.push(card);
      else state.discardPile.push(card);
    } else {
      remainingBackstage.push(card);
    }
  }
  state.backstage = remainingBackstage;

  // 遗物演奏阶段加成（后台区块结算后触发）
  const relicMods = collectRelicPerformModifiers(state, acc.backstageSnapshotLen);
  for (const mod of relicMods.baseMultBonuses) {
    addBaseMult(state, steps, 'backstage', mod.relic.id, mod.relic.name, mod.amount);
  }
  for (const mod of relicMods.indepMultBonuses) {
    addIndepMult(state, steps, 'backstage', mod.relic.id, mod.relic.name, mod.amount);
  }

  // 5. 敌人效果（外部干扰扣分与「慢热」锁定倍率）
  const hookPenalty = Math.max(0, hooks?.enemyPenalty ?? 0);
  if (hookPenalty > 0) {
    steps.push({
      block: 'enemy',
      sourceId: state.enemy.id,
      sourceName: state.enemy.name,
      deltaScore: -hookPenalty,
      note: `${state.enemy.name} 干扰扣分 -${hookPenalty}`,
    });
  }
  const enemyPenalty = hookPenalty + acc.nervousPenalty;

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

  // 6. 总分区汇总（基础分扣减最低至 0）
  const baseAfterPenalty = Math.max(0, sumMemberSegments + acc.flatBonus - enemyPenalty);
  const turnScore = Math.max(0, Math.floor(baseAfterPenalty * finalBaseMult * finalIndepProduct));
  const newTotalScore = state.totalScore + turnScore;
  const victory = newTotalScore >= state.targetScore;

  steps.push({
    block: 'total',
    sourceId: 'total',
    sourceName: '总分区',
    deltaScore: turnScore,
    note: `(${baseAfterPenalty}) × ${finalBaseMult} × ${finalIndepProduct} = ${turnScore}`,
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
