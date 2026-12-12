/**
 * 战斗 AI 三幕 45 敌人特质应对覆写模块（从 ai-battle-bot.ts 拆分，严守 ≤350 行红线）
 */
import { cardMatchesColor } from './backstage';
import { chooseSmartScryActions, pickCopyHandUid, pickExhaustHandUids } from './ai-battle-bot-v6';
import { isBrewOrCountdownCard, hasCardBrewedOrAdvanced, pickBestCountdownUid } from './card-effects-v61';
import { type BattleBotSkill, estimateHandKeepValue, getMemberScore, isValuableBackstageCard, pickRetrievableBackstageUids } from './ai-battle-bot-stage';
import type { BattleSession } from './battle';
import type { BattleState, CardInstance } from './battle-types';
import { getBackstageCostDelta, isDazhangweiColorLockViolation } from './enemy-traits';
import { hasOverloadProtocolRelic } from './relic-hooks-v6';

export interface TraitScoreContext {
  topIsNervous: boolean;
  bsNeed: { kind: string; need: number };
  wouldSacrificeValuable: boolean;
}

function isCheapFodderCard(c: CardInstance): boolean {
  if (c.unplayable || c.color === 'black' || c.defId === 'gray_scratched_disc') return false;
  if (c.questId || c.countdown || c.brewSpec || c.backstageSupport || c.rarity === 'signature') return false;
  if (c.playEffects?.some((e) => e.type === 'multiply_member_score')) return false;
  if (c.performEffects?.some((e) => e.type === 'perform_team_indep_mult')) return false;
  return (
    c.defId === 'starter_full_play' ||
    c.defId === 'starter_backstage_prep' ||
    c.defId === 'starter_backstage_light' ||
    c.rarity === 'npc_tool' ||
    c.rarity === 'common'
  );
}

function isWeakRedFodder(c: CardInstance): boolean {
  return (
    cardMatchesColor(c.color, 'red') &&
    !c.exhaust &&
    c.rarity !== 'signature' &&
    !c.playEffects?.some((e) => e.type === 'multiply_member_score') &&
    (c.defId === 'starter_full_play' || c.defId === 'red_nonsense_lit' || c.rarity === 'npc_tool' || c.rarity === 'common')
  );
}

function isHighImpactCard(c: CardInstance): boolean {
  return Boolean(
    c.questId ||
      c.rarity === 'signature' ||
      c.rarity === 'rare' ||
      c.backstageSupport ||
      c.playEffects?.some((e) => e.type === 'multiply_member_score') ||
      c.performEffects?.some((e) => e.type === 'perform_team_indep_mult'),
  );
}

function estimateProjectedTurnScore(state: BattleState): number {
  const memberSum = state.members.filter((m) => !m.absent).reduce((s, m) => s + getMemberScore(m), 0);
  const indep = state.teamIndepMults.reduce((acc, m) => acc * m, 1);
  return Math.floor((memberSum + state.turnFlatBonus) * state.teamBaseMult * indep);
}

