/**
 * V5.3 开局 SR 3 选 1（严格来自 3 支不同乐队）与 1 次免费换批重随纯逻辑模块
 * 纯逻辑模块，严禁依赖 DOM / 浏览器 API / Math.random。
 */
import { ALL_MEMBERS } from '../content/catalog';
import type { MemberDef } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import type { CharPackPayload, CharPackSlotOption } from './run-types';

export const STARTER_PACK_FREE_REROLLS = 1;

export const BAND_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  mygo: 'MyGO!!!!!',
  kessoku: '结束乐队',
  htt: '放课后茶会',
  gbc: 'TOGENASHI TOGEARI',
  avemujica: 'Ave Mujica',
  npc: '路人外援',
};

export function getBandDisplayName(bandId: string): string {
  return BAND_DISPLAY_NAMES[bandId] ?? bandId;
}

function groupByBand(members: readonly MemberDef[]): Map<string, MemberDef[]> {
  const map = new Map<string, MemberDef[]>();
  for (const m of members) {
    const list = map.get(m.bandId);
    if (list) list.push(m);
    else map.set(m.bandId, [m]);
  }
  return map;
}

function sameIdSet(a: readonly string[], b: ReadonlySet<string>): boolean {
  if (a.length !== b.size) return false;
  return a.every((id) => b.has(id));
}

function rollThreeDistinctBandOptions(
  pool: readonly MemberDef[],
  rng: SeededRngStream,
  excludeIds?: ReadonlySet<string>,
): MemberDef[] {
  const srPool = pool.filter((m) => m.rarity === 'SR');
  const primaryPool = srPool.length >= 3 ? srPool : pool.filter((m) => m.rarity !== 'N');
  const effectivePool = primaryPool.length > 0 ? primaryPool : pool;

  const byBand = groupByBand(effectivePool);
  const allBands = [...byBand.keys()];

  // 优先尝试完全避开上一批候选，同时严格保证 3 支不同乐队
  if (excludeIds && excludeIds.size > 0) {
    const freshBands = allBands.filter((bandId) =>
      (byBand.get(bandId) ?? []).some((m) => !excludeIds.has(m.id)),
    );
    if (freshBands.length >= 3) {
      const pickedBands = rng.shuffle(freshBands).slice(0, 3);
      return pickedBands.map((bandId) => {
        const freshCandidates = (byBand.get(bandId) ?? []).filter((m) => !excludeIds.has(m.id));
        return rng.pick(freshCandidates);
      });
    }
  }

  // 常规抽取：严格 3 支不同乐队；若指定 excludeIds，尽力避免与上一批完全相同
  const attemptPick = (): MemberDef[] => {
    if (allBands.length >= 3) {
      const pickedBands = rng.shuffle(allBands).slice(0, 3);
      return pickedBands.map((bandId) => rng.pick(byBand.get(bandId)!));
    }
    const shuffled = rng.shuffle(effectivePool);
    return shuffled.slice(0, Math.min(3, shuffled.length));
  };

  let picked = attemptPick();
  if (excludeIds && excludeIds.size > 0) {
    for (let tries = 0; tries < 8 && sameIdSet(picked.map((m) => m.id), excludeIds); tries += 1) {
      picked = attemptPick();
    }
  }
  return picked;
}

export interface GenerateStarterSrPackOptions {
  memberPool?: readonly MemberDef[];
  excludeMemberIds?: ReadonlySet<string>;
  rerollsRemaining?: number;
  opened?: boolean;
}

/** 生成开局固定 SR 3 选 1 招募包（严格来自 3 支不同乐队，含 1 次免费换批重随） */
export function generateStarterSrPack(
  rng: SeededRngStream,
  opts?: GenerateStarterSrPackOptions,
): CharPackPayload {
  const pool = opts?.memberPool ?? ALL_MEMBERS;
  const members = rollThreeDistinctBandOptions(pool, rng, opts?.excludeMemberIds);
  const options: CharPackSlotOption[] = members.map((m, idx) => ({
    memberDefId: m.id,
    rarity: m.rarity,
    slotIndex: idx as 0 | 1 | 2,
  }));

  return {
    tier: 'starter',
    opened: Boolean(opts?.opened),
    resolved: false,
    options,
    rerollsRemaining: opts?.rerollsRemaining ?? STARTER_PACK_FREE_REROLLS,
    pickedMemberDefId: null,
    replacedSlotIndex: null,
    abandoned: false,
    recycleGoldGained: 0,
  };
}

export interface RerollStarterPackResult {
  ok: boolean;
  reason?: string;
  options?: CharPackSlotOption[];
  rerollsRemaining?: number;
}

/** 消耗 1 次免费重随机会，重新生成 3 支不同乐队的 SR 候选（不与首轮完全重复） */
export function rerollStarterSrPack(
  pack: CharPackPayload,
  rng: SeededRngStream,
  memberPool?: readonly MemberDef[],
): RerollStarterPackResult {
  if (pack.tier !== 'starter') {
    return { ok: false, reason: '仅开局新手招募包支持免费换批重随' };
  }
  if (!pack.opened) {
    return { ok: false, reason: '请先拆开新手招募包再换批' };
  }
  if (pack.resolved) {
    return { ok: false, reason: '已完成首发核心招募，无法重随' };
  }
  const left = pack.rerollsRemaining ?? 0;
  if (left <= 0) {
    return { ok: false, reason: '免费换批重随次数已用完' };
  }

  const prevIds = new Set(pack.options.map((o) => o.memberDefId));
  const next = generateStarterSrPack(rng, {
    memberPool,
    excludeMemberIds: prevIds,
    rerollsRemaining: left - 1,
    opened: true,
  });

  pack.options = next.options;
  pack.rerollsRemaining = next.rerollsRemaining;
  return {
    ok: true,
    options: pack.options,
    rerollsRemaining: pack.rerollsRemaining,
  };
}
