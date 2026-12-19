/**
 * V6.0 【预知 N】（Scry）与手牌指定消耗（精简歌单）纯逻辑模块
 * 严禁依赖 DOM 或浏览器 API。
 */
import type { CardColor } from '../content/types';
import type { BattleState, CardInstance, CardPlayTarget, PendingBattleChoice } from './battle-types';
import { applyEnemyDiscardOrExhaustTrait } from './enemy-traits';
import { advanceBurstCountdownsByTrigger, triggerBrewEvent } from './brew-countdown-v65';
import { isDerivativeCard, onExpPassivesDerivativeTriggered, onExpPassivesDiscardOrSpendGold, onExpPassivesWhiteTriggered } from './member-passives-exp';
import { onGbcAndAveDiscard } from './member-passives-flip';
import { syncBattleQuests } from './quest-engine';
import { hasBackstageOverflowRelic } from './relics';
import { onRelicCardExhausted } from './relic-hooks-extra';

export type ScryAction = 'top' | 'bottom' | 'discard' | 'destroy';

export interface ScryInteractiveHooks {
  drawCards: (count: number) => CardInstance[];
  reshuffleDrawPileIfEmpty: () => void;
  createStatusInstance: (id: string, name: string, stacks: number) => CardInstance;
  createCardById: (id: string) => CardInstance | null;
  pickRandomIndex?: (length: number) => number;
  onScryDiscard?: (card: CardInstance) => void;
}

/** 从牌库顶取出至多 count 张牌供【预知】检视（仅当牌库为空时先洗入弃牌堆） */
export function prepareScryCards(
  state: BattleState,
  count: number,
  reshuffleDrawPileIfEmpty: () => void,
): CardInstance[] {
  if (count <= 0) return [];
  if (state.drawPile.length === 0) {
    reshuffleDrawPileIfEmpty();
  }
  return state.drawPile.slice(0, count);
}

/**
 * 结算【预知 N】的分配结果：
 * - 'top'（默认）：按原序留于牌库顶
 * - 'discard'：进入弃牌堆并触发卡牌自身 onDiscarded 与全量弃牌角色被动（黑/紫且允许销毁时改为销毁）
 */
export function applyScryDeckDecisions(
  state: BattleState,
  lookedCards: readonly CardInstance[],
  actions: Readonly<Record<string, ScryAction>> | undefined,
  onCardDiscarded: (card: CardInstance) => void,
  allowDestroyColors?: readonly CardColor[],
  discardHooks?: {
    pickRandomIndex?: (length: number) => number;
    createStatusInstance?: (id: string, name: string, stacks: number) => CardInstance;
    createCardById?: (id: string) => CardInstance | null;
  },
): number {
  if (lookedCards.length === 0) return 0;
  const lookedUids = new Set(lookedCards.map((c) => c.uid));
  const topList: CardInstance[] = [];
  const bottomList: CardInstance[] = [];
  const discardList: CardInstance[] = [];
  let destroyedCount = 0;

  // 先按 uid 从 drawPile 中摘除这批已检视卡牌
  const remainingDraw: CardInstance[] = [];
  for (const c of state.drawPile) {
    if (lookedUids.has(c.uid)) {
      lookedUids.delete(c.uid);
    } else {
      remainingDraw.push(c);
    }
  }
  state.drawPile = remainingDraw;

  for (const c of lookedCards) {
    const act = actions?.[c.uid] ?? 'top';
    if ((act === 'destroy' || act === 'discard') && allowDestroyColors?.includes(c.color)) {
      destroyedCount += 1;
      continue;
    } else if (act === 'bottom') bottomList.push(c);
    else if (act === 'discard') discardList.push(c);
    else topList.push(c);
  }

  if (topList.length > 0) state.drawPile.unshift(...topList);
  if (bottomList.length > 0) state.drawPile.push(...bottomList);
  for (const disc of discardList) {
    disc.zeroedByEnemy = false;
    state.discardPile.push(disc);
    onCardDiscarded(disc);
  }
  if (discardList.length > 0) {
    triggerBrewEvent(state, 'discard', discardList.length);
    advanceBurstCountdownsByTrigger(state, 'discard', discardList.length, (c) => { c.countdownReady = true; });
    onExpPassivesDiscardOrSpendGold(state, discardList.length);
    onGbcAndAveDiscard(state, discardList.length, discardHooks?.pickRandomIndex);
    if (discardHooks?.createStatusInstance && discardHooks?.createCardById) {
      applyEnemyDiscardOrExhaustTrait(state, {
        createStatusInstance: discardHooks.createStatusInstance,
        createCardById: discardHooks.createCardById,
        pickRandomIndex: discardHooks.pickRandomIndex ?? (() => 0),
        hasOverflowRelic: () => hasBackstageOverflowRelic(state.relicIds),
        onBackstageEvicted: () => {},
        recordEnterBackstage: () => {},
      });
    }
    syncBattleQuests(state);
  }
  return destroyedCount;
}

