/**
 * 四维反馈评估器（手牌 / 遗物 / 角色 / 敌人 可触发流光与生效事件判定）
 */
import { cardMatchesColor, countBackstageColorStacks, isStatusCard } from '../game/backstage';
import type { BattleState, CardInstance, MemberSlot } from '../game/battle-types';
import { countBackstageDistinctColors } from '../game/card-keywords';
import { type EnemyLiveBuffItem, evaluateEnemyLiveStatus } from '../game/enemy-buff-status';
import { isMemberInCenter } from '../game/perform-members';
import { getMemberCurrentScore } from '../game/scoring';

export type RelicGlowState = 'ready' | 'active' | 'spent' | 'idle';

export interface MemberVisualState {
  readyGlow: boolean;
  hint?: string;
}

export interface EnemyVisualState {
  traitActive: boolean;
  badge?: string;
  items: EnemyLiveBuffItem[];
}

export interface FourDimSnapshot {
  memberScores: Map<string, number>;
  flippedIds: Set<string>;
  relicStates: Map<string, RelicGlowState>;
  backstageLeftCount: number;
  liberatedCount: number;
  statusTotalStacks: number;
  cardsPlayed: number;
  ritsuRedBlueCount: number;
  dualMixerTriggers: number;
  purpleGeneratedOrConsumed: number;
  exhaustedCount: number;
  npcLightingTriggered: boolean;
  umiriTriColorTriggered: boolean;
}

export interface TriggeredEvents {
  triggeredRelicIds: string[];
  memberDeltas: { defId: string; delta: number; multed: boolean }[];
  triggeredMemberIds: string[];
}

export function evaluateRelicVisualState(state: BattleState, relicId: string): RelicGlowState {
  const extra = state.battleCounters.extraFlags;
  switch (relicId) {
    case 'relic_spare_pick':
    case 'relic_eco_metronome':
      return state.turn === 1 ? 'active' : 'spent';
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
    case 'relic_velvet_choker':
      return state.turnCounters.actualCardsPlayed >= 5 ? 'spent' : 'active';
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
      return (state.relicCounters?.konbini_visits ?? 0) > 0 ? 'active' : 'idle';
    case 'relic_scouter':
      return state.members.some((m) => !m.absent && getMemberCurrentScore(m) >= 30) ? 'active' : 'ready';
    case 'relic_tui_fan':
      return extra?.overtimeBoostTurn === state.turn ? 'active' : 'idle';
    case 'relic_burning_soul':
      return typeof state.staminaRemaining === 'number' && state.staminaRemaining <= 1 ? 'ready' : 'idle';
    case 'relic_crazy_thursday':
      return extra?.crazyThursdayActive ? 'active' : 'idle';
    case 'relic_ten_year_promise':
      return (state.runFloor ?? 1) >= 10 ? 'active' : 'idle';
    case 'relic_red_comet':
      return state.turnCounters.cardsPlayed >= 7 ? 'active' : 'ready';
    case 'relic_rainbow_uo':
      return countBackstageDistinctColors(state.backstage) >= 3 ? 'active' : 'ready';
    default:
      return 'active';
  }
}

