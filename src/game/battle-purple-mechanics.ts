/**
 * D-044 纯净紫牌（走神/底栈规则）、负面任务卡与抽到自动打出引擎（纯逻辑，严禁依赖 DOM）
 */
import type { MultiStreamRng } from '../core/rng';
import { getStatusStacks, resetCardCountdown } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import type { EffectContext } from './card-effects';
import { applyOnDiscardedEffects } from './card-effects';
import type { KeywordTurnHooks } from './card-keywords';
import { getCardCraftTriggerBonus } from './crafts';
import { appendEnemyTraitLog, DISTRACTED_STATUS_ID, type EnemyTraitHooks, RICKROLL_TAPE_CARD_ID } from './enemy-trait-types';
import { applyEnemyActiveDrawTrait, applyEnemyDiscardOrExhaustTrait } from './enemy-traits';
import { isDerivativeCard, onExpPassivesDerivativeTriggered, onExpPassivesDiscardOrSpendGold, onExpPassivesWhiteTriggered } from './member-passives-exp';
import { onGbcAndAveDiscard } from './member-passives-flip';
import { isPurpleInverted, recordPurpleGenerated, syncBattleQuests } from './quest-engine';
import { hasBackstageOverflowRelic, notifyBackstageLeave } from './relics';
import { onRelicCardExhausted } from './relic-hooks-extra';

export function isPurePurpleStatusId(statusId: string): boolean {
  return statusId === 'status_nervous' || statusId === 'status_off_pitch' || statusId === DISTRACTED_STATUS_ID || statusId === 'status_stiff';
}

/** 回合初抽牌后结算「走神」：每层让玩家选择弃置 1 张手牌（至多减至 2 张）；若紫牌任务反转则改为多抽 1 张 */
export function resolveTurnStartDistracted(state: BattleState, hooks: KeywordTurnHooks): void {
  const stacks = getStatusStacks(state.backstage, DISTRACTED_STATUS_ID);
  if (stacks <= 0) return;
  if (isPurpleInverted(state)) {
    hooks.drawCards(stacks);
    return;
  }
  const discardCount = Math.min(stacks, Math.max(0, state.hand.length - 2));
  if (discardCount <= 0) return;
  state.pendingChoice = {
    kind: 'distracted_discard',
    stacks,
    count: discardCount,
  };
}

/** 结算玩家在「走神」状态下选择的弃置手牌，并完整计入各类弃牌触发与计数 */
export function resolveDistractedDiscardChoice(
  state: BattleState,
  pending: { kind: 'distracted_discard'; stacks: number; count: number },
  discardHandUids: readonly string[],
  hooks: {
    drawCards: (count: number) => CardInstance[];
    reshuffleDrawPileIfEmpty: () => void;
    createStatusInstance: (id: string, name: string, stacks: number) => CardInstance;
    createCardById: (id: string) => CardInstance | null;
    recordEnterBackstage: () => void;
    pickRandomIndex?: (length: number) => number;
  },
): { ok: true } | { ok: false; reason: string } {
  const uniqueUids = Array.from(new Set(discardHandUids));
  if (uniqueUids.length !== pending.count) {
    return { ok: false, reason: `请选择 ${pending.count} 张手牌弃置` };
  }
  for (const uid of uniqueUids) {
    if (!state.hand.some((c) => c.uid === uid)) {
      return { ok: false, reason: '所选弃置手牌不在手牌中' };
    }
  }

  const pickRandomIndex = hooks.pickRandomIndex ?? (() => 0);
  const discardedList: CardInstance[] = [];
  for (const uid of uniqueUids) {
    const idx = state.hand.findIndex((c) => c.uid === uid);
    const [disc] = state.hand.splice(idx, 1);
    if (disc) {
      disc.zeroedByEnemy = false;
      state.discardPile.push(disc);
      discardedList.push(disc);
    }
  }

  const ctx: EffectContext = {
    drawCards: hooks.drawCards,
    reshuffleDrawPileIfEmpty: hooks.reshuffleDrawPileIfEmpty,
    createInstance: hooks.createStatusInstance,
    createCardById: hooks.createCardById,
    pickRandomIndex,
    onEnterBackstage: () => hooks.recordEnterBackstage(),
    playTopDeckFree: () => {},
    currentPlayWeight: 1,
    consumedCards: [],
  };
  const leaveHooks = { drawCards: hooks.drawCards, pickRandomIndex };
  const enemyHooks: EnemyTraitHooks = {
    createStatusInstance: hooks.createStatusInstance,
    createCardById: hooks.createCardById,
    pickRandomIndex,
    hasOverflowRelic: () => hasBackstageOverflowRelic(state.relicIds),
    onBackstageEvicted: (evicted) => notifyBackstageLeave(state, evicted, 'evict', leaveHooks),
    onBackstageConsumed: (card) => notifyBackstageLeave(state, card, 'consume', leaveHooks),
    onPurpleGenerated: (n) => recordPurpleGenerated(state, n),
    recordEnterBackstage: hooks.recordEnterBackstage,
  };

  for (const discarded of discardedList) {
    applyOnDiscardedEffects(state, discarded, ctx);
  }
  if (discardedList.length > 0) {
    onExpPassivesDiscardOrSpendGold(state, discardedList.length);
    onGbcAndAveDiscard(state, discardedList.length, pickRandomIndex);
    applyEnemyDiscardOrExhaustTrait(state, enemyHooks);
    syncBattleQuests(state);
    appendEnemyTraitLog(
      state.enemyState,
      `「走神」×${pending.stacks}：回合初选择弃置 ${discardedList.map((c) => c.name).join('、')}`,
    );
  }
  return { ok: true };
}

