/**
 * V5.1 第一幕 AI 模拟：卡牌评分、流派协同与 5 选 1 混搭卡包决策辅助（严守 350 行红线）
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import { RARITY_RANK } from './char-pack';
import { isDeckCardEligibleForFilter } from './event';
import { inspectMixedPackSlot } from './mixed-pack';
import { getCardMechanismTags, type MechanismTag } from './pack-affinity';
import type { RunController } from './run-state';
import type { CardPackPayload, CharPackPayload, EventPayload, MixedPackPayload, RunMapNode, RunNodeKind, RunState } from './run-types';

export type SimPlayerProfile = 'casual' | 'balanced' | 'specialized' | 'greedy_elite';

const CARD_PRIORITY: Readonly<Record<string, number>> = {
  yellow_encore_return: 96, yellow_max_lights: 95, red_overdrive_scream: 93, blue_pay_to_win: 92,
  red_twin_wings_light: 91, yellow_big_amp: 90, prism_chorus_cue: 90, yellow_dense_arrange: 88,
  red_headbang: 87, red_eject_energy: 86, red_full_momentum: 86, blue_unplug: 84,
  blue_quick_eject: 84, yellow_full_mic: 82, blue_deep_tidy: 84, blue_beat_fast_forward: 80,
  yellow_resonance_doubler: 82, red_side_sneak: 78, red_duo_spotlight: 77, red_mic_grab: 76,
  blue_bottom_draw: 78, blue_lyrics_sticky: 74, yellow_crowd_call: 70, red_brute_force: 75,
  blue_tape_swap: 70, blue_slacking: 68, red_nonsense_lit: 66, yellow_deep_breath: 64,
  blue_tank_pressure: 52, red_ash_fugue: 90, yellow_encore_reprise: 90, blue_mirror_track: 88,
  blue_backstage_resonance: 85, blue_trim_setlist: 84, blue_plant_mines: 83, prism_blindbox_draw: 82,
  red_distortion_fury: 80, yellow_old_dreams: 79, yellow_human_wave: 78, yellow_freeze_note: 77,
  blue_precise_rehearsal: 76, prism_chord_variation: 76, red_unplugged_reprise: 72,
  quest_card_minimalism: 86, quest_card_perfect_combo: 82, quest_card_quiet_watch: 80,
};

const NPC_KEEP_RANK: Readonly<Record<string, number>> = {
  npc_ac_roadie: 5,
  npc_no_pick_bass: 4,
  npc_thermos_drummer: 3,
  npc_gear_photographer: 2,
  npc_parttime_lighting: 1,
  npc_c_chord_newbie: 0,
};

/** 排练点智能分配目标：3★ 双倍(+4)最优先，其次主力非爱音输出核（避开爱音以便双邻加成一分两吃） */
export function pickBestRehearsalTarget(state: RunState): string | null {
  const nonN = state.members
    .map((m) => ({ m, def: MEMBER_BY_ID.get(m.defId) }))
    .filter((x) => x.def && x.def.rarity !== 'N');
  if (nonN.length === 0) return null;

  const hasAnon = nonN.some((x) => x.m.defId === 'member_anon');
  const ranked = [...nonN].sort((a, b) => {
    const scoreOf = (x: (typeof nonN)[number]): number => {
      let s = x.m.star >= 3 ? 200 : x.m.star * 20;
      if (hasAnon && x.m.defId === 'member_anon' && nonN.length >= 2) s -= 45;
      if (x.m.defId === 'member_rana') s += 26;
      if (x.m.defId === 'member_tomori') s += 24;
      if (x.m.defId === 'member_taki') s += 16;
      if (x.m.defId === 'member_soyo') s += 14;
      s += x.def?.baseScore ?? 0;
      return s;
    };
    return scoreOf(b) - scoreOf(a);
  });
  return ranked[0]?.m.defId ?? null;
}

