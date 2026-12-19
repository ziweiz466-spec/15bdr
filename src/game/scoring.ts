/**
 * V4.5 演出流计分引擎（小丑牌式：基础分 × 全队基础倍率 × 全队独立倍率乘积）
 * 严格按区块顺序结算：角色区(1→5 + 站位快照) → 手牌区 → 牌库/弃牌堆 → 后台区(顶→底) → 敌人效果 → 总分区
 */
import type { CardEffectSpec } from '../content/types';
import { cardMatchesColor } from './backstage';
import type { BattleState, CardInstance, MemberSlot, PerformResult, ScoreStep } from './battle-types';
import { getCardCraftTriggerBonus } from './crafts';
import {
  applyEnemyPreScoreTargetDelta, capTurnScoreByEnemyTrait, getCardFlatPerformScoreFactor,
  getCardMultGainFactor, getEnemyPerformBonusBaseMult, getEnemyPerformFlatBonus,
  getEnemyPerformFlatPenalty, getEnemyPerformFlatPenaltyNote, getPerformBaseMultCap,
  getPerformMultCap, isBackstageTimeStopped, isPerformMultLocked,
} from './enemy-traits';
import { getBrewedEffectValue } from './card-keywords';
import { isAuraCountdown, isPlayerBurstCountdown } from './brew-countdown-v65';
import { getCountdownBurstEncoreBonus, getWhiteTokenAmpBonuses, isWhiteOrDerivativeCard } from './card-auras-v61';
import { computeBattleMvp, computeMemberPerformSnapshot, getMemberRawScore, isMemberInCenter, recordMemberContribution } from './perform-members';
import { isPurpleInverted } from './quest-engine';
import { collectRelicPerformModifiers, hasDoubleFirstYellowBackstageRelic } from './relics';
import {
  applyBlackCardSupportPerform, applyExpPerformEffect, applyQuestPerformModifiers,
  finalizeBackstageCardAfterPerform, resolveBackstageStatusPerform,
} from './scoring-exp';

export { computeBattleMvp };

export const NERVOUS_STATUS_ID = 'status_nervous';
export const NERVOUS_PENALTY_PER_STACK = 8;
export const DEBT_FLYER_CARD_ID = 'curse_debt_flyer';
export const DEBT_FLYER_PENALTY = 15;

/** 记录操作阶段触发的实时个人倍率飘字事件 */
export function recordMemberMultPop(state: BattleState | undefined, memberDefId: string, factor: number): void {
  if (!state || factor === 1) return;
  state.pendingMemberMultPops ??= [];
  state.pendingMemberMultPops.push({ memberDefId, factor });
}

/** 获取角色当前即时能力值（由基础分 + 永久成长 + 本回合即时加减/乘算构成，最低为 0） */
export function getMemberCurrentScore(member: MemberSlot): number {
  return getMemberRawScore(member);
}

/** 立即对角色当前能力值乘以指定系数（向下取整，结果即时写回 tempBonus，凸显先加再乘） */
export function multiplyMemberScore(member: MemberSlot, factor: number, state?: BattleState): number {
  if (member.absent) return 0;
  const current = getMemberCurrentScore(member);
  const next = Math.max(0, Math.floor(current * factor));
  member.tempBonus += next - current;
  recordMemberMultPop(state, member.defId, factor);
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
  state: BattleState, steps: ScoreStep[], block: 'members' | 'hand' | 'backstage' | 'enemy',
  sourceId: string, sourceName: string, amount: number, noteOverride?: string,
): void {
  state.teamBaseMult = Number((state.teamBaseMult + amount).toFixed(4));
  steps.push({ block, sourceId, sourceName, deltaBaseMult: amount, note: noteOverride ?? `演奏倍率 +${amount}` });
}

function addIndepMult(
  state: BattleState, steps: ScoreStep[], block: 'members' | 'hand' | 'backstage' | 'enemy',
  sourceId: string, sourceName: string, amount: number, noteOverride?: string,
): void {
  state.teamIndepMults.push(amount);
  steps.push({ block, sourceId, sourceName, indepMult: amount, note: noteOverride ?? `演奏倍率 ×${amount}` });
}

