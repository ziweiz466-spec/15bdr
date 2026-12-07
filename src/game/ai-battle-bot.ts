/**
 * V5.1 启发式战斗 AI 代理（纯逻辑，零 DOM / Math.random 依赖）
 * 支持 LIFO 后台防误解放交错出牌、MyGO/NPC 站位优化、先加再乘、防紧张常驻、敌人特质应对与防逃课铁律。
 */
import { getBackstageCostDelta } from './enemy-traits';
import type { BattleSession } from './battle';
import type { BattleState, CardInstance, CardPlayTarget, MemberSlot } from './battle-types';

export type BattleBotSkill = 'casual' | 'smart' | 'expert';

const MAX_ACTIONS_PER_TURN = 28;

function isSlowStartLocked(state: BattleState): boolean {
  return state.enemy.traitId === 'slow_start' && state.turn <= 2;
}

function getMemberScore(m: MemberSlot): number {
  return Math.max(0, m.baseScore + m.permBonus + m.tempBonus);
}

function isValuableBackstageCard(c: CardInstance): boolean {
  return Boolean(c.backstageSupport || (c.backstagePerform && !c.placedWithoutEntry));
}
function countTopFodder(state: BattleState): number {
  let n = 0;
  for (const c of state.backstage) { if (isValuableBackstageCard(c)) break; n += 1; }
  return n;
}
function getBackstageNeed(state: BattleState, card: CardInstance): { kind: 'none' | 'liberate' | 'consume' | 'purple'; need: number } {
  const skipYellow = card.color === 'yellow' && state.turnCounters.nextYellowSkipBackstageCost;
  const delta = getBackstageCostDelta(state.enemy);
  for (const c of card.costs ?? []) {
    if (c.type === 'liberate_backstage_color' && c.color === 'purple') return { kind: 'purple', need: skipYellow ? 0 : c.count + delta };
    if (c.type === 'liberate_backstage') return { kind: 'liberate', need: skipYellow ? 0 : c.count + delta };
    if (c.type === 'consume_backstage') return { kind: 'consume', need: skipYellow ? 0 : c.count + delta };
  }
  return { kind: 'none', need: 0 };
}
function wouldSacrificeValuable(state: BattleState, card: CardInstance): boolean {
  const { kind, need } = getBackstageNeed(state, card);
  if (need <= 0 || kind === 'purple') return false;
  for (let i = 0; i < need && i < state.backstage.length; i += 1) { if (isValuableBackstageCard(state.backstage[i]!)) return true; }
  return false;
}

