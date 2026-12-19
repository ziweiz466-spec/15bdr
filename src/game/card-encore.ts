/**
 * V6.5 定向额外结算引擎（超载零帧踏板 / 虹夏 3★ 本回合双倍打出）、【复制】原语与状态「僵直」逻辑
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import { CARD_BY_ID } from '../content/catalog';
import type { CardColor } from '../content/types';
import type { MultiStreamRng } from '../core/rng';
import { cardMatchesColor } from './backstage';
import { createCardInstance, type InteractiveHooks } from './battle-interactive';
import { applyHoloCraftBackstage, buildCardEffectContext, getCardPlayCountWeight, syncBattleHandLimit } from './battle-play';
import { syncNegativeBackstageQuests } from './battle-purple-mechanics';
import type { BattleState, CardInstance, CardPlayTarget } from './battle-types';
import { advanceBurstCountdownsByTrigger, hasCountdownPerformEffects, removeImmediateBurstCountdownCard, triggerBrewEvent } from './brew-countdown-v65';
import { applyCardPlayEffect } from './card-effects';
import { activateCountdownZeroTurn, countBackstageDistinctColors, getBrewedEffectValue, isTeamLockImmuneBySupport } from './card-keywords';
import { recordCardPlayedAgainstCurses } from './card-auras-v61';
import { getCardCraftTriggerBonus } from './crafts';
import {
  applyEnemyCardPlayedTrait,
  applyEnemyDiscardOrExhaustTrait,
  type EnemyTraitHooks,
  getCardFlatPerformScoreFactor,
  getCardMultGainFactor,
} from './enemy-traits';
import { type MemberPassiveHooks, onMemberPassivesCardPlayed } from './member-passives';
import { onExpPassivesWhiteTriggered } from './member-passives-exp';
import { getQuestPerfectComboBaseMult, isPurpleInverted, recordCardPlayedForQuests, syncBattleQuests } from './quest-engine';
import { notifyBackstageLeave, onRelicsCardPlayed } from './relics';
import { hasFirstCardEchoRelic, onRelicCardExhausted } from './relic-hooks-extra';
import { onRelicFirstColorChainBuffAndDraw } from './relic-hooks-v65';

export const STIFF_STATUS_ID = 'status_stiff';

/** 判断卡牌是否带有需要【解放】或【消耗后台】的前置代价 */
export function cardHasBackstagePaidCost(card: Pick<CardInstance, 'costs'>): boolean {
  return Boolean(
    card.costs?.some(
      (c) =>
        c.type === 'liberate_backstage' ||
        c.type === 'liberate_backstage_bottom' ||
        c.type === 'liberate_backstage_color' ||
        c.type === 'consume_backstage' ||
        c.type === 'consume_backstage_color',
    ),
  );
}

/** 判定本牌是否触发【顺色连击】（上一张打出的牌与本牌同色，彩牌视为任意色） */
export function isColorChainMatch(prevColor: CardColor | undefined, cardColor: CardColor): boolean {
  if (!prevColor) return false;
  return cardColor === prevColor || cardColor === 'prism' || prevColor === 'prism';
}

/**
 * 统计卡牌本次打出时额外重放的次数（V6.5 已移除「共振」与泛用安可链）：
 * 1. 虹夏 3★【繁星之梦】本回合下次打出该牌效果结算 2 次（card.doubleNextPlay）
 * 2. 超载零帧踏板（每回合打出的第 1 张非状态牌效果结算 2 次）
 */
export function resolveCardPlayEncoreCount(
  state: BattleState,
  card: CardInstance,
  consumeEffects = true,
  _leaveHooks?: { drawCards?: (n: number) => void; pickRandomIndex?: (len: number) => number },
): number {
  if (card.zeroedByEnemy || (state.enemy.traitId === 'act3_gojo' && state.turnCounters.actualCardsPlayed < 1)) {
    return 0;
  }
  let count = 0;
  if (card.doubleNextPlay) {
    count += 1;
    if (consumeEffects) card.doubleNextPlay = false;
  }
  const isNonStatus = card.rarity !== 'status' && card.color !== 'green' && card.color !== 'purple';
  if (isNonStatus && !state.turnCounters.firstCardEchoUsed && hasFirstCardEchoRelic(state.relicIds)) {
    count += 1;
    if (consumeEffects) state.turnCounters.firstCardEchoUsed = true;
  }
  return count;
}

