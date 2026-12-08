/**
 * 四维反馈评估器（手牌 / 遗物 / 角色 / 敌人 可触发流光与生效事件判定）
 */
import { isStatusCard } from '../game/backstage';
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
  relicStates: Map<string, RelicGlowState>;
  backstageLeftCount: number;
  liberatedCount: number;
  statusTotalStacks: number;
  cardsPlayed: number;
}

export interface TriggeredEvents {
  triggeredRelicIds: string[];
  memberDeltas: { defId: string; delta: number; multed: boolean }[];
  triggeredMemberIds: string[];
}

export function evaluateRelicVisualState(state: BattleState, relicId: string): RelicGlowState {
  switch (relicId) {
    case 'relic_spare_pick':
    case 'relic_eco_metronome':
      return state.turn === 1 ? 'active' : 'spent';
    case 'relic_used_tuner':
      return state.battleCounters.firstDiscardCostTriggered ? 'spent' : 'ready';
    case 'relic_glowstick':
      return state.turnCounters.yellowPlayedThisTurn ? 'spent' : 'ready';
    case 'relic_ticket_stub':
      return state.turn < state.maxTurns ? 'ready' : 'spent';
    case 'relic_earplugs':
      return state.backstage.some((c) => c.defId === 'status_nervous') ? 'ready' : 'idle';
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
    case 'relic_burning_soul':
      return typeof state.staminaRemaining === 'number' && state.staminaRemaining <= 1 ? 'ready' : 'idle';
    case 'relic_crazy_thursday':
      return state.battleCounters.extraFlags?.crazyThursdayActive ? 'active' : 'idle';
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

  if (member.defId === 'member_anon') {
    const inCenter = isMemberInCenter(state, member);
    return { readyGlow: inCenter, hint: inCenter ? 'C位共鸣中' : undefined };
  }
  if (member.defId === 'member_taki') {
    const mod = state.turnCounters.cardsPlayed % 3;
    const lv3Ready = member.level >= 3 && state.turnCounters.cardsPlayed >= 6;
    if (lv3Ready) return { readyGlow: true, hint: '左侧双倍结算' };
    if (mod === 2) return { readyGlow: true, hint: '再打1牌抽1' };
    return { readyGlow: false };
  }
  if (member.defId === 'member_soyo') {
    const left = state.turnCounters.backstageLeftCount;
    return { readyGlow: left > 0, hint: left > 0 ? `离场×${left}` : undefined };
  }
  if (member.defId === 'member_tomori') {
    const retainCount = state.hand.filter((c) => Boolean(c.retain)).length;
    return { readyGlow: retainCount > 0, hint: retainCount > 0 ? `保留×${retainCount}` : undefined };
  }
  if (member.defId === 'member_rana') {
    if (member.level >= 3 && state.hand.some((c) => c.defId === 'token_matcha_parfait')) {
      return { readyGlow: true, hint: '芭菲连击' };
    }
    return { readyGlow: state.turnCounters.cardsPlayed === 0 };
  }
  if (member.defId === 'npc_gear_photographer') {
    const done = Boolean(state.turnCounters.npcPhotographerTriggered);
    return { readyGlow: !done, hint: done ? '已抓拍 +5' : '入后台 +5' };
  }
  return { readyGlow: false };
}

export function evaluateEnemyVisualState(state: BattleState, activeCard?: CardInstance | null): EnemyVisualState {
  return evaluateEnemyLiveStatus(state, activeCard);
}

export function captureFourDimSnapshot(state: BattleState): FourDimSnapshot {
  const memberScores = new Map<string, number>();
  for (const m of state.members) memberScores.set(m.defId, getMemberCurrentScore(m));

  const relicStates = new Map<string, RelicGlowState>();
  for (const id of state.relicIds) relicStates.set(id, evaluateRelicVisualState(state, id));

  const statusTotalStacks = state.backstage.reduce((sum, c) => sum + (isStatusCard(c) ? c.stacks : 0), 0);
  return {
    memberScores,
    relicStates,
    backstageLeftCount: state.turnCounters.backstageLeftCount,
    liberatedCount: state.turnCounters.liberatedCount,
    statusTotalStacks,
    cardsPlayed: state.turnCounters.cardsPlayed,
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
  }

  for (const id of next.relicIds) {
    const p = prev.relicStates.get(id);
    const n = evaluateRelicVisualState(next, id);
    if ((p === 'ready' && n === 'spent') || (id === 'relic_stack_chassis' && next.backstage.length >= next.backstageCapacity && next.turnCounters.backstageEnteredThisTurn > 0)) {
      triggeredRelicIds.push(id);
    }
  }

  if (next.relicIds.includes('relic_mask_shard') && next.turnCounters.liberatedCount > prev.liberatedCount) {
    const nextStatusStacks = next.backstage.reduce((sum, c) => sum + (isStatusCard(c) ? c.stacks : 0), 0);
    if (nextStatusStacks < prev.statusTotalStacks && !triggeredRelicIds.includes('relic_mask_shard')) {
      triggeredRelicIds.push('relic_mask_shard');
    }
  }

  const taki = next.members.find((m) => m.defId === 'member_taki' && m.level >= 1);
  if (taki && Math.floor(next.turnCounters.cardsPlayed / 3) > Math.floor(prev.cardsPlayed / 3)) {
    if (!triggeredMemberIds.includes('member_taki')) triggeredMemberIds.push('member_taki');
  }

  return { triggeredRelicIds, memberDeltas, triggeredMemberIds };
}
