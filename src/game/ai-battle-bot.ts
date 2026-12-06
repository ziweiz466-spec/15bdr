/**
 * V4.5 启发式战斗 AI 代理（纯逻辑，零 DOM / Math.random 依赖）
 * 用于千局批量模拟校准：体现站位调整、先加再乘、后台存费与防慢热/防星探聚光灯等真实玩家策略。
 */
import type { BattleSession } from './battle';
import type { BattleState, CardInstance, CardPlayTarget, MemberSlot } from './battle-types';

export type BattleBotSkill = 'casual' | 'smart';

const MAX_ACTIONS_PER_TURN = 24;

function isSlowStartLocked(state: BattleState): boolean {
  return state.enemy.traitId === 'slow_start' && state.turn <= 2;
}

function isBiasedSpotlight(state: BattleState): boolean {
  return state.enemy.traitId === 'biased_spotlight';
}

function getMemberScore(m: MemberSlot): number {
  return Math.max(0, m.baseScore + m.permBonus + m.tempBonus);
}

/** 根据队伍 LV、特质与手牌协同调整操作阶段站位 */
function optimizeStagePositions(session: BattleSession, skill: BattleBotSkill): void {
  if (skill === 'casual') return;
  const { state } = session;
  const members = state.members;

  // 1. 若爱音 LV1+ 或手牌有爱慕虚荣，将爱音换到 3 号位（index 2）
  const anonIdx = members.findIndex((m) => m.defId === 'member_anon');
  const anon = anonIdx >= 0 ? members[anonIdx] : undefined;
  const wantAnonCenter =
    Boolean(anon && (anon.level >= 1 || state.hand.some((c) => c.defId === 'mygo_anon_vanity')));
  if (wantAnonCenter && anonIdx >= 0 && anonIdx !== 2 && !members[anonIdx]!.locked && !members[2]!.locked) {
    session.swapMembers(anonIdx, 2);
  }

  // 2. 若面对星探偏见聚光灯（3 号位禁红牌），确保当前核心高分输出不在 3 号位
  if (isBiasedSpotlight(state)) {
    const center = members[2]!;
    if (!center.locked && center.defId !== 'member_anon') {
      const swapTarget = members.findIndex(
        (m, idx) => idx !== 2 && !m.locked && (m.defId === 'member_anon' || getMemberScore(m) < getMemberScore(center)),
      );
      if (swapTarget >= 0) session.swapMembers(2, swapTarget);
    }
  }

  // 3. 若爱音在 3 号位且已 LV1+，尽量把最高输出（要乐奈/高松灯）摆到 2 号位(idx 1)与 4 号位(idx 3)
  if (members[2]?.defId === 'member_anon' && members[2].level >= 1) {
    const flanks = [1, 3];
    for (const flankIdx of flanks) {
      if (members[flankIdx]?.locked) continue;
      let bestOutsideIdx = -1;
      let bestScore = getMemberScore(members[flankIdx]!);
      for (const idx of [0, 4]) {
        const cand = members[idx]!;
        if (cand.locked || cand.defId === 'member_anon') continue;
        const val = getMemberScore(cand) + (cand.defId === 'member_rana' ? 5 : cand.defId === 'member_tomori' ? 3 : 0);
        if (val > bestScore) {
          bestScore = val;
          bestOutsideIdx = idx;
        }
      }
      if (bestOutsideIdx >= 0) {
        session.swapMembers(flankIdx, bestOutsideIdx);
      }
    }
  }

  // 4. 若面对「资本对赌制作人」偶数回合（2/4号位减半），将高分输出移出 2/4 号位
  if (state.enemy.traitId === 'capital_kpi' && state.turn % 2 === 0) {
    for (const badIdx of [1, 3]) {
      if (members[badIdx]?.locked) continue;
      let swapIdx = -1;
      let lowest = getMemberScore(members[badIdx]!);
      for (const safeIdx of [0, 2, 4]) {
        const cand = members[safeIdx]!;
        if (!cand.locked && getMemberScore(cand) < lowest) {
          lowest = getMemberScore(cand);
          swapIdx = safeIdx;
        }
      }
      if (swapIdx >= 0) session.swapMembers(badIdx, swapIdx);
    }
  }
}