/** 按指定次数重放卡牌效果（【安可 N】：不重复支付前置代价，依赖代价数量的牌空放 0 收益，不重复入后台） */
export function executeCardEncoreReplays(
  state: BattleState,
  rng: MultiStreamRng,
  hooks: InteractiveHooks,
  card: CardInstance,
  target: CardPlayTarget | undefined,
  encoreCount: number,
  playTopDeckFreeFn: (nextDepth: number) => CardInstance | null,
  onGoldDelta?: (delta: number) => void,
): void {
  if (encoreCount <= 0) return;
  const savedCostColors = state.turnCounters.lastCostLiberatedColors;
  state.turnCounters.lastCostLiberatedColors = [];
  try {
    for (let i = 0; i < encoreCount; i += 1) {
      const replayCtx = buildCardEffectContext(state, rng, hooks, card, playTopDeckFreeFn, [], 0, onGoldDelta);
      for (const eff of card.playEffects ?? []) {
        if (eff.type === 'put_self_backstage') continue;
        applyCardPlayEffect(state, card, eff, replayCtx, target);
      }
      if (card.backstagePerform && state.backstage.some((c) => c.uid === card.uid)) {
        triggerCardPerformEffectsImmediately(state, card);
      }
    }
  } finally {
    state.turnCounters.lastCostLiberatedColors = savedCostColors;
  }
}

/** 【复制】原语：克隆一张战斗卡牌实例，生成的临时牌默认自带【消耗】 */
export function cloneCardInstance(
  source: CardInstance,
  options?: { grantExhaust?: boolean },
): CardInstance {
  const baseDef = CARD_BY_ID.get(source.defId);
  const copy = baseDef
    ? createCardInstance(baseDef, source.stacks)
    : createCardInstance(
        {
          id: source.defId,
          name: source.name,
          color: source.color,
          rarity: source.rarity,
          text: source.text,
          tooltip: source.tooltip,
          keywords: [...source.keywords],
          requiresTarget: source.requiresTarget,
          retain: source.retain,
          innate: source.innate,
          exhaust: source.exhaust,
          backstageSupport: source.backstageSupport,
          backstagePerform: source.backstagePerform,
          destroyOnLeaveBackstage: source.destroyOnLeaveBackstage,
          unplayable: source.unplayable,
          autoPlayOnDraw: source.autoPlayOnDraw,
          playCountValue: source.playCountValue,
          backstageTrigger: source.backstageTrigger,
          costs: source.costs,
          playEffects: source.playEffects,
          onDiscarded: source.onDiscarded,
          performEffects: source.performEffects,
          initialCountdown: source.initialCountdown,
          countdownEffects: source.countdownEffects,
          brewSpec: source.brewSpec,
          handBrewPerTurn: source.handBrewPerTurn,
          supportAura: source.supportAura,
          questId: source.questId,
          negativeQuest: source.negativeQuest,
        },
        source.stacks,
      );
  copy.craft = source.craft;
  copy.permBonusScore = source.permBonusScore;
  copy.brewBonus = source.brewBonus;
  copy.valueMultiplier = source.valueMultiplier;
  copy.encoreBonus = source.encoreBonus;
  copy.retain = source.retain;
  copy.keywords = [...source.keywords];
  copy.runCardUid = undefined;
  copy.isCopiedTemp = true;
  if (options?.grantExhaust !== false) {
    copy.exhaust = true;
    if (!copy.keywords.includes('消耗')) copy.keywords.unshift('消耗');
  }
  return copy;
}

