/**
 * V5.0 事件效果原语执行与事件内卡包/角色包结算（从 event.ts / event-interactive.ts 拆分，严守 350 行红线）
 */
import { ACT1_RELICS, CARD_BY_ID, MEMBER_BY_ID, PHASE1_CARDS, RELIC_BY_ID } from '../content/catalog';
import type { CardCraftKind, CharPackTier, EventEffectSpec } from '../content/types';
import {
  confirmCardPackAllocation,
  recycleAllPackCards,
  setPackCardDecision,
} from './card-pack';
import {
  abandonCharPack,
  demoteMemberStar,
  recruitMemberFromCharPack,
  type RecruitMemberResult,
} from './char-pack';
import {
  abandonMixedPack,
  generateMixedPack,
  MIXED_PACK_TIER_META,
  openMixedPack,
  pickMixedPackSlot,
  type PickMixedPackResult,
} from './mixed-pack';
import { rollRelicFromPool } from './relics';
import { getGeneralRewardPool } from './reward-pool';
import { recordHistoryNote } from './run-history';
import type { RunController } from './run-state';
import type { EventPayload, RunState } from './run-types';

export const EVENT_RELIC_EMPTY_FALLBACK_GOLD = 60;
export const MIN_DECK_SIZE_FOR_EVENT_REMOVE = 1;

const CRAFT_LABELS: Readonly<Record<CardCraftKind, string>> = {
  foil: '闪膜',
  emboss: '浮雕',
  holo: '全息',
  full_art: '出框',
};

export function getCraftLabel(craft: CardCraftKind): string {
  return CRAFT_LABELS[craft] ?? craft;
}

export function isEventPayloadResolved(payload: EventPayload): boolean {
  return (
    payload.pendingRemoveCount <= 0 &&
    !payload.pendingCraftPool &&
    !payload.activePack &&
    !payload.activeMixedPack &&
    !payload.activeCharPack
  );
}

export function applyCraftToRandomDeckCard(
  run: RunController,
  craft: CardCraftKind,
  payload: EventPayload,
): boolean {
  const candidates = run.state.deck.filter((c) => !c.craft);
  const pool = candidates.length > 0 ? candidates : run.state.deck;
  if (pool.length === 0) return false;
  const picked = run.rng.stream('event').pick(pool);
  picked.craft = craft;
  const cardName = CARD_BY_ID.get(picked.defId)?.name ?? picked.defId;
  const line = `卡牌【${cardName}】获得「${getCraftLabel(craft)}」工艺`;
  payload.resultLines.push(line);
  recordHistoryNote(run.state, line, 'event');
  return true;
}

export function grantEventPackOrFallback(
  run: RunController,
  tier: 'common' | 'select' | 'master',
  payload: EventPayload,
): void {
  const pack = generateMixedPack(run.state, tier, run.rng.stream('event'), { isBattleReward: false });
  openMixedPack(pack);
  payload.activeMixedPack = pack;
  const label = MIXED_PACK_TIER_META[tier].name;
  payload.resultLines.push(`获得【${label}】×1（5 选 1 乐手或卡牌，0 回收金）`);
}

export function grantEventCharPack(run: RunController, tier: CharPackTier, payload: EventPayload): void {
  const mixedTier = tier === 'high' ? 'select' : 'common';
  const pack = generateMixedPack(run.state, mixedTier, run.rng.stream('band'), { isBattleReward: false });
  openMixedPack(pack);
  payload.activeMixedPack = pack;
  const label = MIXED_PACK_TIER_META[mixedTier].name;
  payload.resultLines.push(`获得【${label}】×1（5 选 1 乐手或卡牌，0 回收金）`);
}

export function addNextBattleNervous(state: RunState, stacks: number, payload: EventPayload): void {
  state.eventFlags = state.eventFlags ?? {};
  const prev = Number(state.eventFlags.nextBattleNervous ?? 0);
  state.eventFlags.nextBattleNervous = prev + stacks;
  payload.resultLines.push(`下场战斗开场后台将多出 ${stacks} 层「紧张」`);
}