function applyPerformEffects(
  effects: readonly CardEffectSpec[] | undefined,
  sourceCard: Pick<CardInstance, 'uid' | 'defId' | 'name' | 'color' | 'rarity' | 'zeroedByEnemy' | 'brewSpec' | 'brewBonus'>,
  block: 'hand' | 'backstage',
  state: BattleState,
  steps: ScoreStep[],
  acc: { flatBonus: number; nervousPenalty: number; backstageSnapshot: readonly CardInstance[]; drawCount?: number; discardCount?: number },
  remainingBackstage?: CardInstance[],
): void {
  if (!effects || effects.length === 0) return;
  const sourceId = sourceCard.uid;
  const sourceName = sourceCard.name;
  const multFactor = getCardMultGainFactor(state, sourceCard);
  const scaleBase = (v: number) => Number((v * multFactor).toFixed(4));
  const scaleIndep = (v: number) => (multFactor === 0 ? 1 : Number((1 + (v - 1) * multFactor).toFixed(4)));
  const mutators = {
    addBaseMult: (b: 'members' | 'hand' | 'backstage', id: string, name: string, amt: number, note?: string) => addBaseMult(state, steps, b, id, name, amt, note),
    addIndepMult: (b: 'members' | 'hand' | 'backstage', id: string, name: string, amt: number, note?: string) => addIndepMult(state, steps, b, id, name, amt, note),
  };
  for (const eff of effects) {
    if (applyExpPerformEffect(eff, sourceCard, block, state, steps, acc, scaleBase, scaleIndep, mutators, remainingBackstage)) continue;
    if (eff.type === 'perform_team_base_mult') {
      const rawAmt = getBrewedEffectValue(sourceCard, 'perform_base_mult', eff.amount);
      const inverted = sourceCard.color === 'purple' && rawAmt < 0 && isPurpleInverted(state);
      const amt = scaleBase(inverted ? Math.abs(rawAmt) : rawAmt);
      if (amt !== 0) {
        addBaseMult(state, steps, block, sourceId, sourceName, amt, inverted ? `${sourceName}（紫牌反转）：全队倍率 +${amt}` : undefined);
      }
    } else if (eff.type === 'perform_team_indep_mult') {
      const m = scaleIndep(eff.amount);
      if (m !== 1) addIndepMult(state, steps, block, sourceId, sourceName, m);
    } else if (eff.type === 'perform_flat_score') {
      const whiteAmp = isWhiteOrDerivativeCard(sourceCard) ? getWhiteTokenAmpBonuses(state).bonusScore : 0;
      const amt = Math.floor((eff.amount + whiteAmp) * getCardFlatPerformScoreFactor(state, sourceCard));
      if (amt !== 0) {
        acc.flatBonus += amt;
        steps.push({ block, sourceId, sourceName, deltaScore: amt, note: `演出固定分 +${amt}` });
      }
    } else if (eff.type === 'perform_per_backstage_base_mult' && acc.backstageSnapshot.length > 0) {
      const amt = scaleBase(eff.amount * acc.backstageSnapshot.length);
      if (amt !== 0) addBaseMult(state, steps, block, sourceId, sourceName, amt);
    } else if (eff.type === 'perform_encore_frenzy') {
      const m = scaleIndep(eff.indepMult);
      if (m !== 1) addIndepMult(state, steps, block, sourceId, sourceName, m);
      if (acc.backstageSnapshot.length === 1) {
        const amt = scaleBase(eff.soloBaseMultBonus);
        if (amt !== 0) addBaseMult(state, steps, block, sourceId, sourceName, amt);
      }
    } else if (eff.type === 'perform_if_member_center_base_mult') {
      const member = state.members.find((m) => m.defId === eff.memberDefId && !m.absent);
      const amt = scaleBase(eff.amount);
      if (member && isMemberInCenter(state, member) && amt !== 0) addBaseMult(state, steps, block, sourceId, sourceName, amt);
    } else if (eff.type === 'perform_per_cards_played_base_mult') {
      const groups = eff.every > 0 ? Math.floor(state.turnCounters.cardsPlayed / eff.every) : 0;
      const gain = scaleBase(groups * eff.amount);
      if (groups > 0 && gain !== 0) addBaseMult(state, steps, block, sourceId, sourceName, gain, `已打 ${state.turnCounters.cardsPlayed} 牌：演奏倍率 +${gain}`);
    } else if (eff.type === 'perform_per_backstage_card_base_mult') {
      const count = acc.backstageSnapshot.filter((c) => c.defId === eff.cardDefId).length;
      const gain = scaleBase(count * eff.amount);
      if (count > 0 && gain !== 0) addBaseMult(state, steps, block, sourceId, sourceName, gain, `后台 ${count} 张目标牌：演奏倍率 +${gain}`);
    } else if (eff.type === 'perform_rule_dual_center') steps.push({ block, sourceId, sourceName, note: '双C位宣言生效：2 号位视为 3 号位' });
    else if (eff.type === 'perform_rule_anon_tokyo') steps.push({ block, sourceId, sourceName, note: 'Anon Tokyo 生效：1/5 号位复制 3 号位' });
    else if (eff.type === 'perform_rule_anon_tokyo_half') steps.push({ block, sourceId, sourceName, note: 'Anon Tokyo 生效：1/5 号位各复制 3 号位 50%' });
    else if (eff.type === 'perform_slot_encore') steps.push({ block, sourceId, sourceName, note: `${eff.slotIndex + 1} 号位获得【安可 ${eff.encoreCount}】` });
    else if (eff.type === 'perform_rule_note') steps.push({ block, sourceId, sourceName, note: eff.note });
  }
}