/** 回合初结算后台紫牌「僵直」：每层随机锁位 1 名角色（紫牌任务反转时豁免锁位并随机加 +4） */
export function resolveTurnStartStiff(
  state: BattleState,
  hooks: { pickRandomIndex: (length: number) => number },
): void {
  const stiffStacks = state.backstage
    .filter((c) => c.defId === STIFF_STATUS_ID && c.stacks > 0)
    .reduce((sum, c) => sum + c.stacks, 0);
  if (stiffStacks <= 0) return;

  if (isPurpleInverted(state)) {
    const active = state.members.filter((m) => !m.absent);
    if (active.length === 0) return;
    for (let i = 0; i < stiffStacks; i += 1) {
      const idx = Math.min(active.length - 1, Math.max(0, hooks.pickRandomIndex(active.length)));
      active[idx]!.tempBonus += 4;
    }
    return;
  }

  if (isTeamLockImmuneBySupport(state)) return;
  const pool = state.members.filter((m) => !m.absent && !m.locked);
  for (let i = 0; i < stiffStacks && pool.length > 0; i += 1) {
    const idx = Math.min(pool.length - 1, Math.max(0, hooks.pickRandomIndex(pool.length)));
    const [picked] = pool.splice(idx, 1);
    if (picked) picked.locked = true;
  }
}

/** 将手牌投入后台或安可触发时，立即结算一次卡牌自身的演出阶段加成 */
export function triggerCardPerformEffectsImmediately(state: BattleState, card: CardInstance): void {
  const mf = getCardMultGainFactor(state, card);
  const scaleBase = (v: number) => Number((v * mf).toFixed(4));
  const scaleIndep = (v: number) => (mf === 0 ? 1 : Number((1 + (v - 1) * mf).toFixed(4)));
  for (const eff of card.performEffects ?? []) {
    if (eff.type === 'perform_team_base_mult') {
      const amt = scaleBase(getBrewedEffectValue(card, 'perform_base_mult', eff.amount));
      if (amt !== 0) state.teamBaseMult = Number((state.teamBaseMult + amt).toFixed(4));
    } else if (eff.type === 'perform_team_indep_mult') {
      const m = scaleIndep(eff.amount);
      if (m !== 1) state.teamIndepMults.push(m);
    } else if (eff.type === 'perform_flat_score') {
      const amt = Math.floor(eff.amount * getCardFlatPerformScoreFactor(state, card));
      if (amt !== 0) state.turnFlatBonus += amt;
    } else if (eff.type === 'perform_per_backstage_base_mult') {
      const amt = scaleBase(eff.amount * state.backstage.length);
      if (amt !== 0) state.teamBaseMult = Number((state.teamBaseMult + amt).toFixed(4));
    } else if (eff.type === 'perform_per_distinct_color_base_mult') {
      const amt = scaleBase(eff.amount * countBackstageDistinctColors(state.backstage));
      if (amt !== 0) state.teamBaseMult = Number((state.teamBaseMult + amt).toFixed(4));
    } else if (eff.type === 'perform_per_backstage_pair_indep_mult') {
      const pairs = Math.floor(state.backstage.length / 2);
      if (pairs > 0) {
        const m = Number(Math.pow(scaleIndep(eff.multPerPair), pairs).toFixed(4));
        if (m !== 1) state.teamIndepMults.push(m);
      }
    } else if (eff.type === 'perform_per_backstage_crafted_indep_mult') {
      const crafted = state.backstage.filter((c) => Boolean(c.craft)).length;
      if (crafted > 0) {
        const m = Number(Math.pow(scaleIndep(eff.multPerCard), crafted).toFixed(4));
        if (m !== 1) state.teamIndepMults.push(m);
      }
    }
  }
}

