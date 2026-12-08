/**
 * V5.0 角色卡包引擎、共享双保底（SR+ / SSR+）与招募/替换/全弃回收
 * 纯逻辑模块，严禁依赖 DOM / 浏览器 API / Math.random。
 */
import {
  ALL_MEMBERS,
  getMemberAllBoundCardIds,
  getMemberBoundCardId,
  MEMBER_BY_ID,
} from '../content/catalog';
import type { CharPackTier, MemberDef, MemberRarity } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import {
  addMemberStarPoints,
  demoteMemberStar,
  getMemberMaxStars,
  getMemberRecycleGold,
  getMemberStarUpCost,
  getRequiredPointsForNextStar,
  markMemberShunned,
  MEMBER_RECYCLE_GOLD,
  MEMBER_STAR_UP_POINT_COST,
  RARITY_ORDER,
  RARITY_RANK,
  STAR_UP_REQUIRED_POINTS,
  syncMemberBoundCardOnStarChange,
  type AddStarPointsResult,
} from './member-roster';
import { recordHistoryNote } from './run-history';
import type { RunController } from './run-state';
import type {
  CharPackPayload,
  CharPackPityState,
  CharPackSlotOption,
  RunMemberState,
  RunState,
} from './run-types';

export {
  addMemberStarPoints,
  demoteMemberStar,
  getMemberMaxStars,
  getMemberRecycleGold,
  getMemberStarUpCost,
  getRequiredPointsForNextStar,
  MEMBER_RECYCLE_GOLD,
  MEMBER_STAR_UP_POINT_COST,
  RARITY_ORDER,
  RARITY_RANK,
  STAR_UP_REQUIRED_POINTS,
  syncMemberBoundCardOnStarChange,
  type AddStarPointsResult,
};

/** 商店普通角色包基础售价（受 shopPriceMultiplier 影响） */
export const CHAR_PACK_SHOP_PRICE = 75;

export interface CharPackTierMeta {
  id: CharPackTier;
  name: string;
  english: string;
  desc: string;
  weights: Record<MemberRarity, number>;
  minSlotRarity?: MemberRarity;
  guaranteeAtLeastRarity?: MemberRarity;
  usesSharedPity: boolean;
}

export const CHAR_PACK_TIER_META: Readonly<Record<CharPackTier, CharPackTierMeta>> = {
  starter: {
    id: 'starter',
    name: '新手招募包',
    english: 'DEBUT SCOUT',
    desc: '开局固定 3 选 1 · 全槽 R+ 核心乐手',
    weights: { N: 0, R: 70, SR: 25, SSR: 5, UR: 0 },
    minSlotRarity: 'R',
    usesSharedPity: false,
  },
  normal: {
    id: 'normal',
    name: '普通角色包',
    english: 'STREET SCOUT',
    desc: '3 选 1 招募 · 保底 ≥1 位 R+ · 共享双保底',
    weights: { N: 35, R: 45, SR: 15, SSR: 4.5, UR: 0.5 },
    guaranteeAtLeastRarity: 'R',
    usesSharedPity: true,
  },
  high: {
    id: 'high',
    name: '高阶巡演包',
    english: 'TOUR SCOUT',
    desc: '3 选 1 招募 · 全槽 R+ · 高阶 SR/SSR/UR 概率',
    weights: { N: 0, R: 45, SR: 38, SSR: 14, UR: 3 },
    minSlotRarity: 'R',
    usesSharedPity: true,
  },
};

export function createDefaultCharPity(): CharPackPityState {
  return { packsSinceSrPlus: 0, packsSinceSsrPlus: 0 };
}

export function getHighestPackRarity(options: readonly CharPackSlotOption[]): MemberRarity {
  let best: MemberRarity = 'N';
  for (const opt of options) {
    if (RARITY_RANK[opt.rarity] > RARITY_RANK[best]) best = opt.rarity;
  }
  return best;
}

export function getCharPackAbandonGold(pack: CharPackPayload): number {
  return getMemberRecycleGold(getHighestPackRarity(pack.options));
}

