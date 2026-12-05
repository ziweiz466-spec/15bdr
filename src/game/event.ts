/**
 * `?` 突发事件动态保底池（85/10/3/2）与事件房间纯逻辑（D-025 生态重塑）
 * - 支持楼层窗口、剧情伏笔链（eventFlags）、防同局重复、交互小游戏与 MyGO 动态分支
 * - 所有事件操作均幂等并自动写入房间级存档
 */
import { ACT1_EVENTS, ACT1_RELICS, CARD_BY_ID, EVENT_BY_ID, PHASE1_CARDS, RELIC_BY_ID } from '../content/catalog';
import type { EventChoiceDef, EventDef } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import {
  addNextBattleNervous,
  applyCraftAtEvent,
  applyCraftToRandomDeckCard,
  cashOutFlipMinigame,
  flipMinigameTile,
  grantEventPackOrFallback,
  initSpecialEventPayload,
  resolveDynamicEventChoice,
  resolveRhythmMinigame,
  stopKnobMinigame,
  turnKnobMinigame,
} from './event-interactive';
import { nodeKindToRunPhase, resolveNodeEnemyId } from './map-config';
import { rollRelicFromPool } from './relics';
import { getGeneralRewardPool } from './reward-pool';
import { recordHistoryEventChoice, recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type { EventPayload, EventPityState, RunMapState, RunNodeKind, RunPhase, RunState } from './run-types';

export {
  applyCraftAtEvent,
  cashOutFlipMinigame,
  flipMinigameTile,
  resolveRhythmMinigame,
  stopKnobMinigame,
  turnKnobMinigame,
};

export const EVENT_PITY_BASE = { event: 85, battle: 10, shop: 3, chest: 2 } as const;
export const EVENT_RELIC_EMPTY_FALLBACK_GOLD = 60;
export const MIN_DECK_SIZE_FOR_EVENT_REMOVE = 1;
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
      if (roll <= 0) {
        chosen = item.outcome;
        break;
      }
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
): { nextPhase: RunPhase; targetKind: RunNodeKind; fromQuestionMark: boolean; enemyId?: string } {
  if (nodeKind !== 'event') {
    eventPity.lastWasShop = nodeKind === 'shop';
    return {
      nextPhase: nodeKindToRunPhase(nodeKind),
      targetKind: nodeKind,
      fromQuestionMark: false,
      enemyId: resolveNodeEnemyId(nodeKind, map, floor, rng),
    };
  }
  const outcome = rollQuestionMarkOutcome(eventPity, rng);
  if (outcome === 'battle') {
    return {
      nextPhase: 'battle',
      targetKind: 'battle_easy',
      fromQuestionMark: true,
      enemyId: resolveNodeEnemyId('battle_easy', map, floor, rng),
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

function isEventEligible(state: RunState, ev: EventDef): boolean {
  if (ev.act !== state.act) return false;
  const floor = Math.max(1, state.floor);
  if (ev.minFloor !== undefined && floor < ev.minFloor) return false;
  if (ev.maxFloor !== undefined && floor > ev.maxFloor) return false;
  if (ev.requiresFlag) {
    const val = state.eventFlags?.[ev.requiresFlag];
    if (val === undefined || val === false) return false;
  }
  return true;
}

export function ensureEventRoom(
  run: RunController,
  eventPool: readonly EventDef[] = ACT1_EVENTS,
): EventPayload | null {
  if (run.state.phase !== 'event') return null;
  const existing = run.state.currentRoom?.event;
  if (existing) return existing;

  const seen = new Set(run.state.seenEventIds ?? []);
  const eligible = eventPool.filter((e) => isEventEligible(run.state, e));
  const unseen = eligible.filter((e) => !seen.has(e.id));
  // 优先触发已满足伏笔条件的后篇连续剧情
  const chainFollowups = unseen.filter((e) => Boolean(e.requiresFlag));
  const pool =
    chainFollowups.length > 0
      ? chainFollowups
      : unseen.length > 0
        ? unseen
        : eligible.length > 0
          ? eligible
          : eventPool;
  if (pool.length === 0) return null;

  const picked = run.rng.stream('event').pick(pool);
  run.state.seenEventIds = run.state.seenEventIds ?? [];
  if (!run.state.seenEventIds.includes(picked.id)) run.state.seenEventIds.push(picked.id);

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
  if (typeof req.minGold === 'number' && state.gold < req.minGold) {
    return { ok: false, reason: `金币不足（需要 ${req.minGold} 金币）` };
  }
  if (typeof req.minDeckSize === 'number' && state.deck.length < req.minDeckSize) {
    return { ok: false, reason: `主牌组至少需要 ${req.minDeckSize} 张牌` };
  }
  return { ok: true };
}

export function chooseEventOption(
  run: RunController,
  choiceId: string,
  eventPool: readonly EventDef[] = ACT1_EVENTS,
): { ok: boolean; reason?: string; payload?: EventPayload } {
  const payload = ensureEventRoom(run, eventPool);
  if (!payload) return { ok: false, reason: '当前不在突发事件房间' };
  if (payload.chosenId !== null) return { ok: false, reason: '本事件已完成选择', payload };

  const def = eventPool.find((e) => e.id === payload.eventId) ?? EVENT_BY_ID.get(payload.eventId);
  if (!def) return { ok: false, reason: `未找到事件定义: ${payload.eventId}` };

  // 动态分支与连续剧情后篇
  if (payload.dynamicChoices && payload.dynamicChoices.some((c) => c.id === choiceId)) {
    const dynChoice = payload.dynamicChoices.find((c) => c.id === choiceId)!;
    resolveDynamicEventChoice(run, payload, choiceId);
    payload.chosenId = choiceId;
    payload.resolved = payload.pendingRemoveCount === 0 && !payload.pendingCraftPool && !payload.activePack;
    recordHistoryEventChoice(run.state, { eventId: def.id, eventTitle: def.title, choiceId, choiceLabel: dynChoice.label });
    run.saveCheckpoint('EVENT_CHOOSE_DYNAMIC');
    return { ok: true, payload };
  }

  const choice = def.choices.find((c) => c.id === choiceId);
  if (!choice) return { ok: false, reason: `无效的事件选项: ${choiceId}` };
  const check = canPickEventChoice(run.state, choice);
  if (!check.ok) return { ok: false, reason: check.reason, payload };

  const eventRng = run.rng.stream('event');
  const generalPool = getGeneralRewardPool(PHASE1_CARDS);

  for (const eff of choice.effects) {
    switch (eff.type) {
      case 'gain_gold':
        run.addGold(eff.amount);
        payload.goldDelta += eff.amount;
        payload.resultLines.push(`获得 +${eff.amount} 金币`);
        break;
      case 'lose_gold':
        if (!run.spendGold(eff.amount)) return { ok: false, reason: '金币不足', payload };
        payload.goldDelta -= eff.amount;
        payload.resultLines.push(`消耗 ${eff.amount} 金币`);
        break;
      case 'gain_rehearsal_points':
        run.addRehearsalPoints(eff.amount);
        payload.rehearsalPointsDelta += eff.amount;
        payload.resultLines.push(`获得 +${eff.amount} 排练点`);
        break;
      case 'add_random_card': {
        const filtered = eff.rarity ? generalPool.filter((c) => c.rarity === eff.rarity) : generalPool;
        const pool = filtered.length > 0 ? filtered : generalPool;
        if (pool.length > 0) {
          const card = eventRng.pick(pool);
          run.addCardToDeck(card.id, { origin: 'event', acquiredFloor: run.state.floor });
          payload.addedCardIds.push(card.id);
          payload.resultLines.push(`获得卡牌【${card.name}】`);
        }
        break;
      }
      case 'add_card_by_id': {
        const card = CARD_BY_ID.get(eff.cardId);
        if (card) {
          run.addCardToDeck(card.id, { origin: 'event', acquiredFloor: run.state.floor, craft: eff.craft });
          payload.addedCardIds.push(card.id);
          payload.resultLines.push(`获得卡牌【${card.name}】`);
        }
        break;
      }
      case 'add_random_relic': {
        const relic = rollRelicFromPool(run.state.relicIds, { act: run.state.act, pools: ['common'], rarities: eff.rarities ?? ['common', 'uncommon', 'rare'] }, eventRng, ACT1_RELICS);
        if (relic) {
          run.addRelic(relic.id);
          payload.addedRelicIds.push(relic.id);
          payload.resultLines.push(`获得遗物【${relic.name}】`);
        } else {
          run.addGold(EVENT_RELIC_EMPTY_FALLBACK_GOLD);
          payload.goldDelta += EVENT_RELIC_EMPTY_FALLBACK_GOLD;
          payload.resultLines.push(`遗物池已全收集，改为获得 +${EVENT_RELIC_EMPTY_FALLBACK_GOLD} 金币`);
        }
        break;
      }
      case 'add_relic_by_id': {
        const relic = RELIC_BY_ID.get(eff.relicId);
        if (relic && !run.state.relicIds.includes(relic.id)) {
          run.addRelic(relic.id);
          payload.addedRelicIds.push(relic.id);
          payload.resultLines.push(`获得专属遗物【${relic.name}】`);
        }
        break;
      }
      case 'remove_deck_card': {
        const removable = Math.max(0, run.state.deck.length - MIN_DECK_SIZE_FOR_EVENT_REMOVE);
        const count = Math.min(eff.count, removable);
        payload.pendingRemoveCount += count;
        if (count === 0) payload.resultLines.push('牌组已达最小规模，无法继续移除卡牌');
        break;
      }
      case 'add_next_battle_nervous':
        addNextBattleNervous(run.state, eff.stacks, payload);
        break;
      case 'apply_random_card_craft':
        applyCraftToRandomDeckCard(run, eff.craft, payload);
        break;
      case 'pick_card_craft':
        payload.pendingCraftPool = [...eff.crafts];
        break;
      case 'grant_pack_reward':
        grantEventPackOrFallback(run, eff.tier, payload);
        break;
      case 'set_flag':
        run.state.eventFlags = run.state.eventFlags ?? {};
        run.state.eventFlags[eff.key] = eff.value;
        break;
    }
  }

  payload.chosenId = choice.id;
  payload.resolved = payload.pendingRemoveCount === 0 && !payload.pendingCraftPool && !payload.activePack;
  recordHistoryEventChoice(run.state, { eventId: def.id, eventTitle: def.title, choiceId: choice.id, choiceLabel: choice.label });
  for (const line of payload.resultLines) recordHistoryNote(run.state, line, 'event');
  run.saveCheckpoint('EVENT_CHOOSE');
  return { ok: true, payload };
}

export function removeCardAtEvent(run: RunController, deckIndex: number): { ok: boolean; reason?: string; removedCardId?: string } {
  const payload = getActiveEvent(run.state);
  if (!payload || payload.chosenId === null || payload.pendingRemoveCount <= 0) {
    return { ok: false, reason: '当前没有待执行的事件删牌' };
  }
  if (run.state.deck.length <= MIN_DECK_SIZE_FOR_EVENT_REMOVE) {
    return { ok: false, reason: `主牌组至少需保留 ${MIN_DECK_SIZE_FOR_EVENT_REMOVE} 张牌` };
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
    payload.resolved = !payload.pendingCraftPool && !payload.activePack;
  }
  run.saveCheckpoint('EVENT_REMOVE_CARD');
  return { ok: true, removedCardId: removed.defId };
}

export function leaveEventRoom(run: RunController): { ok: boolean; reason?: string } {
  const payload = getActiveEvent(run.state);
  if (payload && !payload.resolved) return { ok: false, reason: '请先完成当前事件的互动、选牌或贴膜操作' };
  run.transitionTo('map', { room: null, mutate: (state) => syncHistorySnapshot(state) });
  return { ok: true };
}
