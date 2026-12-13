/**
 * V4.5 演奏预期得分预览（纯逻辑，不修改任何 BattleState 状态）
 * 从 card-preview.ts 拆分，确保单文件严守 350 行红线。
 */
import { cardMatchesColor, countBackstageColorStacks, getStatusStacks } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import {
  AFTERGLOW_MULT_PER_STACK,
  AFTERGLOW_STATUS_ID,
  countBackstageDistinctColors,
  getBrewedEffectValue,
  HARMONY_SCORE_PER_MEMBER,
  HARMONY_STATUS_ID,
} from './card-keywords';
import { getCardCraftTriggerBonus } from './crafts';
import {
  capTurnScoreByEnemyTrait,
  getCardFlatPerformScoreFactor,
  getCardMultGainFactor,
  getEnemyPerformBonusBaseMult,
  getEnemyPerformFlatBonus,
  getEnemyPerformFlatPenalty,
  getPerformBaseMultCap,
  getPerformMultCap,
  isBackstageTimeStopped,
  isPerformMultLocked,
  OFF_PITCH_MULT_PENALTY,
  OFF_PITCH_STATUS_ID,
} from './enemy-traits';
import { computeMemberPerformSnapshot, isMemberInCenter } from './perform-members';
import { getQuestColorfulIndepMult, isPurpleInverted } from './quest-engine';
import { collectRelicPerformModifiers, hasDoubleFirstYellowBackstageRelic } from './relics';
import {
  calcTeamIndepMultProduct,
  DEBT_FLYER_CARD_ID,
  DEBT_FLYER_PENALTY,
  NERVOUS_PENALTY_PER_STACK,
  NERVOUS_STATUS_ID,
} from './scoring';

export interface ProjectedPerformSummary {
  sumMembers: number;
  performFlatBonus: number;
  baseMult: number;
  indepMult: number;
  enemyPenalty: number;
  multLocked: boolean;
  projectedTurnScore: number;
}