/** 敌人特质专项优先级覆写（返回 number 表示接管/阻断，undefined 则走通用启发式） */
export function scoreTraitOverride(
  state: BattleState,
  card: CardInstance,
  ctx: TraitScoreContext,
): number | undefined {
  const trait = state.enemy.traitId;
  const es = state.enemyState;
  const { topIsNervous, bsNeed, wouldSacrificeValuable } = ctx;

  // Act 3 卡芙卡：必须优先打出指定牌
  if (trait === 'act3_kafka' && es?.kafkaForcedUid) {
    if (card.uid === es.kafkaForcedUid) return 245;
    if (state.hand.some((c) => c.uid === es.kafkaForcedUid)) return -160;
  }

  // Act 2 芙宁娜：严禁打出禁令色（会生「催债传单」）；防误触
  if (trait === 'act2_furina' && es?.furinaBannedColor && cardMatchesColor(card.color, es.furinaBannedColor)) {
    return -155;
  }

  // Act 3 星神阿哈：避开归零色（除非手牌无其他牌）
  if (trait === 'act3_aha' && es?.ahaZeroColor && card.color === es.ahaZeroColor) {
    const hasNonZero = state.hand.some((c) => !c.unplayable && c.color !== 'black' && c.color !== es.ahaZeroColor);
    if (hasNonZero) return -115;
  }

  // Act 2 大张伟：禁止连续打出 2 张同色牌（彩/白除外）
  if (isDazhangweiColorLockViolation(state, card)) {
    return -150;
  }

  // Act 3 五条悟：前 2 张数值与效果归 0 且禁安可/连击，优先拿最弱垫脚牌骗掉归零
  if (trait === 'act3_gojo' && state.turnCounters.actualCardsPlayed < 2) {
    const cheapPool = state.hand.filter((c) => !wouldSacrificeValuable && isCheapFodderCard(c));
    if (cheapPool.length > 0) {
      if (isCheapFodderCard(card) && !card.exhaust) return 152;
      if (isHighImpactCard(card) || card.exhaust) return -140;
    }
  }

  // Act 2 虎先锋：首红被弹反无效，用弱红垫牌骗反，严防大招红牌当首红
  if (trait === 'act2_tiger' && es && !es.tigerParriedThisTurn && cardMatchesColor(card.color, 'red')) {
    const weakReds = state.hand.filter((c) => isWeakRedFodder(c) && !wouldSacrificeValuable);
    if (weakReds.length > 0) {
      return isWeakRedFodder(card) ? 148 : -135;
    }
    if (isHighImpactCard(card) || card.exhaust) return -125;
  }

  // Act 1 天残地缺：首牌非红/蓝会生「破音」
  if (trait === 'act1_tiancan' && state.turnCounters.actualCardsPlayed === 0) {
    if ((card.color === 'red' || card.color === 'blue' || card.color === 'prism') && !wouldSacrificeValuable) return 210;
    if (state.hand.some((c) => (c.color === 'red' || c.color === 'blue' || c.color === 'prism') && !wouldSacrificeValuable)) {
      return -140;
    }
  }

  // Act 1 蓝蓝路（第4张起扣20）/ Act 3 女武神（第4、5张塞诅咒状态）
  if (trait === 'act1_lanlanlu' || trait === 'act3_malenia') {
    if (state.turnCounters.actualCardsPlayed >= 3) {
      const highImpact =
        card.defId === 'yellow_deep_breath' ||
        card.defId === 'yellow_big_amp' ||
        card.defId.startsWith('sig_tomori_') ||
        isHighImpactCard(card);
      if (!highImpact) return -130;
    } else if (trait === 'act1_lanlanlu') {
      const isPureFiller =
        card.defId === 'starter_backstage_prep' ||
        card.defId === 'npc_tool_prop_box' ||
        card.defId === 'blue_slacking';
      if (isPureFiller) {
        const needsFodderForPayoff =
          state.backstage.length === 0 &&
          state.hand.some((c) => c.uid !== card.uid && (c.backstagePerform || c.backstageSupport));
        if (!needsFodderForPayoff) return -40;
        return 75;
      }
      if (card.defId === 'starter_full_play' || card.defId === 'npc_tool_strum_c') {
        return 42;
      }
    } else if (card.defId === 'starter_full_play' || card.defId === 'npc_tool_strum_c') {
      return 42;
    }
  }

  // Act 1 丁真：每回合首次打黄生「僵直」入底；无清底或解锁手段时非终局略谨慎打普通黄牌
  if (trait === 'act1_dingzhen' && cardMatchesColor(card.color, 'yellow') && !state.turnCounters.enemyYellowFeedbackTriggered) {
    const hasBottomClear = state.hand.some(
      (c) => c.uid !== card.uid && (c.defId === 'blue_bottom_draw' || c.defId === 'blue_deep_tidy' || c.defId === 'yellow_deep_breath' || c.defId === 'blue_stage_sprint'),
    );
    if (!hasBottomClear && !card.backstageSupport && !card.questId && state.turn < state.maxTurns && state.totalScore + 80 < state.targetScore) {
      return -35;
    }
  }

  // Act 1 弗洛洛：奇数回合红牌减半、偶数回合黄牌减半，保住消耗/保留核心牌避开不利回合
  if (trait === 'act1_phrolova') {
    const isOdd = state.turn % 2 === 1;
    if (isOdd && card.color === 'red' && card.exhaust && state.turn < state.maxTurns) return -85;
    if (!isOdd && card.color === 'yellow' && card.retain && state.turn < state.maxTurns) return -75;
  }

  // Act 1 神曼波：第 6 牌强制进演奏，尽量把最后 1 槽留给高收益或筹备牌
  if (trait === 'act1_mambo' && es && es.mamboPlayCount % 6 === 5) {
    if (card.defId === 'starter_backstage_prep' || card.defId === 'npc_tool_prop_box' || card.defId === 'blue_slacking') return 12;
  }

  // Act 2 砂金：第 3 牌起随机弃 1，前两张务必先把顶级牌/非保留牌打出
  if (trait === 'act2_aventurine' && state.turnCounters.actualCardsPlayed < 2) {
    if (isHighImpactCard(card) && !wouldSacrificeValuable) return 142;
  }

  // Act 2 芙莉莲：宝箱怪手牌上限 -2 代价极大，仅在前期手牌已偏少或接近斩杀时才打
  if (trait === 'act2_frieren' && card.defId === 'token_mimic_chest') {
    return state.handLimit <= 6 ? -80 : 18;
  }

  // Act 2 金坷垃三人组：双向资源战（衍生物既加目标分也加 +0.1 基础倍率），无需刻意回避绿状态

  // Act 2 知更鸟：后台空 1 格 +80 目标分，空位多时积极往后台塞牌
  if (trait === 'act2_robin' && state.backstage.length < state.backstageCapacity) {
    if (card.backstageSupport || card.backstagePerform || card.defId === 'starter_backstage_prep' || card.defId === 'yellow_resonance_doubler') {
      return 128;
    }
  }

  // Act 3 迪奥：第 2、4 回合后台时停，避免浪费一次性绿牌/倒计时启动
  if (trait === 'act3_dio' && (state.turn === 2 || state.turn === 4)) {
    if (card.backstagePerform && !card.backstageSupport) return -45;
  }

  // Act 3 芙兰朵露：单回合封顶 1/4 护盾；已稳破本段盾时留住消耗大招和保留爆发牌到下回合
  if (trait === 'act3_flandre' && es?.flandreShieldCap && state.turn < state.maxTurns) {
    const projected = estimateProjectedTurnScore(state);
    if (projected >= es.flandreShieldCap * 1.1 && (card.exhaust || card.retain)) {
      return -110;
    }
  }

  // Act 3 欢愉翻倍色加权（非必避情况）
  if (trait === 'act3_aha' && es?.ahaDoubleColor && card.color === es.ahaDoubleColor) {
    if (wouldSacrificeValuable) return undefined;
    if (state.backstage.some((b) => isValuableBackstageCard(b))) return undefined;
    return undefined; // 让常规分叠加加分处理，不强行覆盖代价检查
  }

  return undefined;
}

