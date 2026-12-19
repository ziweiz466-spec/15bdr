/**
 * V5.0 成员星级成长、降星与绑定招牌卡/工具牌同步（从 char-pack.ts 拆分，严守 350 行红线）
 * 纯逻辑模块，严禁依赖 DOM / 浏览器 API。
 */
import {
  CARD_BY_ID, getMemberAllBoundCardIds, getMemberBoundCardId, MEMBER_BY_ID,
} from '../content/catalog';
import type { MemberRarity, MemberStar } from '../content/types';
import { getRelicMemberLv2PlusTeamPermBonus, getRelicRehearsalPointBonus } from './relics';
import { getRelicMemberStarUpSelfBonus } from './relic-hooks-v65';
import { recordHistoryMemberUpgrade, recordHistoryNote, recordHistoryRehearsalDelta } from './run-history';
import { allocateRunCardInstance } from './run-migration';
import type { RunController } from './run-state';
import type { RunMemberState, RunState } from './run-types';

export const RARITY_ORDER: readonly MemberRarity[] = ['N', 'R', 'SR', 'SSR', 'UR'];
export const RARITY_RANK: Readonly<Record<MemberRarity, number>> = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4 };
/** V5.2 五档角色回收/离队换金定价（非重复 N 0，重复 N 卡补贴 8 金 / R 15 / SR 25 / SSR 40 / UR 60） */
export const MEMBER_RECYCLE_GOLD: Readonly<Record<MemberRarity, number>> = { N: 0, R: 15, SR: 25, SSR: 40, UR: 60 };
export const DUPLICATE_N_RECYCLE_GOLD = 8;
/** V5.2 冷落潜规则：被回收或被替换离队的非 N 角色在后续卡包中的权重缩放 */
export const SHUNNED_MEMBER_WEIGHT = 0.2;
/** 商店声乐排练台定向升星每 1 点单价（N 卡不可升星） */
export const MEMBER_STAR_UP_POINT_COST: Readonly<Partial<Record<MemberRarity, number>>> = { R: 45, SR: 65, SSR: 95, UR: 140 };
/** 升至下一星级所需升星点数：1★→2★ 需 2 点，2★→3★ 需额外 3 点（累计 5 点） */
export const STAR_UP_REQUIRED_POINTS: Readonly<Record<1 | 2, number>> = { 1: 2, 2: 3 };
/** V5.2 排练点基础收益：1★/2★ 每点 +2，3★ 满星双倍 +4 */
export const BASE_REHEARSAL_POINT_GAIN = 2;
export const MAX_STAR_REHEARSAL_MULTIPLIER = 2;

export function markMemberShunned(
  state: Partial<Pick<RunState, 'shunnedMemberIds'>>,
  memberDefId: string,
): boolean {
  const def = MEMBER_BY_ID.get(memberDefId);
  if (!def || def.rarity === 'N') return false;
  if (!state.shunnedMemberIds) state.shunnedMemberIds = [];
  if (state.shunnedMemberIds.includes(memberDefId)) return false;
  state.shunnedMemberIds.push(memberDefId);
  return true;
}

export function getRehearsalPointGain(star: MemberStar, relicIds: readonly string[] = []): number {
  const base = BASE_REHEARSAL_POINT_GAIN + getRelicRehearsalPointBonus(relicIds);
  return star >= 3 ? base * MAX_STAR_REHEARSAL_MULTIPLIER : base;
}

export function getMemberRunPermScoreBonus(
  member: Pick<RunMemberState, 'permBaseScoreBonus' | 'rehearsalScoreBonus'>,
): number {
  return (member.permBaseScoreBonus ?? 0) + (member.rehearsalScoreBonus ?? 0);
}

export function getMemberMaxStars(rarity: MemberRarity): 1 | 3 { return rarity === 'N' ? 1 : 3; }
export function getMemberRecycleGold(rarity: MemberRarity, isDuplicateN = false): number {
  if (rarity === 'N' && isDuplicateN) return DUPLICATE_N_RECYCLE_GOLD;
  return MEMBER_RECYCLE_GOLD[rarity];
}
export function getMemberStarUpCost(rarity: MemberRarity): number | null { return MEMBER_STAR_UP_POINT_COST[rarity] ?? null; }
export function getRequiredPointsForNextStar(star: MemberStar): number {
  return star === 1 ? STAR_UP_REQUIRED_POINTS[1] : star === 2 ? STAR_UP_REQUIRED_POINTS[2] : 0;
}