/** 按指定 uid 列表消耗手牌中至多 maxCount 张牌（不触发弃牌被动，完整计入消耗次数/任务/遗物） */
export function exhaustHandCardsByUids(
  state: BattleState,
  uids: readonly string[],
  maxCount: number,
  hooks: {
    createStatusInstance: (id: string, name: string, stacks: number) => CardInstance;
    createCardById: (id: string) => CardInstance | null;
    pickRandomIndex: (length: number) => number;
  },
): number {
  const uniqueUids = Array.from(new Set(uids)).slice(0, maxCount);
  let exhausted = 0;
  let whiteCount = 0;
  let derivCount = 0;

  for (const uid of uniqueUids) {
    const idx = state.hand.findIndex((c) => c.uid === uid);
    if (idx < 0) continue;
    const [picked] = state.hand.splice(idx, 1);
    if (!picked) continue;
    picked.zeroedByEnemy = false;
    state.exhaustPile.push(picked);
    exhausted += 1;
    if (picked.color === 'white') whiteCount += 1;
    if (isDerivativeCard(picked)) derivCount += 1;
  }

  if (exhausted > 0) {
    onRelicCardExhausted(state, exhausted);
    if (whiteCount > 0) onExpPassivesWhiteTriggered(state, whiteCount);
    if (derivCount > 0) onExpPassivesDerivativeTriggered(state, derivCount);
    applyEnemyDiscardOrExhaustTrait(state, {
      createStatusInstance: hooks.createStatusInstance,
      createCardById: hooks.createCardById,
      pickRandomIndex: hooks.pickRandomIndex,
      hasOverflowRelic: () => hasBackstageOverflowRelic(state.relicIds),
      onBackstageEvicted: () => {},
      recordEnterBackstage: () => {},
    });
    syncBattleQuests(state);
  }
  return exhausted;
}

/** 尝试为 V6.0 预知/手牌消耗/复制卡牌建立交互选择态 */
export function tryBeginV6InteractiveEffect(
  state: BattleState,
  card: CardInstance,
  target: CardPlayTarget | undefined,
  hooks: ScryInteractiveHooks,
): PendingBattleChoice | null {
  const eff = card.playEffects?.[0];
  if (!eff) return null;

  if (eff.type === 'scry_deck' && !target?.scryActions) {
    const nextEff = card.playEffects?.[1];
    const drawAfterCount = nextEff?.type === 'draw_cards' ? nextEff.count : 0;
    const lookedCards = prepareScryCards(state, eff.count, hooks.reshuffleDrawPileIfEmpty);
    if (lookedCards.length === 0) return null;
    return {
      kind: 'scry_deck',
      card,
      target,
      lookedCards,
      allowDestroyColors: eff.allowDestroyColors,
      drawAfterCount,
      drawIfDestroyedCount: eff.drawIfDestroyedCount,
    };
  }

  if (eff.type === 'blindbox_draw' && !target?.scryActions) {
    const prev = state.turnCounters.lastCardColor;
    const gojoZeroed = state.enemy.traitId === 'act3_gojo' && state.turnCounters.actualCardsPlayed < 1;
    const weight = state.turnCounters.doubleCardPlayCount
      ? Math.max(2, card.playCountValue ?? 1)
      : (card.playCountValue ?? 1);
    const comboMet = eff.useColorChain
      ? !gojoZeroed && !card.zeroedByEnemy && Boolean(prev && (card.color === prev || card.color === 'prism' || prev === 'prism'))
      : state.turnCounters.cardsPlayed + weight >= (eff.comboThreshold ?? 999);
    if (comboMet) {
      const lookedCards = prepareScryCards(state, eff.scryCount, hooks.reshuffleDrawPileIfEmpty);
      if (lookedCards.length === 0) return null;
      return { kind: 'scry_deck', card, target, lookedCards, thenPlayTopDeckFree: true };
    }
  }

  if (eff.type === 'exhaust_hand_up_to' && !target?.exhaustHandUids) {
    if (state.hand.length === 0) return null;
    const nextEff = card.playEffects?.[1];
    const drawAfterCount = nextEff?.type === 'draw_cards' ? nextEff.count : 0;
    return { kind: 'exhaust_hand_up_to', card, target, maxCount: eff.maxCount, drawAfterCount };
  }

  if (eff.type === 'copy_hand_card' && !target?.copyHandUid) {
    if (state.hand.length === 0) return null;
    return { kind: 'copy_hand_card', card, target, count: eff.count, grantExhaust: eff.grantExhaust };
  }

  return null;
}

