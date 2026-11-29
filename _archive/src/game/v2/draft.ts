/**
 * V2 开局选人：15 元 / 5 轮 / 每轮 5 选 1 盲选。
 *
 * 纯逻辑、可序列化。候选只暴露价格/主色/关键词，选中后才揭示。
 * 防死档：选完后剩余预算必须 >= 剩余空位数；每轮至少 1 名 1 费。
 */
import { createRng, rngFromState, type RngState } from '../../core/rng';
import { V2_ROSTER, rosterById, type V2RosterEntry } from './roster';

export const V2_DRAFT_BUDGET = 15;
export const V2_DRAFT_SIZE = 5;
export const V2_OFFER_SIZE = 5;

export interface V2DraftState {
  rng: RngState;
  budget: number;
  /** 已完成的选择轮数 0..5。 */
  round: number;
  selected: string[];
  revealed: string[];
  offers: string[];
  pool: string[];
}

export interface V2DraftPickResult {
  ok: boolean;
  error?: string;
  state: V2DraftState;
}

function poolEntries(pool: readonly string[]): V2RosterEntry[] {
  return pool
    .map((id) => rosterById(id))
    .filter((entry): entry is V2RosterEntry => entry !== undefined);
}

/** 当前这一轮最多能花多少（保证之后每格至少 1 元）。 */
export function maxAffordablePrice(state: V2DraftState): number {
  const slotsAfter = V2_DRAFT_SIZE - state.round - 1;
  return state.budget - Math.max(0, slotsAfter);
}

export function canAfford(state: V2DraftState, entry: V2RosterEntry): boolean {
  return entry.price <= maxAffordablePrice(state);
}

function drawOffers(state: V2DraftState, rng: ReturnType<typeof rngFromState>): string[] {
  const candidates = poolEntries(state.pool).filter((entry) => !state.selected.includes(entry.id));
  if (candidates.length <= V2_OFFER_SIZE) return candidates.map((entry) => entry.id);

  const shuffled = rng.shuffle(candidates);
  const offers = shuffled.slice(0, V2_OFFER_SIZE);

  const hasOneCost = offers.some((entry) => entry.price === 1);
  if (!hasOneCost) {
    const oneCosts = candidates.filter((entry) => entry.price === 1);
    if (oneCosts.length > 0) {
      const replacement = rng.pick(oneCosts);
      offers[offers.length - 1] = replacement;
    }
  }
  return offers.map((entry) => entry.id);
}

export function createV2Draft(seed: number | string, pool: readonly string[] = V2_ROSTER.map((entry) => entry.id)): V2DraftState {
  const rng = createRng(seed);
  const base: V2DraftState = {
    rng: rng.state(),
    budget: V2_DRAFT_BUDGET,
    round: 0,
    selected: [],
    revealed: [],
    offers: [],
    pool: [...pool],
  };
  const offers = drawOffers(base, rng);
  return { ...base, rng: rng.state(), offers };
}

export function currentCandidates(state: V2DraftState): V2RosterEntry[] {
  return state.offers
    .map((id) => rosterById(id))
    .filter((entry): entry is V2RosterEntry => entry !== undefined);
}

export function pickV2Character(state: V2DraftState, id: string): V2DraftPickResult {
  if (state.round >= V2_DRAFT_SIZE) {
    return { ok: false, error: '选人已结束', state };
  }
  const entry = rosterById(id);
  if (!entry) return { ok: false, error: '角色不存在', state };
  if (!state.offers.includes(id)) return { ok: false, error: '该角色不在本轮候选', state };
  if (!canAfford(state, entry)) {
    return { ok: false, error: `预算不足：选完后必须留足剩余空位`, state };
  }

  const nextRound = state.round + 1;
  const nextBudget = state.budget - entry.price;
  const rng = rngFromState(state.rng);
  const next: V2DraftState = {
    ...state,
    budget: nextBudget,
    round: nextRound,
    selected: [...state.selected, id],
    revealed: [...state.revealed, id],
    offers: [],
  };

  if (nextRound < V2_DRAFT_SIZE) {
    next.offers = drawOffers(next, rng);
  }
  next.rng = rng.state();
  return { ok: true, state: next };
}

/** 一键均衡配队：每轮优先买得起的最低价，买不到再取候选第一。 */
export function autoV2Draft(seed: number | string, pool?: readonly string[]): V2DraftState {
  let state = createV2Draft(seed, pool);
  while (state.round < V2_DRAFT_SIZE) {
    const candidates = currentCandidates(state).filter((entry) => canAfford(state, entry));
    if (candidates.length === 0) break;
    const pick = candidates.slice().sort((a, b) => a.price - b.price || a.id.localeCompare(b.id))[0];
    if (!pick) break;
    const result = pickV2Character(state, pick.id);
    if (!result.ok) break;
    state = result.state;
  }
  return state;
}
