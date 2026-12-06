/**
 * V5.0 第一幕（Act 1）AI 模拟房间决策模块（排练室 / 乐器行 / 11 事件）
 * 评分与卡包策略拆至 ./act1-sim-scoring.ts，严守 350 行红线。
 */
import { EVENT_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import {
  chooseNextMapNode,
  decideSimPackCards,
  evaluateCardForDeck,
  findWeakestDeckIndex,
  resolveSimCharPack,
  type SimPlayerProfile,
} from './act1-sim-scoring';
import { getMemberStarUpCost } from './char-pack';
import {
  abandonEventCharPack, applyCraftAtEvent, canPickEventChoice, cashOutFlipMinigame,
  chooseEventOption, clearItabagObstacle, confirmEventPack, decideEventPackCard,
  ensureEventRoom, flipMinigameTile, leaveEventRoom, pickEventCharPackMember,
  placeItabagItem, removeCardAtEvent, resolveRhythmMinigame, stopKnobMinigame,
  turnKnobMinigame, zipItabagAndSettle,
} from './event';
import {
  abandonRehearsalCharPack, buyRehearsalStarPoint, chooseRehearsalFreeCharPack,
  ensureRehearsalRoom, leaveRehearsalRoom, pickRehearsalCharPackMember,
} from './rehearsal';
import type { RunController } from './run-state';
import {
  abandonShopCharPack, buyShopCard, buyShopCharPack, buyShopPack, buyShopRelic,
  confirmShopPack, decideShopPackCard, ensureShopRoom, getShopRemovePrice,
  leaveShopRoom, pickShopCharPackMember, removeCardAtShop,
} from './shop';

export {
  chooseNextMapNode,
  decideSimPackCards,
  evaluateCardForDeck,
  findWeakestDeckIndex,
  resolveSimCharPack,
  type SimPlayerProfile,
};

export function handleSimRehearsal(run: RunController, _runIndex: number, profile: SimPlayerProfile): void {
  const room = ensureRehearsalRoom(run);
  if (!room) { leaveRehearsalRoom(run); return; }
  const s = run.state;
  const npcCount = s.members.filter((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N').length;

  const upgradable = s.members
    .map((m) => {
      const def = MEMBER_BY_ID.get(m.defId);
      const cost = def ? getMemberStarUpCost(def.rarity) : null;
      return { m, def, cost };
    })
    .filter((x) => x.def && x.def.rarity !== 'N' && x.m.star < 3 && x.cost !== null)
    .sort((a, b) => {
      const aInstant = a.m.star === 1 || a.m.starPoints >= 1 ? 1 : 0;
      const bInstant = b.m.star === 1 || b.m.starPoints >= 1 ? 1 : 0;
      if (bInstant !== aInstant) return bInstant - aInstant;
      return (a.cost ?? 999) - (b.cost ?? 999);
    });

  const bestUp = upgradable[0];
  const wantPaidStarUp =
    profile !== 'casual' &&
    bestUp &&
    bestUp.cost !== null &&
    s.gold >= bestUp.cost &&
    (npcCount <= 2 || s.floor >= 8);

  if (wantPaidStarUp) {
    const reserve = s.floor >= 9 ? 0 : 40;
    for (let guard = 0; guard < 4; guard += 1) {
      const target = s.members
        .map((m) => ({ m, cost: getMemberStarUpCost(MEMBER_BY_ID.get(m.defId)?.rarity ?? 'N') }))
        .filter((x) => x.m.star < 3 && x.cost !== null && s.gold >= x.cost + reserve)
        .sort((a, b) => (a.m.star === 1 ? -1 : 0) - (b.m.star === 1 ? -1 : 0) || (a.cost! - b.cost!))[0];
      if (!target || !buyRehearsalStarPoint(run, target.m.defId).ok) break;
    }
  } else if (chooseRehearsalFreeCharPack(run).ok && room.activeCharPack) {
    resolveSimCharPack(
      run,
      room.activeCharPack,
      profile,
      (id, slot) => { pickRehearsalCharPackMember(run, id, slot); },
      () => { abandonRehearsalCharPack(run); },
    );
  }
  leaveRehearsalRoom(run);
}

export function handleSimShop(run: RunController, profile: SimPlayerProfile): void {
  const shop = ensureShopRoom(run);
  if (!shop) { leaveShopRoom(run); return; }
  const s = run.state;
  const npcCount = s.members.filter((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N').length;

  if (profile !== 'casual') {
    if (shop.charPack && !shop.charPack.sold && npcCount >= 2 && s.gold >= shop.charPack.price + 10) {
      if (buyShopCharPack(run).ok && shop.activeCharPack) {
        resolveSimCharPack(
          run,
          shop.activeCharPack,
          profile,
          (id, slot) => { pickShopCharPackMember(run, id, slot); },
          () => { abandonShopCharPack(run); },
        );
      }
    }
    for (const rel of shop.relics) {
      if (!rel.sold && rel.price <= s.gold) buyShopRelic(run, rel.offerId);
    }
    const rmPrice = getShopRemovePrice(s.shopRemoveCount, s.shopPriceMultiplier);
    if (!shop.removeUsed && s.gold >= rmPrice + 35 && s.deck.length >= 14) {
      removeCardAtShop(run, findWeakestDeckIndex(run.getDeckCardIds()));
    }
    const selectPack = shop.packs?.find((p) => p.tier === 'select' && !p.sold);
    if (selectPack && s.gold >= selectPack.price + 25) {
      if (buyShopPack(run, selectPack.offerId).ok && shop.activePack) {
        decideSimPackCards(shop.activePack, s.deck.length, profile, (slot, dec) => decideShopPackCard(run, slot, dec));
        confirmShopPack(run);
      }
    }
  }
  const sortedCards = [...shop.cards].sort(
    (a, b) => evaluateCardForDeck(b.cardId, s.deck.length) - evaluateCardForDeck(a.cardId, s.deck.length),
  );
  for (const offer of sortedCards) {
    if (!offer.sold && offer.price <= s.gold && evaluateCardForDeck(offer.cardId, s.deck.length) >= 75) {
      buyShopCard(run, offer.offerId);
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