/** 选出红牌最值得喂分/乘算的角色站位索引 */
function pickBestRedTargetSlot(state: BattleState, card: CardInstance, skill: BattleBotSkill): number {
  const forbiddenCenter = isBiasedSpotlight(state);
  const candidates = state.members
    .map((m, idx) => ({ m, idx }))
    .filter(({ m, idx }) => !m.absent && !(forbiddenCenter && idx === 2));
  if (candidates.length === 0) return 0;
  if (skill === 'casual') return candidates[0]!.idx;

  const hasParfaitInHand = state.hand.some((c) => c.defId === 'token_matcha_parfait');
  const anonCenterLv =
    state.members[2]?.defId === 'member_anon' ? state.members[2].level : 0;
  const isMultiplier = Boolean(
    card.playEffects?.some((e) => e.type === 'multiply_member_score' || e.type === 'conditional_multiply_member_score'),
  );

  let best = candidates[0]!;
  let bestVal = -Infinity;
  for (const item of candidates) {
    let val = getMemberScore(item.m);
    if (!isMultiplier && hasParfaitInHand && item.m.defId === 'member_rana') val += 30;
    if (anonCenterLv >= 1 && (item.idx === 1 || item.idx === 3)) val += anonCenterLv >= 3 ? 25 : 12;
    if (item.m.defId === 'member_tomori' && state.hand.some((c) => c.defId === 'mygo_tomori_poem')) val += 18;
    if (val > bestVal) {
      bestVal = val;
      best = item;
    }
  }
  return best.idx;
}

/** 评估一张手牌作为弃牌/投入后台“祭品”的保留价值（越低越适合被弃掉） */
function estimateHandKeepValue(state: BattleState, card: CardInstance, skill: BattleBotSkill): number {
  if (skill === 'casual') return card.rarity === 'rare' ? 30 : 10;
  // 被弃置时有正收益的卡最优先被弃
  if (card.onDiscarded && card.onDiscarded.length > 0) return -50;
  // 本回合无法打出的纯卡手牌优先当祭品
  if (card.defId === 'mygo_soyo_tea_invite' && state.backstage.length === 0) return -10;
  if (card.defId === 'yellow_deep_breath' && !state.backstage.some((b) => b.color === 'purple')) return -15;
  if (card.defId === 'starter_full_play') return 8;
  if (card.defId === 'token_matcha_parfait') return 70;
  if (card.playEffects?.some((e) => e.type === 'multiply_member_score')) return 85;
  if (card.performEffects?.some((e) => e.type === 'perform_team_indep_mult')) return 80;
  if (card.backstageSupport) return 75;
  if (card.color === 'yellow') return 45;
  if (card.color === 'blue') return 35;
  return 25;
}

function buildTargetForCard(state: BattleState, card: CardInstance, skill: BattleBotSkill): CardPlayTarget | undefined {
  const target: CardPlayTarget = {};
  let hasAny = false;

  if (card.requiresTarget) {
    target.memberSlot = pickBestRedTargetSlot(state, card, skill);
    hasAny = true;
  }

  const discardCost = card.costs?.find((c) => c.type === 'discard_other_hand');
  if (discardCost && discardCost.count > 0) {
    const others = state.hand
      .filter((c) => c.uid !== card.uid)
      .sort((a, b) => estimateHandKeepValue(state, a, skill) - estimateHandKeepValue(state, b, skill));
    if (others.length < discardCost.count) return undefined;
    if (discardCost.count === 1) {
      target.discardHandUid = others[0]!.uid;
    } else {
      target.preCostDiscardUids = others.slice(0, discardCost.count).map((c) => c.uid);
    }
    hasAny = true;
  }

  const putHandEff = card.playEffects?.find((e) => e.type === 'put_hand_card_backstage');
  if (putHandEff) {
    const others = state.hand
      .filter((c) => c.uid !== card.uid)
      .sort((a, b) => estimateHandKeepValue(state, a, skill) - estimateHandKeepValue(state, b, skill));
    if (others.length > 0) {
      target.putBackstageHandUid = others[0]!.uid;
      hasAny = true;
    }
  }

  const retainEff = card.playEffects?.find((e) => e.type === 'grant_retain_hand');
  if (retainEff) {
    const others = state.hand
      .filter((c) => c.uid !== card.uid && !c.retain)
      .sort((a, b) => estimateHandKeepValue(state, b, skill) - estimateHandKeepValue(state, a, skill));
    if (others.length > 0) {
      target.retainHandUid = others[0]!.uid;
      hasAny = true;
    }
  }

  return hasAny ? target : undefined;
}