function rollWeightedRarity(weights: Record<MemberRarity, number>, rng: SeededRngStream): MemberRarity {
  const entries = (Object.entries(weights) as [MemberRarity, number][]).filter(([, w]) => w > 0);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let r = rng.next() * total;
  for (const [rarity, w] of entries) {
    r -= w;
    if (r <= 0) return rarity;
  }
  return entries[entries.length - 1]?.[0] ?? 'R';
}

function pickMemberWithFallback(
  targetRarity: MemberRarity,
  minRarity: MemberRarity,
  pool: readonly MemberDef[],
  usedIds: ReadonlySet<string>,
  rng: SeededRngStream,
): MemberDef | null {
  const minRank = RARITY_RANK[minRarity];
  const targetRank = Math.max(minRank, RARITY_RANK[targetRarity]);

  for (let rank = targetRank; rank >= minRank; rank -= 1) {
    const r = RARITY_ORDER[rank]!;
    const candidates = pool.filter((m) => m.rarity === r && !usedIds.has(m.id));
    if (candidates.length > 0) return rng.pick(candidates);
  }
  for (let rank = targetRank + 1; rank < RARITY_ORDER.length; rank += 1) {
    const r = RARITY_ORDER[rank]!;
    const candidates = pool.filter((m) => m.rarity === r && !usedIds.has(m.id));
    if (candidates.length > 0) return rng.pick(candidates);
  }
  const anyUnused = pool.filter((m) => !usedIds.has(m.id));
  if (anyUnused.length > 0) return rng.pick(anyUnused);
  return pool.length > 0 ? rng.pick(pool) : null;
}

/** 确定性生成 3 选 1 角色卡包，并推进全局共享双保底（SR+ / SSR+） */
export function generateCharPack(
  state: Partial<Pick<RunState, 'charPity'>>,
  tier: CharPackTier,
  rng: SeededRngStream,
  opts?: { isBossPack?: boolean; memberPool?: readonly MemberDef[] },
): CharPackPayload {
  const meta = CHAR_PACK_TIER_META[tier];
  const pool = opts?.memberPool ?? ALL_MEMBERS;
  const pity: CharPackPityState = state.charPity ?? createDefaultCharPity();

  const hardSrPlus = (meta.usesSharedPity && pity.packsSinceSrPlus >= 2) || Boolean(opts?.isBossPack);
  const hardSsrPlus = meta.usesSharedPity && pity.packsSinceSsrPlus >= 5;
  const softSsrBonusPct =
    meta.usesSharedPity && pity.packsSinceSsrPlus >= 3 && pity.packsSinceSsrPlus < 5
      ? (pity.packsSinceSsrPlus - 2) * 10
      : 0;

  const adjustedWeights: Record<MemberRarity, number> = { ...meta.weights };
  if (softSsrBonusPct > 0) {
    let deduct = softSsrBonusPct;
    for (const low of ['N', 'R', 'SR'] as const) {
      const take = Math.min(adjustedWeights[low], deduct);
      adjustedWeights[low] -= take;
      deduct -= take;
    }
    adjustedWeights.SSR += softSsrBonusPct * 0.85;
    adjustedWeights.UR += softSsrBonusPct * 0.15;
  }

  const usedIds = new Set<string>();
  const options: CharPackSlotOption[] = [];
  const baseMinRarity: MemberRarity = meta.minSlotRarity ?? 'N';

  for (let i = 0; i < 3; i += 1) {
    const isLast = i === 2;
    let rolledRarity = rollWeightedRarity(adjustedWeights, rng);
    let slotMin = baseMinRarity;

    const hasSsrPlus = options.some((o) => RARITY_RANK[o.rarity] >= RARITY_RANK.SSR);
    const hasSrPlus = options.some((o) => RARITY_RANK[o.rarity] >= RARITY_RANK.SR);
    const hasRPlus = options.some((o) => RARITY_RANK[o.rarity] >= RARITY_RANK.R);

    if (isLast && hardSsrPlus && !hasSsrPlus) {
      rolledRarity = rng.next() < 0.85 ? 'SSR' : 'UR';
      slotMin = 'SSR';
    } else if (isLast && hardSrPlus && !hasSrPlus) {
      rolledRarity = rng.next() < 0.82 ? 'SR' : 'SSR';
      slotMin = 'SR';
    } else if (isLast && meta.guaranteeAtLeastRarity === 'R' && !hasRPlus) {
      rolledRarity = 'R';
      slotMin = 'R';
    }

    const picked = pickMemberWithFallback(rolledRarity, slotMin, pool, usedIds, rng);
    if (!picked) continue;
    usedIds.add(picked.id);
    options.push({ memberDefId: picked.id, rarity: picked.rarity, slotIndex: i as 0 | 1 | 2 });
  }

  if (meta.usesSharedPity) {
    const gotSrPlus = options.some((o) => RARITY_RANK[o.rarity] >= RARITY_RANK.SR);
    const gotSsrPlus = options.some((o) => RARITY_RANK[o.rarity] >= RARITY_RANK.SSR);
    pity.packsSinceSrPlus = gotSrPlus ? 0 : pity.packsSinceSrPlus + 1;
    pity.packsSinceSsrPlus = gotSsrPlus ? 0 : pity.packsSinceSsrPlus + 1;
    state.charPity = pity;
  }

  return {
    tier,
    opened: false,
    resolved: false,
    isBossPack: opts?.isBossPack,
    options,
    pickedMemberDefId: null,
    replacedSlotIndex: null,
    abandoned: false,
    recycleGoldGained: 0,
  };
}

