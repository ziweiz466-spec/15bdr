/**
 * V5.0 / V6.2 事件效果原语执行与事件内卡包/角色包结算（严守 350 行红线）
 */
import { ACT1_RELICS, CARD_BY_ID, MEMBER_BY_ID, PHASE1_CARDS, RELIC_BY_ID } from '../content/catalog';
import type { CardCraftKind, CharPackTier, EventEffectSpec } from '../content/types';
import { demoteMemberStar } from './char-pack';
import {
  applyCraftAndCopyAtEvent,
  chooseRelicAtEvent,
  copyCardAtEvent,
  grantEventRelicWithMutex,
  pickCardChoiceAtEvent,
  pickRareThreeFromPool,
  recruitRandomReplaceNOrPoints,
} from './event-member-effects';
import {
  abandonEventCharPack,
  abandonEventMixedPack,
  confirmEventMixedPack,
  confirmEventPack,
  decideEventPackCard,
  pickEventCharPackMember,
  recycleAllEventPackCards,
  recycleEventMixedPackSlot,
} from './event-pack-actions';
import {
  generateMixedPack,
  MIXED_PACK_TIER_META,
  openMixedPack,
} from './mixed-pack';
import { rollRelicFromPool } from './relics';
import { getGeneralRewardPool } from './reward-pool';
import { recordHistoryNote } from './run-history';
import type { RunController } from './run-state';
import type { EventPayload, RunState } from './run-types';

export const EVENT_RELIC_EMPTY_FALLBACK_GOLD = 55;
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
    (payload.pendingCopyCount ?? 0) <= 0 &&
    !payload.pendingCraftPool &&
    !payload.pendingCraftAndCopyPool &&
    !payload.pendingCardChoice &&
    !payload.pendingRelicChoice &&
    !payload.activePack &&
    !payload.activeMixedPack &&
    !payload.activeCharPack
  );
}

export function applyCraftToRandomDeckCard(run: RunController, craft: CardCraftKind, payload: EventPayload): boolean {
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
  payload.resultLines.push(`获得【${label}】×1（1+3 默认全收，可单向回收换金）`);
}

export function grantEventCharPack(run: RunController, tier: CharPackTier, payload: EventPayload): void {
  const mixedTier = tier === 'high' ? 'select' : 'common';
  const pack = generateMixedPack(run.state, mixedTier, run.rng.stream('band'), { isBattleReward: false });
  openMixedPack(pack);
  payload.activeMixedPack = pack;
  const label = MIXED_PACK_TIER_META[mixedTier].name;
  payload.resultLines.push(`获得【${label}】×1（1+3 默认全收，可单向回收换金）`);
}

export function addNextBattleNervous(state: RunState, stacks: number, payload: EventPayload): void {
  state.eventFlags = state.eventFlags ?? {};
  const prev = Number(state.eventFlags.nextBattleNervous ?? 0);
  state.eventFlags.nextBattleNervous = prev + stacks;
  payload.resultLines.push(`下场战斗开场后台将多出 ${stacks} 层「紧张」`);
}

