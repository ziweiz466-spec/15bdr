/**
 * V6.0 新增遗物与 P1-2 升级遗物扩展钩子（纯逻辑，严禁依赖 DOM 或浏览器 API）
 */
import type { RelicDef } from '../content/types';
import type { BattleState, CardInstance } from './battle-types';
import { getOwnedRelicDefs } from './relic-helpers';
import type { PerformModifierOut } from './relic-hooks-extra';
import { WARMUP_MIC_BLESSING_ID, WARMUP_MIC_MAX_BATTLES } from './starter-blessings';

const MIRACLE_TICKET_META: RelicDef = {
  id: 'relic_miracle_ticket',
  name: '奇迹安可券',
  rarity: 'rare',
  relicPool: 'event',
  act: 1,
  minAct: 1,
  icon: '🎫',
  text: '将因耗尽体力判负时消耗此遗物，恢复 2 点体力且追加回合独立倍率 ×1.5。',
};

function getExtraFlags(state: BattleState): Record<string, number | boolean> {
  state.battleCounters.extraFlags ??= {};
  return state.battleCounters.extraFlags;
}

/** 是否持有「失控过载协议」（无视解放/消耗后台代价，结算后自身改为消耗） */
export function hasOverloadProtocolRelic(relicIds: readonly string[]): boolean {
  return getOwnedRelicDefs(relicIds).some((r) =>
    r.effects?.some((e) => e.type === 'overload_skip_backstage_cost_and_exhaust'),
  );
}

/** 是否持有「闭眼瞎弹控台」（隐藏后台区详情，盲点第 K 格） */
export function hasBlindfoldConsoleRelic(relicIds: readonly string[]): boolean {
  return getOwnedRelicDefs(relicIds).some((r) => r.effects?.some((e) => e.type === 'hide_backstage_ui'));
}

/** 是否持有「双生节拍器」（每回合首张顺色连击获得安可 1） */
export function hasTwinMetronomeRelic(relicIds: readonly string[]): boolean {
  return getOwnedRelicDefs(relicIds).some((r) =>
    r.effects?.some((e) => e.type === 'first_color_chain_encore_per_turn'),
  );
}

/** 破壁重锤 / 热身调试麦克风：每场战斗开始时按比例降低敌方目标分（在敌方特质初始化前调用） */
export function applyRelicsTargetScoreDiscount(state: BattleState): void {
  const warmupUsed = state.relicCounters?.warmupBattlesUsed ?? 0;
  for (const relic of getOwnedRelicDefs(state.relicIds, state.blessingId)) {
    if (relic.id === WARMUP_MIC_BLESSING_ID && warmupUsed >= WARMUP_MIC_MAX_BATTLES) continue;
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'battle_start_target_score_mult') {
        state.targetScore = Math.max(1, Math.round(state.targetScore * eff.factor));
      }
    }
  }
}

/** 二手周边箱：记录本场战斗打出或消耗的【衍生物】数量 */
export function onRelicDerivativeTriggered(state: BattleState, count = 1): void {
  if (count <= 0) return;
  const flags = getExtraFlags(state);
  flags.derivativeCount = Number(flags.derivativeCount ?? 0) + count;
}

/** 定格相框：回合末根据被保留的手牌数，登记下回合全队基础倍率加成 */
export function onRelicTurnEndRetained(state: BattleState, retainedCount: number): void {
  if (retainedCount <= 0) return;
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'turn_end_per_retained_next_base_mult') {
        const gain = Number((retainedCount * eff.amount).toFixed(4));
        state.battleCounters.nextTurnBaseMultBonus = Number(
          ((state.battleCounters.nextTurnBaseMultBonus ?? 0) + gain).toFixed(4),
        );
      }
    }
  }
}

/** 回合初兑现来自上回合末定格相框等遗物的全队基础倍率加成 */
export function applyRelicsTurnStartBaseMultBonus(state: BattleState): void {
  const bonus = state.battleCounters.nextTurnBaseMultBonus ?? 0;
  if (bonus !== 0) {
    state.teamBaseMult = Number((state.teamBaseMult + bonus).toFixed(4));
    state.battleCounters.nextTurnBaseMultBonus = 0;
  }
}