export function evaluateMemberVisualState(state: BattleState, member: MemberSlot): MemberVisualState {
  if (member.absent || member.level < 1) return { readyGlow: false };

  switch (member.defId) {
    case 'member_anon':
      return { readyGlow: isMemberInCenter(state, member), hint: isMemberInCenter(state, member) ? 'C位共鸣中' : undefined };
    case 'member_taki': {
      const mod = state.turnCounters.cardsPlayed % 5;
      if (member.level >= 3 && state.turnCounters.cardsPlayed >= 8) return { readyGlow: true, hint: '左侧双倍结算' };
      if (mod === 4) return { readyGlow: true, hint: '下张抽1' };
      return { readyGlow: false };
    }
    case 'member_soyo': {
      const left = state.turnCounters.backstageLeftCount;
      return { readyGlow: left > 0, hint: left > 0 ? `离场×${left}` : undefined };
    }
    case 'member_tomori': {
      const ret = state.hand.filter((c) => Boolean(c.retain)).length;
      return { readyGlow: ret > 0, hint: ret > 0 ? `保留×${ret}` : undefined };
    }
    case 'member_rana':
      return member.level >= 3
        ? { readyGlow: state.turnCounters.ranaParfaitRegenCount < 1 && state.hand.some((c) => c.defId === 'token_matcha_parfait'), hint: '芭菲50%再生' }
        : { readyGlow: state.turnCounters.cardsPlayed === 0 };
    case 'member_bocchi':
      return (member.slotIndex === 0 || member.slotIndex === 4) && countBackstageColorStacks(state.backstage, ['purple']) > 0
        ? { readyGlow: true, hint: '边路社恐加成' } : { readyGlow: false };
    case 'member_kita':
      return countBackstageDistinctColors(state.backstage) > 0 ? { readyGlow: true, hint: '异色光环' } : { readyGlow: false };
    case 'member_nijika': {
      const max = member.level >= 3 ? 2 : 1;
      return state.turnCounters.nijikaLiberateTriggers < max ? { readyGlow: true, hint: '解放抽牌就绪' } : { readyGlow: false };
    }
    case 'member_kikuri':
      return countBackstageColorStacks(state.backstage, ['purple']) > 0 ? { readyGlow: true, hint: '紫牌倍率' } : { readyGlow: false };
    case 'member_yui':
      return state.hand.some((c) => c.color === 'gray') || state.backstage.some((c) => c.color === 'gray')
        ? { readyGlow: true, hint: '灰牌吃货' } : { readyGlow: false };
    case 'member_mio': {
      const ret = state.hand.filter((c) => Boolean(c.retain)).length;
      return ret > 0 ? { readyGlow: true, hint: `保留余韵×${ret}` } : { readyGlow: false };
    }
    case 'member_ritsu':
      return state.turnCounters.ritsuRedBlueCount % 3 === 2 ? { readyGlow: true, hint: '下张红/蓝抽1' } : { readyGlow: false };
    case 'member_azusa':
      return member.slotIndex === 1 || member.slotIndex === 3 ? { readyGlow: true, hint: '同步C位红牌' } : { readyGlow: false };
    case 'member_nina':
      return state.battleCounters.purpleGeneratedOrConsumed > 0 ? { readyGlow: true } : { readyGlow: false };
    case 'member_tomo':
      return state.hand.length <= 2 ? { readyGlow: true, hint: '手牌≤2加成' } : { readyGlow: false };
    case 'member_rupa':
      return countBackstageColorStacks(state.backstage, ['green', 'purple']) > 0 || (member.level >= 3 && state.backstage.length >= 6)
        ? { readyGlow: true, hint: '微醺律动' } : { readyGlow: false };
    case 'member_sakiko':
    case 'member_mutsumi':
    case 'member_uika':
    case 'member_umiri':
    case 'member_nyamu':
      return member.flipped ? { readyGlow: true, hint: '假面形态' } : { readyGlow: false };
    case 'npc_c_chord_newbie':
      return member.slotIndex === 0 || member.slotIndex === 4 ? { readyGlow: true, hint: '边路+2' } : { readyGlow: false };
    case 'npc_parttime_lighting':
      return !state.battleCounters.npcLightingTriggered ? { readyGlow: true, hint: '首黄+0.1' } : { readyGlow: false };
    case 'npc_thermos_drummer':
      return state.turn >= 3 ? { readyGlow: true, hint: '枸杞节奏' } : { readyGlow: false };
    case 'npc_gear_photographer':
      return { readyGlow: !state.turnCounters.npcPhotographerTriggered, hint: state.turnCounters.npcPhotographerTriggered ? '已抓拍 +5' : '入后台 +5' };
    default:
      return { readyGlow: false };
  }
}

export function evaluateEnemyVisualState(state: BattleState, activeCard?: CardInstance | null): EnemyVisualState {
  return evaluateEnemyLiveStatus(state, activeCard);
}