export function isDeckCardEligibleForFilter(
  defId: string,
  origin: string | undefined,
  filter?: 'starter' | 'black' | 'non_locked',
): boolean {
  const def = CARD_BY_ID.get(defId);
  if (!filter) return true;
  if (filter === 'starter') return def?.rarity === 'starter';
  if (filter === 'black') return def?.color === 'black';
  return origin !== 'member_signature' && origin !== 'member_tool' && def?.rarity !== 'signature' && def?.rarity !== 'npc_tool';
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
      case 'lose_stamina':
        if (!run.consumeStamina(eff.amount)) return { ok: false, reason: '体力不足' };
        payload.resultLines.push(`扣除 ${eff.amount} 点体力`);
        break;
      case 'restore_stamina': {
        const gained = run.restoreStamina(eff.amount);
        payload.resultLines.push(gained > 0 ? `恢复 ${gained} 点体力` : '体力已满（+0 体力）');
        break;
      }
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
        const pickedId = eff.altCardId && eventRng.next() < 0.5 ? eff.altCardId : eff.cardId;
        const card = CARD_BY_ID.get(pickedId);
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
      case 'remove_card_by_id': {
        let rem = Math.max(1, eff.count ?? 1);
        for (let i = run.state.deck.length - 1; i >= 0 && rem > 0; i -= 1) {
          if (run.state.deck[i]!.defId === eff.cardId) {
            const removed = run.removeCardFromDeck(i, { triggerRelics: false });
            if (removed) {
              payload.removedCardIds.push(removed.defId);
              rem -= 1;
            }
          }
        }
        const cName = CARD_BY_ID.get(eff.cardId)?.name ?? eff.cardId;
        payload.resultLines.push(`交出卡牌【${cName}】`);
        break;
      }
      case 'pick_rare_card_choice': {
        const picks = pickRareThreeFromPool(run, eff.count);
        if (picks.length > 0) payload.pendingCardChoice = picks;
        break;
      }
      case 'add_random_relic':
      case 'add_random_event_relic': {
        const pools: ('common' | 'event')[] = eff.type === 'add_random_event_relic' ? ['event'] : ['common'];
        const relic = rollRelicFromPool(
          run.state.relicIds,
          { act: run.state.act, pools, rarities: eff.type === 'add_random_relic' ? (eff.rarities ?? ['common', 'uncommon', 'rare']) : undefined },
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
      case 'add_relic_by_id':
        grantEventRelicWithMutex(run, eff.relicId, payload, {
          fallbackRelicId: eff.fallbackRelicId,
          fallbackGold: eff.fallbackGold,
          fallbackRemoveCount: eff.fallbackRemoveCount,
        });
        break;
      case 'remove_relic_by_id': {
        const rName = RELIC_BY_ID.get(eff.relicId)?.name ?? eff.relicId;
        if (run.removeRelic(eff.relicId)) payload.resultLines.push(`交出遗物【${rName}】`);
        break;
      }
      case 'pick_relic_from_list':
        payload.pendingRelicChoice = [...eff.relicIds];
        break;
      case 'remove_deck_card': {
        const eligible = run.state.deck.filter((c) => isDeckCardEligibleForFilter(c.defId, c.origin, eff.filter)).length;
        const removable = Math.min(eligible, Math.max(0, run.state.deck.length - MIN_DECK_SIZE_FOR_EVENT_REMOVE));
        const count = Math.min(eff.count, removable);
        payload.pendingRemoveCount += count;
        if (eff.filter) payload.pendingRemoveFilter = eff.filter;
        if (count === 0) payload.resultLines.push('当前没有符合条件的可移除卡牌');
        break;
      }
      case 'remove_random_card_by_rarity': {
        const allow = new Set(eff.rarities);
        const indices = run.state.deck
          .map((c, idx) => ({ idx, r: CARD_BY_ID.get(c.defId)?.rarity }))
          .filter((x) => x.r && allow.has(x.r as 'uncommon' | 'rare'))
          .map((x) => x.idx);
        if (indices.length > 0 && run.state.deck.length > 1) {
          const rmIdx = eventRng.pick(indices);
          const rm = run.removeCardFromDeck(rmIdx);
          if (rm) {
            payload.removedCardIds.push(rm.defId);
            payload.resultLines.push(`交出卡牌【${CARD_BY_ID.get(rm.defId)?.name ?? rm.defId}】`);
          }
        }
        break;
      }
      case 'remove_random_non_starter_card': {
        const candidates = run.state.deck
          .map((c, idx) => ({ idx, def: CARD_BY_ID.get(c.defId), orig: c.origin }))
          .filter((x) => x.def && x.def.rarity !== 'starter' && x.def.rarity !== 'signature' && x.def.rarity !== 'npc_tool' && x.orig !== 'member_signature' && x.orig !== 'member_tool');
        const fallback = run.state.deck
          .map((c, idx) => ({ idx, def: CARD_BY_ID.get(c.defId), orig: c.origin }))
          .filter((x) => isDeckCardEligibleForFilter(x.def?.id ?? '', x.orig, 'non_locked'));
        const pool = candidates.length > 0 ? candidates : fallback;
        if (pool.length > 0 && run.state.deck.length > 1) {
          const picked = eventRng.pick(pool);
          const rm = run.removeCardFromDeck(picked.idx);
          if (rm) {
            payload.removedCardIds.push(rm.defId);
            payload.resultLines.push(`丢弃包袱：永久移除【${CARD_BY_ID.get(rm.defId)?.name ?? rm.defId}】`);
          }
        }
        break;
      }
      case 'remove_all_black_cards': {
        let removedCount = 0;
        for (let i = run.state.deck.length - 1; i >= 0 && run.state.deck.length > 1; i -= 1) {
          if (CARD_BY_ID.get(run.state.deck[i]!.defId)?.color === 'black') {
            const rm = run.removeCardFromDeck(i);
            if (rm) {
              payload.removedCardIds.push(rm.defId);
              removedCount += 1;
            }
          }
        }
        payload.resultLines.push(removedCount > 0 ? `公关摆平：销毁全部 ${removedCount} 张黑牌诅咒` : '牌组中暂无黑牌诅咒');
        break;
      }
      case 'copy_deck_card':
        payload.pendingCopyCount = (payload.pendingCopyCount ?? 0) + eff.count;
        break;
      case 'craft_and_copy_deck_card':
        payload.pendingCraftAndCopyPool = [eff.craft];
        break;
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
        const cands = run.state.members.filter((m) => MEMBER_BY_ID.get(m.defId)?.rarity !== 'N' && m.star > 1);
        if (cands.length > 0) {
          const pickedM = eventRng.pick(cands);
          const dem = demoteMemberStar(run, pickedM.defId);
          payload.resultLines.push(`震荡代价：【${MEMBER_BY_ID.get(pickedM.defId)?.name ?? pickedM.defId}】由 ${dem.prevStar}★ 降至 ${dem.newStar}★`);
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
      case 'recruit_random_replace_n_or_points':
        recruitRandomReplaceNOrPoints(run, payload, eff.ssrChance, eff.fallbackPoints);
        break;
      case 'noop':
        payload.resultLines.push(eff.message ?? '无事发生，转身离开。');
        break;
      case 'set_flag':
        run.state.eventFlags = run.state.eventFlags ?? {};
        run.state.eventFlags[eff.key] = eff.value;
        break;
    }
  }
  return { ok: true };
}

export {
  abandonEventCharPack, abandonEventMixedPack, applyCraftAndCopyAtEvent, chooseRelicAtEvent,
  confirmEventMixedPack, confirmEventPack, copyCardAtEvent, decideEventPackCard,
  pickCardChoiceAtEvent, pickEventCharPackMember, recycleAllEventPackCards, recycleEventMixedPackSlot,
};