/** 计算当前手牌打出优先级（负值表示本回合故意保留不打） */
function scoreCardPriority(state: BattleState, card: CardInstance, skill: BattleBotSkill): number {
  const slowLocked = isSlowStartLocked(state);
  const isPureMultPerform =
    Boolean(card.backstagePerform) &&
    !card.backstageSupport &&
    Boolean(card.performEffects?.every((e) => e.type !== 'perform_flat_score' && e.type !== 'perform_rule_dual_center'));

  // 智能玩家在冷场观众第 1-2 回合不浪费纯倍率一次性黄牌
  if (skill === 'smart' && slowLocked && isPureMultPerform) {
    return -100;
  }

  // 小石头留到数量 ≥2 或最后回合再一口气引爆
  const pebbleCount = state.backstage.filter((b) => b.defId === 'token_pebble').length;
  if (
    skill === 'smart' &&
    (card.defId === 'mygo_tomori_torn_lyrics' ||
      card.defId === 'mygo_tomori_weirdo' ||
      card.defId === 'mygo_tomori_poem')
  ) {
    if (pebbleCount === 0) return -80;
    if (pebbleCount < 2 && state.turn < state.maxTurns && state.totalScore + 180 < state.targetScore) return -40;
  }

  // 避免「红茶招待」拿回刚放进去的后台装备/筹备打死循环
  if (card.defId === 'mygo_soyo_tea_invite') {
    const top = state.backstage[state.backstage.length - 1];
    if (!top || top.backstageSupport || top.backstagePerform) return -60;
    const soyoLv = state.members.find((m) => m.defId === 'member_soyo')?.level ?? 0;
    return soyoLv >= 1 ? 35 : -20;
  }
  if (card.defId === 'mygo_soyo_gentle_reminder') {
    const top = state.backstage[state.backstage.length - 1];
    if (!top || top.backstageSupport || top.backstagePerform) return -60;
    return 32;
  }

  // 1. 规则改写 / 过牌 / 生成资源（最先打出，打开手牌选择面）
  if (card.defId === 'mygo_taki_max_bpm' || card.defId === 'mygo_anon_pink_guitar') return 120;
  if (card.defId === 'blue_pay_to_win' && state.hand.length <= 5) return 115;
  if (card.playEffects?.some((e) => e.type === 'generate_card_to_hand' || e.type === 'generate_token_backstage')) {
    return 108;
  }
  if (card.playEffects?.some((e) => e.type === 'draw_cards' && e.count >= 2)) {
    // 抽 2-3 张牌优先
    return card.defId === 'blue_tank_pressure' && state.backstage.length >= state.backstageCapacity ? -30 : 104;
  }
  if (card.defId === 'red_full_momentum') return 100;

  // 2. 存费蓝牌（筹备后台，为黄牌铺路）
  if (
    card.defId === 'starter_backstage_prep' ||
    card.defId === 'blue_empty_promise' ||
    card.defId === 'blue_slacking'
  ) {
    return 95;
  }
  if (card.defId === 'blue_backdoor') {
    return state.hand.length >= 2 && state.backstage.length < state.backstageCapacity ? 82 : -30;
  }

  // 3. 后台常驻支援黄牌（越早挂上收益越高）
  if (card.backstageSupport) return 90;

  // 4. 先加分红牌（必须在乘算红牌前打出）
  const isAddScore = Boolean(
    card.playEffects?.some(
      (e) =>
        e.type === 'add_member_temp_score' ||
        e.type === 'conditional_add_member_temp_score' ||
        e.type === 'add_member_temp_score_per_backstage_left' ||
        e.type === 'add_member_temp_score_per_exhaust_id' ||
        (e.type === 'consume_all_backstage_by_id' && e.perCardMode !== 'member_multiply'),
    ),
  );
  if (isAddScore) {
    if (card.defId === 'red_nonsense_lit' && state.hand.some((c) => c.costs?.some((k) => k.type === 'discard_other_hand'))) {
      return 38; // 尽量留给弃牌牌当燃料
    }
    return skill === 'smart' ? 78 : 60;
  }

  // 5. 乘算红牌（严格排在加分红牌之后！）
  const isMultScore = Boolean(
    card.playEffects?.some(
      (e) =>
        e.type === 'multiply_member_score' ||
        e.type === 'conditional_multiply_member_score' ||
        (e.type === 'consume_all_backstage_by_id' && e.perCardMode === 'member_multiply'),
    ),
  );
  if (isMultScore) {
    if (card.defId === 'mygo_taki_leave_her_alone' && state.turnCounters.cardsPlayed < 6) return -25;
    if (card.defId === 'red_headbang' && skill === 'smart' && state.turn <= 2 && isSlowStartLocked(state)) return -20;
    return skill === 'smart' ? 55 : 65; // casual 会先乘后加，smart 严格先加再乘
  }

  // 6. 一次性后台演出黄牌（按乘区强度降序）
  if (card.backstagePerform) {
    if (card.performEffects?.some((e) => e.type === 'perform_team_indep_mult')) return 48;
    if (card.defId === 'yellow_deep_breath' || card.defId === 'mygo_anon_vanity') return 46;
    if (card.defId === 'yellow_full_mic' || card.defId === 'yellow_crowd_call') return 42;
    return 38;
  }

  if (card.defId === 'mygo_rana_parfait_buffet') {
    return state.hand.length >= 3 ? 62 : -20;
  }

  return 30;
}

/** 驱动单场战斗从第 1 回合运行至 victory 或 defeat */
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
      const res = session.playCard(bestCard.uid, bestTarget, false);
      if (!res.ok) break;
      playedUidsThisTurn.add(bestCard.uid);
      actions += 1;
    }

    session.perform();
  }

  return {
    outcome:
      session.state.phase === 'victory'
        ? 'victory'
        : session.state.phase === 'retreat'
          ? 'retreat'
          : 'defeat',
    turnsUsed: session.state.turn,
    totalScore: session.state.totalScore,
  };
}
