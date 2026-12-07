/**
 * V5.0 第一幕 AI 模拟：卡牌评分、角色卡包与通用卡包决策辅助（从 act1-sim-policy.ts 拆分，严守 350 行红线）
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import { RARITY_RANK } from './char-pack';
import { inspectMixedPackSlot } from './mixed-pack';
import type { RunController } from './run-state';
import type { CardPackPayload, CharPackPayload, MixedPackPayload, RunMapNode, RunNodeKind } from './run-types';

export type SimPlayerProfile = 'casual' | 'balanced' | 'greedy_elite';

const CARD_PRIORITY: Readonly<Record<string, number>> = {
  yellow_encore: 98,
  yellow_max_lights: 95,
  red_king_distortion: 94,
  blue_money_talks: 92,
  red_twin_wings_light: 91,
  yellow_big_amp: 89,
  prism_chorus_cue: 88,
  yellow_high_density: 87,
  red_headbang: 86,
  red_eject_energy: 85,
  red_full_momentum: 84,
  blue_tank_pressure: 83,
  red_edge_steal: 82,
  yellow_full_mic: 81,
  blue_unplug: 80,
  blue_quick_eject: 80,
  blue_clear_stage: 79,
  red_brute_force: 78,
  red_mic_grab: 76,
  red_duo_spotlight: 75,
  blue_lyrics_sticky: 74,
  blue_tape_swap: 73,
  blue_empty_promise: 72,
  yellow_crowd_call: 70,
  blue_slacking: 68,
  blue_backdoor: 66,
  red_nonsense_lit: 64,
  yellow_deep_breath: 60,
};

export function evaluateCardForDeck(cardId: string, deckSize: number): number {
  const def = CARD_BY_ID.get(cardId);
  if (!def) return 0;
  let score = CARD_PRIORITY[cardId] ?? (def.rarity === 'rare' ? 84 : def.rarity === 'uncommon' ? 74 : 62);
  if (deckSize >= 21) score -= 10;
  if (def.rarity === 'starter' || def.rarity === 'npc_tool') score -= 35;
  return score;
}

export function findWeakestDeckIndex(deckIds: readonly string[]): number {
  const trashPriority = [
    'curse_debt_flyer',
    'curse_high_pitch',
    'gray_scratched_disc',
    'starter_full_play',
    'starter_backstage_prep',
    'starter_backstage_light',
  ];
  for (const target of trashPriority) {
    const idx = deckIds.indexOf(target);
    if (idx >= 0) return idx;
  }
  let worstIdx = 0;
  let worstVal = Infinity;
  deckIds.forEach((id, idx) => {
    const def = CARD_BY_ID.get(id);
    if (def?.rarity === 'signature') return;
    const val = evaluateCardForDeck(id, deckIds.length);
    if (val < worstVal) {
      worstVal = val;
      worstIdx = idx;
    }
  });
  return worstIdx;
}

export function chooseNextMapNode(
  nodes: readonly RunMapNode[],
  selectableIds: readonly string[],
  profile: SimPlayerProfile,
): string {
  const weights: Record<SimPlayerProfile, Record<RunNodeKind, number>> = {
    casual: {
      battle_easy: 70, battle_hard: 40, elite: 25, elite_headliner: 20, boss: 100,
      rehearsal: 65, shop: 60, event: 75, chest: 90,
    },
    balanced: {
      battle_easy: 76, battle_hard: 62, elite: 72, elite_headliner: 68, boss: 100,
      rehearsal: 88, shop: 74, event: 66, chest: 95,
    },
    greedy_elite: {
      battle_easy: 62, battle_hard: 70, elite: 96, elite_headliner: 94, boss: 100,
      rehearsal: 84, shop: 76, event: 64, chest: 95,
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

  if (nonNOpts[0]) {
    const weakest1Star = members
      .filter((m) => m.star === 1)
      .map((m) => ({ m, rank: RARITY_RANK[MEMBER_BY_ID.get(m.defId)?.rarity ?? 'N'] }))
      .sort((a, b) => a.rank - b.rank)[0];
    if (weakest1Star && RARITY_RANK[nonNOpts[0].rarity] > weakest1Star.rank) {
      onPick(nonNOpts[0].memberDefId, weakest1Star.m.slotIndex);
      return;
    }
  }
  onAbandon();
}

/** V5.1 混搭卡包（5 选 1 强互斥）AI 决策辅助 */
export function resolveSimMixedPack(
  run: RunController,
  pack: MixedPackPayload,
  profile: SimPlayerProfile,
  onPickSlot: (slotIndex: number, replaceSlotIndex?: number) => void,
  onAbandon: () => void,
): void {
  if (pack.resolved) return;
  const s = run.state;
  const members = s.members;
  const npcSlot = members.find((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N');

  let bestSlot: { slotIndex: number; score: number; replaceSlot?: number } | null = null;
  for (const slot of pack.slots) {
    const check = inspectMixedPackSlot(s, pack, slot.slotIndex);
    if (!check.ok) continue;

    if (slot.kind === 'member') {
      if (slot.rarity === 'N') continue;
      if (check.mode === 'member_star_up') {
        const cur = members.find((m) => m.defId === slot.memberDefId);
        const nearBreak = cur && ((cur.star === 1 && cur.starPoints >= 1) || (cur.star === 2 && cur.starPoints >= 2));
        const score = 90 + RARITY_RANK[slot.rarity] * 6 + (nearBreak ? 18 : 0);
        if (!bestSlot || score > bestSlot.score) bestSlot = { slotIndex: slot.slotIndex, score };
      } else if (check.mode === 'member_add') {
        const score = 96 + RARITY_RANK[slot.rarity] * 6;
        if (!bestSlot || score > bestSlot.score) bestSlot = { slotIndex: slot.slotIndex, score };
      } else if (check.mode === 'member_replace') {
        if (npcSlot) {
          const score = 92 + RARITY_RANK[slot.rarity] * 6;
          if (!bestSlot || score > bestSlot.score) {
            bestSlot = { slotIndex: slot.slotIndex, score, replaceSlot: npcSlot.slotIndex };
          }
        } else {
          const weakest = members
            .filter((m) => m.star === 1 && m.starPoints === 0)
            .map((m) => ({ m, rank: RARITY_RANK[MEMBER_BY_ID.get(m.defId)?.rarity ?? 'N'] }))
            .sort((a, b) => a.rank - b.rank)[0];
          if (weakest && RARITY_RANK[slot.rarity] > weakest.rank) {
            const score = 78 + (RARITY_RANK[slot.rarity] - weakest.rank) * 8;
            if (!bestSlot || score > bestSlot.score) {
              bestSlot = { slotIndex: slot.slotIndex, score, replaceSlot: weakest.m.slotIndex };
            }
          }
        }
      }
    } else {
      const baseVal = evaluateCardForDeck(slot.cardId, s.deck.length);
      const craftBonus = slot.craft === 'full_art' ? 18 : slot.craft === 'holo' ? 14 : slot.craft ? 9 : 0;
      const score = baseVal + craftBonus;
      const minThreshold = profile === 'casual' ? 50 : s.deck.length >= 22 ? 84 : 68;
      if (score >= minThreshold && (!bestSlot || score > bestSlot.score)) {
        bestSlot = { slotIndex: slot.slotIndex, score };
      }
    }
  }

  if (bestSlot) {
    onPickSlot(bestSlot.slotIndex, bestSlot.replaceSlot);
  } else {
    onAbandon();
  }
}
