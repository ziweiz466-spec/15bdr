/**
 * V5.3 启发式战斗 AI 代理（纯逻辑，零 DOM / Math.random 依赖）
 * D-044 §8.3 出牌排序：
 * 抽到自动打出 → 蓝填充/过牌 → 倒计时/任务/驻场/加速 → 严格先加红再乘红 → 黄卡及优先底部解放紫牌
 */
import { CARD_BY_ID } from '../content/catalog';
import {
  buildTargetForCard,
  estimateHandKeepValue,
  getMemberScore,
  hasPurpleSynergy,
  isValuableBackstageCard,
  optimizeStagePositions,
  pickBestRedTargetSlot,
  type BattleBotSkill,
} from './ai-battle-bot-stage';
import {
  getBackstageNeed,
  resolveUnexpectedPendingChoice,
  scoreTraitOverride,
  wouldSacrificeValuable,
} from './ai-battle-bot-traits';
import type { BattleSession } from './battle';
import type { BattleState, CardInstance, CardPlayTarget } from './battle-types';
import { scoreV6CardPriority } from './ai-battle-bot-v6';
import { evaluateCardStaticValue } from './value-baseline';

export type { BattleBotSkill };

const MAX_ACTIONS_PER_TURN = 28;

export interface BattleBotObserver {
  onBeforePerform?: (state: BattleState) => void;
  onCardPlayed?: (state: BattleState, card: CardInstance) => void;
}

function isSlowStartLocked(state: BattleState): boolean {
  return state.enemy.traitId === 'act1_nyanpasu' && state.turn === 1;
}

function countTopFodder(state: BattleState): number {
  let n = 0;
  for (const c of state.backstage) {
    if (isValuableBackstageCard(c)) break;
    n += 1;
  }
  return n;
}

function getStaticTieBreak(card: CardInstance): number {
  const def = CARD_BY_ID.get(card.defId);
  if (!def) return 0;
  const val = evaluateCardStaticValue(def, 1).netValue;
  return Math.max(-3, Math.min(4, Number((val * 0.12).toFixed(2))));
}

const PURE_BLUE_FILLER_IDS = new Set([
  'starter_backstage_prep',
  'blue_slacking',
  'npc_tool_prop_box',
  'npc_tool_freeze_shot',
]);

const ADDITIVE_RED_EFFECT_TYPES = new Set([
  'add_member_temp_score', 'add_member_perm_score', 'add_member_temp_score_if_locked',
  'add_member_temp_score_if_red_buffed', 'conditional_add_member_temp_score',
  'add_member_temp_score_per_backstage_left', 'add_member_temp_score_per_backstage_color',
  'add_member_temp_score_per_exhaust_id', 'add_member_temp_score_center_and_self',
  'add_member_score_per_missing_hand', 'consume_all_backstage_by_id',
  'equalize_center_trio', 'discard_all_hand_bonus', 'generate_card_to_hand',
]);

function isPureBlueFiller(card: CardInstance): boolean {
  return PURE_BLUE_FILLER_IDS.has(card.defId);
}

function hasAnyMultiplyEffect(card: CardInstance): boolean {
  return Boolean(
    card.playEffects?.some(
      (e) =>
        e.type === 'multiply_member_score' ||
        e.type === 'conditional_multiply_member_score' ||
        e.type === 'multiply_center_and_flanks' ||
        e.type === 'multiply_member_score_per_exhaust',
    ),
  );
}

function isAdditiveRedCard(card: CardInstance): boolean {
  if (hasAnyMultiplyEffect(card)) return false;
  if (card.defId === 'token_matcha_parfait' || card.defId === 'token_strawberry_cake') return true;
  return Boolean(
    card.playEffects?.some(
      (e) => ADDITIVE_RED_EFFECT_TYPES.has(e.type) || (e.type === 'consume_all_backstage_by_colors' && e.perCardMode === 'member_temp_score'),
    ),
  );
}

