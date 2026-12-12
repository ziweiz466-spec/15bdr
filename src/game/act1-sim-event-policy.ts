/**
 * V6.2 Layer 1 正式事件系统（22 事件）AI 模拟策略模块（严守 ≤ 350 行红线）
 */
import { CARD_BY_ID, EVENT_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import type { EventChoiceDef, EventDef } from '../content/types';
import {
  decideSimPackCards,
  evaluateCardForDeck,
  findWeakestDeckIndex,
  resolveSimCharPack,
  resolveSimMixedPack,
  type SimPlayerProfile,
} from './act1-sim-scoring';
import {
  abandonEventCharPack,
  applyCraftAndCopyAtEventRoom,
  applyCraftAtEvent,
  canPickEventChoice,
  cashOutFlipMinigame,
  chooseEventOption,
  chooseRareCardAtEvent,
  chooseRelicOptionAtEvent,
  clearItabagObstacle,
  confirmEventMixedPack,
  confirmEventPack,
  copyCardAtEventRoom,
  decideEventPackCard,
  ensureEventRoom,
  flipMinigameTile,
  isDeckCardEligibleForFilter,
  leaveEventRoom,
  pickEventCharPackMember,
  placeItabagItem,
  recycleEventMixedPackSlot,
  removeCardAtEvent,
  resolveRhythmMinigame,
  stopKnobMinigame,
  turnKnobMinigame,
  zipItabagAndSettle,
} from './event';
import {
  cashOutScratchMinigame,
  pullRouletteTrigger,
  scratchMinigameTile,
  stopRouletteMinigame,
} from './event-minigames-l2';
import type { RunController } from './run-state';
import type { DynamicEventChoiceView, EventPayload } from './run-types';

export interface EventPolicyTracker {
  recycleGoldTotal: number;
}

const RELIC_SCORE_FALLBACK: Readonly<Record<string, number>> = {
  relic_overclock_amp: 98,
  relic_condenser_mic: 95,
  relic_glowstick: 92,
  relic_spare_pick: 90,
  relic_folding_stand: 88,
  relic_metronome: 86,
  relic_earplugs: 84,
  relic_tuner_used: 82,
  relic_vintage_pedal: 88,
  relic_modded_distortion: 90,
  relic_miracle_ticket: 92,
  relic_tui_fan: 86,
};

function findBestNonStarterIdx(run: RunController, skipCrafted: boolean): number {
  let bestIdx = -1;
  let bestVal = -Infinity;
  run.state.deck.forEach((c, idx) => {
    if (skipCrafted && c.craft) return;
    const def = CARD_BY_ID.get(c.defId);
    if (!def || def.color === 'black' || def.rarity === 'status' || def.id === 'gray_scratched_disc') return;
    const starterPenalty = def.rarity === 'starter' ? -60 : 0;
    const val = evaluateCardForDeck(c.defId, run.state.deck.length, run.state, 'specialized')
      + (def.rarity === 'signature' ? 20 : 0)
      + starterPenalty;
    if (val > bestVal) { bestVal = val; bestIdx = idx; }
  });
  return bestIdx >= 0 ? bestIdx : 0;
}

function pickLayer1DynamicChoice(
  run: RunController,
  def: EventDef,
  choices: readonly DynamicEventChoiceView[],
  profile: SimPlayerProfile,
): DynamicEventChoiceView {
  const legal = choices.filter((c) => !c.disabled);
  const decline = legal[legal.length - 1] ?? choices[choices.length - 1]!;
  const s = run.state;

  if (def.kind === 'special_battle') {
    if (profile === 'casual') {
      if (def.id === 'evt_act1_livehouse_duel') {
        return legal.find((c) => c.id === 'pay_livehouse_duel') ?? decline;
      }
      return decline;
    }
    if (def.id === 'evt_act1_livehouse_duel') {
      const hasCore = s.members.some((m) => MEMBER_BY_ID.get(m.defId)?.rarity !== 'N');
      if (s.floor >= 4 && hasCore && legal[0]) return legal[0];
      return legal.find((c) => c.id === 'pay_livehouse_duel') ?? decline;
    }
    if (def.id === 'evt_act3_hell_audition') {
      const hasTwoStar = s.members.some((m) => m.star >= 2);
      if (s.stamina >= 2 && (profile === 'specialized' || profile === 'greedy_elite' || hasTwoStar)) {
        return legal[0] ?? decline;
      }
      return decline;
    }
    return decline;
  }

  if (def.kind === 'dynamic_night_gig') {
    if (profile === 'casual') return decline;
    const bestDispatch = legal.find((c) => {
      if (!c.memberDefId) return false;
      const m = s.members.find((x) => x.defId === c.memberDefId);
      const rar = MEMBER_BY_ID.get(c.memberDefId)?.rarity ?? 'N';
      return m && (m.star >= 3 || rar === 'SSR' || rar === 'UR');
    });
    if (bestDispatch) return bestDispatch;
    const safeDispatch = legal.find((c) => {
      if (!c.memberDefId) return false;
      const rar = MEMBER_BY_ID.get(c.memberDefId)?.rarity ?? 'N';
      return rar !== 'N';
    });
    return safeDispatch ?? decline;
  }

  if (def.kind === 'dynamic_member_crisis') {
    if (profile === 'casual') return legal.find((c) => c.id === 'crisis_tryout') ?? decline;
    return legal.find((c) => c.id === 'crisis_persuade') ?? legal[0] ?? decline;
  }

  if (profile === 'casual') {
    // casual 只在完全免费时捡便宜，其余倾向无视或便宜小食
    if (def.id === 'evt_act1_crazy_thursday' && s.gold <= 50) return legal[0] ?? decline;
    if (def.id === 'evt_act2_auntie_advice') return legal.find((c) => c.id === 'auntie_breathe') ?? decline;
    if (def.id === 'evt_act2_stray_pro' && s.gold <= 35) return legal[0] ?? decline;
    return decline;
  }

  if (def.id === 'evt_act1_crazy_thursday') return legal[0] ?? decline;
  if (def.id === 'evt_act1_chain_score') return s.gold >= 30 || s.stamina >= 2 ? (legal[0] ?? decline) : decline;
  if (def.id === 'evt_act2_pedal_workshop') return s.gold >= 70 || s.stamina >= 2 ? (legal[0] ?? decline) : decline;
  if (def.id === 'evt_act2_auntie_advice') {
    if (s.stamina <= 1) return legal.find((c) => c.id === 'auntie_breathe') ?? decline;
    return legal[0] ?? decline;
  }
  if (def.id === 'evt_act2_stray_pro') return legal[0] ?? decline;
  if (def.id === 'evt_act3_scalper_stall') {
    if (s.stamina <= 1 && s.gold >= 55) return legal.find((c) => c.id === 'scalper_drink') ?? decline;
    if (s.gold >= 90) return legal[0] ?? decline;
    return decline;
  }
  return legal[0] ?? decline;
}

function pickLayer1StaticChoice(run: RunController, def: EventDef, legal: readonly EventChoiceDef[], profile: SimPlayerProfile): EventChoiceDef {
  const s = run.state;
  const safeChoice = legal[legal.length - 1] ?? def.choices[0]!;

  if (def.id === 'evt_act2_flat_tire') {
    if (profile === 'casual') {
      return legal.find((c) => c.id === 'tire_carry') ?? legal.find((c) => c.id === 'tire_rescue') ?? safeChoice;
    }
    if (s.gold >= 75) return legal.find((c) => c.id === 'tire_rescue') ?? safeChoice;
    if (s.stamina >= 2) return legal.find((c) => c.id === 'tire_carry') ?? safeChoice;
    return safeChoice;
  }

  if (profile === 'casual') {
    if (def.id === 'evt_act1_late_rehearsal') return legal.find((c) => c.id === 'rehearsal_nap') ?? safeChoice;
    if (def.id === 'evt_act3_stage_meditation') return legal.find((c) => c.id === 'meditation_focus') ?? safeChoice;
    return safeChoice;
  }

  // 非 casual 智能优先级：联动链 > 清黑牌 > 删初始/精简 > 遗物/稀有牌/工艺 > 排练点 > 离开
  if (def.id === 'evt_act2_chain_tuner') return legal.find((c) => c.id === 'chain2_restore') ?? safeChoice;
  if (def.id === 'evt_act3_chain_producer') return legal.find((c) => c.id === 'chain3_premiere') ?? safeChoice;
  if (def.id === 'evt_act1_corner_score') return legal.find((c) => c.id === 'corner_tidy') ?? safeChoice;
  if (def.id === 'evt_act1_makeshift_stall') return legal.find((c) => c.id === 'stall_craft') ?? legal[0] ?? safeChoice;
  if (def.id === 'evt_act1_mimic_chest') return s.stamina >= 2 ? (legal[0] ?? safeChoice) : safeChoice;
  if (def.id === 'evt_act1_late_rehearsal') {
    if (s.stamina <= 1) return legal.find((c) => c.id === 'rehearsal_nap') ?? safeChoice;
    return s.stamina >= 2 ? (legal[0] ?? safeChoice) : (legal[1] ?? safeChoice);
  }
  if (def.id === 'evt_act2_secondhand_sale') {
    return legal.find((c) => c.id === 'sale_two') ?? legal.find((c) => c.id === 'sale_one') ?? safeChoice;
  }
  if (def.id === 'evt_act2_broker_advance') return s.gold < 40 ? (legal[0] ?? safeChoice) : safeChoice;
  if (def.id === 'evt_act2_fanclub_visit') {
    return s.gold >= 60 ? (legal.find((c) => c.id === 'fanclub_gacha') ?? safeChoice) : safeChoice;
  }
  if (def.id === 'evt_act3_tabloid_interview') {
    const blackCnt = s.deck.filter((c) => CARD_BY_ID.get(c.defId)?.color === 'black').length;
    if (blackCnt >= 1 && legal.some((c) => c.id === 'tabloid_pr')) return legal.find((c) => c.id === 'tabloid_pr')!;
    return legal[0] ?? safeChoice;
  }
  if (def.id === 'evt_act3_stage_meditation') {
    const blackCnt = s.deck.filter((c) => CARD_BY_ID.get(c.defId)?.color === 'black').length;
    if (blackCnt > 0) return legal.find((c) => c.id === 'meditation_purify') ?? safeChoice;
    return legal.find((c) => c.id === 'meditation_slim') ?? safeChoice;
  }

  return (
    legal.find((c) =>
      c.effects.some((e) => e.type === 'remove_deck_card' || e.type === 'add_relic_by_id' || e.type === 'grant_pack_reward'),
    ) ?? safeChoice
  );
}

function resolvePendingEventActions(run: RunController, profile: SimPlayerProfile, tracker?: EventPolicyTracker): void {
  const curEv = run.state.currentRoom?.event;
  if (!curEv) return;

  if (curEv.pendingCardChoice && curEv.pendingCardChoice.length > 0) {
    const sorted = [...curEv.pendingCardChoice].sort(
      (a, b) => evaluateCardForDeck(b, run.state.deck.length, run.state, profile) - evaluateCardForDeck(a, run.state.deck.length, run.state, profile),
    );
    chooseRareCardAtEvent(run, sorted[0]!);
  }

  if (curEv.pendingRelicChoice && curEv.pendingRelicChoice.length > 0) {
    const owned = new Set(run.state.relicIds);
    const sorted = [...curEv.pendingRelicChoice].sort((a, b) => {
      const sa = (owned.has(a) ? 0 : 1000) + (RELIC_SCORE_FALLBACK[a] ?? 75);
      const sb = (owned.has(b) ? 0 : 1000) + (RELIC_SCORE_FALLBACK[b] ?? 75);
      return sb - sa;
    });
    chooseRelicOptionAtEvent(run, sorted[0]!);
  }

  if (curEv.pendingCraftAndCopyPool && run.state.deck.length > 0) {
    applyCraftAndCopyAtEventRoom(run, findBestNonStarterIdx(run, true));
  }
  if (curEv.pendingCraftPool && run.state.deck.length > 0) {
    applyCraftAtEvent(run, findBestNonStarterIdx(run, true));
  }
  while ((run.state.currentRoom?.event?.pendingCopyCount ?? 0) > 0 && run.state.deck.length > 0) {
    copyCardAtEventRoom(run, findBestNonStarterIdx(run, false));
  }
  while ((run.state.currentRoom?.event?.pendingRemoveCount ?? 0) > 0 && run.state.deck.length > 1) {
    const filter = run.state.currentRoom?.event?.pendingRemoveFilter;
    const eligibleCount = run.state.deck.filter((c) => isDeckCardEligibleForFilter(c.defId, c.origin, filter)).length;
    if (eligibleCount === 0) break;
    const idx = findWeakestDeckIndex(run.getDeckCardIds(), run.state, filter);
    if (idx < 0 || !removeCardAtEvent(run, idx).ok) break;
  }

  const afterEv = run.state.currentRoom?.event;
  if (afterEv?.activeMixedPack) {
    resolveSimMixedPack(
      run,
      afterEv.activeMixedPack,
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
}

export function handleSimEvent(
  run: RunController,
  profile: SimPlayerProfile,
  tracker?: EventPolicyTracker,
): void {
  const ev: EventPayload | null = ensureEventRoom(run);
  if (!ev) { leaveEventRoom(run); return; }
  const def = EVENT_BY_ID.get(ev.eventId);
  if (!def) { leaveEventRoom(run); return; }

  if (ev.minigame?.kind === 'flip') {
    const flips = profile === 'casual' ? 1 : 2;
    for (let i = 0; i < flips && !ev.resolved; i += 1) flipMinigameTile(run, i);
    if (!ev.resolved) cashOutFlipMinigame(run);
  } else if (ev.minigame?.kind === 'rhythm') {
    resolveRhythmMinigame(run, profile === 'casual' ? 1 : 3, false);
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
  } else if (ev.minigame?.kind === 'scratch') {
    const maxScratches = profile === 'casual' ? 1 : 3;
    for (let i = 0; i < maxScratches && !ev.resolved && ev.minigame.noiseHits < 1; i += 1) {
      scratchMinigameTile(run, i);
    }
    if (!ev.resolved) cashOutScratchMinigame(run);
  } else if (ev.minigame?.kind === 'roulette') {
    const targetShots = profile === 'casual' ? 0 : run.state.stamina >= 2 ? 2 : 1;
    for (let i = 0; i < targetShots && !ev.resolved && !ev.minigame.stopped; i += 1) {
      pullRouletteTrigger(run);
    }
    if (!ev.resolved && !ev.minigame.stopped) stopRouletteMinigame(run);
  } else if (ev.dynamicChoices && ev.dynamicChoices.length > 0) {
    const picked = pickLayer1DynamicChoice(run, def, ev.dynamicChoices, profile);
    const res = chooseEventOption(run, picked.id);
    if (res.enteredBattle) return;
  } else {
    const legal = def.choices.filter((c) => canPickEventChoice(run.state, c).ok);
    const chosen = pickLayer1StaticChoice(run, def, legal, profile);
    chooseEventOption(run, chosen.id);
  }

  resolvePendingEventActions(run, profile, tracker);
  if (run.state.phase === 'event') leaveEventRoom(run);
}