/** 特化流派（specialized）按当前上阵 MyGO 核心计算单卡流派协同加分 */
function getArchetypeSynergyBonus(state: RunState, cardId: string): number {
  const ids = new Set(state.members.map((m) => m.defId));
  let bonus = 0;
  if (ids.has('member_soyo')) {
    if (cardId === 'blue_quick_eject' || cardId === 'blue_unplug' || cardId === 'yellow_big_amp' || cardId === 'red_eject_energy') bonus += 16;
    if (cardId === 'blue_deep_tidy' || cardId === 'blue_bottom_draw' || cardId === 'yellow_encore_return' || cardId === 'blue_tape_swap') bonus += 10;
  }
  if (ids.has('member_tomori')) {
    if (cardId === 'blue_lyrics_sticky' || cardId === 'red_headbang' || cardId === 'red_twin_wings_light') bonus += 14;
  }
  if (ids.has('member_anon')) {
    if (cardId === 'red_duo_spotlight' || cardId === 'red_twin_wings_light' || cardId === 'red_headbang') bonus += 14;
  }
  if (ids.has('member_taki')) {
    if (cardId === 'yellow_dense_arrange' || cardId === 'blue_pay_to_win' || cardId === 'prism_chorus_cue' || cardId === 'blue_unplug') bonus += 14;
  }
  if (ids.has('member_rana')) {
    if (cardId === 'red_full_momentum' || cardId === 'red_headbang' || cardId === 'red_overdrive_scream' || cardId === 'prism_chorus_cue') bonus += 14;
  }
  return bonus;
}

function getDeckTagFocusBonus(state: RunState, cardId: string, weightMult: number): number {
  const def = CARD_BY_ID.get(cardId);
  if (!def) return 0;
  const cardTags = getCardMechanismTags(def);
  if (cardTags.length === 0) return 0;
  const tagCounts = new Map<MechanismTag, number>();
  let tagged = 0;
  for (const c of state.deck) {
    const d = CARD_BY_ID.get(c.defId);
    if (!d || d.rarity === 'starter' || d.color === 'black' || d.rarity === 'status') continue;
    const tags = getCardMechanismTags(d);
    if (tags.length === 0) continue;
    tagged += 1;
    for (const t of tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  }
  if (tagged < 2) return 0;
  const top2 = [...tagCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]);
  if (cardTags.includes(top2[0]!)) return Math.round(18 * weightMult);
  if (top2[1] && cardTags.includes(top2[1])) return Math.round(13 * weightMult);
  return tagged >= 3 ? -Math.round(13 * weightMult) : 0;
}

export function evaluateCardForDeck(cardId: string, deckSize: number, state?: RunState, profile?: SimPlayerProfile): number {
  const def = CARD_BY_ID.get(cardId);
  if (!def) return 0;
  let score = CARD_PRIORITY[cardId] ?? (def.rarity === 'rare' ? 84 : def.rarity === 'uncommon' ? 74 : 62);
  if ((profile === 'specialized' || profile === 'balanced') && state) {
    const mult = profile === 'specialized' ? 1 : 0.75;
    score += Math.round(getArchetypeSynergyBonus(state, cardId) * mult);
    score += getDeckTagFocusBonus(state, cardId, mult);
    if (state.floor <= 3 && (cardId === 'yellow_crowd_call' || cardId === 'yellow_full_mic' || cardId === 'red_full_momentum')) {
      score += 8;
    }
    const copies = state.deck.filter((c) => c.defId === cardId).length;
    if (copies >= 2) score -= 14;
  }
  if (deckSize >= 21) score -= 12;
  if (def.rarity === 'starter' || def.rarity === 'npc_tool') score -= 35;
  return score;
}

export function findWeakestDeckIndex(deckIds: readonly string[], state?: RunState, filter?: EventPayload['pendingRemoveFilter']): number {
  const isAllowed = (idx: number): boolean =>
    !filter || isDeckCardEligibleForFilter(deckIds[idx] ?? '', state?.deck[idx]?.origin, filter);

  const trashPriority = [
    'curse_debt_flyer', 'curse_high_pitch', 'curse_black_fans', 'curse_contract_limit',
    'curse_forget_lines', 'curse_chain_breach', 'curse_stage_fright', 'event_tattered_score',
    'gray_scratched_disc', 'blue_tank_pressure',
    'starter_full_play', 'starter_backstage_light', 'starter_backstage_prep', 'starter_full_strike',
  ];
  for (const target of trashPriority) {
    for (let i = 0; i < deckIds.length; i += 1) {
      if (deckIds[i] === target && isAllowed(i)) return i;
    }
  }
  let worstIdx = -1;
  let worstVal = Infinity;
  deckIds.forEach((id, idx) => {
    if (!isAllowed(idx)) return;
    const def = CARD_BY_ID.get(id);
    if (def?.rarity === 'signature' || def?.rarity === 'npc_tool') return;
    const val = evaluateCardForDeck(id, deckIds.length, state);
    if (val < worstVal) { worstVal = val; worstIdx = idx; }
  });
  return worstIdx;
}