export function applyEventEffectList(
  run: RunController,
  effects: readonly EventEffectSpec[],
  payload: EventPayload,
): { ok: boolean; reason?: string } {
  const eventRng = run.rng.stream('event');
  const generalPool = getGeneralRewardPool(PHASE1_CARDS);

  for (const eff of effects) {
    switch (eff.type) {
      case 'gain_gold':
        run.addGold(eff.amount);
        payload.goldDelta += eff.amount;
        payload.resultLines.push(`获得 +${eff.amount} 金币`);
        break;
      case 'lose_gold':
        if (!run.spendGold(eff.amount)) return { ok: false, reason: '金币不足' };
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
        const times = Math.max(1, eff.count ?? 1);
        if (card) {
          for (let i = 0; i < times; i += 1) {
            run.addCardToDeck(card.id, { origin: 'event', acquiredFloor: run.state.floor, craft: eff.craft });
            payload.addedCardIds.push(card.id);
          }
          payload.resultLines.push(`获得卡牌【${card.name}】${times > 1 ? ` ×${times}` : ''}`);
        }
        break;
      }
      case 'add_random_relic':
      case 'add_random_event_relic': {
        const pools: ('common' | 'event')[] = eff.type === 'add_random_event_relic' ? ['event'] : ['common'];
        const relic = rollRelicFromPool(
          run.state.relicIds,
          {
            act: run.state.act,
            pools,
            rarities: eff.type === 'add_random_relic' ? (eff.rarities ?? ['common', 'uncommon', 'rare']) : undefined,
          },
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
      case 'add_next_battle_nervous': addNextBattleNervous(run.state, eff.stacks, payload); break;
      case 'apply_random_card_craft': applyCraftToRandomDeckCard(run, eff.craft, payload); break;
      case 'pick_card_craft': payload.pendingCraftPool = [...eff.crafts]; break;
      case 'grant_pack_reward': grantEventPackOrFallback(run, eff.tier, payload); break;
      case 'grant_char_pack_reward': grantEventCharPack(run, eff.tier, payload); break;
      case 'multiply_shop_prices':
        run.multiplyShopPrices(eff.factor);
        payload.resultLines.push(`本幕后续商店所有商品与删牌涨价 +${Math.round((eff.factor - 1) * 100)}%`);
        break;
      case 'team_perm_base_score':
        for (const m of run.state.members) m.permBaseScoreBonus = (m.permBaseScoreBonus ?? 0) + eff.amount;
        payload.resultLines.push(`全队永久基础能力值 +${eff.amount}`);
        break;
      case 'demote_random_non_n_or_curses': {
        const candidates = run.state.members.filter((m) => MEMBER_BY_ID.get(m.defId)?.rarity !== 'N' && m.star > 1);
        if (candidates.length > 0) {
          const pickedM = eventRng.pick(candidates);
          const dem = demoteMemberStar(run, pickedM.defId);
          const mName = MEMBER_BY_ID.get(pickedM.defId)?.name ?? pickedM.defId;
          payload.resultLines.push(`震荡代价：【${mName}】由 ${dem.prevStar}★ 降至 ${dem.newStar}★`);
        } else {
          const fb = CARD_BY_ID.get(eff.fallbackCardId);
          for (let i = 0; i < eff.fallbackCount; i += 1) {
            run.addCardToDeck(eff.fallbackCardId, { origin: 'event', acquiredFloor: run.state.floor });
            payload.addedCardIds.push(eff.fallbackCardId);
          }
          payload.resultLines.push(`全员均为 1★，改为塞入 ${eff.fallbackCount} 张【${fb?.name ?? eff.fallbackCardId}】`);
        }
        break;
      }
      case 'noop':
        if (eff.message) payload.resultLines.push(eff.message);
        break;
      case 'set_flag':
        run.state.eventFlags = run.state.eventFlags ?? {};
        run.state.eventFlags[eff.key] = eff.value;
        break;
    }
  }
  return { ok: true };
}

export function decideEventPackCard(run: RunController, slotIndex: number, decision: 'keep' | 'recycle'): { ok: boolean } {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activePack || !setPackCardDecision(payload.activePack, slotIndex, decision)) return { ok: false };
  run.saveCheckpoint('EVENT_DECIDE_PACK');
  return { ok: true };
}

