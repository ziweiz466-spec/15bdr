/**
 * V5.1 第一幕（Act 1）AI 模拟房间决策模块（免费 3 选 1 排练室 / 2×2 乐器行 / 11 事件）
 * 评分与卡包策略拆至 ./act1-sim-scoring.ts，严守 350 行红线。
 */
import { CARD_BY_ID, EVENT_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import {
  chooseNextMapNode,
  decideSimPackCards,
  evaluateCardForDeck,
  findWeakestDeckIndex,
  pickBestRehearsalTarget,
  resolveSimCharPack,
  resolveSimMixedPack,
  type SimPlayerProfile,
} from './act1-sim-scoring';
import {
  abandonEventCharPack, applyCraftAtEvent, canPickEventChoice, cashOutFlipMinigame,
  chooseEventOption, clearItabagObstacle, confirmEventMixedPack, confirmEventPack, decideEventPackCard,
  ensureEventRoom, flipMinigameTile, leaveEventRoom, pickEventCharPackMember,
  placeItabagItem, recycleEventMixedPackSlot, removeCardAtEvent, resolveRhythmMinigame, stopKnobMinigame,
  turnKnobMinigame, zipItabagAndSettle,
} from './event';
import { allocateRehearsalPointInRun } from './member-roster';
import {
  chooseRehearsalGainPoint,
  chooseRehearsalRestStamina,
  ensureRehearsalRoom,
  leaveRehearsalRoom,
} from './rehearsal';
import type { RunController } from './run-state';
import {
  buyShopPack,
  buyShopRelic,
  confirmShopMixedPack,
  ensureShopRoom,
  getShopRemovePrice,
  isCardLockedForShopRemove,
  leaveShopRoom,
  recycleShopMixedPackSlot,
  removeCardAtShop,
} from './shop';

export interface SimRunTracker {
  rehearsalRestCount: number;
  rehearsalPointCount: number;
  rehearsalPointsAllocated: number;
  recycleGoldTotal: number;
  shopPacksBought: number;
  shopRelicsBought: number;
  shopRelicGoldSpent: number;
  shopRemovesUsed: number;
  shopRemoveGoldSpent: number;
}

export {
  chooseNextMapNode,
  decideSimPackCards,
  evaluateCardForDeck,
  findWeakestDeckIndex,
  resolveSimCharPack,
  resolveSimMixedPack,
  type SimPlayerProfile,
};

function findBestCraftTargetIdx(run: RunController): number {
  let bestIdx = 0;
  let bestVal = -Infinity;
  run.state.deck.forEach((c, idx) => {
    if (c.craft) return;
    const def = CARD_BY_ID.get(c.defId);
    if (!def || def.color === 'black' || def.id === 'gray_scratched_disc') return;
    const val = evaluateCardForDeck(c.defId, run.state.deck.length, run.state, 'specialized') + (def.rarity === 'signature' ? 20 : 0);
    if (val > bestVal) { bestVal = val; bestIdx = idx; }
  });
  return bestIdx;
}

const RELIC_BUY_PRIORITY: Readonly<Record<string, number>> = {
  relic_overclock_amp: 98,
  relic_condenser_mic: 95,
  relic_glowstick: 92,
  relic_spare_pick: 90,
  relic_folding_stand: 88,
  relic_metronome: 86,
  relic_earplugs: 84,
  relic_tuner_used: 82,
  relic_ticket_stub: 78,
  relic_pack_radar: 76,
  relic_handmade_sleeve: 74,
};

export function handleSimRehearsal(
  run: RunController,
  _runIndex: number,
  profile: SimPlayerProfile,
  tracker?: SimRunTracker,
): void {
  const room = ensureRehearsalRoom(run);
  if (!room) { leaveRehearsalRoom(run); return; }
  const s = run.state;
  const targetId = pickBestRehearsalTarget(s);

  // V5.2 排练室二选一：低体力（≤1，或 Boss 前 F9 体力≤2）选休息回体，否则拿排练点智能分配
  const needBossStamina = s.floor >= 9 && s.stamina <= 2;
  const shouldRest =
    s.stamina < s.maxStamina &&
    (profile === 'casual' || s.stamina <= 1 || needBossStamina || !targetId);
  if (shouldRest) {
    if (chooseRehearsalRestStamina(run).ok && tracker) tracker.rehearsalRestCount += 1;
  } else {
    if (chooseRehearsalGainPoint(run).ok && tracker) tracker.rehearsalPointCount += 1;
    while (run.state.rehearsalPoints > 0) {
      const nextTarget = pickBestRehearsalTarget(run.state);
      if (!nextTarget) break;
      const res = allocateRehearsalPointInRun(run, nextTarget);
      if (!res.ok) break;
      if (tracker) tracker.rehearsalPointsAllocated += 1;
    }
  }
  leaveRehearsalRoom(run);
}

export function handleSimShop(
  run: RunController,
  profile: SimPlayerProfile,
  tracker?: SimRunTracker,
): void {
  const shop = ensureShopRoom(run);
  if (!shop) { leaveShopRoom(run); return; }
  const s = run.state;

  if (profile === 'casual') {
    const commonOffer = shop.packs?.find((p) => p.tier === 'common');
    if (commonOffer && s.gold >= commonOffer.price + 20) {
      if (buyShopPack(run, commonOffer.offerId).ok && shop.activeMixedPack) {
        if (tracker) tracker.shopPacksBought += 1;
        resolveSimMixedPack(
          run,
          shop.activeMixedPack,
          profile,
          (slotIdx) => { recycleShopMixedPackSlot(run, slotIdx); },
          (rep) => {
            const res = confirmShopMixedPack(run, typeof rep === 'number' ? { replaceSlotIndex: rep } : undefined);
            if (tracker && res.ok) tracker.recycleGoldTotal += res.totalGoldGained;
          },
        );
      }
    }
    leaveShopRoom(run);
    return;
  }

  // 1. 优先按强度购买第 2 栏 3 件遗物（不补货）
  const sortedRelics = [...shop.relics]
    .filter((r) => !r.sold)
    .sort((a, b) => (RELIC_BUY_PRIORITY[b.relicId] ?? 70) - (RELIC_BUY_PRIORITY[a.relicId] ?? 70));
  for (const rel of sortedRelics) {
    if (rel.price <= s.gold) {
      const res = buyShopRelic(run, rel.offerId);
      if (res.ok && tracker) {
        tracker.shopRelicsBought += 1;
        tracker.shopRelicGoldSpent += res.price ?? rel.price;
      }
    }
  }

  // 2. 第 3 栏删卡区（跨幕递增，严格避开锁定招牌/工具牌）
  const rmPrice = getShopRemovePrice(s.shopRemoveCount, s.shopPriceMultiplier, s.act, s.relicIds);
  const removableIdx = findWeakestDeckIndex(run.getDeckCardIds(), s);
  const canRemoveTarget =
    removableIdx >= 0 && removableIdx < s.deck.length && !isCardLockedForShopRemove(s.deck[removableIdx]!);
  const hasTrash = s.deck.some((c) => c.defId.startsWith('curse_') || c.defId === 'gray_scratched_disc');
  const hasStarterRed = s.deck.some((c) => c.defId === 'starter_full_play');
  if (!shop.removeUsed && canRemoveTarget && s.gold >= rmPrice && (hasTrash || (hasStarterRed && s.deck.length >= 15))) {
    const res = removeCardAtShop(run, removableIdx);
    if (res.ok && tracker) {
      tracker.shopRemovesUsed += 1;
      tracker.shopRemoveGoldSpent += res.price ?? rmPrice;
    }
  }

  // 3. 第 1 栏卡包区（白银/黄金/角色卡包，买后补货涨价；至多买 2 包控涨价成本）
  const hasNpc = s.members.some((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N');
  const nearStarUp = s.members.some((m) => m.starPoints > 0 && m.star < 3);
  const packOrder: readonly ('character' | 'select' | 'common')[] =
    hasNpc || nearStarUp ? ['character', 'select', 'common'] : ['select', 'character', 'common'];

  let boughtPacks = 0;
  for (const tier of packOrder) {
    if (boughtPacks >= 2) break;
    const offer = shop.packs?.find((p) => p.tier === tier);
    const maxPay = tier === 'select' ? 110 : 75;
    if (offer && s.gold >= offer.price && offer.price <= maxPay) {
      if (buyShopPack(run, offer.offerId).ok && shop.activeMixedPack) {
        boughtPacks += 1;
        if (tracker) tracker.shopPacksBought += 1;
        resolveSimMixedPack(
          run,
          shop.activeMixedPack,
          profile,
          (slotIdx) => { recycleShopMixedPackSlot(run, slotIdx); },
          (rep) => {
            const res = confirmShopMixedPack(run, typeof rep === 'number' ? { replaceSlotIndex: rep } : undefined);
            if (tracker && res.ok) tracker.recycleGoldTotal += res.totalGoldGained;
          },
        );
      }
    }
  }
  leaveShopRoom(run);
}

export function handleSimEvent(
  run: RunController,
  profile: SimPlayerProfile,
  tracker?: SimRunTracker,
): void {
  const ev = ensureEventRoom(run);
  if (!ev) { leaveEventRoom(run); return; }
  const def = EVENT_BY_ID.get(ev.eventId);
  if (!def) { leaveEventRoom(run); return; }

  if (ev.minigame?.kind === 'flip') {
    const flips = profile === 'casual' ? 1 : 2;
    for (let i = 0; i < flips && !ev.resolved; i += 1) flipMinigameTile(run, i);
    if (!ev.resolved) cashOutFlipMinigame(run);
  } else if (ev.minigame?.kind === 'rhythm') {
    if (profile === 'casual') resolveRhythmMinigame(run, 1, false);
    else if (profile === 'specialized') resolveRhythmMinigame(run, run.rng.stream('event').next() < 0.65 ? 3 : 2, false);
    else resolveRhythmMinigame(run, run.rng.stream('event').next() < 0.45 ? 3 : 2, false);
  } else if (ev.minigame?.kind === 'knob') {
    turnKnobMinigame(run);
    if (!ev.resolved) stopKnobMinigame(run);
  } else if (ev.minigame?.kind === 'itabag') {
    clearItabagObstacle(run);
    const items = [...ev.minigame.queue].sort((a, b) => b.valueRank - a.valueRank);
    for (const it of items) {
      let placed = false;
      for (const rot of [false, true]) {
        for (let r = 0; r < 4 && !placed; r += 1) {
          for (let c = 0; c < 4 && !placed; c += 1) {
            if (placeItabagItem(run, it.itemId, r, c, rot, false).ok) placed = true;
          }
        }
      }
    }
    zipItabagAndSettle(run);
  } else if (ev.dynamicChoices && ev.dynamicChoices.length > 0) {
    const decline = ev.dynamicChoices[ev.dynamicChoices.length - 1]!;
    const accept = ev.dynamicChoices[0]!;
    let shouldDecline = profile === 'casual';
    if (def.kind === 'special_battle') {
      const hasTwoStar = run.state.members.some((m) => m.star >= 2);
      if (def.id === 'evt_battle_black_fest' && (!hasTwoStar || run.state.floor < 6)) shouldDecline = true;
      if (def.id === 'evt_battle_record_shop' && run.state.floor < 5) shouldDecline = true;
    }
    const res = chooseEventOption(run, (shouldDecline ? decline : accept).id);
    if (res.enteredBattle) return;
  } else {
    const legal = def.choices.filter((c) => canPickEventChoice(run.state, c).ok);
    const safeChoice = legal[legal.length - 1] ?? def.choices[0]!;
    let chosen = safeChoice;
    if (profile !== 'casual') {
      // 高风险负面事件：specialized 避开高利贷与降星电子管，仅在安全/收益高时接
      if (def.id === 'evt_risk_loan_shark') {
        chosen = safeChoice;
      } else if (def.id === 'evt_risk_vintage_tube') {
        const hasTwoStar = run.state.members.some((m) => m.star >= 2);
        chosen = hasTwoStar ? safeChoice : legal[0] ?? safeChoice;
      } else if (def.id === 'evt_risk_mod_amp') {
        chosen = profile === 'specialized' ? safeChoice : legal[0] ?? safeChoice;
      } else {
        chosen =
          legal.find((c) => c.effects.some((e) => e.type === 'add_relic_by_id' || e.type === 'grant_pack_reward' || e.type === 'remove_deck_card')) ??
          safeChoice;
      }
    }
    chooseEventOption(run, chosen.id);
  }

  const curEv = run.state.currentRoom?.event;
  if (curEv?.pendingCraftPool && run.state.deck.length > 0) applyCraftAtEvent(run, findBestCraftTargetIdx(run));
  while ((run.state.currentRoom?.event?.pendingRemoveCount ?? 0) > 0 && run.state.deck.length > 1) {
    removeCardAtEvent(run, findWeakestDeckIndex(run.getDeckCardIds(), run.state));
  }
  if (run.state.currentRoom?.event?.activeMixedPack) {
    resolveSimMixedPack(
      run,
      run.state.currentRoom.event.activeMixedPack,
      profile,
      (slotIdx) => { recycleEventMixedPackSlot(run, slotIdx); },
      (rep) => {
        const res = confirmEventMixedPack(run, typeof rep === 'number' ? { replaceSlotIndex: rep } : undefined);
        if (tracker && res.ok) tracker.recycleGoldTotal += res.totalGoldGained;
      },
    );
  }
  if (run.state.currentRoom?.event?.activePack) {
    decideSimPackCards(run.state.currentRoom.event.activePack, run.state.deck.length, profile, (slot, dec) =>
      decideEventPackCard(run, slot, dec),
    );
    confirmEventPack(run);
  }
  if (run.state.currentRoom?.event?.activeCharPack) {
    resolveSimCharPack(
      run,
      run.state.currentRoom.event.activeCharPack,
      profile,
      (id, slot) => { pickEventCharPackMember(run, id, slot); },
      () => { abandonEventCharPack(run); },
    );
  }
  if (run.state.phase === 'event') leaveEventRoom(run);
}
