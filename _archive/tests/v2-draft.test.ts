import { describe, expect, it } from 'vitest';
import {
  V2_DRAFT_BUDGET,
  V2_DRAFT_SIZE,
  V2_OFFER_SIZE,
  autoV2Draft,
  canAfford,
  createV2Draft,
  currentCandidates,
  maxAffordablePrice,
  pickV2Character,
} from '../src/game/v2/draft';
import { V2_ROSTER, rosterById } from '../src/game/v2/roster';

describe('V2 五轮盲选', () => {
  it('每个种子都能选满 5 人且不超预算', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const state = autoV2Draft(seed);
      expect(state.selected).toHaveLength(V2_DRAFT_SIZE);
      const spent = state.selected.reduce((sum, id) => sum + (rosterById(id)?.price ?? 0), 0);
      expect(spent).toBeLessThanOrEqual(V2_DRAFT_BUDGET);
      expect(state.budget).toBe(V2_DRAFT_BUDGET - spent);
      expect(state.budget).toBeGreaterThanOrEqual(0);
      expect(new Set(state.selected).size).toBe(V2_DRAFT_SIZE);
      expect(state.revealed).toEqual(state.selected);
    }
  });

  it('每轮候选包含至少一张买得起的 1 费', () => {
    for (let seed = 1; seed <= 50; seed++) {
      let state = createV2Draft(seed);
      while (state.round < V2_DRAFT_SIZE) {
        const candidates = currentCandidates(state);
        expect(candidates).toHaveLength(V2_OFFER_SIZE);
        expect(candidates.some((entry) => entry.price === 1)).toBe(true);
        expect(candidates.some((entry) => canAfford(state, entry))).toBe(true);
        const pick = candidates
          .filter((entry) => canAfford(state, entry))
          .sort((a, b) => a.price - b.price || a.id.localeCompare(b.id))[0]!;
        const result = pickV2Character(state, pick.id);
        expect(result.ok).toBe(true);
        state = result.state;
      }
      expect(state.selected).toHaveLength(V2_DRAFT_SIZE);
      expect(state.offers).toHaveLength(0);
      expect(state.budget).toBeGreaterThanOrEqual(0);
    }
  });

  it('预算保护：不能买导致后续空位无钱可买的角色', () => {
    const state = createV2Draft(7);
    expect(maxAffordablePrice(state)).toBe(V2_DRAFT_BUDGET - 4);
    const expensive = currentCandidates(state)
      .slice()
      .sort((a, b) => b.price - a.price)[0]!;
    const max = maxAffordablePrice(state);
    if (expensive.price > max) {
      const result = pickV2Character(state, expensive.id);
      expect(result.ok).toBe(false);
      expect(result.error).toContain('预算不足');
    }
  });

  it('只能选本轮候选，不能重复选', () => {
    const state = createV2Draft(11);
    const outside = V2_ROSTER.find((entry) => !state.offers.includes(entry.id))!;
    expect(pickV2Character(state, outside.id).ok).toBe(false);
    const first = state.offers[0]!;
    const taken = pickV2Character(state, first).state;
    expect(pickV2Character(taken, first).ok).toBe(false);
  });

  it('同种子结果可复现', () => {
    const a = autoV2Draft(20261115);
    const b = autoV2Draft(20261115);
    expect(a.selected).toEqual(b.selected);
    expect(a.offers).toEqual(b.offers);
  });
});