/** 纯状态版：将某成员的绑定招牌卡原地同步进化至目标星级（3★ 自动附带 defaultCraft/full_art 炫彩工艺） */
export function syncMemberBoundCardInState(
  state: RunState,
  memberDefId: string,
  newStar: MemberStar,
): void {
  const def = MEMBER_BY_ID.get(memberDefId);
  if (!def || def.rarity === 'N') return;
  const targetCardId = getMemberBoundCardId(def, newStar);
  const targetCardDef = CARD_BY_ID.get(targetCardId);
  if (!targetCardDef) return;
  const allBoundIds = new Set(getMemberAllBoundCardIds(def));
  const existing = state.deck.find((c) => allBoundIds.has(c.defId));
  if (existing) {
    existing.defId = targetCardId;
    if (newStar === 3) {
      existing.craft = targetCardDef.defaultCraft ?? 'full_art';
    } else if ((existing.craft === 'full_art' || existing.craft === 'holo') && targetCardDef.signatureStar !== 3) {
      delete existing.craft;
    }
  } else {
    state.deck.push(
      allocateRunCardInstance(state, targetCardId, {
        origin: 'member_signature',
        acquiredFloor: state.floor,
        craft: newStar === 3 ? (targetCardDef.defaultCraft ?? 'full_art') : undefined,
      }),
    );
    state.stats.cardsAdded += 1;
  }
}

/** 将某成员的绑定招牌卡原地同步进化至目标星级（3★ 自动附带 defaultCraft/holo 炫彩工艺） */
export function syncMemberBoundCardOnStarChange(
  run: RunController,
  memberDefId: string,
  newStar: MemberStar,
): void {
  syncMemberBoundCardInState(run.state, memberDefId, newStar);
}

/** 纯状态版推进升星点：每次 +1，满点自动升星并同步招牌卡、应援花篮与历程 */
function advanceMemberStarPointsInState(
  state: RunState,
  member: RunMemberState,
  maxStars: number,
  points: number,
): { promoted: boolean; overflowPoints: number } {
  let remaining = Math.max(0, Math.floor(points));
  let promoted = false;
  while (remaining > 0 && member.star < maxStars) {
    member.starPoints += 1;
    remaining -= 1;
    const needed = getRequiredPointsForNextStar(member.star);
    if (member.starPoints >= needed) {
      member.starPoints = 0;
      member.star = (member.star + 1) as MemberStar;
      member.level = member.star;
      promoted = true;
      syncMemberBoundCardInState(state, member.defId, member.star);
      const selfBonus = getRelicMemberStarUpSelfBonus(state.relicIds, member.star);
      if (selfBonus > 0) {
        member.permBaseScoreBonus = (member.permBaseScoreBonus ?? 0) + selfBonus;
        state.relicCounters = state.relicCounters ?? {};
        state.relicCounters.fanBasketTriggers = (state.relicCounters.fanBasketTriggers ?? 0) + 1;
      }
      const teamBonus = getRelicMemberLv2PlusTeamPermBonus(state.relicIds);
      if (teamBonus > 0) {
        for (const m of state.members) {
          m.permBaseScoreBonus = (m.permBaseScoreBonus ?? 0) + teamBonus;
        }
        state.relicCounters = state.relicCounters ?? {};
        state.relicCounters.fanBasketTriggers = (state.relicCounters.fanBasketTriggers ?? 0) + 1;
      }
    }
  }
  return { promoted, overflowPoints: remaining };
}

export interface AllocateRehearsalPointResult {
  ok: boolean;
  reason?: string;
  memberDefId?: string;
  star?: MemberStar;
  prevStar?: MemberStar;
  newStar?: MemberStar;
  starPoints?: number;
  promoted?: boolean;
  gain?: number;
  rehearsalPointsSpent?: number;
  rehearsalScoreBonus?: number;
  remainingPoints?: number;
}

