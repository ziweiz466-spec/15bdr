/**
 * 第一幕（Act 1）AI 模拟宏观策略模块（路线选择 / 卡牌评分 / 排练室 / 乐器行 / 事件决策）
 * 纯逻辑模块，严禁依赖 DOM 或 Math.random()。
 */
import { CARD_BY_ID, EVENT_BY_ID } from '../content/catalog';
import {
  abandonEventCharPack,
  applyCraftAtEvent,
  canPickEventChoice,
  cashOutFlipMinigame,
  chooseEventOption,
  clearItabagObstacle,
  confirmEventPack,
  decideEventPackCard,
  ensureEventRoom,
  flipMinigameTile,
  leaveEventRoom,
  placeItabagItem,
  removeCardAtEvent,
  resolveRhythmMinigame,
  stopKnobMinigame,
  turnKnobMinigame,
  zipItabagAndSettle,
} from './event';
import {
  allocateRehearsalUpgrade,
  buffMemberBaseScoreAtRehearsal,
  claimRehearsalPoints,
  ensureRehearsalRoom,
  leaveRehearsalRoom,
  pickLv2ExclusiveCard,
  pickRehearsalExclusiveCard,
  skipLv2ExclusiveCard,
  skipRehearsalExclusiveCard,
  startRehearsalExclusiveChoice,
} from './rehearsal';
import type { RunController } from './run-state';
import type { CardPackPayload, RunMapNode, RunNodeKind } from './run-types';
import {
  buyShopCard,
  buyShopPack,
  buyShopRelic,
  confirmShopPack,
  decideShopPackCard,
  ensureShopRoom,
  getShopRemovePrice,
  leaveShopRoom,
  removeCardAtShop,
} from './shop';

export type SimPlayerProfile = 'casual' | 'balanced' | 'greedy_elite';

const CARD_TIER_SCORE: Readonly<Record<string, number>> = {
  yellow_encore_return: 96,
  yellow_max_lights: 92,
  yellow_big_amp: 90,
  yellow_full_mic: 78,
  yellow_crowd_call: 72,
  yellow_deep_breath: 50,
  red_overdrive_scream: 88,
  red_headbang: 86,
  red_full_momentum: 82,
  red_brute_force: 76,
  red_side_sneak: 70,
  red_mic_grab: 66,
  red_nonsense_lit: 64,
  blue_pay_to_win: 90,
  blue_empty_promise: 82,
  blue_slacking: 78,
  blue_unplug: 74,
  blue_tank_pressure: 68,
  blue_backdoor: 55,
  blue_clear_field: 48,
  starter_full_play: 20,
  starter_backstage_prep: 55,
  starter_backstage_light: 52,
  starter_full_strike: 74,
};

export function evaluateCardForDeck(cardId: string, deckSize: number): number {
  const def = CARD_BY_ID.get(cardId);
  if (!def) return 0;
  let score = CARD_TIER_SCORE[cardId] ?? (def.rarity === 'rare' ? 92 : def.rarity === 'uncommon' ? 84 : 74);
  if (def.ownerMemberId) score += 10;
  if (deckSize >= 17) score -= (deckSize - 16) * 10;
  return score;
}

export function findWeakestDeckIndex(deckIds: readonly string[]): number {
  let worstIdx = 0;
  let worstScore = Infinity;
  for (let i = 0; i < deckIds.length; i += 1) {
    const s = CARD_TIER_SCORE[deckIds[i]!] ?? 60;
    if (s < worstScore) {
      worstScore = s;
      worstIdx = i;
    }
  }
  return worstIdx;
}

export function chooseNextMapNode(
  nodes: readonly RunMapNode[],
  selectableIds: readonly string[],
  profile: SimPlayerProfile,
): string {
  const weights: Record<SimPlayerProfile, Record<RunNodeKind, number>> = {
    casual: {
      battle_easy: 70, battle_hard: 40, elite: 10, elite_headliner: 5, boss: 100,
      rehearsal: 90, shop: 80, event: 75, chest: 95,
    },
    balanced: {
      battle_easy: 65, battle_hard: 55, elite: 72, elite_headliner: 58, boss: 100,
      rehearsal: 92, shop: 76, event: 70, chest: 95,
    },
    greedy_elite: {
      battle_easy: 55, battle_hard: 62, elite: 96, elite_headliner: 90, boss: 100,
      rehearsal: 88, shop: 74, event: 65, chest: 95,
    },
  };
  let bestId = selectableIds[0]!;
  let bestWeight = -1;
  for (const id of selectableIds) {
    const n = nodes.find((x) => x.id === id);
    const w = n ? weights[profile][n.kind] : 0;
    if (w > bestWeight) {
      bestWeight = w;
      bestId = id;
    }
  }
  return bestId;
}

function getUpgradePriority(runIndex: number): string[] {
  const presets = [
    ['member_rana', 'member_anon', 'member_taki', 'member_tomori', 'member_soyo'],
    ['member_tomori', 'member_soyo', 'member_anon', 'member_taki', 'member_rana'],
    ['member_anon', 'member_rana', 'member_taki', 'member_tomori', 'member_soyo'],
    ['member_taki', 'member_rana', 'member_anon', 'member_soyo', 'member_tomori'],
  ];
  return presets[runIndex % presets.length]!;
}

