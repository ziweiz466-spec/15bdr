/**
 * V5.1 卡牌执行管线与回合周期辅助模块（从 battle.ts 拆分，严守单文件 350 行红线）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import { CARD_BY_ID, getMemberAllBoundCardIds, getMemberBoundCardId, MEMBER_BY_ID } from '../content/catalog';
import type { CardColor } from '../content/types';
import type { MultiStreamRng } from '../core/rng';
import { pushToBackstage, resetCardCountdown } from './backstage';
import { createCardInstance, type InteractiveHooks } from './battle-interactive';
import { applyInitialBattleBackstage, type BattleInitParams, createInitialBattleState, syncBattleHandLimit } from './battle-setup';
import { syncNegativeBackstageQuests } from './battle-purple-mechanics';
import { type BattleState, type CardInstance, type CardPlayTarget, createEmptyTurnCounters } from './battle-types';
import { applyCardPlayEffect, type EffectContext } from './card-effects';
import { isColorChainMatch } from './card-encore';
import { triggerCardPerformEffectsImmediately } from './card-effects-exp';
import { applyTurnEndScoreBookmarkAura, resolveTurnEndAntiFanCurses } from './card-auras-v61';
import { applySupportAuraExtraRetain, applyTurnEndHandBrew, type KeywordTurnHooks, runKeywordsTurnEnd, runKeywordsTurnStart } from './card-keywords';
import { applyEnemyTurnEndTrait, canTargetMemberSlot, DISTRACTED_STATUS_ID, type EnemyTraitHooks, isMikuExhaustingUnplayedHand, OFF_PITCH_STATUS_ID } from './enemy-traits';
import { type MemberPassiveHooks, onMemberPassivesBackstageEntered, onMemberPassivesTurnEnd } from './member-passives';
import { isDerivativeCard, onExpPassivesDerivativeTriggered, onExpPassivesWhiteTriggered } from './member-passives-exp';
import {
  getQuestQuietWatchIndepMult, recordPurpleGenerated, recordRetainedCardsForQuests,
  resetTurnQuestsProgress, syncBattleQuests,
} from './quest-engine';
import { applyRelicsTurnEndRetain, getRelicBackstagePushOptions, getRelicMemberLv2PlusTeamPermBonus, hasBackstageOverflowRelic, notifyBackstageLeave, onRelicsBackstageEntered } from './relics';
import { getRelicMemberStarUpSelfBonus } from './relic-hooks-v65';
import { onRelicCardExhausted } from './relic-hooks-extra';
import { onRelicTurnEndRetained } from './relic-hooks-v6';
import type { RunMemberState } from './run-types';
import { NERVOUS_STATUS_ID } from './scoring';

export { applyInitialBattleBackstage, type BattleInitParams, createInitialBattleState, syncBattleHandLimit };
export const MAX_FREE_PLAY_DEPTH = 10;

function buildKeywordTurnHooks(
  state: BattleState, rng: MultiStreamRng, hooks: InteractiveHooks,
  playTopDeckFreeFn?: (nextDepth: number) => CardInstance | null, onGoldDelta?: (delta: number) => void,
): KeywordTurnHooks {
  const leaveHooks = { drawCards: hooks.drawCards, pickRandomIndex: hooks.pickRandomIndex };
  return {
    drawCards: hooks.drawCards, createStatusInstance: hooks.createStatusInstance, createCardById: hooks.createCardById,
    pickRandomIndex: hooks.pickRandomIndex ?? ((len) => rng.stream('battle').int(0, Math.max(0, len - 1))),
    hasOverflowRelic: () => hasBackstageOverflowRelic(state.relicIds),
    recordEnterBackstage: (card?: CardInstance) => hooks.recordEnterBackstage(card),
    onBackstageLeave: (c, reason) => notifyBackstageLeave(state, c, reason, leaveHooks),
    applyEffect: (card, eff) => {
      const ctx = buildCardEffectContext(state, rng, hooks, card, playTopDeckFreeFn ?? (() => null), [], 0, onGoldDelta);
      applyCardPlayEffect(state, card, eff, ctx, undefined);
    },
    syncHandLimit: () => syncBattleHandLimit(state),
  };
}

export function runTurnStartKeywords(state: BattleState, rng: MultiStreamRng, hooks: InteractiveHooks, playTopDeckFreeFn: (nextDepth: number) => CardInstance | null, onGoldDelta?: (delta: number) => void): void {
  if (state.turn <= 2 && state.battleCounters.extraFlags) {
    for (const m of state.members) {
      if (!m.absent && state.battleCounters.extraFlags[`lockFirst2_${m.defId}`]) m.locked = true;
    }
  }
  runKeywordsTurnStart(state, buildKeywordTurnHooks(state, rng, hooks, playTopDeckFreeFn, onGoldDelta));
}

export function runEndTurnCleanup(
  state: BattleState, passiveHooks: MemberPassiveHooks, hooks?: InteractiveHooks,
  onGoldDelta?: (delta: number) => void, rng?: MultiStreamRng,
): void {
  // 先清空本回合临时分数/倍率/计数，确保回合末敌方消耗或满格顶出触发的离场加成顺延至下回合而非被清零
  for (const m of state.members) m.tempBonus = 0;
  state.teamBaseMult = 1.0;
  state.teamIndepMults = [];
  state.turnFlatBonus = 0;
  state.turnCounters = createEmptyTurnCounters();
  const leaveHooks = hooks ? { drawCards: hooks.drawCards, pickRandomIndex: passiveHooks.pickRandomIndex } : undefined;
  if (hooks) {
    applyEnemyTurnEndTrait(state, {
      createStatusInstance: hooks.createStatusInstance, createCardById: hooks.createCardById,
      pickRandomIndex: passiveHooks.pickRandomIndex, hasOverflowRelic: passiveHooks.hasOverflowRelic,
      onBackstageEvicted: passiveHooks.onBackstageEvicted,
      onBackstageConsumed: (card) => notifyBackstageLeave(state, card, 'consume', leaveHooks),
      onPurpleGenerated: (stacks) => recordPurpleGenerated(state, stacks),
      recordEnterBackstage: hooks.recordEnterBackstage,
      onGoldDelta,
    });
  }
  if (hooks) resolveTurnEndAntiFanCurses(state, { createStatusInstance: hooks.createStatusInstance, recordEnterBackstage: hooks.recordEnterBackstage, onBackstageEvicted: passiveHooks.onBackstageEvicted });
  const curseInHand = state.hand.filter((c) => c.defId === 'curse_high_pitch').length;
  const retained: CardInstance[] = [];
  const toDiscard: CardInstance[] = [];
  if (isMikuExhaustingUnplayedHand(state)) {
    const count = state.hand.length;
    const whiteCnt = state.hand.filter((c) => c.color === 'white').length;
    const derivCnt = state.hand.filter(isDerivativeCard).length;
    for (const c of state.hand) { c.zeroedByEnemy = false; state.exhaustPile.push(c); }
    state.hand = [];
    if (count > 0) onRelicCardExhausted(state, count);
    if (whiteCnt > 0) onExpPassivesWhiteTriggered(state, whiteCnt);
    if (derivCnt > 0) onExpPassivesDerivativeTriggered(state, derivCnt);
  } else {
    for (const c of state.hand) (c.retain ? retained : toDiscard).push(c);
    applyRelicsTurnEndRetain(state, retained, toDiscard, passiveHooks.pickRandomIndex);
    applySupportAuraExtraRetain(state, retained, toDiscard, passiveHooks.pickRandomIndex);
    for (const c of toDiscard) { c.zeroedByEnemy = false; state.discardPile.push(c); }
    state.hand = retained;
  }
  const retainedCount = state.hand.length;
  if (retainedCount > 0) {
    applyTurnEndHandBrew(state, retainedCount);
    onRelicTurnEndRetained(state, retainedCount);
    applyTurnEndScoreBookmarkAura(state, retainedCount);
    const quietMult = getQuestQuietWatchIndepMult(state, retainedCount);
    if (quietMult > 1) (state.battleCounters.nextTurnIndepMults ??= []).push(quietMult);
    recordRetainedCardsForQuests(state, retainedCount);
  }
  onMemberPassivesTurnEnd(state, passiveHooks, retainedCount);
  if (hooks && rng) runKeywordsTurnEnd(state, buildKeywordTurnHooks(state, rng, hooks, undefined, onGoldDelta));
  for (const m of state.members) m.locked = false;
  resetTurnQuestsProgress(state);
  state.turnCursePenalty = state.nextTurnCursePenalty + curseInHand * 12;
  state.nextTurnCursePenalty = 0;
}

export function createInteractiveHooks(
  state: BattleState,
  rng: MultiStreamRng,
  drawCards: (count: number) => CardInstance[],
): InteractiveHooks {
  return {
    drawCards,
    reshuffleDrawPileIfEmpty: () => {
      if (state.drawPile.length === 0 && state.discardPile.length > 0) {
        state.drawPile = rng.stream('draw').shuffle(state.discardPile);
        state.discardPile = [];
      }
    },
    createStatusInstance: (id, name, stacks) => {
      const def = CARD_BY_ID.get(id);
      if (def) return createCardInstance(def, stacks);
      const isPurple = id === NERVOUS_STATUS_ID || id === OFF_PITCH_STATUS_ID || id === DISTRACTED_STATUS_ID;
      const color: CardColor = isPurple ? 'purple' : 'green';
      return createCardInstance({ id, name, color, rarity: 'status', text: `状态牌（层数：${stacks}）` }, stacks);
    },
    createCardById: (id) => {
      const def = CARD_BY_ID.get(id);
      return def ? createCardInstance(def) : null;
    },
    recordEnterBackstage: (card?: CardInstance) => {
      state.turnCounters.backstageEnteredThisTurn += 1;
      syncBattleHandLimit(state);
      onMemberPassivesBackstageEntered(state, card);
      onRelicsBackstageEntered(state);
      syncBattleQuests(state);
      syncNegativeBackstageQuests(state, (c, reason) =>
        notifyBackstageLeave(state, c, reason, { drawCards, pickRandomIndex: (len) => rng.stream('battle').int(0, Math.max(0, len - 1)) }),
      );
    },
    pickRandomIndex: (len) => rng.stream('battle').int(0, Math.max(0, len - 1)),
  };
}

export function createEnemyTraitHooks(
  state: BattleState,
  ih: InteractiveHooks,
  mph: MemberPassiveHooks,
  onGoldDelta?: (delta: number) => void,
): EnemyTraitHooks {
  return {
    createStatusInstance: ih.createStatusInstance, createCardById: ih.createCardById,
    pickRandomIndex: mph.pickRandomIndex, hasOverflowRelic: mph.hasOverflowRelic,
    onBackstageEvicted: mph.onBackstageEvicted,
    onBackstageConsumed: (c) => notifyBackstageLeave(state, c, 'consume', { drawCards: ih.drawCards, pickRandomIndex: mph.pickRandomIndex }),
    onPurpleGenerated: (n) => recordPurpleGenerated(state, n),
    recordEnterBackstage: ih.recordEnterBackstage, onGoldDelta,
  };
}

export function createMemberPassiveHooks(
  state: BattleState,
  rng: MultiStreamRng,
  hooks: InteractiveHooks,
): MemberPassiveHooks {
  const pickRandomIndex = (len: number) => rng.stream('battle').int(0, Math.max(0, len - 1));
  return {
    drawCards: hooks.drawCards,
    createCardById: hooks.createCardById,
    pickRandomIndex,
    nextRandom: () => rng.stream('battle').next(),
    recordEnterBackstage: hooks.recordEnterBackstage,
    hasOverflowRelic: () => hasBackstageOverflowRelic(state.relicIds),
    onBackstageEvicted: (evicted) =>
      notifyBackstageLeave(state, evicted, 'evict', { drawCards: hooks.drawCards, pickRandomIndex }),
  };
}

export function getCardPlayCountWeight(state: BattleState, card: CardInstance): number {
  const base = card.playCountValue ?? 1;
  return state.turnCounters.doubleCardPlayCount ? Math.max(2, base) : base;
}

export function buildCardEffectContext(
  state: BattleState, rng: MultiStreamRng, hooks: InteractiveHooks, card: CardInstance,
  playTopDeckFreeFn: (nextDepth: number) => CardInstance | null,
  consumedCards: CardInstance[] = [], freePlayDepth = 0, onGoldDelta?: (delta: number) => void,
): EffectContext {
  return {
    drawCards: hooks.drawCards, reshuffleDrawPileIfEmpty: hooks.reshuffleDrawPileIfEmpty,
    createInstance: hooks.createStatusInstance, createCardById: hooks.createCardById,
    pickRandomIndex: (len) => rng.stream('battle').int(0, Math.max(0, len - 1)),
    onEnterBackstage: hooks.recordEnterBackstage,
    playTopDeckFree: () => { playTopDeckFreeFn(freePlayDepth + 1); },
    currentPlayWeight: getCardPlayCountWeight(state, card),
    isColorChainMatch: isColorChainMatch(state.turnCounters.lastCardColor, card.color),
    shuffleCardIntoDrawPile: (c) => {
      const pos = rng.stream('draw').int(0, state.drawPile.length);
      state.drawPile.splice(pos, 0, c);
    },
    consumedCards, onGoldDelta,
  };
}

export function executeCardPlayEffects(
  state: BattleState, rng: MultiStreamRng, hooks: InteractiveHooks, card: CardInstance,
  target: CardPlayTarget | undefined, consumedCards: CardInstance[],
  playTopDeckFreeFn: (nextDepth: number) => CardInstance | null, freePlayDepth = 0,
  onGoldDelta?: (delta: number) => void,
): boolean {
  const leaveHooks = { drawCards: hooks.drawCards, pickRandomIndex: hooks.pickRandomIndex };
  const playCtx = buildCardEffectContext(state, rng, hooks, card, playTopDeckFreeFn, consumedCards, freePlayDepth, onGoldDelta);
  let movedToBackstage = false;

  for (const eff of card.playEffects ?? []) {
    if (eff.type === 'put_self_backstage') {
      resetCardCountdown(card);
      const res = pushToBackstage(
        state.backstage, card, eff.position, state.discardPile, state.backstageCapacity,
        getRelicBackstagePushOptions(state.relicIds, Boolean(eff.allowOverflow)),
      );
      if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
      if (res.pushed) { hooks.recordEnterBackstage(card); movedToBackstage = true; }
    } else {
      applyCardPlayEffect(state, card, eff, playCtx, target);
    }
  }
  return movedToBackstage;
}

/** 全息工艺（holo）：打出后投入后台（遵循原卡优先原则，消耗牌或原已投入后台时不重复） */
export function applyHoloCraftBackstage(
  state: BattleState,
  card: CardInstance,
  alreadyMoved: boolean,
  hooks: Pick<InteractiveHooks, 'drawCards' | 'pickRandomIndex' | 'recordEnterBackstage'>,
): boolean {
  if (alreadyMoved || card.exhaust || card.craft !== 'holo') return alreadyMoved;
  const res = pushToBackstage(state.backstage, card, 'top', state.discardPile, state.backstageCapacity, getRelicBackstagePushOptions(state.relicIds));
  if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', { drawCards: hooks.drawCards, pickRandomIndex: hooks.pickRandomIndex });
  if (res.pushed) {
    hooks.recordEnterBackstage(card);
    return true;
  }
  return false;
}

