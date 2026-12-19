/**
 * 遗物四维状态判定与实时计数器 / 失效变灰提示（从 four-dim-fx.ts 拆分，严守 350 行红线）
 */
import { cardMatchesColor, countBackstageColorStacks, getStatusStacks, isStatusCard } from '../game/backstage';
import type { BattleState } from '../game/battle-types';
import { countBackstageDistinctColors } from '../game/card-keywords';
import { calcSoftDecayRelicMult } from '../game/relic-hooks-v6';
import type { RunState } from '../game/run-types';
import { getMemberCurrentScore } from '../game/scoring';
import { evaluateBlessingVisualState, getBlessingBattleCounter, getBlessingRunCounter } from './blessing-view';

export type RelicGlowState = 'ready' | 'active' | 'spent' | 'idle';

export interface RelicCounterInfo {
  badge?: string;
  detail?: string;
}

export function evaluateRelicVisualState(state: BattleState, relicId: string): RelicGlowState {
  if (relicId.startsWith('blessing_')) return evaluateBlessingVisualState(state, relicId);
  const extra = state.battleCounters.extraFlags;
  switch (relicId) {
    case 'relic_spare_pick':
    case 'relic_eco_metronome':
      return 'spent';
    case 'relic_used_tuner':
      return state.battleCounters.firstDiscardCostTriggered ? 'spent' : 'ready';
    case 'relic_glowstick':
      return state.turnCounters.yellowPlayedThisTurn ? 'spent' : 'ready';
    case 'relic_ticket_stub':
      return state.turn <= state.maxTurns - 2 ? 'ready' : 'active';
    case 'relic_earplugs':
      return state.backstage.some((c) => c.defId === 'status_nervous') ? 'ready' : 'active';
    case 'relic_mask_shard':
      return state.backstage.some((c) => isStatusCard(c)) ? 'ready' : 'idle';
    case 'relic_power_strip':
      return 'active';
    case 'relic_stack_chassis':
      return state.backstage.length >= state.backstageCapacity ? 'ready' : 'active';
    case 'relic_overclock_amp':
      return state.turnCounters.overclockAmpUsedThisTurn ? 'spent' : 'ready';
    case 'relic_velvet_choker': {
      const m = calcSoftDecayRelicMult(state.turnCounters.actualCardsPlayed, {
        baseMult: 1.6, decayStartAtPlay: 5, decayPerPlay: 0.15, minMult: 1.0,
      });
      return m <= 1 ? 'spent' : state.turnCounters.actualCardsPlayed >= 5 ? 'ready' : 'active';
    }
    case 'relic_zero_frame':
      return state.turnCounters.firstCardEchoUsed ? 'spent' : 'ready';
    case 'relic_dual_mixer':
      return state.turnCounters.dualMixerTriggers >= 2 ? 'spent' : 'ready';
    case 'relic_pinhaofan':
      return state.turn <= 2 ? 'active' : 'spent';
    case 'relic_cyber_muyu':
      return Number(extra?.exhaustedCount ?? 0) > 0 ? 'active' : 'ready';
    case 'relic_feedback_suppressor':
    case 'relic_soul_gem':
      return countBackstageColorStacks(state.backstage, ['purple']) > 0 ? 'active' : 'ready';
    case 'relic_pop_filter':
      return state.members.some((m) => !m.absent && m.locked) ? 'active' : 'idle';
    case 'relic_condenser_mic':
      if (state.turnCounters.condenserMicUsedThisTurn) return 'spent';
      return state.backstage.some((c) => c.backstagePerform && cardMatchesColor(c.color, 'yellow')) ? 'active' : 'ready';
    case 'relic_2x_speed':
      return state.backstage.some((c) => typeof c.countdown === 'number') ? 'active' : 'idle';
    case 'relic_aged_tape':
      return state.backstage.some((c) => Boolean(c.brewSpec)) ? 'active' : 'idle';
    case 'relic_iem_monitor':
      return state.battleCounters.iemMonitorTriggered ? 'spent' : 'ready';
    case 'relic_masquerade_invite':
      return state.members.some((m) => !m.absent && Boolean(m.flipped)) ? 'active' : 'idle';
    case 'relic_vintage_pedal':
      return state.turnCounters.redPlayedThisTurn && state.turnCounters.bluePlayedThisTurn ? 'spent' : 'ready';
    case 'relic_konbini_stamp':
      return (state.relicCounters?.konbiniStamps ?? 0) > 0 ? 'active' : 'idle';
    case 'relic_scouter':
      return state.members.some((m) => !m.absent && getMemberCurrentScore(m) >= 30) ? 'active' : 'ready';
    case 'relic_tui_fan':
      return extra?.overtimeBoostTurn === state.turn ? 'active' : 'idle';
    case 'relic_burning_soul':
      return typeof state.staminaRemaining === 'number' && state.staminaRemaining <= 1 ? 'ready' : 'idle';
    case 'relic_crazy_thursday':
      return extra?.crazyThursdayActive ? 'active' : 'spent';
    case 'relic_ten_year_promise':
      return (state.runFloor ?? 1) >= 10 ? 'active' : 'idle';
    case 'relic_red_comet':
      return state.turnCounters.cardsPlayed >= 7 ? 'active' : 'ready';
    case 'relic_rainbow_uo':
      return countBackstageDistinctColors(state.backstage) >= 3 ? 'active' : 'ready';
    case 'relic_twin_metronome':
      return state.turnCounters.twinMetronomeUsedThisTurn ? 'spent' : 'ready';
    case 'relic_freeze_frame':
      return (state.battleCounters.nextTurnBaseMultBonus ?? 0) > 0 || state.hand.some((c) => Boolean(c.retain)) ? 'active' : 'ready';
    case 'relic_secondhand_merch':
      return Number(extra?.derivativeCount ?? 0) > 0 ? 'active' : 'ready';
    case 'relic_wallbreaker_hammer':
      return 'spent';
    case 'relic_miracle_ticket':
      return typeof state.staminaRemaining === 'number' && state.staminaRemaining <= 0 ? 'ready' : 'active';
    case 'relic_overclock_protocol':
    case 'relic_blindfold_console':
      return 'active';
    default:
      return 'active';
  }
}