/** 结算 V6.0 预知/手牌消耗/复制交互选择 */
export function applyV6PendingChoice(
  state: BattleState,
  pending: PendingBattleChoice,
  input:
    | { kind: 'scry_deck'; actions: Record<string, ScryAction> }
    | { kind: 'exhaust_hand_up_to'; exhaustHandUids: string[] }
    | { kind: 'copy_hand_card'; copyHandUid: string },
  hooks: ScryInteractiveHooks,
):
  | { ok: true; fullTarget: CardPlayTarget; playTopDeckFreeAfter?: boolean; copyHandUid?: string }
  | { ok: false; reason: string }
  | null {
  if (pending.kind === 'scry_deck' && input.kind === 'scry_deck') {
    const destroyedCount = applyScryDeckDecisions(
      state,
      pending.lookedCards,
      input.actions,
      (disc) => {
        hooks.onScryDiscard?.(disc);
      },
      pending.allowDestroyColors,
      {
        pickRandomIndex: hooks.pickRandomIndex,
        createStatusInstance: hooks.createStatusInstance,
        createCardById: hooks.createCardById,
      },
    );
    if (pending.drawAfterCount && pending.drawAfterCount > 0) {
      hooks.drawCards(pending.drawAfterCount);
    }
    if (destroyedCount > 0 && pending.drawIfDestroyedCount && pending.drawIfDestroyedCount > 0) {
      hooks.drawCards(pending.drawIfDestroyedCount);
    }
    return {
      ok: true,
      fullTarget: { ...(pending.target ?? {}), scryActions: input.actions },
      playTopDeckFreeAfter: Boolean(pending.thenPlayTopDeckFree),
    };
  }

  if (pending.kind === 'exhaust_hand_up_to' && input.kind === 'exhaust_hand_up_to') {
    const uniqueUids = Array.from(new Set(input.exhaustHandUids));
    if (uniqueUids.length > pending.maxCount) {
      return { ok: false, reason: `至多只能消耗 ${pending.maxCount} 张手牌` };
    }
    for (const uid of uniqueUids) {
      if (!state.hand.some((c) => c.uid === uid)) return { ok: false, reason: '所选手牌不在手牌中' };
    }
    exhaustHandCardsByUids(state, uniqueUids, pending.maxCount, {
      createStatusInstance: hooks.createStatusInstance,
      createCardById: hooks.createCardById,
      pickRandomIndex: hooks.pickRandomIndex ?? (() => 0),
    });
    if (pending.drawAfterCount && pending.drawAfterCount > 0) {
      hooks.drawCards(pending.drawAfterCount);
    }
    return { ok: true, fullTarget: { ...(pending.target ?? {}), exhaustHandUids: uniqueUids } };
  }

  if (pending.kind === 'copy_hand_card' && input.kind === 'copy_hand_card') {
    if (!state.hand.some((c) => c.uid === input.copyHandUid)) {
      return { ok: false, reason: '所选复制手牌不在手牌中' };
    }
    return {
      ok: true,
      fullTarget: { ...(pending.target ?? {}), copyHandUid: input.copyHandUid },
      copyHandUid: input.copyHandUid,
    };
  }

  return null;
}

