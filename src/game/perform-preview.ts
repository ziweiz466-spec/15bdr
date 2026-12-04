/**
 * V4.5 演奏预期得分预览（纯逻辑，不修改任何 BattleState 状态）
 * 从 card-preview.ts 拆分，确保单文件严守 350 行红线。
 */
import { getStatusStacks } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import { CENTER_SLOT_INDEX, isPerformMultLocked } from './enemy-traits';
import { collectRelicPerformModifiers } from './relics';
import {
  calcMemberSegment,
  calcTeamIndepMultProduct,
  getMemberCurrentScore,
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
  let sumMembers = 0;
  let performFlatBonus = 0;
  const ordered = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const rawByDef = new Map<string, number>();
  for (const m of ordered) {
    sumMembers += calcMemberSegment(m);
    rawByDef.set(m.defId, getMemberCurrentScore(m));
  }

  let baseMult = state.teamBaseMult;
  const indepMults = [...state.teamIndepMults];

  const taki = ordered.find((m) => m.defId === 'member_taki' && !m.absent);
  if (taki && taki.level >= 3 && state.turnCounters.cardsPlayed >= 6) baseMult += 0.4;

  const rana = ordered.find((m) => m.defId === 'member_rana' && !m.absent);
  const center = ordered[CENTER_SLOT_INDEX];
  if (rana && rana.level >= 3 && center && !center.absent && rana.slotIndex !== CENTER_SLOT_INDEX) {
    if ((rawByDef.get(rana.defId) ?? 0) > (rawByDef.get(center.defId) ?? 0)) indepMults.push(1.25);
  }

  const scanPerform = (effects: CardInstance['performEffects']) => {
    for (const eff of effects ?? []) {
      if (eff.type === 'perform_team_base_mult') baseMult += eff.amount;
      else if (eff.type === 'perform_team_indep_mult') indepMults.push(eff.amount);
      else if (eff.type === 'perform_flat_score') performFlatBonus += eff.amount;
      else if (eff.type === 'perform_per_backstage_base_mult') baseMult += eff.amount * state.backstage.length;
      else if (eff.type === 'perform_encore_frenzy') {
        indepMults.push(eff.indepMult);
        if (state.backstage.length === 1) baseMult += eff.soloBaseMultBonus;
      } else if (eff.type === 'perform_matcha_parfait') {
        const focused = new Set(state.turnCounters.redTargetMemberIds).size <= 1;
        indepMults.push(focused ? eff.focusedMult : eff.fallbackMult);
      }
    }
  };

  for (const c of state.hand) {
    if (!c.backstageSupport && !c.backstagePerform) scanPerform(c.performEffects);
  }
  for (const c of state.backstage) {
    if (c.backstageSupport || c.backstagePerform) scanPerform(c.performEffects);
  }

  const relicMods = collectRelicPerformModifiers(state, state.backstage.length);
  for (const mod of relicMods.baseMultBonuses) baseMult += mod.amount;
  for (const mod of relicMods.indepMultBonuses) indepMults.push(mod.amount);

  const enemyPenalty = getStatusStacks(state.backstage, NERVOUS_STATUS_ID) * NERVOUS_PENALTY_PER_STACK;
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