/** 战斗中遗物角标计数与悬停状态说明 */
export function getRelicBattleCounter(state: BattleState, relicId: string): RelicCounterInfo {
  if (relicId.startsWith('blessing_')) return getBlessingBattleCounter(state, relicId);
  const extra = state.battleCounters.extraFlags;
  const rc = state.relicCounters ?? {};
  switch (relicId) {
    case 'relic_spare_pick':
    case 'relic_eco_metronome':
      return { badge: '✓', detail: '本场开局已触发（已失效）' };
    case 'relic_used_tuner':
      return state.battleCounters.firstDiscardCostTriggered
        ? { badge: '✓', detail: '本场已触发（已失效）' }
        : { badge: '0/1', detail: '本场可用 1 次（待触发）' };
    case 'relic_iem_monitor':
      return state.battleCounters.iemMonitorTriggered
        ? { badge: '✓', detail: '本场已触发 ×1.35（已失效）' }
        : { badge: `${state.turnCounters.colorStreakCount}/3`, detail: `当前同色连打：${state.turnCounters.colorStreakCount}/3` };
    case 'relic_crazy_thursday':
      return extra?.crazyThursdayActive
        ? { badge: '+0.6', detail: '已激活：本场全队基础倍率 +0.6' }
        : { badge: '×', detail: '入战金币 > 50，本场未激活（已失效）' };
    case 'relic_pinhaofan':
      return state.turn <= 2
        ? { badge: `${state.turn}/2`, detail: `生效中：第 ${state.turn}/2 回合（基本分 +15）` }
        : { badge: '2/2', detail: '已过前 2 回合（本场已失效）' };
    case 'relic_glowstick':
      return state.turnCounters.yellowPlayedThisTurn
        ? { badge: '1/1', detail: '本回合已触发（下回合重置）' }
        : { badge: '0/1', detail: '本回合待触发' };
    case 'relic_overclock_amp':
      return state.turnCounters.overclockAmpUsedThisTurn
        ? { badge: '1/1', detail: '本回合已触发（下回合重置）' }
        : { badge: '0/1', detail: '本回合待触发' };
    case 'relic_zero_frame':
      return state.turnCounters.firstCardEchoUsed
        ? { badge: '1/1', detail: '本回合已触发（下回合重置）' }
        : { badge: '0/1', detail: '本回合待触发' };
    case 'relic_dual_mixer':
      return { badge: `${state.turnCounters.dualMixerTriggers}/2`, detail: `本回合已换位增益 ${state.turnCounters.dualMixerTriggers}/2 次` };
    case 'relic_vintage_pedal': {
      const r = state.turnCounters.redPlayedThisTurn ? 1 : 0;
      const b = state.turnCounters.bluePlayedThisTurn ? 1 : 0;
      return { badge: `${r + b}/2`, detail: `本回合：红牌 ${r ? '✓' : '○'} / 蓝牌 ${b ? '✓' : '○'}` };
    }
    case 'relic_velvet_choker': {
      const plays = state.turnCounters.actualCardsPlayed;
      const mult = calcSoftDecayRelicMult(plays, { baseMult: 1.6, decayStartAtPlay: 5, decayPerPlay: 0.15, minMult: 1.0 });
      const fmt = Number(mult.toFixed(2));
      return {
        badge: `×${fmt}`,
        detail: `本回合已打出 ${plays} 张牌 → 独立倍率 ×${fmt}（第 5 张起每张 -0.15，保底 ×1.0）`,
      };
    }
    case 'relic_red_comet':
      return { badge: `${Math.min(7, state.turnCounters.cardsPlayed)}/7`, detail: `本回合打牌计数 ${state.turnCounters.cardsPlayed}/7` };
    case 'relic_cyber_muyu': {
      const n = Number(extra?.exhaustedCount ?? 0);
      return { badge: `${n}`, detail: `本场已消耗 ${n} 张 → 基本分 +${n * 6}` };
    }
    case 'relic_feedback_suppressor': {
      const n = countBackstageColorStacks(state.backstage, ['purple']);
      return { badge: `${n}`, detail: `当前后台紫牌 ${n} 层 → 基本分 +${n * 10}` };
    }
    case 'relic_craft_kit': {
      const n = state.backstage.filter((c) => Boolean(c.craft)).length;
      const mult = n > 0 ? Number(Math.pow(1.12, n).toFixed(2)) : 1;
      return { badge: `${n}`, detail: `后台工艺牌 ${n} 张 → 独立倍率 ×${mult}` };
    }
    case 'relic_makeshift_crew': {
      const n = [...state.drawPile, ...state.hand, ...state.discardPile, ...state.backstage].filter(
        (c) => c.rarity === 'npc_tool' || c.color === 'white',
      ).length;
      return { badge: `${n}`, detail: `牌组与后台工具/白牌 ${n} 张 → 基本分 +${n * 6}` };
    }
    case 'relic_rainbow_uo': {
      const d = countBackstageDistinctColors(state.backstage);
      return { badge: `${Math.min(4, d)}/4`, detail: `当前后台异色 ${d}/4 种` };
    }
    case 'relic_masquerade_invite': {
      const n = state.members.filter((m) => !m.absent && Boolean(m.flipped)).length;
      return { badge: `${n}`, detail: `当前翻面角色 ${n} 名` };
    }
    case 'relic_pop_filter': {
      const n = state.members.filter((m) => !m.absent && Boolean(m.locked)).length;
      return { badge: `${n}`, detail: `当前锁位角色 ${n} 名（+${n * 8}）` };
    }
    case 'relic_scouter': {
      const n = state.members.filter((m) => !m.absent && getMemberCurrentScore(m) >= 35).length;
      return { badge: `${n}`, detail: `当前 ≥35 分角色 ${n} 名` };
    }
    case 'relic_earplugs': {
      const n = getStatusStacks(state.backstage, 'status_nervous');
      return { badge: `${n}`, detail: n === 0 ? '当前无紧张 → 演奏倍率 +0.2' : `当前后台紧张 ${n} 层` };
    }
    case 'relic_mask_shard': {
      const n = countBackstageColorStacks(state.backstage, ['green', 'purple']);
      return { badge: `${n}`, detail: `后台状态牌 ${n} 层` };
    }
    case 'relic_2x_speed': {
      const n = state.backstage.filter((c) => typeof c.countdown === 'number').length;
      return { badge: `${n}`, detail: `后台倒计时牌 ${n} 张` };
    }
    case 'relic_aged_tape': {
      const n = state.backstage.filter((c) => Boolean(c.brewSpec)).length;
      return { badge: `${n}`, detail: `后台酝酿牌 ${n} 张` };
    }
    case 'relic_condenser_mic': {
      const n = state.backstage.filter((c) => c.backstagePerform && cardMatchesColor(c.color, 'yellow')).length;
      return state.turnCounters.condenserMicUsedThisTurn
        ? { badge: '✓', detail: '本回合已触发复鸣' }
        : { badge: `${n}`, detail: `后台黄演出牌 ${n} 张` };
    }
    case 'relic_soul_gem': {
      const n = state.turnCounters.soulGemTriggersThisTurn ?? 0;
      return { badge: `${n}`, detail: `本回合触发 ${n} 次 → 倍率 +${Number((n * 0.2).toFixed(2))}` };
    }
    case 'relic_stack_chassis':
      return { badge: `${state.backstage.length}/${state.backstageCapacity}`, detail: `后台占用 ${state.backstage.length}/${state.backstageCapacity}` };
    case 'relic_ten_year_promise': {
      const fl = state.runFloor ?? 1;
      if (fl < 10) return { badge: `${fl}/10`, detail: `当前第 ${fl}/10 层（第 10 层激活）` };
      return state.turn <= 3
        ? { badge: `T${state.turn}/3`, detail: `前 3 回合生效中（倍率 +0.6、基本分 +15）` }
        : { badge: '已过', detail: `第 ${fl} 层（仅每战前 3 回合生效）` };
    }
    case 'relic_ticket_stub': {
      const rem = Math.max(0, state.maxTurns - state.turn);
      return { badge: `${rem}T`, detail: rem >= 2 ? `剩余 ${rem} 回合（胜利可额外 +6 金）` : `剩余 ${rem} 回合（仅战后 +10 金）` };
    }
    case 'relic_konbini_stamp': {
      const k = rc.konbiniStamps ?? 0;
      return { badge: `${k}`, detail: `集点 ${k} 层 → 基本分 +${k * 5}` };
    }
    case 'relic_philosopher_stone': {
      const p = rc.philosopherRemovals ?? 0;
      const extraStacks = p >= 4 ? p - 3 : 0;
      const mult = extraStacks > 0 ? Number(Math.pow(1.08, extraStacks).toFixed(2)) : 1;
      return {
        badge: `${p}`,
        detail: extraStacks > 0 ? `累计删牌 ${p} 张 → 基本分 +${p * 6}，独立 ×${mult}` : `累计删牌 ${p} 张 → 基本分 +${p * 6}`,
      };
    }
    case 'relic_fan_basket': {
      const f = rc.fanBasketTriggers ?? 0;
      return { badge: `${f}`, detail: `累计升星触发 ${f} 次（升星角色自身 +6/+10）` };
    }
    case 'relic_rehearsal_timesheet': {
      const r = rc.rehearsalTimesheetCount ?? 0;
      return { badge: `${r}`, detail: `累计增幅 ${r} 份 → 额外 +${r} 能力值` };
    }
    case 'relic_power_bank': {
      const pb = rc.powerBankTriggers ?? 0;
      return { badge: `${pb}`, detail: `累计触发 ${pb} 次（+${pb * 25} 金）` };
    }
    case 'relic_burning_soul':
      return typeof state.staminaRemaining === 'number'
        ? { badge: `${state.staminaRemaining}⚡`, detail: state.staminaRemaining <= 1 ? '已激活：独立倍率 ×1.6' : `当前体力 ${state.staminaRemaining}（≤1 激活）` }
        : {};
    case 'relic_secondhand_merch': {
      const n = Number(extra?.derivativeCount ?? 0);
      return { badge: `${n}`, detail: `本场衍生物触发 ${n} 次 → 基本分 +${n * 4}` };
    }
    case 'relic_wallbreaker_hammer':
      return { badge: '暖场', detail: '第 1 回合初获得目标分 12% 暖场分（上限 +220）' };
    case 'relic_freeze_frame': {
      const curRet = state.hand.filter((c) => Boolean(c.retain)).length;
      return { badge: `${curRet}`, detail: `当前保留手牌 ${curRet} 张（下回合基础倍率 +${Number((curRet * 0.2).toFixed(2))}）` };
    }
    case 'relic_twin_metronome':
      return state.turnCounters.twinMetronomeUsedThisTurn
        ? { badge: '1/1', detail: '本回合已触发连击增益（下回合重置）' }
        : { badge: '0/1', detail: '本回合待触发（首张连击：随机 1 人 +8 并抽 1）' };
    case 'relic_miracle_ticket':
      return { badge: '1/1', detail: '即将耗尽体力判负时自动消耗并恢复 2 体力' };
    case 'relic_overclock_protocol':
      return { badge: '⚡', detail: '解放/消耗后台代价免除，结算后自身改为消耗' };
    case 'relic_blindfold_console':
      return { badge: `${state.backstage.length}/${state.backstageCapacity}`, detail: '后台已隐藏（每回合 +1 抽，基础倍率 +0.8，常规 ≥4 张独立 ×1.25）' };
    default:
      return {};
  }
}

