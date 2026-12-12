/**
 * 正式版《事件系统》（Layer 1 三幕 22 事件 + 5 条防重/冷却/互斥约束）纯逻辑房间状态机
 * 严守单文件 ≤ 350 行红线，严禁依赖 DOM 或 Math.random。
 */
import { ALL_EVENTS, CARD_BY_ID, EVENT_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import type { EventChoiceDef, EventDef } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import {
  abandonEventCharPack,
  abandonEventMixedPack,
  applyCraftAndCopyAtEvent,
  applyEventEffectList,
  chooseRelicAtEvent,
  confirmEventMixedPack,
  confirmEventPack,
  copyCardAtEvent,
  decideEventPackCard,
  EVENT_RELIC_EMPTY_FALLBACK_GOLD,
  isDeckCardEligibleForFilter,
  isEventPayloadResolved,
  MIN_DECK_SIZE_FOR_EVENT_REMOVE,
  pickCardChoiceAtEvent,
  pickEventCharPackMember,
  recycleAllEventPackCards,
  recycleEventMixedPackSlot,
} from './event-effects';
import {
  applyCraftAtEvent,
  cashOutFlipMinigame,
  clearItabagObstacle,
  flipMinigameTile,
  initSpecialEventPayload,
  placeItabagItem,
  resolveDynamicEventChoice,
  resolveRhythmMinigame,
  stopKnobMinigame,
  turnKnobMinigame,
  zipItabagAndSettle,
} from './event-interactive';
import { tryResolveSpecialBattleChoice } from './event-special';
import { nodeKindToRunPhase, resolveNodeEnemyId } from './map-config';
import { recordHistoryEventChoice, recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type { EventPayload, EventPityState, RunMapState, RunNodeKind, RunPhase, RunState } from './run-types';

export {
  abandonEventCharPack, abandonEventMixedPack, applyCraftAtEvent, cashOutFlipMinigame,
  clearItabagObstacle, confirmEventMixedPack, confirmEventPack, decideEventPackCard,
  EVENT_RELIC_EMPTY_FALLBACK_GOLD, flipMinigameTile, isDeckCardEligibleForFilter,
  MIN_DECK_SIZE_FOR_EVENT_REMOVE, pickEventCharPackMember, placeItabagItem,
  recycleAllEventPackCards, recycleEventMixedPackSlot, resolveRhythmMinigame,
  stopKnobMinigame, turnKnobMinigame, zipItabagAndSettle,
};

export const EVENT_PITY_BASE = { event: 85, battle: 10, shop: 3, chest: 2 } as const;
export type QuestionMarkOutcome = 'event' | 'battle' | 'shop' | 'chest';

export function rollQuestionMarkOutcome(pity: EventPityState, rng: SeededRngStream): QuestionMarkOutcome {
  const candidates: { outcome: QuestionMarkOutcome; weight: number }[] = [
    { outcome: 'event', weight: Math.max(0, pity.eventWeight) },
    { outcome: 'battle', weight: Math.max(0, pity.battleWeight) },
  ];
  if (!pity.lastWasShop) candidates.push({ outcome: 'shop', weight: Math.max(0, pity.shopWeight) });
  candidates.push({ outcome: 'chest', weight: Math.max(0, pity.chestWeight) });

  const totalWeight = candidates.reduce((sum, item) => sum + item.weight, 0);
  let chosen: QuestionMarkOutcome = 'event';
  if (totalWeight > 0) {
    let roll = rng.next() * totalWeight;
    chosen = candidates[candidates.length - 1]!.outcome;
    for (const item of candidates) {
      roll -= item.weight;
      if (roll <= 0) { chosen = item.outcome; break; }
    }
  }
  pity.eventWeight = chosen === 'event' ? EVENT_PITY_BASE.event : pity.eventWeight + EVENT_PITY_BASE.event;
  pity.battleWeight = chosen === 'battle' ? EVENT_PITY_BASE.battle : pity.battleWeight + EVENT_PITY_BASE.battle;
  pity.shopWeight = chosen === 'shop' ? EVENT_PITY_BASE.shop : pity.shopWeight + EVENT_PITY_BASE.shop;
  pity.chestWeight = chosen === 'chest' ? EVENT_PITY_BASE.chest : pity.chestWeight + EVENT_PITY_BASE.chest;
  pity.lastWasShop = chosen === 'shop';
  return chosen;
}

export function resolveMapNodeEntry(
  nodeKind: RunNodeKind,
  map: RunMapState,
  eventPity: EventPityState,
  rng: SeededRngStream,
  floor = 1,
  seenEnemyIds?: readonly string[],
): { nextPhase: RunPhase; targetKind: RunNodeKind; fromQuestionMark: boolean; enemyId?: string } {
  if (nodeKind !== 'event') {
    eventPity.lastWasShop = nodeKind === 'shop';
    return {
      nextPhase: nodeKindToRunPhase(nodeKind),
      targetKind: nodeKind,
      fromQuestionMark: false,
      enemyId: resolveNodeEnemyId(nodeKind, map, floor, rng, seenEnemyIds),
    };
  }
  const outcome = rollQuestionMarkOutcome(eventPity, rng);
  if (outcome === 'battle') {
    return {
      nextPhase: 'battle',
      targetKind: 'battle_easy',
      fromQuestionMark: true,
      enemyId: resolveNodeEnemyId('battle_easy', map, floor, rng, seenEnemyIds),
    };
  }
  if (outcome === 'shop') return { nextPhase: 'shop', targetKind: 'shop', fromQuestionMark: true };
  if (outcome === 'chest') return { nextPhase: 'chest', targetKind: 'chest', fromQuestionMark: true };
  return { nextPhase: 'event', targetKind: 'event', fromQuestionMark: false };
}

export function getActiveEvent(state: RunState): EventPayload | null {
  if (state.phase !== 'event') return null;
  return state.currentRoom?.event ?? null;
}

function isEventEligible(state: RunState, ev: EventDef, hasActSpecificEvents: boolean): boolean {
  const targetAct = hasActSpecificEvents ? state.act : 1;
  if (ev.act !== targetAct) return false;
  const floor = Math.max(1, state.floor);
  if (ev.minFloor !== undefined && floor < ev.minFloor) return false;
  if (ev.maxFloor !== undefined && floor > ev.maxFloor) return false;
  if (ev.requiresFlag) {
    const val = state.eventFlags?.[ev.requiresFlag];
    if (val === undefined || val === false) return false;
  }
  if (ev.requiresCardId && !state.deck.some((c) => c.defId === ev.requiresCardId)) return false;
  if (ev.requiresRelicId && !state.relicIds.includes(ev.requiresRelicId)) return false;
  if (ev.requiresMinNonNMembers !== undefined) {
    const nonNCount = state.members.filter((m) => MEMBER_BY_ID.get(m.defId)?.rarity !== 'N').length;
    if (nonNCount < ev.requiresMinNonNMembers) return false;
  }
  return true;
}

function pickWeightedEvent(pool: readonly EventDef[], state: RunState, rng: SeededRngStream): EventDef {
  if (pool.length === 1) return pool[0]!;
  const hasNMember = state.members.some((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N');
  const weights = pool.map((ev) => (ev.highWeightIfHasNMember && hasNMember ? 3 : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rng.next() * total;
  for (let i = 0; i < pool.length; i += 1) {
    roll -= weights[i]!;
    if (roll <= 0) return pool[i]!;
  }
  return pool[pool.length - 1]!;
}

export function ensureEventRoom(
  run: RunController,
  eventPool: readonly EventDef[] = ALL_EVENTS,
): EventPayload | null {
  if (run.state.phase !== 'event') return null;
  const existing = run.state.currentRoom?.event;
  if (existing) return existing;

  const cleanPool = eventPool.filter((e): e is EventDef => Boolean(e));
  const seen = new Set(run.state.seenEventIds ?? []);
  const hasActSpecificEvents = cleanPool.some((e) => e.act === run.state.act);
  const eligible = cleanPool.filter((e) => isEventEligible(run.state, e, hasActSpecificEvents));
  const unseen = eligible.filter((e) => !seen.has(e.id));
  const baseCandidates = unseen.length > 0 ? unseen : eligible.length > 0 ? eligible : cleanPool;
  const chainFollowups = baseCandidates.filter((e) => Boolean(e.requiresFlag || e.requiresCardId || e.requiresRelicId));
  const lastTag = run.state.lastEventTag;
  const tagFiltered = lastTag ? baseCandidates.filter((e) => e.tag !== lastTag) : baseCandidates;
  const afterCooldown = tagFiltered.length > 0 ? tagFiltered : baseCandidates;
  const pool = chainFollowups.length > 0 ? chainFollowups : afterCooldown;
  if (pool.length === 0) return null;

  const picked = pickWeightedEvent(pool, run.state, run.rng.stream('event'));
  run.state.seenEventIds = run.state.seenEventIds ?? [];
  if (!run.state.seenEventIds.includes(picked.id)) run.state.seenEventIds.push(picked.id);
  if (picked.tag) run.state.lastEventTag = picked.tag;

  const payload: EventPayload = {
    nodeKind: run.state.currentRoom?.nodeKind ?? 'event',
    eventId: picked.id,
    chosenId: null,
    pendingRemoveCount: 0,
    resultLines: [],
    addedCardIds: [],
    addedRelicIds: [],
    removedCardIds: [],
    goldDelta: 0,
    rehearsalPointsDelta: 0,
    resolved: false,
  };
  initSpecialEventPayload(run, picked, payload);

  run.state.currentRoom = {
    ...(run.state.currentRoom ?? { nodeKind: 'event' }),
    eventId: picked.id,
    event: payload,
  };
  run.saveCheckpoint('INIT_EVENT');
  return payload;
}

export function canPickEventChoice(state: RunState, choice: EventChoiceDef): { ok: boolean; reason?: string } {
  const req = choice.requires;
  if (!req) return { ok: true };
  if (typeof req.minGold === 'number' && state.gold < req.minGold) return { ok: false, reason: `金币不足（需要 ${req.minGold} 金币）` };
  if (typeof req.maxGold === 'number' && state.gold > req.maxGold) return { ok: false, reason: `金币需不超过 ${req.maxGold}` };
  if (typeof req.minStamina === 'number' && state.stamina < req.minStamina) return { ok: false, reason: `体力不足（需要 ${req.minStamina} 点）` };
  if (typeof req.minDeckSize === 'number' && state.deck.length < req.minDeckSize) return { ok: false, reason: `主牌组至少需要 ${req.minDeckSize} 张牌` };
  if (typeof req.minStarterCount === 'number') {
    const cnt = state.deck.filter((c) => CARD_BY_ID.get(c.defId)?.rarity === 'starter').length;
    if (cnt < req.minStarterCount) return { ok: false, reason: '牌组中已没有初始卡' };
  }
  if (typeof req.minBlackCount === 'number') {
    const cnt = state.deck.filter((c) => CARD_BY_ID.get(c.defId)?.color === 'black').length;
    if (cnt < req.minBlackCount) return { ok: false, reason: '牌组中没有黑牌诅咒' };
  }
  if (req.minRarityCount) {
    const allow = new Set(req.minRarityCount.rarities);
    const cnt = state.deck.filter((c) => {
      const r = CARD_BY_ID.get(c.defId)?.rarity;
      return r && allow.has(r as 'common' | 'uncommon' | 'rare');
    }).length;
    if (cnt < req.minRarityCount.count) return { ok: false, reason: '牌组中没有可用的进阶或稀有卡' };
  }
  return { ok: true };
}

export function chooseEventOption(
  run: RunController,
  choiceId: string,
  eventPool: readonly EventDef[] = ALL_EVENTS,
): { ok: boolean; reason?: string; enteredBattle?: boolean; payload?: EventPayload } {
  const payload = ensureEventRoom(run, eventPool);
  if (!payload) return { ok: false, reason: '当前不在突发事件房间' };
  if (payload.chosenId !== null) return { ok: false, reason: '本事件已完成选择', payload };

  const def = eventPool.find((e) => e.id === payload.eventId) ?? EVENT_BY_ID.get(payload.eventId);
  if (!def) return { ok: false, reason: `未找到事件定义: ${payload.eventId}` };

  if (def.kind === 'special_battle') {
    const sp = tryResolveSpecialBattleChoice(run, def, payload, choiceId);
    if (sp.handled) return { ok: true, enteredBattle: sp.enteredBattle, payload };
  }

  if (payload.dynamicChoices && payload.dynamicChoices.some((c) => c.id === choiceId)) {
    const dynChoice = payload.dynamicChoices.find((c) => c.id === choiceId)!;
    if (dynChoice.disabled) return { ok: false, reason: dynChoice.disabledReason ?? '条件不足', payload };
    const dynRes = resolveDynamicEventChoice(run, def, payload, choiceId);
    if (dynRes.enteredBattle) return { ok: true, enteredBattle: true, payload };
    payload.chosenId = choiceId;
    payload.resolved = isEventPayloadResolved(payload);
    recordHistoryEventChoice(run.state, { eventId: def.id, eventTitle: def.title, choiceId, choiceLabel: dynChoice.label });
    for (const line of payload.resultLines) recordHistoryNote(run.state, line, 'event');
    run.saveCheckpoint('EVENT_CHOOSE_DYNAMIC');
    return { ok: true, payload };
  }

  const choice = def.choices.find((c) => c.id === choiceId);
  if (!choice) return { ok: false, reason: `无效的事件选项: ${choiceId}` };
  const check = canPickEventChoice(run.state, choice);
  if (!check.ok) return { ok: false, reason: check.reason, payload };

  const effRes = applyEventEffectList(run, choice.effects, payload);
  if (!effRes.ok) return { ok: false, reason: effRes.reason, payload };

  payload.chosenId = choice.id;
  payload.resolved = isEventPayloadResolved(payload);
  recordHistoryEventChoice(run.state, { eventId: def.id, eventTitle: def.title, choiceId: choice.id, choiceLabel: choice.label });
  for (const line of payload.resultLines) recordHistoryNote(run.state, line, 'event');
  run.saveCheckpoint('EVENT_CHOOSE');
  return { ok: true, payload };
}

export function removeCardAtEvent(run: RunController, deckIndex: number): { ok: boolean; reason?: string; removedCardId?: string } {
  const payload = getActiveEvent(run.state);
  if (!payload || payload.chosenId === null || payload.pendingRemoveCount <= 0) return { ok: false, reason: '当前没有待执行的事件删牌' };
  if (run.state.deck.length <= MIN_DECK_SIZE_FOR_EVENT_REMOVE) return { ok: false, reason: `主牌组至少需保留 ${MIN_DECK_SIZE_FOR_EVENT_REMOVE} 张牌` };
  const target = run.state.deck[deckIndex];
  if (!target) return { ok: false, reason: '无效的卡牌位置' };
  if (!isDeckCardEligibleForFilter(target.defId, target.origin, payload.pendingRemoveFilter)) {
    return { ok: false, reason: '该卡牌不符合当前事件移除条件' };
  }
  const removed = run.removeCardFromDeck(deckIndex);
  if (!removed) return { ok: false, reason: '无效的卡牌位置' };
  const card = CARD_BY_ID.get(removed.defId);
  payload.removedCardIds.push(removed.defId);
  payload.pendingRemoveCount -= 1;
  const line = `永久移除卡牌【${card?.name ?? removed.defId}】`;
  payload.resultLines.push(line);
  recordHistoryNote(run.state, line, 'event');
  if (payload.pendingRemoveCount <= 0) {
    payload.pendingRemoveCount = 0;
    payload.pendingRemoveFilter = undefined;
    payload.resolved = isEventPayloadResolved(payload);
  }
  run.saveCheckpoint('EVENT_REMOVE_CARD');
  return { ok: true, removedCardId: removed.defId };
}

export function chooseRareCardAtEvent(run: RunController, cardId: string): { ok: boolean; reason?: string } {
  const payload = getActiveEvent(run.state);
  const res = pickCardChoiceAtEvent(run, cardId);
  if (res.ok && payload) {
    payload.resolved = isEventPayloadResolved(payload);
    run.saveCheckpoint('EVENT_PICK_CARD_CHOICE');
  }
  return res;
}

export function chooseRelicOptionAtEvent(run: RunController, relicId: string): { ok: boolean; reason?: string } {
  const payload = getActiveEvent(run.state);
  const res = chooseRelicAtEvent(run, relicId);
  if (res.ok && payload) {
    payload.resolved = isEventPayloadResolved(payload);
    run.saveCheckpoint('EVENT_PICK_RELIC_CHOICE');
  }
  return res;
}

export function copyCardAtEventRoom(run: RunController, deckIndex: number): { ok: boolean; reason?: string; cardId?: string } {
  const payload = getActiveEvent(run.state);
  const res = copyCardAtEvent(run, deckIndex);
  if (res.ok && payload) {
    payload.resolved = isEventPayloadResolved(payload);
    run.saveCheckpoint('EVENT_COPY_CARD');
  }
  return res;
}

export function applyCraftAndCopyAtEventRoom(run: RunController, deckIndex: number): { ok: boolean; reason?: string; cardId?: string } {
  const payload = getActiveEvent(run.state);
  const res = applyCraftAndCopyAtEvent(run, deckIndex);
  if (res.ok && payload) {
    payload.resolved = isEventPayloadResolved(payload);
    run.saveCheckpoint('EVENT_CRAFT_AND_COPY');
  }
  return res;
}

export function leaveEventRoom(run: RunController): { ok: boolean; reason?: string } {
  const payload = getActiveEvent(run.state);
  if (payload && !payload.resolved) return { ok: false, reason: '请先完成当前事件的互动、拆包、选牌或贴膜操作' };
  run.transitionTo('map', { room: null, mutate: (state) => syncHistorySnapshot(state) });
  return { ok: true };
}