/** 计算当前手牌打出优先级（D-044 §8.3 排序；负值表示故意留手） */
export function scoreCardPriority(state: BattleState, card: CardInstance, skill: BattleBotSkill): number {
  const smart = skill !== 'casual';
  const slowLocked = isSlowStartLocked(state);
  const topFodder = countTopFodder(state);
  const topIsNervous = state.backstage[0]?.defId === 'status_nervous';
  const bsNeed = getBackstageNeed(state, card);
  const sacrificeValuable = wouldSacrificeValuable(state, card);

  if (smart && sacrificeValuable) return -120;
  if (smart) {
    const traitPrio = scoreTraitOverride(state, card, { topIsNervous, bsNeed, wouldSacrificeValuable: sacrificeValuable });
    if (traitPrio !== undefined) return traitPrio;
  }

  // 0. 抽到自动打出（若仍在手中则最高优先）
  if (card.autoPlayOnDraw) return 200;

  const isPureMultPerform =
    Boolean(card.backstagePerform) &&
    !card.backstageSupport &&
    Boolean(card.performEffects?.every((e) => e.type !== 'perform_flat_score')) &&
    !card.playEffects?.some((e) => e.type === 'add_member_temp_score' || e.type === 'equalize_center_trio');
  if (smart && slowLocked && isPureMultPerform) return -100;
  if (smart && slowLocked && card.exhaust && hasAnyMultiplyEffect(card)) return -95;

  const sameColorPenalty =
    smart && state.enemy.traitId === 'act1_xuewang' && state.turnCounters.colorStreakColor === card.color ? -24 : 0;
  const staticTie = getStaticTieBreak(card);
  const v6Prio = scoreV6CardPriority(
    state,
    card,
    skill,
    { topFodder, bsNeed, sameColorPenalty, staticTie },
    estimateHandKeepValue,
  );
  if (v6Prio !== undefined) return v6Prio;
  const bottomIsPurple = state.backstage[state.backstage.length - 1]?.color === 'purple';
  const purpleSynergy = hasPurpleSynergy(state);
  const hasPurpleInBackstage = state.backstage.some((b) => b.color === 'purple');

  // 特殊条件卡保留判断
  if (card.defId === 'yellow_deep_breath' && !hasPurpleInBackstage) return -65;
  if (card.defId === 'blue_tank_pressure') {
    const hasClear = state.hand.some(
      (c) => c.uid !== card.uid && (c.defId === 'yellow_deep_breath' || c.defId === 'blue_deep_tidy' || c.defId === 'blue_bottom_draw'),
    );
    if (smart && !hasClear && !purpleSynergy && !state.relicIds.includes('relic_earplugs')) return -60;
    return state.backstage.length >= state.backstageCapacity ? -40 : 140 + sameColorPenalty;
  }
  const pebbleCount = state.backstage.filter((b) => b.defId === 'token_pebble').length;
  if (smart && card.defId.startsWith('sig_tomori_')) {
    if (pebbleCount === 0) return -80;
    const nearEnd = state.turn >= 6 || state.turn >= state.maxTurns;
    if (!nearEnd && pebbleCount < 2 && state.totalScore + 180 < state.targetScore) return -40;
  }
  if (card.defId === 'sig_soyo_1' || card.defId === 'blue_tape_swap') {
    if (smart && state.backstage[0] && isValuableBackstageCard(state.backstage[0]!)) return -80;
    return 138 + sameColorPenalty;
  }
  if (card.defId === 'sig_soyo_3') {
    return state.backstage.some(isValuableBackstageCard) ? -70 : state.backstage.length >= 2 ? 142 : -30;
  }

  // 1. 蓝填充 / 过牌（含优先底部解放/消耗紫牌）
  if (card.defId === 'blue_bottom_draw') {
    return (bottomIsPurple && !purpleSynergy ? 166 : 146) + sameColorPenalty;
  }
  if (card.defId === 'blue_deep_tidy') {
    const tailHasPurple = state.backstage.slice(-2).some((c) => c.color === 'purple');
    const tailValuable = state.backstage.slice(-2).some(isValuableBackstageCard);
    if (tailValuable && !tailHasPurple) return -90;
    return (tailHasPurple && !purpleSynergy ? 168 : 144) + sameColorPenalty;
  }
  if (isPureBlueFiller(card)) {
    if (state.backstage.length >= state.backstageCapacity) return -30;
    const hasEngineToPlace = state.hand.some(
      (c) =>
        c.uid !== card.uid &&
        (c.backstageSupport || c.questId || (typeof c.countdown === 'number' && c.countdown > 0)) &&
        getBackstageNeed(state, c).need === 0,
    );
    if (smart && hasEngineToPlace && state.backstage.length >= state.backstageCapacity - 1) {
      return 35 + sameColorPenalty;
    }
    const hasStarvedCostCard = state.hand.some(
      (c) => c.uid !== card.uid && getBackstageNeed(state, c).need > topFodder,
    );
    return (hasStarvedCostCard ? 162 : 148) + sameColorPenalty;
  }
  if (card.defId === 'blue_beat_fast_forward') {
    const unplayedCountdownInHand = state.hand.some(
      (c) => c.uid !== card.uid && typeof c.countdown === 'number' && c.countdown > 0,
    );
    if (unplayedCountdownInHand) return 112 + sameColorPenalty;
    const hasCountdownInBackstage = state.backstage.some((c) => typeof c.countdown === 'number' && c.countdown > 0);
    return (hasCountdownInBackstage ? 150 : 136) + sameColorPenalty;
  }
  if (card.color === 'blue' && !card.questId && !card.countdown && !card.backstageSupport) {
    if (bsNeed.need > 0 && topFodder < bsNeed.need) return -60;
    if (card.defId === 'blue_pay_to_win' && state.hand.length > 5) return 52;
    if ((card.defId === 'npc_tool_borrow_pick' || card.defId === 'blue_lyrics_sticky') && smart && state.enemy.traitId === 'act1_leijun' && state.hand.length >= 4) {
      return 110;
    }
    return 146 + (topIsNervous ? 6 : 0) + staticTie + sameColorPenalty;
  }
  if (card.color === 'prism' && !card.questId && !card.countdown && !card.backstageSupport && card.playEffects?.some((e) => e.type === 'draw_cards')) {
    return 138 + staticTie + sameColorPenalty;
  }

  // 2. 倒计时 / 任务 / 驻场 / 加速
  if (card.questId) {
    return (bsNeed.need > 0 && topFodder < bsNeed.need ? -60 : 128) + sameColorPenalty;
  }
  if (typeof card.countdown === 'number' && card.countdown > 0) {
    return (bsNeed.need > 0 && topFodder < bsNeed.need ? -60 : 122) + sameColorPenalty;
  }
  if (card.brewSpec?.triggers?.length && (card.brewTurns ?? 0) === 0 && !card.handBrewPerTurn) return (bsNeed.need > 0 && topFodder < bsNeed.need ? -60 : 126) + sameColorPenalty;
  if (card.backstageSupport) return (bsNeed.need > 0 && topFodder < bsNeed.need ? -60 : 118) + staticTie + sameColorPenalty;

  // 3. 严格先加红再乘红
  if (isAdditiveRedCard(card)) {
    if (card.defId === 'red_nonsense_lit' && state.hand.some((c) => c.costs?.some((k) => k.type === 'discard_other_hand'))) {
      return 34;
    }
    if (smart && (card.defId === 'starter_full_play' || card.defId === 'npc_tool_strum_c')) {
      const wouldStarveMultDiscard = state.hand.some(
        (c) =>
          c.uid !== card.uid &&
          hasAnyMultiplyEffect(c) &&
          (c.costs?.find((k) => k.type === 'discard_other_hand')?.count ?? 0) >= state.hand.length - 1,
      );
      if (wouldStarveMultDiscard) return 58;
    }
    return (card.defId === 'red_eject_energy' ? 84 : 90) + staticTie + sameColorPenalty;
  }
  if (hasAnyMultiplyEffect(card)) {
    if (smart) {
      const discardCost = card.costs?.find((c) => c.type === 'discard_other_hand');
      if (discardCost && discardCost.count > 0) {
        const others = state.hand
          .filter((c) => c.uid !== card.uid)
          .sort((a, b) => estimateHandKeepValue(state, a, skill) - estimateHandKeepValue(state, b, skill));
        if (others.length >= discardCost.count) {
          const fodder = others.slice(0, discardCost.count);
          const fodderCost = fodder.reduce((s, c) => s + Math.max(0, estimateHandKeepValue(state, c, skill)), 0);
          const multEff = card.playEffects?.find(
            (e) => e.type === 'multiply_member_score' || e.type === 'multiply_center_and_flanks',
          );
          const factor =
            multEff && (multEff.type === 'multiply_member_score' || multEff.type === 'multiply_center_and_flanks')
              ? multEff.factor
              : 1.25;
          const isFlankMult = multEff?.type === 'multiply_center_and_flanks';
          const targetSlot = pickBestRedTargetSlot(state, card, skill);
          const targetScore = isFlankMult
            ? getMemberScore(state.members[1]!) + getMemberScore(state.members[3]!)
            : getMemberScore(state.members[targetSlot] ?? state.members[0]!);
          const discardPassiveBonus = state.members.reduce((sum, m) => {
            if (m.absent) return sum;
            if (m.defId === 'member_momoka' || m.defId === 'member_nyamu' || m.defId === 'member_ryo') {
              return sum + discardCost.count * 4;
            }
            return sum;
          }, 0);
          const approxGain = targetScore * (factor - 1) + discardPassiveBonus;
          // 仅当弃牌代价极低（废牌/弃牌联动）或乘算收益高于烧掉最弱手牌价值时才打出
          if (fodderCost > 0 && approxGain < Math.min(5, fodderCost * 0.45)) {
            return -45;
          }
        }
      }
    }
    return 66 + staticTie + sameColorPenalty;
  }

  // 4. 黄卡及优先底部解放紫牌（含燃尽安可全队独立倍率终结技）
  if (card.defId === 'red_burnout_encore') {
    const fuels = state.backstage.filter((c) => c.color === 'green' || c.color === 'white').length;
    return fuels > 0 ? 54 + Math.min(20, fuels * 4) + sameColorPenalty : -35;
  }
  if (card.defId === 'yellow_deep_breath') {
    return (hasPurpleInBackstage ? 59 : -65) + sameColorPenalty;
  }
  if (card.color === 'yellow' || card.backstagePerform) {
    if (bsNeed.need > 0 && topFodder < bsNeed.need) return -60;
    let base = 48 + (topIsNervous ? 6 : 0) + staticTie + sameColorPenalty;
    if (smart && state.enemy.traitId === 'act1_phrolova' && state.turn % 2 === 0 && card.color === 'yellow' && !card.backstageSupport) {
      base -= 16;
    }
    if (card.performEffects?.some((e) => e.type === 'perform_team_indep_mult')) base += 4;
    return base;
  }

  return 32 + staticTie + sameColorPenalty;
}