/** 预览当前场面的预期演奏总分（不修改任何状态） */
export function getProjectedPerformSummary(state: BattleState): ProjectedPerformSummary {
  const snapshot = computeMemberPerformSnapshot(state);
  let sumMembers = snapshot.entries.reduce((sum, e) => sum + e.score, 0);
  for (const trig of snapshot.extraTriggers ?? (snapshot.extraTrigger ? [snapshot.extraTrigger] : [])) {
    sumMembers += trig.score;
  }
  let performFlatBonus = (state.turnFlatBonus ?? 0) + getEnemyPerformFlatBonus(state);

  let baseMult = state.teamBaseMult + getEnemyPerformBonusBaseMult(state, state.backstage);
  const indepMults = [...state.teamIndepMults];

  if (snapshot.soyoBaseMult) baseMult += snapshot.soyoBaseMult.amount;
  if (snapshot.soyoIndepMult) indepMults.push(snapshot.soyoIndepMult.mult);
  for (const item of snapshot.extraBaseMults ?? []) baseMult += item.amount;
  for (const item of snapshot.extraIndepMults ?? []) indepMults.push(item.mult);

  const scanPerform = (card: Pick<CardInstance, 'color' | 'zeroedByEnemy' | 'performEffects' | 'brewSpec' | 'brewBonus'>) => {
    const mf = getCardMultGainFactor(state, card);
    for (const eff of card.performEffects ?? []) {
      if (eff.type === 'perform_team_base_mult') {
        const raw = getBrewedEffectValue(card, 'perform_base_mult', eff.amount);
        const amt = card.color === 'purple' && raw < 0 && isPurpleInverted(state) ? Math.abs(raw) : raw;
        baseMult += amt * mf;
      } else if (eff.type === 'perform_team_indep_mult') { if (mf > 0) indepMults.push(1 + (eff.amount - 1) * mf); }
      else if (eff.type === 'perform_flat_score') { performFlatBonus += Math.floor(eff.amount * getCardFlatPerformScoreFactor(state, card)); }
      else if (eff.type === 'perform_team_flat_per_member') {
        const activeCount = state.members.filter((m) => !m.absent).length;
        performFlatBonus += Math.floor(eff.amount * activeCount * getCardFlatPerformScoreFactor(state, card));
      } else if (eff.type === 'perform_scaling_indep_mult') {
        const prev = Number(state.battleCounters.extraFlags?.[eff.counterKey] ?? 0);
        const rawMult = Number((eff.baseMult + prev * eff.stepBonus).toFixed(4));
        if (mf > 0) indepMults.push(1 + (rawMult - 1) * mf);
      } else if (eff.type === 'perform_uika_mourning_stardust') {
        const handRetain = state.hand.filter((c) => Boolean(c.retain)).length;
        const bsWhitePurple = countBackstageColorStacks(state.backstage, ['white', 'purple']);
        const units = handRetain + bsWhitePurple;
        if (units > 0) {
          baseMult += units * eff.baseMultPerUnit * mf;
          if (mf > 0) indepMults.push(Math.pow(1 + (eff.indepMultPerUnit - 1) * mf, units));
        }
      } else if (eff.type === 'add_turn_indep_mult_per_turn_derivative') {
        const groups = eff.divisor > 0 ? Math.floor((state.turnCounters.derivativesTriggeredThisTurn ?? 0) / eff.divisor) : 0;
        if (groups > 0 && mf > 0) indepMults.push(Math.pow(1 + (eff.mult - 1) * mf, groups));
      } else if (eff.type === 'perform_per_backstage_base_mult') baseMult += eff.amount * state.backstage.length * mf;
      else if (eff.type === 'perform_per_distinct_color_base_mult') baseMult += eff.amount * countBackstageDistinctColors(state.backstage) * mf;
      else if (eff.type === 'perform_per_backstage_pair_indep_mult') {
        const pairs = Math.floor(state.backstage.length / 2);
        if (pairs > 0 && mf > 0) indepMults.push(Math.pow(1 + (eff.multPerPair - 1) * mf, pairs));
      } else if (eff.type === 'perform_per_backstage_crafted_indep_mult') {
        const crafted = state.backstage.filter((c) => Boolean(c.craft)).length;
        if (crafted > 0 && mf > 0) indepMults.push(Math.pow(1 + (eff.multPerCard - 1) * mf, crafted));
      } else if (eff.type === 'perform_per_backstage_color_indep_mult') {
        const count = countBackstageColorStacks(state.backstage, eff.colors);
        if (count > 0 && mf > 0) indepMults.push(Math.pow(1 + (eff.multPerCard - 1) * mf, count));
      } else if (eff.type === 'perform_per_backstage_color_base_mult') {
        const count = countBackstageColorStacks(state.backstage, eff.colors);
        if (count > 0) baseMult += count * eff.amount * mf;
      } else if (eff.type === 'perform_encore_frenzy') {
        if (mf > 0) indepMults.push(1 + (eff.indepMult - 1) * mf);
        if (state.backstage.length === 1) baseMult += eff.soloBaseMultBonus * mf;
      } else if (eff.type === 'perform_if_member_center_base_mult') {
        const member = state.members.find((m) => m.defId === eff.memberDefId && !m.absent);
        if (member && isMemberInCenter(state, member)) baseMult += eff.amount * mf;
      } else if (eff.type === 'perform_per_cards_played_base_mult') {
        const groups = eff.every > 0 ? Math.floor(state.turnCounters.cardsPlayed / eff.every) : 0;
        if (groups > 0) baseMult += groups * eff.amount * mf;
      } else if (eff.type === 'perform_per_backstage_card_base_mult') {
        const count = state.backstage.filter((c) => c.defId === eff.cardDefId).length;
        if (count > 0) baseMult += count * eff.amount * mf;
      } else if (eff.type === 'perform_per_pile_base_mult') {
        const pileLen = eff.pile === 'draw' ? state.drawPile.length : state.discardPile.length;
        const units = eff.divisor > 0 ? Math.floor(pileLen / eff.divisor) : 0;
        if (units > 0) baseMult += units * eff.amountPerUnit * mf;
      }
    }
  };

  for (const c of state.hand) {
    if (!c.backstageSupport && !c.backstagePerform && typeof c.initialCountdown !== 'number') scanPerform(c);
    if (c.permBonusScore && c.permBonusScore > 0) performFlatBonus += c.permBonusScore;
  }
  const hasCondenser = hasDoubleFirstYellowBackstageRelic(state.relicIds);
  const timeStopped = isBackstageTimeStopped(state);
  const purpleInverted = isPurpleInverted(state);
  const activeMembers = state.members.filter((m) => !m.absent).length;
  let condenserUsed = false;
  for (const c of state.backstage) {
    if (c.defId === OFF_PITCH_STATUS_ID && c.stacks > 0) {
      baseMult += (purpleInverted ? 1 : -1) * c.stacks * OFF_PITCH_MULT_PENALTY;
      continue;
    }
    if (c.defId === AFTERGLOW_STATUS_ID && c.stacks > 0) {
      if (!timeStopped) baseMult += c.stacks * AFTERGLOW_MULT_PER_STACK;
      continue;
    }
    if (c.defId === HARMONY_STATUS_ID && c.stacks > 0) {
      if (!timeStopped) performFlatBonus += activeMembers * HARMONY_SCORE_PER_MEMBER * c.stacks;
      continue;
    }
    const isZeroCountdownActive = typeof c.initialCountdown === 'number' && c.countdown === 0;
    const skipTimeStop = timeStopped && (Boolean(c.backstageSupport) || c.color === 'green');
    if (!skipTimeStop && (c.backstageSupport || c.backstagePerform || isZeroCountdownActive)) {
      scanPerform(c);
      if (hasCondenser && !condenserUsed && c.backstagePerform && cardMatchesColor(c.color, 'yellow')) {
        condenserUsed = true;
        scanPerform(c);
      }
    }
    if (!skipTimeStop) {
      const craftBonus = getCardCraftTriggerBonus(c);
      if (craftBonus) {
        performFlatBonus += craftBonus.flatScore;
        baseMult += craftBonus.baseMult;
      }
    }
  }

  const nervousStacks = getStatusStacks(state.backstage, NERVOUS_STATUS_ID);
  const nervousPenalty = purpleInverted ? 0 : nervousStacks * NERVOUS_PENALTY_PER_STACK;
  if (purpleInverted && nervousStacks > 0) performFlatBonus += nervousStacks * NERVOUS_PENALTY_PER_STACK;
  const debtFlyerPenalty = state.hand.filter((c) => c.defId === DEBT_FLYER_CARD_ID).length * DEBT_FLYER_PENALTY;
  const enemyPenalty =
    nervousPenalty +
    debtFlyerPenalty +
    getEnemyPerformFlatPenalty(state) +
    Math.max(0, state.turnCursePenalty ?? 0);
  const relicMods = collectRelicPerformModifiers(state, state.backstage.length, {
    nervousPenalty,
    backstageCards: state.backstage,
  });
  for (const mod of relicMods.flatScoreBonuses) performFlatBonus += mod.amount;
  for (const mod of relicMods.baseMultBonuses) baseMult += mod.amount;
  for (const mod of relicMods.indepMultBonuses) indepMults.push(mod.amount);
  const questMult = getQuestColorfulIndepMult(state);
  if (questMult > 1) indepMults.push(questMult);
  const multLocked = isPerformMultLocked(state.enemy, state.turn);
  let finalBase = multLocked ? 1.0 : Math.max(0.2, Number(baseMult.toFixed(2)));
  let finalIndep = multLocked ? 1.0 : Number(calcTeamIndepMultProduct(indepMults).toFixed(2));
  const baseMultCap = !multLocked ? getPerformBaseMultCap(state) : null;
  if (baseMultCap !== null && finalBase > baseMultCap) finalBase = baseMultCap;
  const multCap = getPerformMultCap(state);
  if (multCap !== null && finalBase * finalIndep > multCap) {
    finalBase = multCap;
    finalIndep = 1.0;
  }
  const baseAfterPenalty = Math.max(0, sumMembers + performFlatBonus - enemyPenalty);
  const rawTurnScore = Math.max(0, Math.floor(baseAfterPenalty * finalBase * finalIndep));
  const projectedTurnScore = capTurnScoreByEnemyTrait(state, rawTurnScore).turnScore;

  return {
    sumMembers,
    performFlatBonus,
    baseMult: finalBase,
    indepMult: finalIndep,
    enemyPenalty,
    multLocked,
    projectedTurnScore,
  };
}