export function chooseNextMapNode(
  nodes: readonly RunMapNode[],
  selectableIds: readonly string[],
  profile: SimPlayerProfile,
  state?: RunState,
): string {
  const gold = state?.gold ?? 0;
  const floor = state?.floor ?? 1;
  const stamina = state?.stamina ?? 3;
  const lowStamina = stamina <= 1;
  const weights: Record<SimPlayerProfile, Record<RunNodeKind, number>> = {
    casual: {
      battle_easy: 70, battle_hard: 40, elite: 25, elite_headliner: 20, boss: 100,
      rehearsal: lowStamina ? 92 : 65, shop: 60, event: 75, chest: 90,
    },
    balanced: {
      battle_easy: 78, battle_hard: lowStamina ? 52 : 68, elite: lowStamina ? 44 : 68, elite_headliner: lowStamina ? 40 : 62, boss: 100,
      rehearsal: lowStamina ? 96 : 84, shop: gold >= 120 ? 86 : 70, event: 74, chest: 98,
    },
    specialized: {
      battle_easy: 86,
      battle_hard: lowStamina ? 50 : floor >= 6 ? 76 : 62,
      elite: lowStamina ? 42 : floor >= 6 ? 74 : 50,
      elite_headliner: lowStamina ? 38 : floor >= 7 ? 70 : 42,
      boss: 100,
      rehearsal: lowStamina ? 98 : 92,
      shop: gold >= 125 ? 92 : gold >= 65 ? 76 : 45,
      event: 80,
      chest: 98,
    },
    greedy_elite: {
      battle_easy: 66, battle_hard: 72, elite: lowStamina ? 70 : 96, elite_headliner: lowStamina ? 66 : 94, boss: 100,
      rehearsal: lowStamina ? 95 : 88, shop: gold >= 125 ? 86 : 64, event: 68, chest: 98,
    },
  };
  let bestId = selectableIds[0]!;
  let bestWeight = -1;
  for (const id of selectableIds) {
    const n = nodes.find((x) => x.id === id);
    const w = n ? weights[profile][n.kind] : 0;
    if (w > bestWeight) { bestWeight = w; bestId = id; }
  }
  return bestId;
}

