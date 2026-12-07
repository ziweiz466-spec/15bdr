/**
 * V4.5 演出流计分引擎（小丑牌式：基础分 × 全队基础倍率 × 全队独立倍率乘积）
 * 严格按区块顺序结算：角色区(1→5 + 站位快照) → 手牌区 → 牌库/弃牌堆 → 后台区(顶→底) → 敌人效果 → 总分区
 */
import type { CardEffectSpec } from '../content/types';
import { cardMatchesColor } from './backstage';
import type { BattleState, CardInstance, MemberSlot, PerformResult, ScoreStep } from './battle-types';
import { getCardCraftTriggerBonus } from './crafts';
import { getEnemyPerformFlatPenalty, isPerformMultLocked } from './enemy-traits';
import { computeBattleMvp, computeMemberPerformSnapshot, getMemberRawScore, isMemberInCenter, recordMemberContribution } from './perform-members';

export { computeBattleMvp };
import {
  collectRelicPerformModifiers,
  getRelicPostPerformStatusClear,
  hasDoubleFirstYellowBackstageRelic,
} from './relics';

export const NERVOUS_STATUS_ID = 'status_nervous';
export const NERVOUS_PENALTY_PER_STACK = 15;
export const DEBT_FLYER_CARD_ID = 'curse_debt_flyer';
export const DEBT_FLYER_PENALTY = 15;

/** 获取角色当前即时能力值（由基础分 + 永久成长 + 本回合即时加减/乘算构成，最低为 0） */
export function getMemberCurrentScore(member: MemberSlot): number {
  return getMemberRawScore(member);
}

/** 立即对角色当前能力值乘以指定系数（向下取整，结果即时写回 tempBonus，凸显先加再乘） */
export function multiplyMemberScore(member: MemberSlot, factor: number): number {
  if (member.absent) return 0;
  const current = getMemberCurrentScore(member);
  const next = Math.max(0, Math.floor(current * factor));
  member.tempBonus += next - current;
  return next;
}

/** 计算单个角色的即时能力值段分（独立调用时直接返回其即时能力值） */
export function calcMemberSegment(member: MemberSlot): number {
  return getMemberRawScore(member);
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
  noteOverride?: string,
): void {
  state.teamBaseMult = Number((state.teamBaseMult + amount).toFixed(4));
  steps.push({
    block,
    sourceId,
    sourceName,
    deltaBaseMult: amount,
    note: noteOverride ?? `演奏倍率 +${amount}`,
  });
}

function addIndepMult(
  state: BattleState,
  steps: ScoreStep[],
  block: 'members' | 'hand' | 'backstage',
  sourceId: string,
  sourceName: string,
  amount: number,
  noteOverride?: string,
): void {
  state.teamIndepMults.push(amount);
  steps.push({
    block,
    sourceId,
    sourceName,
    indepMult: amount,
    note: noteOverride ?? `演奏倍率 ×${amount}`,
  });
}

function applyPerformEffects(
  effects: readonly CardEffectSpec[] | undefined,
  sourceId: string,
  sourceName: string,
  block: 'hand' | 'backstage',
  state: BattleState,
  steps: ScoreStep[],
  acc: { flatBonus: number; nervousPenalty: number; backstageSnapshot: readonly CardInstance[] },
): void {
  if (!effects || effects.length === 0) return;
  for (const eff of effects) {
    if (eff.type === 'perform_team_base_mult') addBaseMult(state, steps, block, sourceId, sourceName, eff.amount);
    else if (eff.type === 'perform_team_indep_mult') addIndepMult(state, steps, block, sourceId, sourceName, eff.amount);
    else if (eff.type === 'perform_flat_score') {
      acc.flatBonus += eff.amount;
      steps.push({ block, sourceId, sourceName, deltaScore: eff.amount, note: `演出固定分 +${eff.amount}` });
    } else if (eff.type === 'perform_per_backstage_base_mult' && acc.backstageSnapshot.length > 0) {
      addBaseMult(state, steps, block, sourceId, sourceName, Number((eff.amount * acc.backstageSnapshot.length).toFixed(4)));
    } else if (eff.type === 'perform_encore_frenzy') {
      addIndepMult(state, steps, block, sourceId, sourceName, eff.indepMult);
      if (acc.backstageSnapshot.length === 1) addBaseMult(state, steps, block, sourceId, sourceName, eff.soloBaseMultBonus);
    } else if (eff.type === 'perform_if_member_center_base_mult') {
      const member = state.members.find((m) => m.defId === eff.memberDefId && !m.absent);
      if (member && isMemberInCenter(state, member)) addBaseMult(state, steps, block, sourceId, sourceName, eff.amount);
    } else if (eff.type === 'perform_per_cards_played_base_mult') {
      const groups = eff.every > 0 ? Math.floor(state.turnCounters.cardsPlayed / eff.every) : 0;
      if (groups > 0) {
        const gain = Number((groups * eff.amount).toFixed(4));
        addBaseMult(state, steps, block, sourceId, sourceName, gain, `已打 ${state.turnCounters.cardsPlayed} 牌：演奏倍率 +${gain}`);
      }
    } else if (eff.type === 'perform_per_backstage_card_base_mult') {
      const count = acc.backstageSnapshot.filter((c) => c.defId === eff.cardDefId).length;
      if (count > 0) {
        const gain = Number((count * eff.amount).toFixed(4));
        addBaseMult(state, steps, block, sourceId, sourceName, gain, `后台 ${count} 张目标牌：演奏倍率 +${gain}`);
      }
    } else if (eff.type === 'perform_rule_dual_center') steps.push({ block, sourceId, sourceName, note: '双C位宣言生效：2 号位视为 3 号位' });
    else if (eff.type === 'perform_rule_anon_tokyo') steps.push({ block, sourceId, sourceName, note: 'Anon Tokyo 生效：1/5 号位复制 3 号位' });
    else if (eff.type === 'perform_rule_anon_tokyo_half') steps.push({ block, sourceId, sourceName, note: 'Anon Tokyo 生效：1/5 号位各复制 3 号位 50%' });
    else if (eff.type === 'perform_rule_note') steps.push({ block, sourceId, sourceName, note: eff.note });
  }
}

