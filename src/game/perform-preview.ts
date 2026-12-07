/**
 * V4.5 演奏预期得分预览（纯逻辑，不修改任何 BattleState 状态）
 * 从 card-preview.ts 拆分，确保单文件严守 350 行红线。
 */
import { cardMatchesColor, getStatusStacks } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import { getCardCraftTriggerBonus } from './crafts';
import { getEnemyPerformFlatPenalty, isPerformMultLocked } from './enemy-traits';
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

  const scanPerform = (effects: CardInstance['performEffects']) => {
    for (const eff of effects ?? []) {
      if (eff.type === 'perform_team_base_mult') baseMult += eff.amount;
      else if (eff.type === 'perform_team_indep_mult') indepMults.push(eff.amount);
      else if (eff.type === 'perform_flat_score') performFlatBonus += eff.amount;
      else if (eff.type === 'perform_per_backstage_base_mult') baseMult += eff.amount * state.backstage.length;
      else if (eff.type === 'perform_encore_frenzy') {
        indepMults.push(eff.indepMult);
        if (state.backstage.length === 1) baseMult += eff.soloBaseMultBonus;
      } else if (eff.type === 'perform_if_member_center_base_mult') {
        const member = state.members.find((m) => m.defId === eff.memberDefId && !m.absent);
        if (member && isMemberInCenter(state, member)) baseMult += eff.amount;
      } else if (eff.type === 'perform_per_cards_played_base_mult') {
        const groups = eff.every > 0 ? Math.floor(state.turnCounters.cardsPlayed / eff.every) : 0;
        if (groups > 0) baseMult += groups * eff.amount;
      } else if (eff.type === 'perform_per_backstage_card_base_mult') {
        const count = state.backstage.filter((c) => c.defId === eff.cardDefId).length;
        if (count > 0) baseMult += count * eff.amount;
      }
    }
  };

  for (const c of state.hand) {
    if (!c.backstageSupport && !c.backstagePerform) scanPerform(c.performEffects);
    if (c.permBonusScore && c.permBonusScore > 0) performFlatBonus += c.permBonusScore;
  }
  const hasCondenser = hasDoubleFirstYellowBackstageRelic(state.relicIds);
  let condenserUsed = false;
  for (const c of state.backstage) {
    const skipPlacedEntry = Boolean(c.placedWithoutEntry && c.backstagePerform);
    if (!skipPlacedEntry && (c.backstageSupport || c.backstagePerform)) {
      scanPerform(c.performEffects);
      if (hasCondenser && !condenserUsed && c.backstagePerform && cardMatchesColor(c.color, 'yellow')) {
        condenserUsed = true;
        scanPerform(c.performEffects);
      }
    }
    if (!skipPlacedEntry) {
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
    getEnemyPerformFlatPenalty(state.enemy, state.backstage.length) +
    Math.max(0, state.turnCursePenalty ?? 0);
  const relicMods = collectRelicPerformModifiers(state, state.backstage.length, {
    nervousPenalty,
    backstageCards: state.backstage,
  });
  for (const mod of relicMods.flatScoreBonuses) performFlatBonus += mod.amount;
  for (const mod of relicMods.baseMultBonuses) baseMult += mod.amount;
  for (const mod of relicMods.indepMultBonuses) indepMults.push(mod.amount);
  const multLocked = isPerformMultLocked(state.enemy, state.turn);
  const finalBase = multLocked ? 1.0 : Number(baseMult.toFixed(2));
  const finalIndep = multLocked ? 1.0 : Number(calcTeamIndepMultProduct(indepMults).toFixed(2));
  const baseAfterPenalty = Math.max(0, sumMembers + performFlatBonus - enemyPenalty);
  const projectedTurnScore = Math.max(0, Math.floor(baseAfterPenalty * finalBase * finalIndep));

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
