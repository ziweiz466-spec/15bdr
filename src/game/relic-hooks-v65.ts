/**
 * V6.5 遗物重塑钩子模块（纯逻辑，严禁依赖 DOM 或浏览器 API，严守 350 行红线）
 */
import { countBackstageColorStacks, countBackstageDistinctColors, isStatusCard } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import { getOwnedRelicDefs } from './relic-helpers';
import type { PerformModifierOut } from './relic-hooks-extra';
import { getRelicMemberStarUpSelfBonus } from './brew-countdown-v65';

export { getRelicMemberStarUpSelfBonus };

/** 《破壁重锤》：第 1 回合初立即获得等同敌方目标分 12% 的暖场分（上限 +220 分） */
export function applyRelicTurn1WarmupScore(state: BattleState): void {
  if (state.turn !== 1) return;
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type !== 'turn1_warmup_score_pct') continue;
      const gain = Math.min(eff.maxScore, Math.max(0, Math.round(state.targetScore * eff.pct)));
      if (gain > 0) state.totalScore += gain;
    }
  }
}

/** 《双生节拍器》：每回合首次触发【连击】时，随机 1 名角色本回合 +8 并抽 1 张牌（限 1 次） */
export function onRelicFirstColorChainBuffAndDraw(
  state: BattleState,
  triggeredCombo: boolean,
  hooks: {
    drawCards?: (count: number) => void;
    pickRandomIndex?: (length: number) => number;
  },
): boolean {
  if (!triggeredCombo || state.turnCounters.twinMetronomeUsedThisTurn) return false;
  let triggered = false;
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type !== 'first_color_chain_buff_and_draw') continue;
      state.turnCounters.twinMetronomeUsedThisTurn = true;
      triggered = true;
      const active = state.members.filter((m) => !m.absent);
      if (active.length > 0 && eff.bonusScore > 0) {
        const idx = hooks.pickRandomIndex
          ? Math.min(active.length - 1, Math.max(0, hooks.pickRandomIndex(active.length)))
          : 0;
        active[idx]!.tempBonus += eff.bonusScore;
      }
      if (eff.drawCount > 0) hooks.drawCards?.(eff.drawCount);
    }
  }
  return triggered;
}

/** 收集 V6.5 重塑遗物在演奏阶段提供的基本分、基础倍率与独立倍率 */
export function collectV65RelicPerformModifiers(
  state: BattleState,
  backstageList: readonly CardInstance[],
  out: PerformModifierOut,
): void {
  const totalFloor = state.runFloor ?? 1;
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'perform_per_purple_flat_score') {
        const purples = countBackstageColorStacks(backstageList, ['purple']);
        if (purples > 0) {
          const amt = purples * eff.amount;
          out.flatScoreBonuses.push({ relic, amount: amt, note: `后台紫牌×${purples}：基本分 +${amt}` });
        }
      } else if (eff.type === 'perform_min_floor_early_turns') {
        if (totalFloor >= eff.minTotalFloor && state.turn <= eff.maxTurn) {
          if (eff.baseMult !== 0) out.baseMultBonuses.push({ relic, amount: eff.baseMult });
          if (eff.flatScore > 0) {
            out.flatScoreBonuses.push({ relic, amount: eff.flatScore, note: `前 ${eff.maxTurn} 回合：基本分 +${eff.flatScore}` });
          }
        }
      } else if (eff.type === 'perform_distinct_colors_base_mult') {
        if (countBackstageDistinctColors(backstageList) >= eff.minColors) {
          out.baseMultBonuses.push({ relic, amount: eff.amount });
        }
      } else if (eff.type === 'on_deck_card_removed_flat_score') {
        const removals = state.relicCounters?.philosopherRemovals ?? 0;
        if (removals > 0) {
          const amt = removals * eff.amount;
          out.flatScoreBonuses.push({ relic, amount: amt, note: `永久删牌 ${removals} 张：基本分 +${amt}` });
        }
      } else if (eff.type === 'perform_flipped_tiered') {
        const flippedCount = state.members.filter((m) => !m.absent && Boolean(m.flipped)).length;
        if (flippedCount >= eff.minMulti) {
          out.indepMultBonuses.push({ relic, amount: eff.multiIndepMult });
        } else if (flippedCount === 1 && eff.singleBaseMult !== 0) {
          out.baseMultBonuses.push({ relic, amount: eff.singleBaseMult });
        }
      } else if (eff.type === 'perform_blindfold_bonus') {
        if (eff.baseMult !== 0) out.baseMultBonuses.push({ relic, amount: eff.baseMult });
        const regularCount = backstageList.filter((c) => !isStatusCard(c) && c.rarity !== 'token').length;
        if (regularCount >= eff.minRegularCards) {
          out.indepMultBonuses.push({ relic, amount: eff.indepMult });
        }
      } else if (eff.type === 'perform_early_turns_indep_mult') {
        if (state.turn <= eff.maxTurn) {
          out.indepMultBonuses.push({ relic, amount: eff.mult });
        }
      }
    }
  }
}