/** 查询负面任务卡在当前回合的实时进度（供引擎判定与后台 UI 展示） */
export function getNegativeQuestProgress(state: BattleState, card: Pick<CardInstance, 'negativeQuest'>): number {
  if (!card.negativeQuest) return 0;
  if (card.negativeQuest.condition === 'turn_red_cards_played') {
    return state.turnCounters.redCardsPlayedThisTurn;
  }
  return 0;
}

/** 检查后台负面任务卡是否达成解咒条件；达成则立即从后台移除并销毁 */
export function syncNegativeBackstageQuests(
  state: BattleState,
  onLeave: (card: CardInstance, reason: 'perform_end') => void,
): number {
  let cured = 0;
  for (let i = state.backstage.length - 1; i >= 0; i -= 1) {
    const card = state.backstage[i]!;
    if (!card.negativeQuest) continue;
    const progress = getNegativeQuestProgress(state, card);
    if (progress >= card.negativeQuest.target) {
      state.backstage.splice(i, 1);
      resetCardCountdown(card);
      cured += 1;
      onLeave(card, 'perform_end');
    }
  }
  return cured;
}

/** 回合末结算未达成解咒条件的后台负面任务卡惩罚 */
export function resolveTurnEndNegativeQuests(state: BattleState, hooks: KeywordTurnHooks): void {
  syncNegativeBackstageQuests(state, hooks.onBackstageLeave);
  for (const card of [...state.backstage]) {
    if (!card.negativeQuest) continue;
    const progress = getNegativeQuestProgress(state, card);
    if (progress < card.negativeQuest.target) {
      for (const eff of card.negativeQuest.penaltyEffects) {
        hooks.applyEffect(card, eff);
      }
    }
  }
}

export interface AutoDrawExecHooks {
  executeAutoPlay: (card: CardInstance) => boolean;
  syncHandLimit: () => void;
}

/** 结算【抽到自动打出】卡牌（不占出牌动作与手牌位）；返回是否需要中断后续抽牌（如诈骗磁带） */
export function resolveAutoPlayDrawnCard(
  state: BattleState,
  top: CardInstance,
  _rng: MultiStreamRng,
  hooks: AutoDrawExecHooks,
): { stopDrawing: boolean } {
  if (top.defId === RICKROLL_TAPE_CARD_ID) {
    state.exhaustPile.push(top);
    onRelicCardExhausted(state, 1);
    if (top.color === 'white') onExpPassivesWhiteTriggered(state, 1);
    if (state.enemyState) {
      state.enemyState.noExtraDrawThisTurn = true;
      state.enemyState.lastTraitLog = '抽到「诈骗磁带」：自动消耗并中断本回合额外抽牌！';
    }
    return { stopDrawing: true };
  }

  const movedToBackstage = hooks.executeAutoPlay(top);
  if (!movedToBackstage) {
    top.zeroedByEnemy = false;
    if (top.exhaust) {
      state.exhaustPile.push(top);
      onRelicCardExhausted(state, 1);
      if (top.color === 'white') onExpPassivesWhiteTriggered(state, 1);
    } else if (!top.destroyOnLeaveBackstage) {
      state.discardPile.push(top);
    }
  }
  if (isDerivativeCard(top)) onExpPassivesDerivativeTriggered(state, 1);
  if (top.permBonusScore && top.permBonusScore !== 0 && !top.zeroedByEnemy) {
    state.turnFlatBonus += top.permBonusScore;
  }
  if (!movedToBackstage && !top.zeroedByEnemy) {
    const craftBonus = getCardCraftTriggerBonus(top);
    if (craftBonus) {
      if (craftBonus.flatScore > 0) state.turnFlatBonus += craftBonus.flatScore;
      if (craftBonus.baseMult > 0) state.teamBaseMult = Number((state.teamBaseMult + craftBonus.baseMult).toFixed(4));
    }
  }
  syncBattleQuests(state);
  hooks.syncHandLimit();
  state.pendingAutoPlayLogs ??= [];
  state.pendingAutoPlayLogs.push({
    cardDefId: top.defId,
    cardName: top.name,
    color: top.color,
    text: top.text,
  });
  return { stopDrawing: false };
}