/** 驱动单场战斗从第 1 回合运行至 victory / defeat / retreat */
export function runAutoBattle(
  session: BattleSession,
  skill: BattleBotSkill = 'smart',
  observer?: BattleBotObserver,
): { outcome: 'victory' | 'defeat' | 'retreat'; turnsUsed: number; totalScore: number; scoreAtTurn6: number } {
  let scoreAtTurn6 = 0;
  while (session.state.phase === 'setup') {
    let pcGuard = 0;
    while (session.state.pendingChoice && pcGuard++ < 8) resolveUnexpectedPendingChoice(session, skill);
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
      let postGuard = 0;
      while (session.state.pendingChoice && postGuard++ < 8) resolveUnexpectedPendingChoice(session, skill);
      if (bestCard.defId === 'blue_stage_sprint' || bestCard.playEffects?.some((e) => e.type === 'unlock_and_move_members')) {
        optimizeStagePositions(session, skill);
      }
      observer?.onCardPlayed?.(session.state, bestCard);
      playedUidsThisTurn.add(bestCard.uid);
      actions += 1;
      if (session.state.enemyState?.forceEndTurnPending) break;
    }
    observer?.onBeforePerform?.(session.state);
    const turnBefore = session.state.turn;
    const perf = session.perform();
    if (turnBefore <= 6) scoreAtTurn6 = perf.newTotalScore;
  }
  return {
    outcome: session.state.phase === 'victory' ? 'victory' : session.state.phase === 'retreat' ? 'retreat' : 'defeat',
    turnsUsed: session.state.turn,
    totalScore: session.state.totalScore,
    scoreAtTurn6,
  };
}