/** 执行一次完整【演奏】结算，产出各区块跳字步骤与最终得分 */
export function evaluatePerformance(state: BattleState, hooks?: PerformHooks): PerformResult {
  const steps: ScoreStep[] = [];
  const backstageSnapshot = [...state.backstage];
  const acc = { flatBonus: 0, nervousPenalty: 0, backstageSnapshot, drawCount: state.drawPile.length, discardCount: state.discardPile.length };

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
      memberMultFactor: entry.memberMultFactor,
      note: entry.note,
    });
  }

  if (snapshot.madaraTruncatedCount && snapshot.madaraTruncatedCount > 0) {
    const addTarget = snapshot.madaraTruncatedCount * 150;
    state.targetScore += addTarget;
    steps.push({ block: 'enemy', sourceId: state.enemy.id, sourceName: state.enemy.name, note: `宇智波斑【单核限伤】：截断 ${snapshot.madaraTruncatedCount} 名角色至 90，目标分 +${addTarget}` });
  }
  for (const trig of snapshot.extraTriggers ?? (snapshot.extraTrigger ? [snapshot.extraTrigger] : [])) {
    sumMemberSegments += trig.score;
    steps.push({ block: 'members', sourceId: trig.sourceMember.defId, sourceName: trig.sourceMember.name, deltaScore: trig.score, note: trig.note });
  }

  if (snapshot.soyoBaseMult) {
    const { member, amount, leftCount } = snapshot.soyoBaseMult;
    addBaseMult(state, steps, 'members', member.defId, member.name, amount, `【微笑面具】离场 ${leftCount} 牌：基础倍率 +${amount}`);
  }
  if (snapshot.soyoIndepMult) {
    const { member, mult, leftCount } = snapshot.soyoIndepMult;
    addIndepMult(state, steps, 'members', member.defId, member.name, mult, `【为什么要演奏春日影】离场 ${leftCount} 牌：独立倍率 ×${mult}`);
  }
  for (const item of snapshot.extraBaseMults ?? []) {
    addBaseMult(state, steps, 'members', item.member.defId, item.member.name, item.amount, item.note);
  }
  for (const item of snapshot.extraIndepMults ?? []) {
    addIndepMult(state, steps, 'members', item.member.defId, item.member.name, item.mult, item.note);
  }

  // 2. 手牌区（手牌演出/保留生效 + 折叠谱架/永久基本分；后台支援/后台演出牌未入后台时不触发）
  const bonus = state.turnFlatBonus;
  if (bonus > 0) { acc.flatBonus += bonus; steps.push({ block: 'hand', sourceId: 'turn_flat_bonus', sourceName: '卡牌附加分', deltaScore: bonus, note: `本回合出牌附加基本分 +${bonus}` }); }
  for (const card of state.hand) {
    if (!card.backstageSupport && !card.backstagePerform && typeof card.initialCountdown !== 'number') {
      applyPerformEffects(card.performEffects, card, 'hand', state, steps, acc);
    }
    if (card.permBonusScore && card.permBonusScore > 0) {
      acc.flatBonus += card.permBonusScore;
      steps.push({ block: 'hand', sourceId: card.uid, sourceName: card.name, deltaScore: card.permBonusScore, note: `手牌附魔基本分 +${card.permBonusScore}` });
    }
  }

  // 3. 牌库 / 弃牌堆（预留区块）

  // 4. 后台区（顶→底：后台支援保留，后台演出触发后自动移入弃牌堆，紫色「紧张」扣基础分并 -1 层）
  const remainingBackstage: typeof state.backstage = [];
  const hasCondenserMic = hasDoubleFirstYellowBackstageRelic(state.relicIds);
  const timeStopped = isBackstageTimeStopped(state);
  let condenserMicTriggered = false;
  const statusMutators = {
    addBaseMult: (b: 'members' | 'hand' | 'backstage', id: string, name: string, amt: number, note?: string) => addBaseMult(state, steps, b, id, name, amt, note),
    addIndepMult: (b: 'members' | 'hand' | 'backstage', id: string, name: string, amt: number, note?: string) => addIndepMult(state, steps, b, id, name, amt, note),
  };
  for (const card of backstageSnapshot) {
    if (card.color === 'purple' && !state.backstage.some((c) => c.uid === card.uid)) continue;
    if (resolveBackstageStatusPerform(card, state, steps, acc, timeStopped, remainingBackstage, statusMutators, NERVOUS_STATUS_ID, NERVOUS_PENALTY_PER_STACK)) {
      continue;
    }
    const isZeroCountdownActive = typeof card.initialCountdown === 'number' && card.countdown === 0;
    const isActiveAura = isAuraCountdown(card);
    const skipTimeStop = timeStopped && (Boolean(card.backstageSupport) || card.color === 'green');
    if (!skipTimeStop && (card.backstageSupport || card.backstagePerform || isActiveAura || isZeroCountdownActive)) {
      const repeatCount = isZeroCountdownActive && isPlayerBurstCountdown(card) ? 1 + getCountdownBurstEncoreBonus(state, card) : 1;
      for (let r = 0; r < repeatCount; r += 1) {
        applyPerformEffects(card.performEffects, card, 'backstage', state, steps, acc, remainingBackstage);
      if (isZeroCountdownActive && card.zeroCountdownPerformEffects) applyPerformEffects(card.zeroCountdownPerformEffects, card, 'backstage', state, steps, acc, remainingBackstage);
      }
      applyBlackCardSupportPerform(card, state, (v) => {
        const mf = getCardMultGainFactor(state, card);
        return mf === 0 ? 1 : Number((1 + (v - 1) * mf).toFixed(4));
      }, statusMutators);
      if (hasCondenserMic && !condenserMicTriggered && card.backstagePerform && cardMatchesColor(card.color, 'yellow')) {
        condenserMicTriggered = true;
        state.turnCounters.condenserMicUsedThisTurn = true;
        applyPerformEffects(card.performEffects, { ...card, name: `${card.name}（电容麦复鸣）` }, 'backstage', state, steps, acc);
      }
    }
    const craftBonus = !skipTimeStop ? getCardCraftTriggerBonus(card) : null;
    if (craftBonus) {
      if (craftBonus.flatScore > 0) {
        acc.flatBonus += craftBonus.flatScore;
        steps.push({ block: 'backstage', sourceId: card.uid, sourceName: card.name, deltaScore: craftBonus.flatScore, note: `${craftBonus.label}工艺：基本分 +${craftBonus.flatScore}` });
      }
      if (craftBonus.baseMult > 0) {
        addBaseMult(state, steps, 'backstage', card.uid, card.name, craftBonus.baseMult, `${craftBonus.label}工艺：全队倍率 +${craftBonus.baseMult}`);
      }
    }
    finalizeBackstageCardAfterPerform(state, card, isZeroCountdownActive, remainingBackstage);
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
  applyQuestPerformModifiers(state, statusMutators, backstageSnapshot);

  // 5. 敌人效果（目标分动态变动、敌方双向增益、干扰扣分、倍率锁定/封顶与护盾封顶）
  applyEnemyPreScoreTargetDelta(state, backstageSnapshot, steps);
  const traitFlatBonus = getEnemyPerformFlatBonus(state);
  if (traitFlatBonus > 0) {
    acc.flatBonus += traitFlatBonus;
    steps.push({ block: 'enemy', sourceId: state.enemy.id, sourceName: state.enemy.name, deltaScore: traitFlatBonus, note: `${state.enemy.name}：偶数回合全队基础分 +${traitFlatBonus}` });
  }
  const traitBaseMultBonus = getEnemyPerformBonusBaseMult(state, backstageSnapshot);
  if (traitBaseMultBonus > 0) {
    addBaseMult(state, steps, 'enemy', state.enemy.id, state.enemy.name, traitBaseMultBonus, `${state.enemy.name}：全队基础倍率 +${traitBaseMultBonus}`);
  }
  const hookPenalty = Math.max(0, hooks?.enemyPenalty ?? 0);
  const traitFlatPenalty = getEnemyPerformFlatPenalty(state);
  const cursePenalty = Math.max(0, state.turnCursePenalty ?? 0);
  const jointDefaultPenalty = Math.max(0, state.turnCounters.jointDefaultPenalty ?? 0);
  const debtFlyerCount = state.hand.filter((c) => c.defId === DEBT_FLYER_CARD_ID).length;
  const debtFlyerPenalty = debtFlyerCount * DEBT_FLYER_PENALTY;
  if (hookPenalty > 0) steps.push({ block: 'enemy', sourceId: state.enemy.id, sourceName: state.enemy.name, deltaScore: -hookPenalty, note: `${state.enemy.name} 干扰扣分 -${hookPenalty}` });
  if (traitFlatPenalty > 0) steps.push({ block: 'enemy', sourceId: state.enemy.id, sourceName: state.enemy.name, deltaScore: -traitFlatPenalty, note: getEnemyPerformFlatPenaltyNote(state, traitFlatPenalty) });
  if (cursePenalty > 0) steps.push({ block: 'enemy', sourceId: 'curse_high_pitch', sourceName: '高音啸叫', deltaScore: -cursePenalty, note: `诅咒留手惩罚 -${cursePenalty}` });
  if (jointDefaultPenalty > 0) steps.push({ block: 'enemy', sourceId: 'curse_joint_default', sourceName: '连带违约', deltaScore: -jointDefaultPenalty, note: `连带违约留手出牌惩罚 -${jointDefaultPenalty}` });
  if (debtFlyerPenalty > 0) steps.push({ block: 'enemy', sourceId: DEBT_FLYER_CARD_ID, sourceName: '催债传单', deltaScore: -debtFlyerPenalty, note: `催债传单×${debtFlyerCount} 留手：本回合基本分 -${debtFlyerPenalty}` });
  const enemyPenalty = hookPenalty + traitFlatPenalty + cursePenalty + jointDefaultPenalty + debtFlyerPenalty + acc.nervousPenalty;

  const locked = isPerformMultLocked(state.enemy, state.turn);
  let finalBaseMult = locked ? 1.0 : Math.max(0.2, Number(state.teamBaseMult.toFixed(4)));
  let finalIndepProduct = locked ? 1.0 : calcTeamIndepMultProduct(state.teamIndepMults);
  if (locked) steps.push({ block: 'enemy', sourceId: state.enemy.id, sourceName: state.enemy.name, note: `${state.enemy.name}【${state.enemy.traitTitle || '锁倍'}】：演奏倍率锁定 ×1.0` });
  const baseMultCap = !locked ? getPerformBaseMultCap(state) : null;
  if (baseMultCap !== null && finalBaseMult > baseMultCap) {
    finalBaseMult = baseMultCap;
    steps.push({ block: 'enemy', sourceId: state.enemy.id, sourceName: state.enemy.name, note: `${state.enemy.name}【双相情绪】：奇数回合基础倍率封顶 ×${baseMultCap}` });
  }
  const multCap = getPerformMultCap(state);
  if (multCap !== null && finalBaseMult * finalIndepProduct > multCap) {
    finalBaseMult = multCap;
    finalIndepProduct = 1.0;
    steps.push({ block: 'enemy', sourceId: state.enemy.id, sourceName: state.enemy.name, note: `${state.enemy.name}【电子歌姬墙】：单回合 <6 牌，倍率封印至 ×${multCap}` });
  }

  // 6. 总分区汇总（基础分扣减最低至 0，芙兰朵露四重护盾封顶）
  const baseAfterPenalty = Math.max(0, sumMemberSegments + acc.flatBonus - enemyPenalty);
  const rawTurnScore = Math.max(0, Math.floor(baseAfterPenalty * finalBaseMult * finalIndepProduct));
  const cappedRes = capTurnScoreByEnemyTrait(state, rawTurnScore);
  const turnScore = cappedRes.turnScore;
  if (cappedRes.capped) steps.push({ block: 'enemy', sourceId: state.enemy.id, sourceName: state.enemy.name, note: `${state.enemy.name}【四重存在】：单回合护盾封顶 ${cappedRes.cap} 分` });
  const newTotalScore = state.totalScore + turnScore;
  const victory = newTotalScore >= state.targetScore;
  steps.push({ block: 'total', sourceId: 'total', sourceName: '总分区', deltaScore: turnScore, note: `(${baseAfterPenalty}) × ${finalBaseMult} × ${finalIndepProduct} = ${turnScore}` });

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
    abilitySteps: snapshot.abilitySteps,
  };
}