/** 检查并在手牌超过当前上限时挂起「超限自选弃置」（不触发弃牌被动） */
export function syncHandOverflowPendingChoice(state: BattleState): void {
  if (state.phase !== 'setup' || state.pendingChoice) return;
  const overflow = state.hand.length - state.handLimit;
  if (overflow > 0) {
    state.pendingChoice = {
      kind: 'hand_overflow_discard',
      count: overflow,
      handLimit: state.handLimit,
    };
  }
}

/** 结算手牌上限溢出自选弃置：仅移入弃牌堆，绝不触发 onDiscarded 与任何弃牌被动 */
export function resolveHandOverflowDiscardChoice(
  state: BattleState,
  pending: { kind: 'hand_overflow_discard'; count: number; handLimit: number },
  discardHandUids: readonly string[],
): { ok: true } | { ok: false; reason: string } {
  const uniqueUids = Array.from(new Set(discardHandUids));
  const required = Math.min(pending.count, Math.max(0, state.hand.length - state.handLimit));
  if (uniqueUids.length !== required) {
    return { ok: false, reason: `请选择 ${required} 张手牌弃置至上限` };
  }
  for (const uid of uniqueUids) {
    if (!state.hand.some((c) => c.uid === uid)) {
      return { ok: false, reason: '所选弃置手牌不在手牌中' };
    }
  }
  for (const uid of uniqueUids) {
    const idx = state.hand.findIndex((c) => c.uid === uid);
    const [disc] = state.hand.splice(idx, 1);
    if (disc) {
      disc.zeroedByEnemy = false;
      state.discardPile.push(disc);
    }
  }
  return { ok: true };
}

/** 抽取指定数量卡牌，支持【抽到自动打出】立即触发并补抽不占手牌位；允许暂时溢出上限 */
export function drawCardsFromPile(
  state: BattleState,
  count: number,
  isActiveDraw: boolean,
  _maxHandSize: number,
  rng: MultiStreamRng,
  hooks: AutoDrawExecHooks & { enemyHooks: EnemyTraitHooks },
): CardInstance[] {
  if (isActiveDraw && state.enemyState?.noExtraDrawThisTurn) return [];
  const drawn: CardInstance[] = [];
  const seenAutoUids = new Set<string>();
  let safety = 0;
  while (drawn.length < count && safety < 60) {
    safety += 1;
    if (state.drawPile.length === 0) {
      if (state.discardPile.length === 0) break;
      state.drawPile = rng.stream('draw').shuffle(state.discardPile);
      state.discardPile = [];
    }
    const top = state.drawPile.shift();
    if (!top) break;
    if (top.autoPlayOnDraw || top.defId === RICKROLL_TAPE_CARD_ID) {
      if (seenAutoUids.has(top.uid)) {
        state.drawPile.unshift(top);
        break;
      }
      seenAutoUids.add(top.uid);
      if (resolveAutoPlayDrawnCard(state, top, rng, hooks).stopDrawing && isActiveDraw) break;
      continue;
    }
    state.hand.push(top);
    drawn.push(top);
  }
  if (isActiveDraw && drawn.length > 0) {
    applyEnemyActiveDrawTrait(state, drawn.length, hooks.enemyHooks);
  }
  return drawn;
}