/** 根据队伍星级、敌人特质与 MyGO/NPC 机制优化站位 */
function optimizeStagePositions(session: BattleSession, skill: BattleBotSkill): void {
  if (skill === 'casual') return;
  const { state } = session;
  const members = state.members;

  const anonIdx = members.findIndex((m) => m.defId === 'member_anon');
  if (anonIdx >= 0 && anonIdx !== 2 && !members[anonIdx]!.locked && !members[2]!.locked) {
    session.swapMembers(anonIdx, 2);
  }

  if (state.enemy.traitId === 'biased_spotlight') {
    const center = members[2]!;
    if (!center.locked && center.defId !== 'member_anon') {
      const swapTarget = members.findIndex(
        (m, idx) => idx !== 2 && !m.locked && (m.defId === 'member_anon' || getMemberScore(m) < getMemberScore(center)),
      );
      if (swapTarget >= 0) session.swapMembers(2, swapTarget);
    }
  }

  if (members[2]?.defId === 'member_anon') {
    for (const flankIdx of [1, 3]) {
      if (members[flankIdx]?.locked) continue;
      let bestOut = -1;
      let bestScore = getMemberScore(members[flankIdx]!);
      for (const idx of [0, 4]) {
        const cand = members[idx]!;
        if (cand.locked || cand.defId === 'member_anon' || cand.defId === 'npc_c_chord_newbie') continue;
        const val = getMemberScore(cand) + (cand.defId === 'member_rana' ? 5 : cand.defId === 'member_tomori' ? 4 : 0);
        if (val > bestScore) { bestScore = val; bestOut = idx; }
      }
      if (bestOut >= 0) session.swapMembers(flankIdx, bestOut);
    }
  }

  const takiIdx = members.findIndex((m) => m.defId === 'member_taki');
  if (takiIdx === 0 && !members[0]!.locked && !members[4]!.locked && members[4]!.defId !== 'member_anon') {
    session.swapMembers(0, 4);
  }

  const cNewbieIdx = members.findIndex((m) => m.defId === 'npc_c_chord_newbie');
  if (cNewbieIdx > 0 && cNewbieIdx < 4 && !members[cNewbieIdx]!.locked) {
    const edgeTarget = !members[0]!.locked && members[0]!.defId !== 'member_rana' ? 0 : !members[4]!.locked ? 4 : -1;
    if (edgeTarget >= 0) session.swapMembers(cNewbieIdx, edgeTarget);
  }

  if (state.enemy.traitId === 'capital_kpi' && state.turn % 2 === 0) {
    for (const badIdx of [1, 3]) {
      if (members[badIdx]?.locked) continue;
      let swapIdx = -1;
      let lowest = getMemberScore(members[badIdx]!);
      for (const safeIdx of [0, 2, 4]) {
        const cand = members[safeIdx]!;
        if (!cand.locked && getMemberScore(cand) < lowest) { lowest = getMemberScore(cand); swapIdx = safeIdx; }
      }
      if (swapIdx >= 0) session.swapMembers(badIdx, swapIdx);
    }
  }
}

function pickBestRedTargetSlot(state: BattleState, card: CardInstance, skill: BattleBotSkill): number {
  const forbiddenCenter = state.enemy.traitId === 'biased_spotlight';
  const candidates = state.members
    .map((m, idx) => ({ m, idx }))
    .filter(({ m, idx }) => !m.absent && !(forbiddenCenter && idx === 2));
  if (candidates.length === 0) return 0;
  if (skill === 'casual') return candidates[0]!.idx;

  const hasParfait = state.hand.some((c) => c.defId === 'token_matcha_parfait');
  const anonCenterStar = state.members[2]?.defId === 'member_anon' ? (state.members[2].star ?? 1) : 0;
  const isMult = Boolean(card.playEffects?.some((e) => e.type === 'multiply_member_score'));
  const hasMultInHand = state.hand.some((c) => c.uid !== card.uid && c.playEffects?.some((e) => e.type === 'multiply_member_score'));
  const evenKpi = state.enemy.traitId === 'capital_kpi' && state.turn % 2 === 0;

  let best = candidates[0]!;
  let bestVal = -Infinity;
  for (const item of candidates) {
    let val = getMemberScore(item.m) * (isMult ? 2.2 : 1.0);
    if (evenKpi && (item.idx === 1 || item.idx === 3)) val -= 30;
    if (!isMult && hasParfait && item.m.defId === 'member_rana') val += 14;
    if (hasMultInHand && !isMult) val += getMemberScore(item.m) * 0.6;
    if (anonCenterStar >= 1 && (item.idx === 1 || item.idx === 3)) {
      if (anonCenterStar === 1) {
        const other = state.members[item.idx === 1 ? 3 : 1];
        if (other && getMemberScore(item.m) <= getMemberScore(other)) val += 14;
      } else {
        val += anonCenterStar >= 3 ? 22 : 14;
      }
    }
    if (item.m.defId === 'member_tomori' && state.hand.some((c) => c.defId.startsWith('sig_tomori_'))) val += 10;
    if (val > bestVal) { bestVal = val; best = item; }
  }
  return best.idx;
}