export function openCharPack(pack: CharPackPayload): boolean {
  if (pack.opened) return false;
  pack.opened = true;
  return true;
}

export interface RecruitMemberResult {
  ok: boolean;
  reason?: string;
  mode?: 'added' | 'replaced' | 'star_up' | 'max_star_cashout';
  goldGained: number;
  summary?: string;
}

/** 从已打开的角色卡包中选 1 名留下（自动处理：空位补齐 / 同名升星 / 满星折现 / 满编替换与卡组同步） */
export function recruitMemberFromCharPack(
  run: RunController,
  pack: CharPackPayload,
  memberDefId: string,
  replaceSlotIndex?: number,
): RecruitMemberResult {
  if (!pack.opened) return { ok: false, reason: '请先拆开角色卡包', goldGained: 0 };
  if (pack.resolved) return { ok: false, reason: '该角色卡包已完成选择', goldGained: 0 };
  if (!pack.options.some((o) => o.memberDefId === memberDefId)) {
    return { ok: false, reason: '无效的角色包候选成员', goldGained: 0 };
  }
  const newDef = MEMBER_BY_ID.get(memberDefId);
  if (!newDef) return { ok: false, reason: '未知角色定义', goldGained: 0 };

  const dup = run.state.members.find((m) => m.defId === memberDefId);
  if (dup && newDef.rarity !== 'N') {
    const res = addMemberStarPoints(run, memberDefId, 1, '角色包同名招募');
    if (!res.ok) return { ok: false, reason: res.reason, goldGained: 0 };
    const summary = res.maxStarScoreBonus
      ? `${newDef.name}（3★）同名强化，永久能力值 +${res.maxStarScoreBonus}！`
      : res.promoted
        ? `${newDef.name} 同名突破至 ${res.newStar}★！`
        : `${newDef.name} 升星进度 +1（${res.starPoints}/${getRequiredPointsForNextStar(res.newStar ?? 1)}）`;
    pack.resolved = true;
    pack.pickedMemberDefId = memberDefId;
    pack.recycleGoldGained = 0;
    pack.resultSummary = summary;
    return { ok: true, mode: 'star_up', goldGained: 0, summary };
  }

  if (run.state.members.length < 5) {
    const usedSlots = new Set(run.state.members.map((m) => m.slotIndex));
    const slotIndex = !usedSlots.has(2) ? 2 : [0, 1, 2, 3, 4].find((s) => !usedSlots.has(s)) ?? run.state.members.length;
    const entry: RunMemberState = { defId: memberDefId, level: 1, star: 1, starPoints: 0, slotIndex };
    run.state.members.push(entry);
    run.state.members.sort((a, b) => a.slotIndex - b.slotIndex);
    run.addCardToDeck(getMemberBoundCardId(newDef, 1), {
      origin: newDef.rarity === 'N' ? 'member_tool' : 'member_signature',
      acquiredFloor: run.state.floor,
    });
    const summary = `${newDef.name}（${newDef.rarity} · 1★）加入乐队，绑定牌已入库`;
    pack.resolved = true;
    pack.pickedMemberDefId = memberDefId;
    pack.resultSummary = summary;
    recordHistoryNote(run.state, `招募入队：${newDef.name}（${newDef.rarity}）`);
    return { ok: true, mode: 'added', goldGained: 0, summary };
  }

  if (typeof replaceSlotIndex !== 'number' || replaceSlotIndex < 0 || replaceSlotIndex > 4) {
    return { ok: false, reason: '队伍已满 5 人，请选择要替换离队的站位', goldGained: 0 };
  }
  const oldIdx = run.state.members.findIndex((m) => m.slotIndex === replaceSlotIndex);
  if (oldIdx < 0) return { ok: false, reason: '指定的替换站位无效', goldGained: 0 };
  const oldMember = run.state.members[oldIdx]!;
  if (oldMember.defId === memberDefId) {
    return { ok: false, reason: '不能用同一名 N 卡替换自己', goldGained: 0 };
  }
  const oldDef = MEMBER_BY_ID.get(oldMember.defId);
  const recycleGold = oldDef ? getMemberRecycleGold(oldDef.rarity) : 0;

  if (oldDef) {
    run.removeCardsByDefIds(getMemberAllBoundCardIds(oldDef));
    if (oldDef.rarity !== 'N') markMemberShunned(run.state, oldMember.defId);
  }
  run.state.members[oldIdx] = { defId: memberDefId, level: 1, star: 1, starPoints: 0, slotIndex: replaceSlotIndex };
  run.state.members.sort((a, b) => a.slotIndex - b.slotIndex);
  run.addCardToDeck(getMemberBoundCardId(newDef, 1), {
    origin: newDef.rarity === 'N' ? 'member_tool' : 'member_signature',
    acquiredFloor: run.state.floor,
  });
  if (recycleGold > 0) run.addGold(recycleGold);

  const summary =
    recycleGold > 0
      ? `${newDef.name}（${newDef.rarity}）替换 ${oldDef?.name ?? oldMember.defId}，回收 +${recycleGold} 金币`
      : `${newDef.name}（${newDef.rarity}）替换 ${oldDef?.name ?? oldMember.defId}（无偿换人）`;
  pack.resolved = true;
  pack.pickedMemberDefId = memberDefId;
  pack.replacedSlotIndex = replaceSlotIndex;
  pack.recycleGoldGained = recycleGold;
  pack.resultSummary = summary;
  recordHistoryNote(run.state, `乐队换人：${summary}`);
  return { ok: true, mode: 'replaced', goldGained: recycleGold, summary };
}

/** 放弃全部角色候选（V5.1 零回收金） */
export function abandonCharPack(
  run: RunController,
  pack: CharPackPayload,
): { ok: boolean; reason?: string; goldGained: number } {
  if (!pack.opened) return { ok: false, reason: '请先拆开角色卡包', goldGained: 0 };
  if (pack.resolved) return { ok: false, reason: '该角色卡包已完成处理', goldGained: 0 };
  if (pack.tier === 'starter') return { ok: false, reason: '开局新手招募包必须选择 1 名核心成员入队', goldGained: 0 };

  const goldGained = getCharPackAbandonGold(pack);
  if (goldGained > 0) run.addGold(goldGained);
  pack.resolved = true;
  pack.abandoned = true;
  pack.recycleGoldGained = goldGained;
  pack.resultSummary = goldGained > 0 ? `放弃全部候选，回收 +${goldGained} 金币` : '放弃全部候选（0 回收金）';
  recordHistoryNote(run.state, goldGained > 0 ? `角色包全弃回收：+${goldGained} 金币` : '角色包全弃（0 回收金）');
  return { ok: true, goldGained };
}