/** 非战斗期间通过 HUD 随时分配可用排练点（D-026：含开局 1 点在 F1 前立刻升星） */
export function spendSimRehearsalPointsAnytime(
  run: RunController,
  runIndex: number,
  profile: SimPlayerProfile,
): void {
  if (profile === 'casual' && run.state.floor === 0) return;
  const s = run.state;
  const order = getUpgradePriority(runIndex);
  const tryUpgrade = (memberId: string): boolean => {
    const up = allocateRehearsalUpgrade(run, memberId);
    if (!up.ok) return false;
    const lv2 = s.currentRoom?.rehearsal?.pendingLv2Choice ?? s.pendingGlobalLv2Choice;
    if (lv2 && lv2.candidateCardIds.length > 0) {
      let bestCard = lv2.candidateCardIds[0]!;
      let bestVal = -Infinity;
      for (const cid of lv2.candidateCardIds) {
        const val = evaluateCardForDeck(cid, s.deck.length);
        if (val > bestVal) { bestVal = val; bestCard = cid; }
      }
      if (bestVal >= 40) pickLv2ExclusiveCard(run, bestCard);
      else skipLv2ExclusiveCard(run);
    }
    return true;
  };

  for (const mid of order.slice(0, 3)) {
    const m = s.members.find((x) => x.defId === mid);
    if (m && m.level === 0 && s.rehearsalPoints >= 1) tryUpgrade(mid);
  }
  const carry = order[0]!;
  while (s.rehearsalPoints > 0) {
    const carryState = s.members.find((x) => x.defId === carry);
    if (carryState && carryState.level < 3 && tryUpgrade(carry)) continue;
    const second = order[1]!;
    const secondState = s.members.find((x) => x.defId === second);
    if (secondState && secondState.level < 2 && tryUpgrade(second)) continue;
    let upgradedAny = false;
    for (const mid of order) {
      if (tryUpgrade(mid)) { upgradedAny = true; break; }
    }
    if (!upgradedAny) break;
  }
}

/** 模拟逐张决定卡包内卡牌：好卡或强工艺卡收入卡组，其余回收换金 */
export function decideSimPackCards(
  pack: CardPackPayload,
  deckSize: number,
  profile: SimPlayerProfile,
  setDecision: (slotIndex: number, decision: 'keep' | 'recycle') => void,
): void {
  const threshold = profile === 'casual' ? 46 : deckSize >= 18 ? 78 : deckSize >= 15 ? 70 : 62;
  let keptThisPack = 0;
  const maxKeep = profile === 'casual' ? 2 : 1;
  const ranked = [...pack.cards]
    .map((card) => {
      const baseVal = evaluateCardForDeck(card.cardId, deckSize);
      const craftBonus = card.craft === 'full_art' ? 24 : card.craft === 'holo' ? 18 : card.craft ? 12 : 0;
      return { card, score: baseVal + craftBonus };
    })
    .sort((a, b) => b.score - a.score);
  for (const item of ranked) {
    const keep = keptThisPack < maxKeep && item.score >= threshold;
    if (keep) keptThisPack += 1;
    setDecision(item.card.slotIndex, keep ? 'keep' : 'recycle');
  }
}

export function handleSimRehearsal(run: RunController, runIndex: number, profile: SimPlayerProfile): void {
  ensureRehearsalRoom(run);
  const s = run.state;
  const totalLv = s.members.reduce((sum, m) => sum + m.level, 0);
  const order = getUpgradePriority(runIndex);
  if (totalLv >= 5 && profile !== 'casual') {
    buffMemberBaseScoreAtRehearsal(run, order[0]!);
  } else if (totalLv >= 3 && s.deck.length < 18 && runIndex % 3 === 0) {
    const res = startRehearsalExclusiveChoice(run);
    if (res.candidateCardIds && res.candidateCardIds.length > 0) {
      pickRehearsalExclusiveCard(run, res.candidateCardIds[0]!);
    } else if (run.state.currentRoom?.rehearsal?.pendingExclusiveChoice) {
      skipRehearsalExclusiveCard(run);
    }
  } else {
    claimRehearsalPoints(run);
  }
  spendSimRehearsalPointsAnytime(run, runIndex, profile);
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
    const rmPrice = getShopRemovePrice(s.shopRemoveCount);
    if (!shop.removeUsed && s.gold >= rmPrice + 30 && s.deck.length >= 11) {
      removeCardAtShop(run, findWeakestDeckIndex(run.getDeckCardIds()));
    }
    // 精选巡演包高概率出进阶/工艺，金币充足时购入拆包
    const selectPack = shop.packs?.find((p) => p.tier === 'select' && !p.sold);
    if (selectPack && s.gold >= selectPack.price + 20) {
      const bought = buyShopPack(run, selectPack.offerId);
      if (bought.ok && shop.activePack) {
        decideSimPackCards(shop.activePack, s.deck.length, profile, (slot, dec) => decideShopPackCard(run, slot, dec));
        confirmShopPack(run);
      }
    }
  }
  const sortedCards = [...shop.cards].sort(
    (a, b) => evaluateCardForDeck(b.cardId, s.deck.length) - evaluateCardForDeck(a.cardId, s.deck.length),
  );
  for (const offer of sortedCards) {
    if (!offer.sold && offer.price <= s.gold && evaluateCardForDeck(offer.cardId, s.deck.length) >= 72) {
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
    if (!ev.resolved && profile === 'greedy_elite') turnKnobMinigame(run);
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
      def.kind === 'special_battle' && profile === 'casual'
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
    abandonEventCharPack(run);
  }
  if (run.state.phase === 'event') leaveEventRoom(run);
}
