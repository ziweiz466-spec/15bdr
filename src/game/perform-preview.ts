/**
 * V4.5 演奏预期得分预览（纯逻辑，不修改任何 BattleState 状态）
 * 从 card-preview.ts 拆分，确保单文件严守 350 行红线。
 */
import { cardMatchesColor, getStatusStacks } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import { getCardCraftTriggerBonus } from './crafts';
import {
  capTurnScoreByEnemyTrait,
  getCardMultGainFactor,
  getEnemyPerformFlatPenalty,
  getPerformMultCap,
  isBackstageTimeStopped,
  isPerformMultLocked,
  OFF_PITCH_MULT_PENALTY,
  OFF_PITCH_STATUS_ID,
} from './enemy-traits';
import { computeMemberPerformSnapshot, isMemberInCenter } from './perform-members';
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
  if (snapshot.extraTrigger) sumMembers += snapshot.extraTrigger.score;
  let performFlatBonus = state.turnFlatBonus ?? 0;

  let baseMult = state.teamBaseMult;
  const indepMults = [...state.teamIndepMults];

  if (snapshot.soyoBaseMult) baseMult += snapshot.soyoBaseMult.amount;
  if (snapshot.soyoIndepMult) indepMults.push(snapshot.soyoIndepMult.mult);

  const scanPerform = (card: Pick<CardInstance, 'color' | 'zeroedByEnemy' | 'performEffects'>) => {
    const mf = getCardMultGainFactor(state, card);
    for (const eff of card.performEffects ?? []) {
      if (eff.type === 'perform_team_base_mult') baseMult += eff.amount * mf;
      else if (eff.type === 'perform_team_indep_mult') { if (mf > 0) indepMults.push(1 + (eff.amount - 1) * mf); }
      else if (eff.type === 'perform_flat_score') { if (!card.zeroedByEnemy) performFlatBonus += eff.amount; }
      else if (eff.type === 'perform_per_backstage_base_mult') baseMult += eff.amount * state.backstage.length * mf;
      else if (eff.type === 'perform_encore_frenzy') {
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
      }
    }
  };

  for (const c of state.hand) {
    if (!c.backstageSupport && !c.backstagePerform) scanPerform(c);
    if (c.permBonusScore && c.permBonusScore > 0) performFlatBonus += c.permBonusScore;
  }
  const hasCondenser = hasDoubleFirstYellowBackstageRelic(state.relicIds);
  const timeStopped = isBackstageTimeStopped(state);
  let condenserUsed = false;
  for (const c of state.backstage) {
    if (c.defId === OFF_PITCH_STATUS_ID && c.stacks > 0) {
      baseMult -= c.stacks * OFF_PITCH_MULT_PENALTY;
      continue;
    }
    const skipTimeStop = timeStopped && (Boolean(c.backstageSupport) || c.color === 'green');
    const skipPlacedEntry = Boolean(c.placedWithoutEntry && c.backstagePerform);
    if (!skipPlacedEntry && !skipTimeStop && (c.backstageSupport || c.backstagePerform)) {
      scanPerform(c);
      if (hasCondenser && !condenserUsed && c.backstagePerform && cardMatchesColor(c.color, 'yellow')) {
        condenserUsed = true;
        scanPerform(c);
      }
    }
    if (!skipPlacedEntry && !skipTimeStop) {
      const craftBonus = getCardCraftTriggerBonus(c);
      if (craftBonus) {
        performFlatBonus += craftBonus.flatScore;
        baseMult += craftBonus.baseMult;
      }
    }
  }

  const nervousPenalty = getStatusStacks(state.backstage, NERVOUS_STATUS_ID) * NERVOUS_PENALTY_PER_STACK;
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
  const multLocked = isPerformMultLocked(state.enemy, state.turn);
  let finalBase = multLocked ? 1.0 : Math.max(0.1, Number(baseMult.toFixed(2)));
  let finalIndep = multLocked ? 1.0 : Number(calcTeamIndepMultProduct(indepMults).toFixed(2));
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