export function captureFourDimSnapshot(state: BattleState): FourDimSnapshot {
  const memberScores = new Map<string, number>();
  const flippedIds = new Set<string>();
  for (const m of state.members) {
    memberScores.set(m.defId, getMemberCurrentScore(m));
    if (m.flipped) flippedIds.add(m.defId);
  }
  const relicStates = new Map<string, RelicGlowState>();
  for (const id of state.relicIds) relicStates.set(id, evaluateRelicVisualState(state, id));
  const statusTotalStacks = state.backstage.reduce((sum, c) => sum + (isStatusCard(c) ? c.stacks : 0), 0);
  return {
    memberScores,
    flippedIds,
    relicStates,
    backstageLeftCount: state.turnCounters.backstageLeftCount,
    liberatedCount: state.turnCounters.liberatedCount,
    statusTotalStacks,
    cardsPlayed: state.turnCounters.cardsPlayed,
    ritsuRedBlueCount: state.turnCounters.ritsuRedBlueCount,
    dualMixerTriggers: state.turnCounters.dualMixerTriggers,
    purpleGeneratedOrConsumed: state.battleCounters.purpleGeneratedOrConsumed,
    exhaustedCount: Number(state.battleCounters.extraFlags?.exhaustedCount ?? 0),
    npcLightingTriggered: state.battleCounters.npcLightingTriggered,
    umiriTriColorTriggered: state.turnCounters.umiriTriColorTriggered,
  };
}

export function detectTriggeredVisualEvents(
  prev: FourDimSnapshot | null,
  next: BattleState,
  playedCard?: CardInstance | null,
): TriggeredEvents {
  const triggeredRelicIds: string[] = [];
  const memberDeltas: { defId: string; delta: number; multed: boolean }[] = [];
  const triggeredMemberIds: string[] = [];
  if (!prev) return { triggeredRelicIds, memberDeltas, triggeredMemberIds };

  const wasMult = Boolean(
    playedCard?.playEffects?.some(
      (e) =>
        e.type === 'multiply_member_score' ||
        e.type === 'conditional_multiply_member_score' ||
        (e.type === 'consume_all_backstage_by_id' && e.perCardMode === 'member_multiply'),
    ),
  );

  for (const m of next.members) {
    const prevScore = prev.memberScores.get(m.defId) ?? getMemberCurrentScore(m);
    const nextScore = getMemberCurrentScore(m);
    if (nextScore !== prevScore) {
      memberDeltas.push({ defId: m.defId, delta: nextScore - prevScore, multed: wasMult });
      triggeredMemberIds.push(m.defId);
    }
    if (m.flipped && !prev.flippedIds.has(m.defId) && !triggeredMemberIds.includes(m.defId)) {
      triggeredMemberIds.push(m.defId);
    }
  }

  for (const id of next.relicIds) {
    const p = prev.relicStates.get(id);
    const n = evaluateRelicVisualState(next, id);
    if ((p === 'ready' && n === 'spent') || (id === 'relic_stack_chassis' && next.backstage.length >= next.backstageCapacity && next.turnCounters.backstageEnteredThisTurn > 0)) {
      triggeredRelicIds.push(id);
    }
  }

  const pushRelic = (id: string) => {
    if (next.relicIds.includes(id) && !triggeredRelicIds.includes(id)) triggeredRelicIds.push(id);
  };
  if (next.turnCounters.dualMixerTriggers > prev.dualMixerTriggers) pushRelic('relic_dual_mixer');
  if (next.battleCounters.purpleGeneratedOrConsumed > prev.purpleGeneratedOrConsumed) pushRelic('relic_soul_gem');
  if (Number(next.battleCounters.extraFlags?.exhaustedCount ?? 0) > prev.exhaustedCount) pushRelic('relic_cyber_muyu');
  if (next.turnCounters.liberatedCount > prev.liberatedCount) {
    const nextStatusStacks = next.backstage.reduce((sum, c) => sum + (isStatusCard(c) ? c.stacks : 0), 0);
    if (nextStatusStacks < prev.statusTotalStacks) pushRelic('relic_mask_shard');
  }

  const pushMember = (id: string) => {
    if (next.members.some((m) => m.defId === id && !m.absent) && !triggeredMemberIds.includes(id)) triggeredMemberIds.push(id);
  };
  const taki = next.members.find((m) => m.defId === 'member_taki' && m.level >= 1);
  if (taki && Math.floor(next.turnCounters.cardsPlayed / 5) > Math.floor(prev.cardsPlayed / 5)) pushMember('member_taki');
  if (Math.floor(next.turnCounters.ritsuRedBlueCount / 3) > Math.floor(prev.ritsuRedBlueCount / 3)) pushMember('member_ritsu');
  if (next.battleCounters.npcLightingTriggered && !prev.npcLightingTriggered) pushMember('npc_parttime_lighting');
  if (next.turnCounters.umiriTriColorTriggered && !prev.umiriTriColorTriggered) pushMember('member_umiri');

  return { triggeredRelicIds, memberDeltas, triggeredMemberIds };
}