/**
 * V5.3 纯逻辑排练点分配（双线并进升星 + 能力值成长，不设上限）：
 * - 仅允许分配给队内非 N 角色；
 * - 1★/2★：每点提供 +2 能力值，同时推进 +1 升星进度（满点自动升星并进化招牌卡/触发应援花篮）；
 * - 3★ 满星：每点提供双倍 +4 能力值（支持遗物增幅钩子）。
 */
export function allocateRehearsalPoint(
  state: RunState,
  memberDefId: string,
): AllocateRehearsalPointResult {
  if ((state.rehearsalPoints ?? 0) < 1) {
    return { ok: false, reason: '当前没有可分配的排练点' };
  }
  const member = state.members.find((m) => m.defId === memberDefId);
  const def = MEMBER_BY_ID.get(memberDefId);
  if (!member || !def) return { ok: false, reason: '未找到该成员' };
  if (def.rarity === 'N') return { ok: false, reason: 'N 卡路人无法分配排练点' };

  const prevStar = member.star;
  const maxStars = def.maxStars ?? getMemberMaxStars(def.rarity);
  const gain = getRehearsalPointGain(prevStar, state.relicIds);
  if (getRelicRehearsalPointBonus(state.relicIds) > 0) {
    state.relicCounters = state.relicCounters ?? {};
    state.relicCounters.rehearsalTimesheetCount =
      (state.relicCounters.rehearsalTimesheetCount ?? 0) + (prevStar >= 3 ? 2 : 1);
  }
  state.rehearsalPoints -= 1;
  member.rehearsalPointsSpent = (member.rehearsalPointsSpent ?? 0) + 1;
  member.rehearsalScoreBonus = (member.rehearsalScoreBonus ?? 0) + gain;

  const { promoted } = member.star < maxStars
    ? advanceMemberStarPointsInState(state, member, maxStars, 1)
    : { promoted: false };
  if (promoted && state.floor > 0) {
    recordHistoryMemberUpgrade(state, {
      memberDefId,
      fromLevel: (prevStar - 1) as 0 | 1 | 2,
      toLevel: member.star,
      cost: 1,
    });
  }

  if (state.floor > 0) recordHistoryRehearsalDelta(state, -1);
  const starSuffix = promoted
    ? `，突破至 ${member.star}★${member.star === 3 ? '（炫彩招牌卡解锁）' : ''}`
    : member.star < maxStars
      ? `，升星 ${member.starPoints}/${getRequiredPointsForNextStar(member.star)}`
      : '（3★ 满星双倍）';
  recordHistoryNote(
    state,
    `排练点分配：${def.name}（${prevStar}★）能力值 +${gain}${starSuffix}`,
  );
  return {
    ok: true,
    memberDefId,
    star: member.star,
    prevStar,
    newStar: member.star,
    starPoints: member.starPoints,
    promoted,
    gain,
    rehearsalPointsSpent: member.rehearsalPointsSpent,
    rehearsalScoreBonus: member.rehearsalScoreBonus,
    remainingPoints: state.rehearsalPoints,
  };
}

/** 通过 RunController 分配 1 点排练点并自动落盘房间存档 */
export function allocateRehearsalPointInRun(
  run: RunController,
  memberDefId: string,
): AllocateRehearsalPointResult {
  const res = allocateRehearsalPoint(run.state, memberDefId);
  if (res.ok) run.saveCheckpoint('ALLOCATE_REHEARSAL_POINT');
  return res;
}

export interface AddStarPointsResult {
  ok: boolean;
  reason?: string;
  prevStar?: MemberStar;
  newStar?: MemberStar;
  starPoints?: number;
  promoted?: boolean;
  cashoutGold?: number;
  /** V5.2：已满 3★ 角色重复入队获得的双倍永久能力值增量（+4） */
  maxStarScoreBonus?: number;
}

