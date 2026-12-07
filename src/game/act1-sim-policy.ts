/**
 * V5.1 第一幕（Act 1）AI 模拟房间决策模块（免费 3 选 1 排练室 / 2×2 乐器行 / 11 事件）
 * 评分与卡包策略拆至 ./act1-sim-scoring.ts，严守 350 行红线。
 */
import { EVENT_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import {
  chooseNextMapNode,
  decideSimPackCards,
  evaluateCardForDeck,
  findWeakestDeckIndex,
  resolveSimCharPack,
  resolveSimMixedPack,
  type SimPlayerProfile,
} from './act1-sim-scoring';
import {
  abandonEventCharPack, abandonEventMixedPack, applyCraftAtEvent, canPickEventChoice, cashOutFlipMinigame,
  chooseEventOption, clearItabagObstacle, confirmEventPack, decideEventPackCard,
  ensureEventRoom, flipMinigameTile, leaveEventRoom, pickEventCharPackMember, pickEventMixedPackSlot,
  placeItabagItem, removeCardAtEvent, resolveRhythmMinigame, stopKnobMinigame,
  turnKnobMinigame, zipItabagAndSettle,
} from './event';
import { getMemberStarUpCost } from './member-roster';
import {
  chooseRehearsalFreeCraftCard,
  chooseRehearsalFreeRemoveCard,
  chooseRehearsalFreeStarPoint,
  ensureRehearsalRoom,
  leaveRehearsalRoom,
} from './rehearsal';
import type { RunController } from './run-state';
import {
  abandonShopMixedPack,
  buyShopPack,
  buyShopRelic,
  buyShopStarPoint,
  ensureShopRoom,
  getShopRemovePrice,
  leaveShopRoom,
  pickShopMixedPackSlot,
  removeCardAtShop,
} from './shop';

export {
  chooseNextMapNode,
  decideSimPackCards,
  evaluateCardForDeck,
  findWeakestDeckIndex,
  resolveSimCharPack,
  resolveSimMixedPack,
  type SimPlayerProfile,
};

export function handleSimRehearsal(run: RunController, _runIndex: number, profile: SimPlayerProfile): void {
  const room = ensureRehearsalRoom(run);
  if (!room) { leaveRehearsalRoom(run); return; }
  const s = run.state;

  const upgradable = s.members
    .map((m) => ({ m, def: MEMBER_BY_ID.get(m.defId) }))
    .filter((x) => x.def && x.def.rarity !== 'N' && x.m.star < 3)
    .sort((a, b) => {
      const aNear = a.m.star === 1 && a.m.starPoints >= 1 ? 1 : 0;
      const bNear = b.m.star === 1 && b.m.starPoints >= 1 ? 1 : 0;
      if (bNear !== aNear) return bNear - aNear;
      return b.m.star - a.m.star;
    });

  if (profile === 'casual') {
    const craft = room.craftOptions?.[0];
    if (craft && s.deck.length > 0) chooseRehearsalFreeCraftCard(run, 0, craft);
  } else if (upgradable[0] && (upgradable[0].m.star === 1 || s.floor >= 8)) {
    chooseRehearsalFreeStarPoint(run, upgradable[0].m.defId);
  } else if (s.deck.length >= 16) {
    chooseRehearsalFreeRemoveCard(run, findWeakestDeckIndex(run.getDeckCardIds()));
  } else if (room.craftOptions && room.craftOptions.length > 0 && s.deck.length > 0) {
    const preferred =
      room.craftOptions.find((c) => c === 'holo') ??
      room.craftOptions.find((c) => c === 'full_art') ??
      room.craftOptions[0]!;
    chooseRehearsalFreeCraftCard(run, 0, preferred);
  }
  leaveRehearsalRoom(run);
}

export function handleSimShop(run: RunController, profile: SimPlayerProfile): void {
  const shop = ensureShopRoom(run);
  if (!shop) { leaveShopRoom(run); return; }
  const s = run.state;

  if (profile !== 'casual') {
    for (const rel of shop.relics) {
      if (!rel.sold && rel.price <= s.gold) buyShopRelic(run, rel.offerId);
    }
    if (!shop.starUpUsed) {
      const target = s.members
        .map((m) => ({ m, cost: getMemberStarUpCost(MEMBER_BY_ID.get(m.defId)?.rarity ?? 'N') }))
        .filter((x) => x.m.star < 3 && x.cost !== null && s.gold >= run.getShopPrice(x.cost))
        .sort((a, b) => (b.m.starPoints - a.m.starPoints) || (a.cost! - b.cost!))[0];
      if (target) buyShopStarPoint(run, target.m.defId);
    }
    const rmPrice = getShopRemovePrice(s.shopRemoveCount, s.shopPriceMultiplier);
    if (!shop.removeUsed && s.gold >= rmPrice + 20 && s.deck.length >= 14) {
      removeCardAtShop(run, findWeakestDeckIndex(run.getDeckCardIds()));
    }
    for (const tier of ['select', 'common'] as const) {
      const offer = shop.packs?.find((p) => p.tier === tier && !p.sold);
      if (offer && s.gold >= offer.price) {
        if (buyShopPack(run, offer.offerId).ok && shop.activeMixedPack) {
          resolveSimMixedPack(
            run,
            shop.activeMixedPack,
            profile,
            (slotIdx, rep) => { pickShopMixedPackSlot(run, slotIdx, rep); },
            () => { abandonShopMixedPack(run); },
          );
        }
      }
    }
  }
  leaveShopRoom(run);
}

export function handleSimEvent(run: RunController, profile: SimPlayerProfile): void {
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
    const pickChoice =
      def.kind === 'special_battle' && (profile === 'casual' || (def.id === 'evt_battle_black_fest' && run.state.floor < 6))
        ? ev.dynamicChoices[ev.dynamicChoices.length - 1]!
        : ev.dynamicChoices[0]!;
    const res = chooseEventOption(run, pickChoice.id);
    if (res.enteredBattle) return;
  } else {
    const legal = def.choices.filter((c) => canPickEventChoice(run.state, c).ok);
    const chosen =
      profile === 'casual'
        ? legal[legal.length - 1] ?? def.choices[0]!
        : legal.find((c) => c.effects.some((e) => e.type === 'add_relic_by_id' || e.type === 'remove_deck_card')) ??
          legal[legal.length - 1] ??
          def.choices[0]!;
    chooseEventOption(run, chosen.id);
  }

  const curEv = run.state.currentRoom?.event;
  if (curEv?.pendingCraftPool && run.state.deck.length > 0) applyCraftAtEvent(run, 0);
  while ((run.state.currentRoom?.event?.pendingRemoveCount ?? 0) > 0 && run.state.deck.length > 1) {
    removeCardAtEvent(run, findWeakestDeckIndex(run.getDeckCardIds()));
  }
  if (run.state.currentRoom?.event?.activeMixedPack) {
    resolveSimMixedPack(
      run,
      run.state.currentRoom.event.activeMixedPack,
      profile,
      (slotIdx, rep) => { pickEventMixedPackSlot(run, slotIdx, rep); },
      () => { abandonEventMixedPack(run); },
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
