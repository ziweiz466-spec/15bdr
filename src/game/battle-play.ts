/**
 * V5.1 卡牌执行管线与回合周期辅助模块（从 battle.ts 拆分，严守单文件 350 行红线）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import { CARD_BY_ID } from '../content/catalog';
import type { CardColor } from '../content/types';
import type { MultiStreamRng } from '../core/rng';
import { pushToBackstage } from './backstage';
import { createCardInstance, type InteractiveHooks } from './battle-interactive';
import { applyInitialBattleBackstage, type BattleInitParams, createInitialBattleState, syncBattleHandLimit } from './battle-setup';
import { type BattleState, type CardInstance, type CardPlayTarget, createEmptyTurnCounters } from './battle-types';
import { applyCardPlayEffect, type EffectContext } from './card-effects';
import { applySupportAuraExtraRetain, type KeywordTurnHooks, runKeywordsTurnEnd, runKeywordsTurnStart } from './card-keywords';
import { applyEnemyTurnEndTrait, canTargetMemberSlot, DISTRACTED_STATUS_ID, isMikuExhaustingUnplayedHand, OFF_PITCH_STATUS_ID } from './enemy-traits';
import { type MemberPassiveHooks, onMemberPassivesBackstageEntered, onMemberPassivesTurnEnd } from './member-passives';
import { syncBattleQuests } from './quest-engine';
import { applyRelicsTurnEndRetain, hasBackstageOverflowRelic, notifyBackstageLeave, onRelicsBackstageEntered } from './relics';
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
    recordEnterBackstage: () => hooks.recordEnterBackstage(),
    onBackstageLeave: (c, reason) => notifyBackstageLeave(state, c, reason, leaveHooks),
    applyEffect: (card, eff) => {
      const ctx = buildCardEffectContext(state, rng, hooks, card, playTopDeckFreeFn ?? (() => null), [], 0, onGoldDelta);
      applyCardPlayEffect(state, card, eff, ctx, undefined);
    },
    syncHandLimit: () => syncBattleHandLimit(state),
  };
}

export function runTurnStartKeywords(
  state: BattleState, rng: MultiStreamRng, hooks: InteractiveHooks,
  playTopDeckFreeFn: (nextDepth: number) => CardInstance | null, onGoldDelta?: (delta: number) => void,
): void {
  runKeywordsTurnStart(state, buildKeywordTurnHooks(state, rng, hooks, playTopDeckFreeFn, onGoldDelta));
}

export function runEndTurnCleanup(
  state: BattleState, passiveHooks: MemberPassiveHooks, hooks?: InteractiveHooks,
  onGoldDelta?: (delta: number) => void, rng?: MultiStreamRng,
): void {
  if (hooks) {
    applyEnemyTurnEndTrait(state, {
      createStatusInstance: hooks.createStatusInstance, createCardById: hooks.createCardById,
      pickRandomIndex: passiveHooks.pickRandomIndex, hasOverflowRelic: passiveHooks.hasOverflowRelic,
      onBackstageEvicted: passiveHooks.onBackstageEvicted, recordEnterBackstage: hooks.recordEnterBackstage,
      onGoldDelta,
    });
  }
  onMemberPassivesTurnEnd(state, passiveHooks);
  if (hooks && rng) {
    runKeywordsTurnEnd(state, buildKeywordTurnHooks(state, rng, hooks, undefined, onGoldDelta));
  }
  const curseInHand = state.hand.filter((c) => c.defId === 'curse_high_pitch').length;
  const retained: CardInstance[] = [];
  const toDiscard: CardInstance[] = [];
  if (isMikuExhaustingUnplayedHand(state)) {
    for (const c of state.hand) { c.zeroedByEnemy = false; state.exhaustPile.push(c); }
    state.hand = [];
  } else {
    for (const c of state.hand) {
      if (c.retain) retained.push(c);
      else toDiscard.push(c);
    }
    applyRelicsTurnEndRetain(state, retained, toDiscard, passiveHooks.pickRandomIndex);
    applySupportAuraExtraRetain(state, retained, toDiscard, passiveHooks.pickRandomIndex);
    for (const c of toDiscard) { c.zeroedByEnemy = false; state.discardPile.push(c); }
    state.hand = retained;
  }
  for (const m of state.members) { m.tempBonus = 0; m.locked = false; }
  state.teamBaseMult = 1.0;
  state.teamIndepMults = [];
  state.turnFlatBonus = 0;
  state.turnCursePenalty = state.nextTurnCursePenalty + curseInHand * 12;
  state.nextTurnCursePenalty = 0;
  state.turnCounters = createEmptyTurnCounters();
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
    recordEnterBackstage: () => {
      state.turnCounters.backstageEnteredThisTurn += 1;
      syncBattleHandLimit(state);
      onMemberPassivesBackstageEntered(state);
      onRelicsBackstageEntered(state);
      syncBattleQuests(state);
    },
    pickRandomIndex: (len) => rng.stream('battle').int(0, Math.max(0, len - 1)),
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
    consumedCards, onGoldDelta,
  };
}

export function executeCardPlayEffects(
  state: BattleState, rng: MultiStreamRng, hooks: InteractiveHooks, card: CardInstance,
  target: CardPlayTarget | undefined, consumedCards: CardInstance[],
  playTopDeckFreeFn: (nextDepth: number) => CardInstance | null, freePlayDepth = 0,
  onGoldDelta?: (delta: number) => void,
): boolean {
  const globalOverflow = hasBackstageOverflowRelic(state.relicIds);
  const leaveHooks = { drawCards: hooks.drawCards, pickRandomIndex: hooks.pickRandomIndex };
  const playCtx = buildCardEffectContext(state, rng, hooks, card, playTopDeckFreeFn, consumedCards, freePlayDepth, onGoldDelta);
  let movedToBackstage = false;

  for (const eff of card.playEffects ?? []) {
    if (eff.type === 'put_self_backstage') {
      const res = pushToBackstage(
        state.backstage, card, eff.position, state.discardPile, state.backstageCapacity,
        { allowOverflow: Boolean(eff.allowOverflow) || globalOverflow },
      );
      if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
      if (res.pushed) { hooks.recordEnterBackstage(); movedToBackstage = true; }
    } else {
      applyCardPlayEffect(state, card, eff, playCtx, target);
    }
  }
  return movedToBackstage;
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

  const pickIdx = rng.stream('battle').int(0, legalSlots.length - 1);
  return { autoTarget: { memberSlot: legalSlots[pickIdx] }, skipEffects: false };
}