export function getBackstageNeed(
  state: BattleState,
  card: CardInstance,
): { kind: 'none' | 'liberate' | 'liberate_bottom' | 'consume' | 'purple'; need: number } {
  if (hasOverloadProtocolRelic(state.relicIds)) return { kind: 'none', need: 0 };
  const skipYellow = card.color === 'yellow' && state.turnCounters.nextYellowSkipBackstageCost;
  const delta = getBackstageCostDelta(state.enemy);
  for (const c of card.costs ?? []) {
    if (c.type === 'liberate_backstage_color' && c.color === 'purple') {
      return { kind: 'purple', need: skipYellow ? 0 : c.count + delta };
    }
    if (c.type === 'liberate_backstage_bottom') {
      return { kind: 'liberate_bottom', need: skipYellow ? 0 : c.count + delta };
    }
    if (c.type === 'liberate_backstage') {
      return { kind: 'liberate', need: skipYellow ? 0 : c.count + delta };
    }
    if (c.type === 'consume_backstage') {
      return { kind: 'consume', need: skipYellow ? 0 : c.count + delta };
    }
  }
  return { kind: 'none', need: 0 };
}

export function wouldSacrificeValuable(state: BattleState, card: CardInstance): boolean {
  const { kind, need } = getBackstageNeed(state, card);
  if (kind === 'liberate_bottom') {
    for (let i = 0; i < need && i < state.backstage.length; i += 1) {
      if (isValuableBackstageCard(state.backstage[state.backstage.length - 1 - i]!)) return true;
    }
    return false;
  }
  if (need <= 0 || kind === 'purple') return false;
  for (let i = 0; i < need && i < state.backstage.length; i += 1) {
    if (isValuableBackstageCard(state.backstage[i]!)) return true;
  }
  return false;
}