export function recycleAllEventPackCards(run: RunController): { ok: boolean } {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activePack || !recycleAllPackCards(payload.activePack)) return { ok: false };
  run.saveCheckpoint('EVENT_RECYCLE_ALL_PACK');
  return { ok: true };
}

export function confirmEventPack(run: RunController): { ok: boolean; reason?: string; keptCount: number; recycledGold: number } {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activePack) return { ok: false, reason: '当前没有待分配事件卡包', keptCount: 0, recycledGold: 0 };
  const res = confirmCardPackAllocation(run, payload.activePack, 'event', payload.nodeKind);
  if (!res.ok) return res;
  payload.addedCardIds.push(...payload.activePack.keptCardIds);
  payload.goldDelta += res.recycledGold;
  payload.activePack = null;
  payload.resolved = isEventPayloadResolved(payload);
  run.saveCheckpoint('EVENT_CONFIRM_PACK');
  return res;
}

export function pickEventMixedPackSlot(
  run: RunController,
  slotIndex: number,
  replaceSlotIndex?: number,
): PickMixedPackResult {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activeMixedPack) return { ok: false, reason: '当前没有待选事件混搭包' };
  const res = pickMixedPackSlot(run, payload.activeMixedPack, slotIndex, {
    replaceSlotIndex,
    origin: 'event',
    nodeKind: payload.nodeKind,
  });
  if (res.ok) {
    if (res.pickedCardId) payload.addedCardIds.push(res.pickedCardId);
    if (res.summary) payload.resultLines.push(res.summary);
    payload.activeMixedPack = null;
    payload.resolved = isEventPayloadResolved(payload);
    run.saveCheckpoint('EVENT_PICK_MIXED_PACK');
  }
  return res;
}

export function abandonEventMixedPack(run: RunController): { ok: boolean; reason?: string; goldGained: number } {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activeMixedPack) return { ok: false, reason: '当前没有待选事件混搭包', goldGained: 0 };
  const res = abandonMixedPack(run, payload.activeMixedPack, payload.nodeKind);
  if (res.ok) {
    payload.resultLines.push(res.goldGained > 0 ? `放弃混搭包（盲盒指南 +${res.goldGained} 金）` : '放弃混搭包（0 回收金）');
    payload.goldDelta += res.goldGained;
    payload.activeMixedPack = null;
    payload.resolved = isEventPayloadResolved(payload);
    run.saveCheckpoint('EVENT_ABANDON_MIXED_PACK');
  }
  return res;
}

export function pickEventCharPackMember(run: RunController, memberDefId: string, replaceSlotIndex?: number): RecruitMemberResult {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activeCharPack) return { ok: false, reason: '当前没有待选事件角色包', goldGained: 0 };
  const res = recruitMemberFromCharPack(run, payload.activeCharPack, memberDefId, replaceSlotIndex);
  if (res.ok) {
    if (res.summary) payload.resultLines.push(res.summary);
    payload.goldDelta += res.goldGained;
    payload.activeCharPack = null;
    payload.resolved = isEventPayloadResolved(payload);
    run.saveCheckpoint('EVENT_PICK_CHAR_PACK');
  }
  return res;
}

export function abandonEventCharPack(run: RunController): { ok: boolean; reason?: string; goldGained: number } {
  const payload = run.state.currentRoom?.event;
  if (!payload?.activeCharPack) return { ok: false, reason: '当前没有待选事件角色包', goldGained: 0 };
  const res = abandonCharPack(run, payload.activeCharPack);
  if (res.ok) {
    payload.resultLines.push(`放弃角色包候选，回收 +${res.goldGained} 金币`);
    payload.goldDelta += res.goldGained;
    payload.activeCharPack = null;
    payload.resolved = isEventPayloadResolved(payload);
    run.saveCheckpoint('EVENT_ABANDON_CHAR_PACK');
  }
  return res;
}