/** 为免费打出的牌库顶卡牌构造合法随机目标（若需指定角色但无合法目标则标记跳过） */
export function resolveAutoTargetForFreePlay(
  state: BattleState,
  card: CardInstance,
  rng: MultiStreamRng,
): { autoTarget?: CardPlayTarget; skipEffects: boolean } {
  const needsTarget =
    Boolean(card.requiresTarget) ||
    Boolean(card.playEffects?.some((e) => 'target' in e && e.target === 'selected'));
  if (!needsTarget) return { skipEffects: false };

  const legalSlots = state.members
    .filter((m) => !m.absent && canTargetMemberSlot(state.enemy, card, m.slotIndex))
    .map((m) => m.slotIndex);
  if (legalSlots.length === 0) return { skipEffects: true };

  const pickIdx = rng.stream('battle').int(0, Math.max(0, legalSlots.length - 1));
  return { autoTarget: { memberSlot: legalSlots[pickIdx] }, skipEffects: false };
}

/** 战中分配排练点后，将成员星级、能力增量（含花篮全队加成）与绑定招牌卡同步至当前战斗快照 */
export function syncBattleMemberRehearsalFromRun(
  state: BattleState,
  runMembers: readonly RunMemberState[],
  allocatedDefId: string,
  gain: number,
  runRelicCounters?: Readonly<Record<string, number>>,
): void {
  if (runRelicCounters) {
    state.relicCounters = { ...state.relicCounters, ...runRelicCounters };
  }
  const bm = state.members.find((m) => m.defId === allocatedDefId);
  const rm = runMembers.find((m) => m.defId === allocatedDefId);
  if (!bm || !rm) return;
  const prevStar = bm.star ?? bm.level ?? 1;
  bm.permBonus += gain;
  bm.star = rm.star;
  bm.level = rm.star;
  if (rm.star <= prevStar) return;

  const selfBonus = getRelicMemberStarUpSelfBonus(state.relicIds, rm.star);
  if (selfBonus > 0) bm.permBonus += selfBonus;
  const teamBonus = getRelicMemberLv2PlusTeamPermBonus(state.relicIds);
  if (teamBonus > 0) for (const m of state.members) if (!m.absent) m.permBonus += teamBonus;
  const def = MEMBER_BY_ID.get(allocatedDefId);
  if (!def || def.rarity === 'N') return;
  const targetId = getMemberBoundCardId(def, rm.star);
  const targetDef = CARD_BY_ID.get(targetId);
  const allBoundIds = new Set(getMemberAllBoundCardIds(def));
  if (!targetDef) return;
  const piles = [state.hand, state.drawPile, state.discardPile, state.backstage, state.exhaustPile];
  for (const pile of piles) {
    for (const card of pile) {
      if (!allBoundIds.has(card.defId) || card.defId === targetId) continue;
      const evolved = createCardInstance(targetDef, card.stacks);
      card.defId = evolved.defId;
      card.name = evolved.name;
      card.text = evolved.text;
      card.tooltip = evolved.tooltip;
      card.keywords = evolved.keywords;
      card.requiresTarget = evolved.requiresTarget;
      card.retain = evolved.retain || card.retain; card.exhaust = evolved.exhaust; card.backstageSupport = evolved.backstageSupport; card.backstagePerform = evolved.backstagePerform;
      card.destroyOnLeaveBackstage = evolved.destroyOnLeaveBackstage;
      card.playCountValue = evolved.playCountValue;
      card.backstageTrigger = evolved.backstageTrigger;
      card.costs = evolved.costs;
      card.playEffects = evolved.playEffects;
      card.onDiscarded = evolved.onDiscarded;
      card.performEffects = evolved.performEffects;
      card.initialCountdown = evolved.initialCountdown; card.countdown = evolved.countdown; card.cdType = evolved.cdType; card.cdAccelOn = evolved.cdAccelOn;
      card.countdownEffects = evolved.countdownEffects; card.zeroCountdownPerformEffects = evolved.zeroCountdownPerformEffects; card.countsAsThreeColors = evolved.countsAsThreeColors;
      card.brewSpec = evolved.brewSpec;
      card.handBrewPerTurn = evolved.handBrewPerTurn;
      card.supportAura = evolved.supportAura;
      card.questId = evolved.questId;
      card.autoPlayOnDraw = evolved.autoPlayOnDraw;
      card.negativeQuest = evolved.negativeQuest;
      card.encoreBonus = evolved.encoreBonus;
      if (rm.star === 3 && !card.craft) card.craft = targetDef.defaultCraft ?? 'full_art';
    }
  }
}