/** 奇迹安可券：即将因体力耗尽判负时消耗此遗物，恢复体力并赋予追加回合独立倍率 */
export function tryTriggerMiracleTicket(
  state: BattleState,
  hooks?: {
    onRestoreStamina?: (amount: number) => number;
    onConsumeRelic?: (relicId: string) => void;
  },
): { triggered: boolean; restored: number; relicName?: string } {
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type !== 'miracle_stamina_ticket') continue;
      const idx = state.relicIds.indexOf(relic.id);
      if (idx >= 0) state.relicIds.splice(idx, 1);
      hooks?.onConsumeRelic?.(relic.id);
      const gained = hooks?.onRestoreStamina
        ? Math.max(0, hooks.onRestoreStamina(eff.restoreStamina))
        : eff.restoreStamina;
      state.staminaRemaining = (state.staminaRemaining ?? 0) + gained;
      const flags = getExtraFlags(state);
      flags.miracleTicketBoostTurn = state.turn + 1;
      flags.miracleTicketIndepMult = eff.overtimeIndepMult;
      return { triggered: true, restored: gained, relicName: relic.name };
    }
  }
  return { triggered: false, restored: 0 };
}

/** 计算防沉迷手环等按单回合实际出牌张数软衰减的演奏独立倍率 */
export function calcSoftDecayRelicMult(
  actualPlays: number,
  spec: { baseMult: number; decayStartAtPlay: number; decayPerPlay: number; minMult: number },
): number {
  const excess = Math.max(0, actualPlays - (spec.decayStartAtPlay - 1));
  return Number(Math.max(spec.minMult, spec.baseMult - excess * spec.decayPerPlay).toFixed(4));
}

/** 收集 V6.0 新增及 P1-2 升级遗物在演奏阶段的分数/倍率修正 */
export function collectV6RelicPerformModifiers(
  state: BattleState,
  backstageList: readonly CardInstance[],
  out: PerformModifierOut,
): void {
  const flags = state.battleCounters.extraFlags;
  const miracleTurn = Number(flags?.miracleTicketBoostTurn ?? 0);
  const miracleMult = Number(flags?.miracleTicketIndepMult ?? 0);
  if (miracleTurn === state.turn && miracleMult > 1) {
    out.indepMultBonuses.push({ relic: MIRACLE_TICKET_META, amount: miracleMult });
  }

  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'perform_per_backstage_crafted_indep_mult') {
        const crafted = backstageList.filter((c) => Boolean(c.craft)).length;
        if (crafted > 0) {
          const total = Number(Math.pow(eff.multPerCard, crafted).toFixed(4));
          if (total > 1) out.indepMultBonuses.push({ relic, amount: total });
        }
      } else if (eff.type === 'on_deck_removed_scaling_indep_mult') {
        const removals = state.relicCounters?.philosopherRemovals ?? 0;
        const extraStacks = removals >= eff.minRemovals ? removals - (eff.minRemovals - 1) : 0;
        if (extraStacks > 0) {
          const total = Number(Math.pow(eff.multPerExtra, extraStacks).toFixed(4));
          if (total > 1) out.indepMultBonuses.push({ relic, amount: total });
        }
      } else if (eff.type === 'on_derivative_triggered_battle_score') {
        const cnt = Number(flags?.derivativeCount ?? 0);
        if (cnt > 0) {
          const amt = cnt * eff.amount;
          out.flatScoreBonuses.push({ relic, amount: amt, note: `衍生物 ${cnt} 次：基本分 +${amt}` });
        }
      } else if (eff.type === 'perform_soft_decay_indep_mult') {
        const mult = calcSoftDecayRelicMult(state.turnCounters.actualCardsPlayed, eff);
        if (mult > 1) out.indepMultBonuses.push({ relic, amount: mult });
      }
    }
  }
}