export function decideSimPackCards(
  pack: CardPackPayload,
  deckSize: number,
  profile: SimPlayerProfile,
  setDecision: (slotIndex: number, decision: 'keep' | 'recycle') => void,
): void {
  const threshold = profile === 'casual' ? 48 : deckSize >= 20 ? 80 : deckSize >= 17 ? 72 : 64;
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

export function resolveSimCharPack(
  run: RunController,
  pack: CharPackPayload,
  profile: SimPlayerProfile,
  onPick: (memberDefId: string, replaceSlotIndex?: number) => void,
  onAbandon: () => void,
): void {
  if (pack.resolved) return;
  const members = run.state.members;
  if (profile === 'casual') {
    const first = pack.options[0];
    if (!first) { onAbandon(); return; }
    const npc = members.find((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N');
    const dup = members.find((m) => m.defId === first.memberDefId && first.rarity !== 'N');
    if (dup) { onPick(first.memberDefId); return; }
    if (first.rarity !== 'N' && npc) { onPick(first.memberDefId, npc.slotIndex); return; }
    onAbandon();
    return;
  }

  const dupOpts = pack.options
    .filter((o) => {
      if (o.rarity === 'N') return false;
      const cur = members.find((m) => m.defId === o.memberDefId);
      return Boolean(cur && cur.star < 3);
    })
    .sort((a, b) => RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity]);
  if (dupOpts[0]) { onPick(dupOpts[0].memberDefId); return; }

  const npcSlot = members.find((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N');
  const nonNOpts = pack.options
    .filter((o) => o.rarity !== 'N' && !members.some((m) => m.defId === o.memberDefId))
    .sort((a, b) => RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity]);
  if (npcSlot && nonNOpts[0]) { onPick(nonNOpts[0].memberDefId, npcSlot.slotIndex); return; }

  onAbandon();
}

/** V5.2 1+3 混搭包与角色卡包 AI 决策辅助（默认全收，精选核心牌并智能回收冗余牌/角色换金） */
export function resolveSimMixedPack(
  run: RunController,
  pack: MixedPackPayload,
  profile: SimPlayerProfile,
  onRecycleSlot: (slotIndex: number) => void,
  onConfirm: (replaceSlotIndex?: number) => void,
): void {
  if (pack.resolved) return;
  const s = run.state;
  const members = s.members;
  // 优先替换掉最弱的 N 卡路人（保留搬运工/拨片贝斯到最后）
  const weakestNpc = [...members]
    .filter((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N')
    .sort((a, b) => (NPC_KEEP_RANK[a.defId] ?? 0) - (NPC_KEEP_RANK[b.defId] ?? 0))[0];
  let replaceSlotIndex: number | undefined;

  const cardCandidates: { slotIndex: number; score: number }[] = [];

  for (const slot of pack.slots) {
    const check = inspectMixedPackSlot(s, pack, slot.slotIndex);
    if (slot.kind === 'member') {
      if (slot.rarity === 'N' || !check.ok) {
        onRecycleSlot(slot.slotIndex);
        continue;
      }
      if (check.mode === 'member_replace') {
        if (weakestNpc) {
          replaceSlotIndex = weakestNpc.slotIndex;
        } else {
          // 队伍全为非 N 核心时，非同名新角色仅在稀有度显著更高时替换最弱 1★ 非 N，否则直接回收换金
          const weakestCore = [...members]
            .filter((m) => m.star === 1 && (m.rehearsalPointsSpent ?? 0) === 0)
            .sort((a, b) => RARITY_RANK[MEMBER_BY_ID.get(a.defId)?.rarity ?? 'R'] - RARITY_RANK[MEMBER_BY_ID.get(b.defId)?.rarity ?? 'R'])[0];
          const weakestRank = weakestCore ? RARITY_RANK[MEMBER_BY_ID.get(weakestCore.defId)?.rarity ?? 'R'] : 99;
          if (profile !== 'casual' && weakestCore && RARITY_RANK[slot.rarity] > weakestRank) {
            replaceSlotIndex = weakestCore.slotIndex;
          } else {
            onRecycleSlot(slot.slotIndex);
          }
        }
      }
      continue;
    }

    const baseVal = evaluateCardForDeck(slot.cardId, s.deck.length, s, profile);
    const craftBonus = slot.craft === 'full_art' ? 22 : slot.craft === 'holo' ? 18 : slot.craft ? 10 : 0;
    const copies = s.deck.filter((c) => c.defId === slot.cardId).length;
    const dupPenalty = copies >= 2 ? 18 : copies === 1 ? 6 : 0;
    cardCandidates.push({ slotIndex: slot.slotIndex, score: baseVal + craftBonus - dupPenalty });
  }

  // 卡牌槽精选留取 + 其余回收换金，防止 1+3 撑爆牌组
  cardCandidates.sort((a, b) => b.score - a.score);
  const deckSize = s.deck.length;
  const maxKeep = profile === 'casual' ? 2 : 1;
  const minThreshold =
    profile === 'casual'
      ? 48
      : profile === 'specialized'
        ? (deckSize >= 18 ? 104 : deckSize >= 15 ? 92 : 78)
        : (deckSize >= 18 ? 100 : deckSize >= 15 ? 88 : 75);

  let kept = 0;
  for (const cand of cardCandidates) {
    if (kept < maxKeep && cand.score >= minThreshold) {
      kept += 1;
    } else {
      onRecycleSlot(cand.slotIndex);
    }
  }

  onConfirm(replaceSlotIndex);
}