function estimateHandKeepValue(state: BattleState, card: CardInstance, skill: BattleBotSkill): number {
  if (skill === 'casual') return card.rarity === 'rare' ? 30 : 10;
  if (card.unplayable || card.color === 'black' || card.color === 'gray') return -100;
  if (card.onDiscarded && card.onDiscarded.length > 0) return -60;
  if (card.defId === 'yellow_deep_breath' && !state.backstage.some((b) => b.color === 'purple')) return -25;
  if (card.defId === 'blue_tank_pressure') return -10;
  if (card.defId === 'npc_tool_prop_box') return -5;
  if (card.defId === 'starter_full_play' || card.defId === 'npc_tool_strum_c') return 6;
  if (card.defId === 'starter_backstage_prep' && state.backstage.length >= 4) return 10;
  if (card.defId === 'token_matcha_parfait') return 55;
  if (card.playEffects?.some((e) => e.type === 'multiply_member_score')) return 92;
  if (card.performEffects?.some((e) => e.type === 'perform_team_indep_mult')) return 88;
  if (card.backstageSupport) return 85;
  if (card.backstagePerform) return 62;
  if (card.color === 'blue') return 36;
  return 26;
}

function buildTargetForCard(state: BattleState, card: CardInstance, skill: BattleBotSkill): CardPlayTarget | undefined {
  const target: CardPlayTarget = {};
  let hasAny = false;
  if (card.requiresTarget) { target.memberSlot = pickBestRedTargetSlot(state, card, skill); hasAny = true; }

  const discardCost = card.costs?.find((c) => c.type === 'discard_other_hand');
  if (discardCost && discardCost.count > 0) {
    const others = state.hand
      .filter((c) => c.uid !== card.uid)
      .sort((a, b) => estimateHandKeepValue(state, a, skill) - estimateHandKeepValue(state, b, skill));
    if (others.length < discardCost.count) return undefined;
    if (discardCost.count === 1) target.discardHandUid = others[0]!.uid;
    else target.preCostDiscardUids = others.slice(0, discardCost.count).map((c) => c.uid);
    hasAny = true;
  }

  const putHandEff = card.playEffects?.find((e) => e.type === 'put_hand_card_backstage');
  if (putHandEff?.type === 'put_hand_card_backstage') {
    const others = state.hand
      .filter((c) => c.uid !== card.uid && (putHandEff.allowSupport || !c.backstageSupport))
      .sort((a, b) => (a.backstagePerform ? 200 : 0) + estimateHandKeepValue(state, a, skill) - ((b.backstagePerform ? 200 : 0) + estimateHandKeepValue(state, b, skill)));
    if (others.length === 0) return undefined;
    target.putBackstageHandUid = others[0]!.uid;
    hasAny = true;
  }

  const retainEff = card.playEffects?.find((e) => e.type === 'grant_retain_hand');
  if (retainEff) {
    const others = state.hand
      .filter((c) => c.uid !== card.uid && !c.retain)
      .sort((a, b) => estimateHandKeepValue(state, b, skill) - estimateHandKeepValue(state, a, skill));
    if (others.length > 0) { target.retainHandUid = others[0]!.uid; hasAny = true; }
  }
  return hasAny ? target : undefined;
}