/** 执行一次完整【演奏】结算，产出各区块跳字步骤与最终得分 */
export function evaluatePerformance(state: BattleState, hooks?: PerformHooks): PerformResult {
  const steps: ScoreStep[] = [];
  const backstageSnapshot = [...state.backstage];
  const acc = { flatBonus: 0, nervousPenalty: 0, backstageSnapshot };

  // 1. 角色区（1→5 号位快照：双C位 → 爱音 C 位复制 → Anon Tokyo → 立希 LV3 额外结算 → 素世离场倍率）
  const snapshot = computeMemberPerformSnapshot(state);
  recordMemberContribution(state, snapshot);
  let sumMemberSegments = 0;

  for (const entry of snapshot.entries) {
    sumMemberSegments += entry.score;
    steps.push({
      block: 'members',
      sourceId: entry.member.defId,
      sourceName: entry.member.name,
      deltaScore: entry.score,
      note: entry.note,
    });
  }

  if (snapshot.extraTrigger) {
    sumMemberSegments += snapshot.extraTrigger.score;
    steps.push({
      block: 'members',
      sourceId: snapshot.extraTrigger.sourceMember.defId,
      sourceName: snapshot.extraTrigger.sourceMember.name,
      deltaScore: snapshot.extraTrigger.score,
      note: snapshot.extraTrigger.note,
    });
  }

  if (snapshot.soyoBaseMult) {
    const { member, amount, leftCount } = snapshot.soyoBaseMult;
    addBaseMult(state, steps, 'members', member.defId, member.name, amount, `【微笑面具】离场 ${leftCount} 牌：基础倍率 +${amount}`);
  }
  if (snapshot.soyoIndepMult) {
    const { member, mult, leftCount } = snapshot.soyoIndepMult;
    addIndepMult(state, steps, 'members', member.defId, member.name, mult, `【为什么要演奏春日影】离场 ${leftCount} 牌：独立倍率 ×${mult}`);
  }

  // 2. 手牌区（手牌演出/保留生效 + 折叠谱架/永久基本分；后台支援/后台演出牌未入后台时不触发）
  if (state.turnFlatBonus > 0) {
    acc.flatBonus += state.turnFlatBonus;
    steps.push({
      block: 'hand',
      sourceId: 'turn_flat_bonus',
      sourceName: '卡牌附加分',
      deltaScore: state.turnFlatBonus,
      note: `本回合出牌附加基本分 +${state.turnFlatBonus}`,
    });
  }
  for (const card of state.hand) {
    if (!card.backstageSupport && !card.backstagePerform) {
      applyPerformEffects(card.performEffects, card.uid, card.name, 'hand', state, steps, acc);
    }
    if (card.permBonusScore && card.permBonusScore > 0) {
      acc.flatBonus += card.permBonusScore;
      steps.push({
        block: 'hand',
        sourceId: card.uid,
        sourceName: card.name,
        deltaScore: card.permBonusScore,
        note: `手牌附魔基本分 +${card.permBonusScore}`,
      });
    }
  }

  // 3. 牌库 / 弃牌堆（预留区块）

  // 4. 后台区（顶→底：后台支援保留，后台演出触发后自动移入弃牌堆，紫色「紧张」扣基础分并 -1 层）
  const remainingBackstage: typeof state.backstage = [];
  const hasCondenserMic = hasDoubleFirstYellowBackstageRelic(state.relicIds);
  let condenserMicTriggered = false;
  for (const card of backstageSnapshot) {
    if (card.defId === NERVOUS_STATUS_ID && card.stacks > 0) {
      const penalty = card.stacks * NERVOUS_PENALTY_PER_STACK;
      const relicClear = getRelicPostPerformStatusClear(state.relicIds, NERVOUS_STATUS_ID);
      acc.nervousPenalty += penalty;
      steps.push({
        block: 'backstage',
        sourceId: card.uid,
        sourceName: card.name,
        deltaScore: -penalty,
        note:
          relicClear > 0
            ? `「紧张」×${card.stacks} 层：演奏分 -${penalty}（遗物清除 ${relicClear} 层）`
            : `「紧张」×${card.stacks} 层：演奏分 -${penalty}（常驻占格）`,
      });
      card.stacks -= relicClear;
      if (card.stacks > 0) remainingBackstage.push(card);
      continue;
    }
    const skipPlacedEntry = Boolean(card.placedWithoutEntry && card.backstagePerform);
    if (!skipPlacedEntry && (card.backstageSupport || card.backstagePerform)) {
      applyPerformEffects(card.performEffects, card.uid, card.name, 'backstage', state, steps, acc);
      if (hasCondenserMic && !condenserMicTriggered && card.backstagePerform && cardMatchesColor(card.color, 'yellow')) {
        condenserMicTriggered = true;
        applyPerformEffects(card.performEffects, card.uid, `${card.name}（电容麦复鸣）`, 'backstage', state, steps, acc);
      }
    }
    const craftBonus = !skipPlacedEntry ? getCardCraftTriggerBonus(card) : null;
    if (craftBonus) {
      if (craftBonus.flatScore > 0) {
        acc.flatBonus += craftBonus.flatScore;
        steps.push({ block: 'backstage', sourceId: card.uid, sourceName: card.name, deltaScore: craftBonus.flatScore, note: `${craftBonus.label}工艺：基本分 +${craftBonus.flatScore}` });
      }
      if (craftBonus.baseMult > 0) {
        addBaseMult(state, steps, 'backstage', card.uid, card.name, craftBonus.baseMult, `${craftBonus.label}工艺：全队倍率 +${craftBonus.baseMult}`);
      }
    }
    if (card.backstagePerform && !skipPlacedEntry) {
      if (card.exhaust) state.exhaustPile.push(card);
      else state.discardPile.push(card);
    } else {
      remainingBackstage.push(card);
    }
  }
  state.backstage = remainingBackstage;

  // 遗物演奏阶段加成（后台区块结算后触发）
  const relicMods = collectRelicPerformModifiers(state, backstageSnapshot.length, {
    nervousPenalty: acc.nervousPenalty,
    backstageCards: backstageSnapshot,
  });
  for (const mod of relicMods.flatScoreBonuses) {
    acc.flatBonus += mod.amount;
    steps.push({ block: 'backstage', sourceId: mod.relic.id, sourceName: mod.relic.name, deltaScore: mod.amount, note: mod.note });
  }
  for (const mod of relicMods.baseMultBonuses) {
    addBaseMult(state, steps, 'backstage', mod.relic.id, mod.relic.name, mod.amount);
  }
  for (const mod of relicMods.indepMultBonuses) {
    addIndepMult(state, steps, 'backstage', mod.relic.id, mod.relic.name, mod.amount);
  }

  // 5. 敌人效果（外部干扰扣分、敌人演奏扣分、诅咒留手扣分与「慢热」锁定倍率）
  const hookPenalty = Math.max(0, hooks?.enemyPenalty ?? 0);
  const traitFlatPenalty = getEnemyPerformFlatPenalty(state.enemy, backstageSnapshot.length);
  const cursePenalty = Math.max(0, state.turnCursePenalty ?? 0);
  const debtFlyerCount = state.hand.filter((c) => c.defId === DEBT_FLYER_CARD_ID).length;
  const debtFlyerPenalty = debtFlyerCount * DEBT_FLYER_PENALTY;
  if (hookPenalty > 0) steps.push({ block: 'enemy', sourceId: state.enemy.id, sourceName: state.enemy.name, deltaScore: -hookPenalty, note: `${state.enemy.name} 干扰扣分 -${hookPenalty}` });
  if (traitFlatPenalty > 0) steps.push({ block: 'enemy', sourceId: state.enemy.id, sourceName: state.enemy.name, deltaScore: -traitFlatPenalty, note: `${state.enemy.name} 后台拥挤扣分 -${traitFlatPenalty}` });
  if (cursePenalty > 0) steps.push({ block: 'enemy', sourceId: 'curse_high_pitch', sourceName: '高音啸叫', deltaScore: -cursePenalty, note: `诅咒留手惩罚 -${cursePenalty}` });
  if (debtFlyerPenalty > 0) {
    steps.push({ block: 'enemy', sourceId: DEBT_FLYER_CARD_ID, sourceName: '催债传单', deltaScore: -debtFlyerPenalty, note: `催债传单×${debtFlyerCount} 留手：本回合基本分 -${debtFlyerPenalty}` });
  }
  const enemyPenalty = hookPenalty + traitFlatPenalty + cursePenalty + debtFlyerPenalty + acc.nervousPenalty;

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
