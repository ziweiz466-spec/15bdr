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

function findBestCraftTargetIdx(run: RunController): number {
  let bestIdx = 0;
  let bestVal = -Infinity;
  run.state.deck.forEach((c, idx) => {
    if (c.craft) return;
    const def = CARD_BY_ID.get(c.defId);
    if (!def || def.color === 'black' || def.color === 'gray') return;
    const val = evaluateCardForDeck(c.defId, run.state.deck.length, run.state, 'specialized') + (def.rarity === 'signature' ? 20 : 0);
    if (val > bestVal) { bestVal = val; bestIdx = idx; }
  });
  return bestIdx;
}

export function handleSimRehearsal(run: RunController, _runIndex: number, profile: SimPlayerProfile): void {
  const room = ensureRehearsalRoom(run);
  if (!room) { leaveRehearsalRoom(run); return; }
  const s = run.state;

  const upgradable = s.members
    .map((m) => ({ m, def: MEMBER_BY_ID.get(m.defId) }))
    .filter((x) => x.def && x.def.rarity !== 'N' && x.m.star < 3)
    .sort((a, b) => {
      const aBreak = a.m.star === 1 && a.m.starPoints >= 1 ? 2 : a.m.star === 1 ? 1 : 0;
      const bBreak = b.m.star === 1 && b.m.starPoints >= 1 ? 2 : b.m.star === 1 ? 1 : 0;
      if (bBreak !== aBreak) return bBreak - aBreak;
      return (b.def?.baseScore ?? 0) - (a.def?.baseScore ?? 0);
    });

  const hasTwoStar = s.members.some((m) => m.star >= 2);
  const hasCurse = s.deck.some((c) => c.defId.startsWith('curse_') || c.defId === 'gray_scratched_disc');

  if (profile === 'casual') {
    const craft = room.craftOptions?.[0];
    if (craft && s.deck.length > 0) chooseRehearsalFreeCraftCard(run, 0, craft);
  } else if (hasCurse) {
    chooseRehearsalFreeRemoveCard(run, findWeakestDeckIndex(run.getDeckCardIds(), s));
  } else if (upgradable[0] && (!hasTwoStar || (upgradable[0].m.star === 1 && upgradable[0].m.starPoints >= 1))) {
    chooseRehearsalFreeStarPoint(run, upgradable[0].m.defId);
  } else if (profile === 'specialized' && room.craftOptions && (room.craftOptions.includes('holo') || room.craftOptions.includes('full_art')) && s.deck.length > 0) {
    const preferred = room.craftOptions.includes('full_art') ? 'full_art' : 'holo';
    chooseRehearsalFreeCraftCard(run, findBestCraftTargetIdx(run), preferred);
  } else if (s.deck.length >= 16) {
    chooseRehearsalFreeRemoveCard(run, findWeakestDeckIndex(run.getDeckCardIds(), s));
  } else if (upgradable[0]) {
    chooseRehearsalFreeStarPoint(run, upgradable[0].m.defId);
  } else if (room.craftOptions && room.craftOptions.length > 0 && s.deck.length > 0) {
    chooseRehearsalFreeCraftCard(run, findBestCraftTargetIdx(run), room.craftOptions[0]!);
  }
  leaveRehearsalRoom(run);
}

export function handleSimShop(run: RunController, profile: SimPlayerProfile): void {
  const shop = ensureShopRoom(run);
  if (!shop) { leaveShopRoom(run); return; }
  const s = run.state;

  if (profile !== 'casual') {
    // 1. 优先买高价值遗物
    for (const rel of shop.relics) {
      if (!rel.sold && rel.price <= s.gold) buyShopRelic(run, rel.offerId);
    }
    // 2. 集中升星到 2★（声乐排练台）
    if (!shop.starUpUsed) {
      const target = s.members
        .map((m) => ({ m, cost: getMemberStarUpCost(MEMBER_BY_ID.get(m.defId)?.rarity ?? 'N') }))
        .filter((x) => x.m.star === 1 && x.cost !== null && s.gold >= run.getShopPrice(x.cost))
        .sort((a, b) => (b.m.starPoints - a.m.starPoints) || (a.cost! - b.cost!))[0];
      if (target) buyShopStarPoint(run, target.m.defId);
    }
    // 3. 删废牌/诅咒
    const rmPrice = getShopRemovePrice(s.shopRemoveCount, s.shopPriceMultiplier);
    const hasTrash = s.deck.some((c) => c.defId.startsWith('curse_') || c.defId === 'gray_scratched_disc');
    if (!shop.removeUsed && s.gold >= rmPrice && (hasTrash || (s.deck.length >= 16 && s.gold >= rmPrice + 25))) {
      removeCardAtShop(run, findWeakestDeckIndex(run.getDeckCardIds(), s));
    }
    // 4. 买混搭卡包（精选优先，其次普通）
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
