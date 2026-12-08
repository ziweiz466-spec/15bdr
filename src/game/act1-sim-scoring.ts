/**
 * V5.1 第一幕 AI 模拟：卡牌评分、流派协同与 5 选 1 混搭卡包决策辅助（严守 350 行红线）
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import { RARITY_RANK } from './char-pack';
import { inspectMixedPackSlot } from './mixed-pack';
import type { RunController } from './run-state';
import type { CardPackPayload, CharPackPayload, MixedPackPayload, RunMapNode, RunNodeKind, RunState } from './run-types';

export type SimPlayerProfile = 'casual' | 'balanced' | 'specialized' | 'greedy_elite';

const CARD_PRIORITY: Readonly<Record<string, number>> = {
  yellow_encore_return: 96,
  yellow_max_lights: 95,
  red_overdrive_scream: 93,
  blue_pay_to_win: 92,
  red_twin_wings_light: 91,
  yellow_big_amp: 90,
  prism_chorus_cue: 90,
  yellow_dense_arrange: 88,
  red_headbang: 87,
  red_eject_energy: 86,
  red_full_momentum: 86,
  blue_unplug: 84,
  blue_quick_eject: 84,
  yellow_full_mic: 82,
  blue_clear_field: 80,
  red_side_sneak: 78,
  red_duo_spotlight: 77,
  red_mic_grab: 76,
  blue_empty_promise: 75,
  blue_lyrics_sticky: 74,
  yellow_crowd_call: 73,
  red_brute_force: 72,
  blue_tape_swap: 70,
  blue_slacking: 68,
  red_nonsense_lit: 66,
  yellow_deep_breath: 64,
  blue_backdoor: 58,
  blue_tank_pressure: 52,
};

/** 特化流派（specialized）按当前上阵 MyGO 核心计算单卡流派协同加分 */
function getArchetypeSynergyBonus(state: RunState, cardId: string): number {
  const ids = new Set(state.members.map((m) => m.defId));
  let bonus = 0;
  if (ids.has('member_soyo')) {
    if (cardId === 'blue_quick_eject' || cardId === 'blue_unplug' || cardId === 'yellow_big_amp' || cardId === 'red_eject_energy') bonus += 16;
    if (cardId === 'blue_clear_field' || cardId === 'yellow_encore_return' || cardId === 'blue_tape_swap') bonus += 10;
  }
  if (ids.has('member_tomori')) {
    if (cardId === 'blue_empty_promise' || cardId === 'blue_lyrics_sticky' || cardId === 'red_headbang' || cardId === 'red_twin_wings_light') bonus += 14;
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

export function evaluateCardForDeck(cardId: string, deckSize: number, state?: RunState, profile?: SimPlayerProfile): number {
  const def = CARD_BY_ID.get(cardId);
  if (!def) return 0;
  let score = CARD_PRIORITY[cardId] ?? (def.rarity === 'rare' ? 84 : def.rarity === 'uncommon' ? 74 : 62);
  if (profile === 'specialized' && state) {
    score += getArchetypeSynergyBonus(state, cardId);
    // 早期（F1-F3）全场打Call / 全开麦 / 气势拉满是极佳过渡
    if (state.floor <= 3 && (cardId === 'yellow_crowd_call' || cardId === 'yellow_full_mic' || cardId === 'red_full_momentum')) {
      score += 8;
    }
    // 已有 2 张以上同卡时降权防冗余
    const copies = state.deck.filter((c) => c.defId === cardId).length;
    if (copies >= 2) score -= 14;
  }
  if (deckSize >= 21) score -= 12;
  if (def.rarity === 'starter' || def.rarity === 'npc_tool') score -= 35;
  return score;
}

export function findWeakestDeckIndex(deckIds: readonly string[], state?: RunState): number {
  const trashPriority = [
    'curse_debt_flyer',
    'curse_high_pitch',
    'gray_scratched_disc',
    'blue_tank_pressure',
    'starter_full_play',
    'starter_backstage_light',
    'starter_backstage_prep',
  ];
  for (const target of trashPriority) {
    const idx = deckIds.indexOf(target);
    if (idx >= 0) return idx;
  }
  let worstIdx = 0;
  let worstVal = Infinity;
  deckIds.forEach((id, idx) => {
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
  const weights: Record<SimPlayerProfile, Record<RunNodeKind, number>> = {
    casual: {
      battle_easy: 70, battle_hard: 40, elite: 25, elite_headliner: 20, boss: 100,
      rehearsal: 65, shop: 60, event: 75, chest: 90,
    },
    balanced: {
      battle_easy: 78, battle_hard: 68, elite: 65, elite_headliner: 60, boss: 100,
      rehearsal: 82, shop: 74, event: 72, chest: 95,
    },
    specialized: {
      battle_easy: 86,
      battle_hard: floor >= 6 ? 76 : 62,
      elite: floor >= 6 ? 72 : 48,
      elite_headliner: floor >= 7 ? 70 : 40,
      boss: 100,
      rehearsal: 94,
      shop: gold >= 125 ? 92 : gold >= 65 ? 76 : 45,
      event: 80,
      chest: 95,
    },
    greedy_elite: {
      battle_easy: 66, battle_hard: 72, elite: 96, elite_headliner: 94, boss: 100,
      rehearsal: 88, shop: gold >= 125 ? 84 : 62, event: 68, chest: 95,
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

/** V5.2 1+3 混搭包与角色卡包 AI 决策辅助（默认全收，回收不需要的槽位后确认领取） */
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
  const npcSlot = members.find((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N');
  let replaceSlotIndex: number | undefined;

  for (const slot of pack.slots) {
    const check = inspectMixedPackSlot(s, pack, slot.slotIndex);
    if (slot.kind === 'member') {
      if (slot.rarity === 'N' || !check.ok) {
        onRecycleSlot(slot.slotIndex);
        continue;
      }
      if (check.mode === 'member_replace') {
        if (npcSlot) {
          replaceSlotIndex = npcSlot.slotIndex;
        } else {
          onRecycleSlot(slot.slotIndex);
        }
      }
      continue;
    }

    const baseVal = evaluateCardForDeck(slot.cardId, s.deck.length, s, profile);
    const craftBonus = slot.craft === 'full_art' ? 20 : slot.craft === 'holo' ? 16 : slot.craft ? 10 : 0;
    const score = baseVal + craftBonus;
    const minThreshold =
      profile === 'casual'
        ? 55
        : profile === 'specialized'
          ? (s.deck.length >= 20 ? 88 : 74)
          : s.deck.length >= 22
            ? 82
            : 68;
    if (score < minThreshold) onRecycleSlot(slot.slotIndex);
  }

  onConfirm(replaceSlotIndex);
}