/** 敌人特质专项优先级覆写（返回 number 表示接管决策，undefined 则走通用启发式） */
function scoreTraitOverride(
  state: BattleState,
  card: CardInstance,
  topIsNervous: boolean,
  bsNeed: { kind: string; need: number },
): number | undefined {
  const trait = state.enemy.traitId;
  if (trait === 'strict_opener') {
    if (state.turnCounters.actualCardsPlayed === 0) {
      if ((card.color === 'blue' || card.color === 'prism') && card.defId !== 'blue_tank_pressure' && !wouldSacrificeValuable(state, card)) return 220;
      const hasBlue = state.hand.some((c) => (c.color === 'blue' || c.color === 'prism') && c.defId !== 'blue_tank_pressure' && !wouldSacrificeValuable(state, c));
      if (hasBlue) return -150;
    }
    const pushesNet = card.playEffects?.some((e) => e.type === 'put_self_backstage' || e.type === 'put_hand_card_backstage') && bsNeed.need === 0;
    if (pushesNet && state.backstage.length >= 4) return -110;
  }
  if (trait === 'noise_pressure' && state.turnCounters.actualCardsPlayed >= 4) {
    const highImpact =
      card.defId === 'yellow_deep_breath' ||
      card.defId === 'yellow_big_amp' ||
      card.defId.startsWith('sig_tomori_') ||
      card.playEffects?.some((e) => e.type === 'multiply_member_score') ||
      card.performEffects?.some((e) => e.type === 'perform_team_indep_mult');
    if (!highImpact) return -130;
  }
  if (trait === 'capital_kpi' && state.turnCounters.actualCardsPlayed >= 3) {
    // 剩余出牌额度 ≤3 时，立刻留给乘算爆发与强力黄牌，不再打低价值垫脚/过牌！
    const remaining = 6 - state.turnCounters.actualCardsPlayed;
    if (card.playEffects?.some((e) => e.type === 'multiply_member_score') && remaining <= 2) return 145;
    if (card.defId === 'starter_backstage_prep' || card.defId === 'npc_tool_prop_box' || card.defId === 'npc_tool_borrow_pick') {
      return remaining <= 2 ? -50 : 25;
    }
  }
  if (trait === 'mic_feedback' && topIsNervous && bsNeed.need === 1 && !wouldSacrificeValuable(state, card)) {
    if (card.color !== 'yellow' || state.turnCounters.enemyYellowFeedbackTriggered) return 135;
  }
  return undefined;
}

/** 计算当前手牌打出优先级（负值表示本回合故意留手不打） */
function scoreCardPriority(state: BattleState, card: CardInstance, skill: BattleBotSkill): number {
  const slowLocked = isSlowStartLocked(state);
  const smart = skill !== 'casual';
  const topFodder = countTopFodder(state);
  const topIsNervous = state.backstage[0]?.defId === 'status_nervous';
  const bsNeed = getBackstageNeed(state, card);

  if (smart && wouldSacrificeValuable(state, card)) return -120;
  if (smart) {
    const traitPrio = scoreTraitOverride(state, card, topIsNervous, bsNeed);
    if (traitPrio !== undefined) return traitPrio;
  }

  const isPureMultPerform =
    Boolean(card.backstagePerform) && !card.backstageSupport &&
    Boolean(card.performEffects?.every((e) => e.type !== 'perform_flat_score')) &&
    !card.playEffects?.some((e) => e.type === 'add_member_temp_score' || e.type === 'equalize_center_trio');
  if (smart && slowLocked && isPureMultPerform) return -100;
  if (smart && slowLocked && card.exhaust && card.playEffects?.some((e) => e.type === 'multiply_member_score')) return -95;
  if (card.defId === 'yellow_deep_breath' && state.backstage.some((b) => b.color === 'purple')) return 126;
  if (card.defId === 'blue_tank_pressure') {
    const hasClear = state.hand.some((c) => c.uid !== card.uid && (c.defId === 'yellow_deep_breath' || c.defId === 'blue_clear_field' || c.defId === 'blue_quick_eject'));
    if (smart && !hasClear && !state.relicIds.includes('relic_earplugs')) return -60;
    return state.backstage.length >= state.backstageCapacity ? -40 : 102;
  }
  const pebbleCount = state.backstage.filter((b) => b.defId === 'token_pebble').length;
  if (smart && card.defId.startsWith('sig_tomori_')) {
    if (pebbleCount === 0) return -80;
    if (pebbleCount < 2 && state.turn < state.maxTurns && state.totalScore + 180 < state.targetScore) return -40;
    return 86;
  }
  if (card.defId === 'sig_soyo_1' || card.defId === 'blue_tape_swap') return smart && state.backstage[0] && isValuableBackstageCard(state.backstage[0]!) ? -80 : 74;
  if (card.defId === 'sig_soyo_3') return state.backstage.some(isValuableBackstageCard) ? -70 : state.backstage.length >= 2 ? 105 : -30;
  if (smart && (card.backstageSupport || card.backstagePerform) && bsNeed.need > 0 && topFodder >= bsNeed.need) {
    let base = (card.backstageSupport ? 118 : 108) + (topIsNervous ? 12 : 0);
    if (card.performEffects?.some((e) => e.type === 'perform_team_indep_mult')) base += 6;
    if (card.defId === 'yellow_big_amp' || card.defId === 'sig_anon_2') base += 4;
    return base;
  }
  if (card.defId === 'blue_pay_to_win' && state.hand.length <= 4) return 116;
  if (card.defId === 'prism_chorus_cue') return 115;
  if (card.playEffects?.some((e) => e.type === 'generate_card_to_hand')) return 110;
  if (card.defId === 'red_full_momentum') return 106;
  if (card.playEffects?.some((e) => e.type === 'draw_cards' && e.count >= 2)) return bsNeed.need > 0 && topFodder < bsNeed.need ? -60 : 104 + (topIsNervous ? 10 : 0);
  if (card.defId === 'npc_tool_borrow_pick' || card.defId === 'blue_lyrics_sticky') return 100;
  if (card.defId === 'starter_backstage_prep' || card.defId === 'blue_empty_promise' || card.defId === 'blue_slacking' || card.defId === 'npc_tool_prop_box') return 94;
  if (card.defId === 'blue_backdoor' || card.defId === 'npc_tool_freeze_shot') {
    if (smart && !state.hand.some((c) => c.uid !== card.uid && !c.backstageSupport && !c.backstagePerform)) return -40;
    return state.backstage.length < state.backstageCapacity ? 88 : -30;
  }
  if (card.backstagePerform && bsNeed.need === 0) return card.defId === 'sig_anon_3' ? 52 : 82;
  const isAddScore = Boolean(card.playEffects?.some((e) => e.type === 'add_member_temp_score' || e.type === 'add_member_temp_score_if_red_buffed' || e.type === 'add_member_temp_score_per_backstage_left' || e.type === 'consume_all_backstage_by_id'));
  if (isAddScore) {
    if (card.defId === 'red_nonsense_lit' && state.hand.some((c) => c.costs?.some((k) => k.type === 'discard_other_hand'))) return 36;
    return card.defId === 'red_eject_energy' ? 66 : smart ? 78 : 58;
  }
  return card.playEffects?.some((e) => e.type === 'multiply_member_score') ? (smart ? 56 : 66) : 32;
}