/** 局外顶栏遗物计数器（显示跨战累计计数） */
export function getRelicRunCounter(state: RunState, relicId: string): RelicCounterInfo {
  if (relicId.startsWith('blessing_')) return getBlessingRunCounter(state, relicId);
  const rc = state.relicCounters ?? {};
  switch (relicId) {
    case 'relic_konbini_stamp': {
      const n = rc.konbiniStamps ?? 0;
      return { badge: `${n}`, detail: `集点 ${n} 层（演奏基本分 +${n * 5}）` };
    }
    case 'relic_philosopher_stone': {
      const n = rc.philosopherRemovals ?? 0;
      const extraStacks = n >= 4 ? n - 3 : 0;
      const mult = extraStacks > 0 ? Number(Math.pow(1.08, extraStacks).toFixed(2)) : 1;
      return {
        badge: `${n}`,
        detail: extraStacks > 0 ? `已删牌 ${n} 张（基本分 +${n * 6}，独立 ×${mult}）` : `已删牌 ${n} 张（基本分 +${n * 6}）`,
      };
    }
    case 'relic_fan_basket': {
      const n = rc.fanBasketTriggers ?? 0;
      return { badge: `${n}`, detail: `已升星触发 ${n} 次（升星角色自身 +6/+10）` };
    }
    case 'relic_rehearsal_timesheet': {
      const n = rc.rehearsalTimesheetCount ?? 0;
      return { badge: `${n}`, detail: `已增幅 ${n} 份（额外 +${n} 能力值）` };
    }
    case 'relic_power_bank': {
      const n = rc.powerBankTriggers ?? 0;
      return { badge: `${n}`, detail: `已满体离场 ${n} 次（+${n * 25} 金）` };
    }
    case 'relic_ten_year_promise': {
      const fl = state.floor || 0;
      return { badge: fl >= 10 ? '✓' : `${fl}/10`, detail: fl >= 10 ? '已激活：倍率 +0.75' : `当前第 ${fl}/10 层` };
    }
    case 'relic_craft_kit': {
      const n = state.deck.filter((c) => Boolean(c.craft)).length;
      return { badge: `${n}`, detail: `当前牌组工艺牌 ${n} 张（进入后台每张独立 ×1.12）` };
    }
    case 'relic_makeshift_crew': {
      const n = state.deck.filter((c) => c.defId.startsWith('npc_tool_') || c.defId.startsWith('token_') || c.defId === 'gray_scratched_disc').length;
      return { badge: `${n}`, detail: `当前牌组工具/白牌 ${n} 张` };
    }
    case 'relic_burning_soul':
      return { badge: `${state.stamina}⚡`, detail: state.stamina <= 1 ? '战斗内已满足条件（×1.6）' : `当前体力 ${state.stamina}/${state.maxStamina}` };
    default:
      return {};
  }
}