export function resolveUnexpectedPendingChoice(session: BattleSession, skill: BattleBotSkill = 'smart'): void {
  const pending = session.state.pendingChoice;
  if (!pending) return;
  if (pending.kind === 'retrieve_backstage_up_to') {
    const uids =
      pending.filterKind === 'brew_or_countdown'
        ? [
            (session.state.backstage.find((c) => isBrewOrCountdownCard(c) && hasCardBrewedOrAdvanced(c)) ??
              session.state.backstage.find(isBrewOrCountdownCard) ??
              session.state.backstage[0])?.uid,
          ].filter((u): u is string => Boolean(u))
        : pickRetrievableBackstageUids(session.state, pending.maxCount);
    session.resolvePendingChoice({
      kind: 'retrieve_backstage_up_to',
      retrieveUids: uids,
    });
  } else if (pending.kind === 'pick_backstage_countdown') {
    const uid = pickBestCountdownUid(session.state) ?? session.state.backstage[0]?.uid;
    if (uid) session.resolvePendingChoice({ kind: 'pick_backstage_countdown', countdownUid: uid });
  } else if (pending.kind === 'distracted_discard' && session.state.hand.length > 0) {
    const sorted = [...session.state.hand].sort(
      (a, b) => estimateHandKeepValue(session.state, a, skill) - estimateHandKeepValue(session.state, b, skill),
    );
    session.resolvePendingChoice({
      kind: 'distracted_discard',
      discardHandUids: sorted.slice(0, pending.count).map((c) => c.uid),
    });
  } else if (pending.kind === 'discard_hand' && session.state.hand.length > 0) {
    session.resolvePendingChoice({
      kind: 'discard_hand',
      discardHandUids: session.state.hand.slice(0, pending.count).map((c) => c.uid),
    });
  } else if (pending.kind === 'put_hand_backstage' && session.state.hand.length > 0) {
    session.resolvePendingChoice({ kind: 'put_hand_backstage', putBackstageHandUid: session.state.hand[0]!.uid });
  } else if (pending.kind === 'grant_retain_hand' && session.state.hand.length > 0) {
    session.resolvePendingChoice({ kind: 'grant_retain_hand', retainHandUid: session.state.hand[0]!.uid });
  } else if (pending.kind === 'bury_hand' && session.state.hand.length > 0) {
    session.resolvePendingChoice({ kind: 'bury_hand', buryHandUid: session.state.hand[0]!.uid });
  } else if (pending.kind === 'scry_backstage') {
    session.resolvePendingChoice({ kind: 'scry_backstage', scryPickIndex: 0 });
  } else if (pending.kind === 'scry_deck') {
    session.resolvePendingChoice({
      kind: 'scry_deck',
      actions: chooseSmartScryActions(
        session.state,
        pending.lookedCards,
        skill,
        estimateHandKeepValue,
        Boolean(pending.thenPlayTopDeckFree),
        pending.allowDestroyColors,
      ),
    });
  } else if (pending.kind === 'exhaust_hand_up_to') {
    session.resolvePendingChoice({
      kind: 'exhaust_hand_up_to',
      exhaustHandUids: pickExhaustHandUids(session.state, undefined, pending.maxCount, skill, estimateHandKeepValue),
    });
  } else if (pending.kind === 'copy_hand_card' && session.state.hand.length > 0) {
    const uid = pickCopyHandUid(session.state, undefined, skill, estimateHandKeepValue) ?? session.state.hand[0]!.uid;
    session.resolvePendingChoice({ kind: 'copy_hand_card', copyHandUid: uid });
  }
}