/** 驱动单场战斗从第 1 回合运行至 victory / defeat / retreat */
export function runAutoBattle(
  session: BattleSession,
  skill: BattleBotSkill = 'smart',
): { outcome: 'victory' | 'defeat' | 'retreat'; turnsUsed: number; totalScore: number } {
  while (session.state.phase === 'setup') {
    optimizeStagePositions(session, skill);
    let actions = 0;
    const playedUidsThisTurn = new Set<string>();
    while (session.state.phase === 'setup' && actions < MAX_ACTIONS_PER_TURN) {
      let bestCard: CardInstance | null = null;
      let bestTarget: CardPlayTarget | undefined;
      let bestPrio = 0;
      for (const card of session.state.hand) {
        if (playedUidsThisTurn.has(card.uid)) continue;
        const prio = scoreCardPriority(session.state, card, skill);
        if (prio <= bestPrio) continue;
        const target = buildTargetForCard(session.state, card, skill);
        if (!session.canPlayCard(card.uid, target).ok) continue;
        bestPrio = prio;
        bestCard = card;
        bestTarget = target;
      }
      if (!bestCard) break;
      if (!session.playCard(bestCard.uid, bestTarget, false).ok) break;
      playedUidsThisTurn.add(bestCard.uid);
      actions += 1;
    }
    session.perform();
  }
  return {
    outcome: session.state.phase === 'victory' ? 'victory' : session.state.phase === 'retreat' ? 'retreat' : 'defeat',
    turnsUsed: session.state.turn,
    totalScore: session.state.totalScore,
  };
}
