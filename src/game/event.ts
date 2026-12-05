/**
 * `?` 突发事件动态保底池（85/10/3/2）与事件房间纯逻辑（P2-1g）
 * - 纯事件 85% / 普通战 10% / 商店 3% / 赞助宝箱 2%；未触发项累加自身基础权重，触发后重置
 * - 严格禁止连续两格出现商店（lastWasShop 为 true 时本次排除商店）
 * - 所有事件选择、删牌与状态变更均幂等并自动写入房间级存档
 */
import { ACT1_EVENTS, ACT1_RELICS, CARD_BY_ID, EVENT_BY_ID, PHASE1_CARDS } from '../content/catalog';
import type { EventChoiceDef, EventDef } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import { nodeKindToRunPhase, resolveNodeEnemyId } from './map-config';
import { rollRelicFromPool } from './relics';
import { getGeneralRewardPool } from './reward';
import { recordHistoryEventChoice, recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type { EventPayload, EventPityState, RunMapState, RunNodeKind, RunPhase, RunState } from './run-types';

export const EVENT_PITY_BASE = {
  event: 85,
  battle: 10,
  shop: 3,
  chest: 2,
} as const;

export const EVENT_RELIC_EMPTY_FALLBACK_GOLD = 60;
export const MIN_DECK_SIZE_FOR_EVENT_REMOVE = 1;

export type QuestionMarkOutcome = 'event' | 'battle' | 'shop' | 'chest';

/**
 * 按当前动态保底权重抽取 `?` 节点的真实房间类型，并原地更新权重与 `lastWasShop`。
 */
export function rollQuestionMarkOutcome(
  pity: EventPityState,
  rng: SeededRngStream,
): QuestionMarkOutcome {
  const candidates: { outcome: QuestionMarkOutcome; weight: number }[] = [
    { outcome: 'event', weight: Math.max(0, pity.eventWeight) },
    { outcome: 'battle', weight: Math.max(0, pity.battleWeight) },
  ];
  if (!pity.lastWasShop) {
    candidates.push({ outcome: 'shop', weight: Math.max(0, pity.shopWeight) });
  }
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

/** 根据地图节点类型与 `?` 动态保底池解析实际进入的房间参数 */
export function resolveMapNodeEntry(
  nodeKind: RunNodeKind,
  map: RunMapState,
  eventPity: EventPityState,
  rng: SeededRngStream,
): { nextPhase: RunPhase; targetKind: RunNodeKind; fromQuestionMark: boolean; enemyId?: string } {
  if (nodeKind !== 'event') {
    eventPity.lastWasShop = nodeKind === 'shop';
    return {
      nextPhase: nodeKindToRunPhase(nodeKind),
      targetKind: nodeKind,
      fromQuestionMark: false,
      enemyId: resolveNodeEnemyId(nodeKind, map),
    };
  }

  const outcome = rollQuestionMarkOutcome(eventPity, rng);
  if (outcome === 'battle') {
    return {
      nextPhase: 'battle',
      targetKind: 'battle_easy',
      fromQuestionMark: true,
      enemyId: resolveNodeEnemyId('battle_easy', map),
    };
  }
  if (outcome === 'shop') {
    return { nextPhase: 'shop', targetKind: 'shop', fromQuestionMark: true };
  }
  if (outcome === 'chest') {
    return { nextPhase: 'chest', targetKind: 'chest', fromQuestionMark: true };
  }
  return { nextPhase: 'event', targetKind: 'event', fromQuestionMark: false };
}

export function getActiveEvent(state: RunState): EventPayload | null {
  if (state.phase !== 'event') return null;
  return state.currentRoom?.event ?? null;
}

/** 初始化或读取当前突发事件载荷（首次进入时按 `event` 种子流确定性抽取事件并落盘） */
export function ensureEventRoom(
  run: RunController,
  eventPool: readonly EventDef[] = ACT1_EVENTS,
): EventPayload | null {
  if (run.state.phase !== 'event') return null;
  const existing = run.state.currentRoom?.event;
  if (existing) return existing;

  const actPool = eventPool.filter((e) => e.act === run.state.act);
  const pool = actPool.length > 0 ? actPool : eventPool;
  if (pool.length === 0) return null;

  const picked = run.rng.stream('event').pick(pool);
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

  run.state.currentRoom = {
    ...(run.state.currentRoom ?? { nodeKind: 'event' }),
    eventId: picked.id,
    event: payload,
  };
  run.saveCheckpoint('INIT_EVENT');
  return payload;
}

/** 校验某事件选项当前是否满足前置条件 */
export function canPickEventChoice(
  state: RunState,
  choice: EventChoiceDef,
): { ok: boolean; reason?: string } {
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

/** 执行事件选项（幂等；若包含删牌效果则进入待选牌状态） */
export function chooseEventOption(
  run: RunController,
  choiceId: string,
  eventPool: readonly EventDef[] = ACT1_EVENTS,
): { ok: boolean; reason?: string; payload?: EventPayload } {
  const payload = ensureEventRoom(run, eventPool);
  if (!payload) return { ok: false, reason: '当前不在突发事件房间' };
  if (payload.chosenId !== null) {
    return { ok: false, reason: '本事件已完成选择', payload };
  }

  const def = eventPool.find((e) => e.id === payload.eventId) ?? EVENT_BY_ID.get(payload.eventId);
  if (!def) return { ok: false, reason: `未找到事件定义: ${payload.eventId}` };

  const choice = def.choices.find((c) => c.id === choiceId);
  if (!choice) return { ok: false, reason: `无效的事件选项: ${choiceId}` };

  const check = canPickEventChoice(run.state, choice);
  if (!check.ok) return { ok: false, reason: check.reason, payload };

  const eventRng = run.rng.stream('event');
  const generalPool = getGeneralRewardPool(PHASE1_CARDS);

  for (const eff of choice.effects) {
    switch (eff.type) {
      case 'gain_gold': {
        run.addGold(eff.amount);
        payload.goldDelta += eff.amount;
        payload.resultLines.push(`获得 +${eff.amount} 金币`);
        break;
      }
      case 'lose_gold': {
        if (!run.spendGold(eff.amount)) {
          return { ok: false, reason: '金币不足', payload };
        }
        payload.goldDelta -= eff.amount;
        payload.resultLines.push(`消耗 ${eff.amount} 金币`);
        break;
      }
      case 'gain_rehearsal_points': {
        run.addRehearsalPoints(eff.amount);
        payload.rehearsalPointsDelta += eff.amount;
        payload.resultLines.push(`获得 +${eff.amount} 排练点`);
        break;
      }
      case 'add_random_card': {
        const filtered = eff.rarity
          ? generalPool.filter((c) => c.rarity === eff.rarity)
          : generalPool;
        const pool = filtered.length > 0 ? filtered : generalPool;
        if (pool.length > 0) {
          const card = eventRng.pick(pool);
          run.addCardToDeck(card.id, { origin: 'event', acquiredFloor: run.state.floor });
          payload.addedCardIds.push(card.id);
          payload.resultLines.push(`获得卡牌【${card.name}】`);
        }
        break;
      }
      case 'add_random_relic': {
        const relic = rollRelicFromPool(
          run.state.relicIds,
          { act: run.state.act, pools: ['common'], rarities: eff.rarities ?? ['common', 'uncommon', 'rare'] },
          eventRng,
          ACT1_RELICS,
        );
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
      case 'remove_deck_card': {
        const removable = Math.max(0, run.state.deck.length - MIN_DECK_SIZE_FOR_EVENT_REMOVE);
        const count = Math.min(eff.count, removable);
        payload.pendingRemoveCount += count;
        if (count === 0) {
          payload.resultLines.push('牌组已达最小规模，无法继续移除卡牌');
        }
        break;
      }
    }
  }

  payload.chosenId = choice.id;
  payload.resolved = payload.pendingRemoveCount === 0;
  recordHistoryEventChoice(run.state, {
    eventId: def.id,
    eventTitle: def.title,
    choiceId: choice.id,
    choiceLabel: choice.label,
  });
  for (const line of payload.resultLines) {
    recordHistoryNote(run.state, line, 'event');
  }
  run.saveCheckpoint('EVENT_CHOOSE');
  return { ok: true, payload };
}

/** 在事件中执行待选删牌（支持刷新 SL 后继续完成删牌） */
export function removeCardAtEvent(
  run: RunController,
  deckIndex: number,
): { ok: boolean; reason?: string; removedCardId?: string } {
  const payload = getActiveEvent(run.state);
  if (!payload || payload.chosenId === null || payload.pendingRemoveCount <= 0) {
    return { ok: false, reason: '当前没有待执行的事件删牌' };
  }
  if (run.state.deck.length <= MIN_DECK_SIZE_FOR_EVENT_REMOVE) {
    return { ok: false, reason: `主牌组至少需保留 ${MIN_DECK_SIZE_FOR_EVENT_REMOVE} 张牌` };
  }

  const removed = run.removeCardFromDeck(deckIndex);
  if (!removed) {
    return { ok: false, reason: '无效的卡牌位置' };
  }

  const card = CARD_BY_ID.get(removed.defId);
  payload.removedCardIds.push(removed.defId);
  payload.pendingRemoveCount -= 1;
  const line = `永久移除卡牌【${card?.name ?? removed.defId}】`;
  payload.resultLines.push(line);
  recordHistoryNote(run.state, line, 'event');
  if (payload.pendingRemoveCount <= 0) {
    payload.pendingRemoveCount = 0;
    payload.resolved = true;
  }
  run.saveCheckpoint('EVENT_REMOVE_CARD');
  return { ok: true, removedCardId: removed.defId };
}

/** 离开事件房间并返回路线图 */
export function leaveEventRoom(run: RunController): { ok: boolean; reason?: string } {
  const payload = getActiveEvent(run.state);
  if (payload && !payload.resolved) {
    return { ok: false, reason: '请先完成当前事件的选择或删牌操作' };
  }
  run.transitionTo('map', { room: null, mutate: (state) => syncHistorySnapshot(state) });
  return { ok: true };
}