/** V5.2：已满 3★ 的同名角色再次入队时，直接赋予双倍永久能力值（+4，与 3★ 排练点一致） */
export function grantMaxStarDuplicateBonus(
  run: RunController,
  memberDefId: string,
  copies = 1,
  noteLabel?: string,
): AddStarPointsResult {
  const member = run.state.members.find((m) => m.defId === memberDefId);
  const def = MEMBER_BY_ID.get(memberDefId);
  if (!member || !def) return { ok: false, reason: '未找到该成员' };
  const maxStars = def.maxStars ?? getMemberMaxStars(def.rarity);
  if (def.rarity === 'N' || maxStars <= 1) return { ok: false, reason: 'N 卡路人锁死 1★，无法升星' };

  const count = Math.max(1, Math.floor(copies));
  const gain = getRehearsalPointGain(3, run.state.relicIds) * count;
  member.permBaseScoreBonus = (member.permBaseScoreBonus ?? 0) + gain;
  recordHistoryNote(
    run.state,
    `${noteLabel ?? '3★ 满星同名强化'}：${def.name} 永久能力值 +${gain}`,
  );
  return {
    ok: true,
    prevStar: member.star,
    newStar: member.star,
    starPoints: 0,
    promoted: false,
    cashoutGold: 0,
    maxStarScoreBonus: gain,
  };
}

/** 为队内非 N 成员增加升星点数（自动升星、同步招牌卡进化、3★ 炫彩；满 3★ 同名入队改为永久 +4 能力值） */
export function addMemberStarPoints(
  run: RunController,
  memberDefId: string,
  points = 1,
  noteLabel?: string,
): AddStarPointsResult {
  const member = run.state.members.find((m) => m.defId === memberDefId);
  const def = MEMBER_BY_ID.get(memberDefId);
  if (!member || !def) return { ok: false, reason: '未找到该成员' };
  const maxStars = def.maxStars ?? getMemberMaxStars(def.rarity);
  if (def.rarity === 'N' || maxStars <= 1) return { ok: false, reason: 'N 卡路人锁死 1★，无法升星' };

  const prevStar = member.star;
  if (member.star >= maxStars) {
    return grantMaxStarDuplicateBonus(run, memberDefId, points, noteLabel);
  }

  const { promoted, overflowPoints } = advanceMemberStarPointsInState(
    run.state,
    member,
    maxStars,
    Math.max(1, Math.floor(points)),
  );

  let maxStarScoreBonus = 0;
  if (overflowPoints > 0 && member.star >= maxStars) {
    const bonusRes = grantMaxStarDuplicateBonus(run, memberDefId, overflowPoints, noteLabel);
    maxStarScoreBonus = bonusRes.maxStarScoreBonus ?? 0;
  }

  if (promoted && run.state.floor > 0) {
    recordHistoryMemberUpgrade(run.state, {
      memberDefId,
      fromLevel: (prevStar - 1) as 0 | 1 | 2,
      toLevel: member.star,
      cost: points,
    });
  }
  const suffix = promoted
    ? `升至 ${member.star}★${member.star === 3 ? '（炫彩招牌卡解锁）' : ''}`
    : `升星进度 ${member.starPoints}/${getRequiredPointsForNextStar(member.star)}`;
  recordHistoryNote(run.state, `${noteLabel ?? '成员升星'}：${def.name} ${suffix}`);
  return {
    ok: true,
    prevStar,
    newStar: member.star,
    starPoints: member.starPoints,
    promoted,
    cashoutGold: 0,
    maxStarScoreBonus: maxStarScoreBonus > 0 ? maxStarScoreBonus : undefined,
  };
}

/** 降低 1 名非 N 成员 1 星（供 V5.0 高风险事件《走音的复古电子管》使用） */
export function demoteMemberStar(
  run: RunController,
  memberDefId: string,
): { ok: boolean; prevStar?: MemberStar; newStar?: MemberStar } {
  const member = run.state.members.find((m) => m.defId === memberDefId);
  const def = MEMBER_BY_ID.get(memberDefId);
  if (!member || !def || def.rarity === 'N' || member.star <= 1) return { ok: false };
  const prevStar = member.star;
  member.star = (member.star - 1) as MemberStar;
  member.level = member.star;
  member.starPoints = 0;
  syncMemberBoundCardOnStarChange(run, memberDefId, member.star);
  recordHistoryNote(run.state, `负面代价：${def.name} 由 ${prevStar}★ 降至 ${member.star}★`);
  return { ok: true, prevStar, newStar: member.star };
}