/** 结算完出牌与安可后统一执行入堆、工艺/加分结算、出牌计数、被动/遗物/任务同步 */
export function finalizePlayedCardState(
  state: BattleState,
  card: CardInstance,
  movedToBackstage: boolean,
  target: CardPlayTarget | undefined,
  hooks: InteractiveHooks,
  enemyHooks: EnemyTraitHooks,
  passiveHooks: MemberPassiveHooks,
): void {
  const wasZeroed = Boolean(card.zeroedByEnemy);
  if (!wasZeroed) movedToBackstage = applyHoloCraftBackstage(state, card, movedToBackstage, hooks);
  if (!movedToBackstage) {
    card.zeroedByEnemy = false;
    if (card.exhaust) {
      state.exhaustPile.push(card);
      onRelicCardExhausted(state, 1);
      if (card.color === 'white') onExpPassivesWhiteTriggered(state, 1);
      applyEnemyDiscardOrExhaustTrait(state, enemyHooks);
    } else {
      state.discardPile.push(card);
    }
  }
  if (cardMatchesColor(card.color, 'red')) {
    state.turnCounters.redCardsPlayedThisTurn += 1;
    if (target?.memberSlot !== undefined) {
      const m = state.members[target.memberSlot];
      if (m) state.turnCounters.redTargetMemberIds.push(m.defId);
    }
  }
  if (!wasZeroed && card.permBonusScore && card.permBonusScore !== 0) {
    state.turnFlatBonus += card.permBonusScore;
  }
  if (!wasZeroed && !movedToBackstage) {
    const craftBonus = getCardCraftTriggerBonus(card);
    if (craftBonus) {
      if (craftBonus.flatScore > 0) state.turnFlatBonus += craftBonus.flatScore;
      if (craftBonus.baseMult > 0) state.teamBaseMult = Number((state.teamBaseMult + craftBonus.baseMult).toFixed(4));
    }
  }
  const prevLastColor = state.turnCounters.lastCardColor;
  const triggeredCombo = !wasZeroed && isColorChainMatch(prevLastColor, card.color);
  if (triggeredCombo) {
    const comboMult = getQuestPerfectComboBaseMult(state);
    if (comboMult > 0) {
      state.teamBaseMult = Number((state.teamBaseMult + comboMult).toFixed(4));
    }
    onRelicFirstColorChainBuffAndDraw(state, true, {
      drawCards: hooks.drawCards,
      pickRandomIndex: hooks.pickRandomIndex,
    });
  }
  if (!wasZeroed && cardMatchesColor(card.color, 'yellow')) {
    triggerBrewEvent(state, 'play_yellow', 1);
  }
  const playWeight = getCardPlayCountWeight(state, card);
  state.turnCounters.cardsPlayed += playWeight;
  state.turnCounters.actualCardsPlayed += 1;
  if (card.playEffects?.some((e) => e.type === 'put_self_backstage')) {
    // noop
  }
  const cdCtx = buildCardEffectContext(state, { stream: () => ({ int: (a: number, b: number) => hooks.pickRandomIndex ? a + hooks.pickRandomIndex(Math.max(1, b - a + 1)) : a }) } as unknown as MultiStreamRng, hooks, card, () => null);
  const activateReadyCd = (c: CardInstance) => {
    activateCountdownZeroTurn(state, c, {
      applyEffect: (tc, eff) => applyCardPlayEffect(state, tc, eff, cdCtx, undefined),
      syncHandLimit: () => syncBattleHandLimit(state),
      onBackstageLeave: (lc, reason) => notifyBackstageLeave(state, lc, reason, { drawCards: hooks.drawCards, pickRandomIndex: hooks.pickRandomIndex }),
    });
    if (!hasCountdownPerformEffects(c)) removeImmediateBurstCountdownCard(state, c, (lc, reason) => notifyBackstageLeave(state, lc, reason, { drawCards: hooks.drawCards, pickRandomIndex: hooks.pickRandomIndex }));
  };
  if (!wasZeroed) {
    advanceBurstCountdownsByTrigger(state, 'every_3_plays', playWeight, activateReadyCd);
    if (cardMatchesColor(card.color, 'red') || cardMatchesColor(card.color, 'blue')) {
      advanceBurstCountdownsByTrigger(state, 'every_2_red_or_blue', 1, activateReadyCd);
    }
  }
  for (const c of state.backstage.filter((x) => x.countdown === 0 && x.countdownReady)) {
    activateReadyCd(c);
  }
  if (!wasZeroed) state.turnCounters.lastCardColor = card.color;
  recordCardPlayedAgainstCurses(state);
  applyEnemyCardPlayedTrait(state, card, prevLastColor, enemyHooks);
  onMemberPassivesCardPlayed(state, card, playWeight, passiveHooks);
  onRelicsCardPlayed(state, card, hooks, wasZeroed);
  recordCardPlayedForQuests(state, playWeight, triggeredCombo, card.uid);
  syncBattleQuests(state);
  syncNegativeBackstageQuests(state, (c, reason) =>
    notifyBackstageLeave(state, c, reason, { drawCards: hooks.drawCards, pickRandomIndex: hooks.pickRandomIndex }),
  );
  syncBattleHandLimit(state);
}
