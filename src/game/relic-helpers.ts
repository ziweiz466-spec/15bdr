/**
 * V4.5 遗物查询与 4 池分流掉落工具（纯逻辑，严禁依赖 DOM 或浏览器 API）
 * 从 relics.ts 拆分，严守单文件 350 行红线。
 */
import { ACT1_RELICS, BLESSING_BY_ID, RELIC_BY_ID } from '../content/catalog';
import type { RelicDef, RelicPool, RelicRarity } from '../content/types';
import type { SeededRngStream } from '../core/rng';

const RELIC_ROLL_WEIGHTS: Readonly<Record<Exclude<RelicRarity, 'boss'>, number>> = {
  common: 55,
  uncommon: 30,
  rare: 15,
};

export function getRelicOrBlessingDef(id: string): RelicDef | undefined {
  return RELIC_BY_ID.get(id) ?? BLESSING_BY_ID.get(id);
}

export function getOwnedRelicDefs(relicIds: readonly string[], blessingId?: string | null): RelicDef[] {
  const defs: RelicDef[] = [];
  if (blessingId) {
    const b = BLESSING_BY_ID.get(blessingId);
    if (b) defs.push(b);
  }
  for (const id of relicIds) {
    const def = getRelicOrBlessingDef(id);
    if (def) defs.push(def);
  }
  return defs;
}

export function getRelicBackstageCapacityBonus(relicIds: readonly string[]): number {
  let bonus = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'backstage_capacity_bonus') bonus += eff.amount;
    }
  }
  return bonus;
}

export function hasBackstageOverflowRelic(relicIds: readonly string[]): boolean {
  return getOwnedRelicDefs(relicIds).some((r) =>
    r.effects?.some((eff) => eff.type === 'backstage_allow_overflow'),
  );
}

/** 魔改堆叠机箱代价：紫牌改为从后台顶部进入 */
export function hasPurpleEnterTopRelic(relicIds: readonly string[]): boolean {
  return getOwnedRelicDefs(relicIds).some((r) =>
    r.effects?.some((eff) => eff.type === 'backstage_purple_enter_top'),
  );
}

export function getRelicBackstagePushOptions(
  relicIds: readonly string[],
  allowOverflowOverride = false,
): { allowOverflow: boolean; purpleEnterTop: boolean } {
  return {
    allowOverflow: allowOverflowOverride || hasBackstageOverflowRelic(relicIds),
    purpleEnterTop: hasPurpleEnterTopRelic(relicIds),
  };
}

export function getRelicTurnDrawBonus(relicIds: readonly string[]): number {
  let bonus = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'turn_draw_bonus') bonus += eff.count;
    }
  }
  return bonus;
}

export function getRelicHandLimitBonus(relicIds: readonly string[]): number {
  let bonus = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'hand_limit_bonus') bonus += eff.amount;
    }
  }
  return bonus;
}

export function getRelicPostPerformStatusClear(relicIds: readonly string[], statusId: string): number {
  let extra = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'post_perform_clear_status' && eff.statusId === statusId) extra += eff.stacks;
    }
  }
  return extra;
}

export function getRelicRemainingTurnGoldBonus(relicIds: readonly string[]): number {
  let perTurn = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'remaining_turn_bonus_gold') perTurn += eff.amountPerTurn;
    }
  }
  return perTurn;
}

export function getRelicRemainingTurnThresholdBonusGold(
  relicIds: readonly string[],
  remainingTurns: number,
): number {
  let bonus = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'remaining_turn_threshold_bonus_gold' && remainingTurns >= eff.minRemainingTurns) {
        bonus += eff.amount;
      }
    }
  }
  return bonus;
}

export function getRelicPostBattleGoldBonus(relicIds: readonly string[]): number {
  let bonus = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'post_battle_bonus_gold') bonus += eff.amount;
    }
  }
  return bonus;
}

export function getRelicPackExtraCardCount(relicIds: readonly string[]): number {
  let extra = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'pack_extra_card') extra += eff.count;
    }
  }
  return extra;
}

export function getRelicPackRecycleGoldBonus(relicIds: readonly string[]): number {
  let bonus = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'pack_recycle_bonus_gold') bonus += eff.amount;
    }
  }
  return bonus;
}

export function getRelicPackAbandonBonusGold(relicIds: readonly string[]): number {
  let bonus = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'pack_abandon_bonus_gold') bonus += eff.amount;
    }
  }
  return bonus;
}

export function getRelicPackCraftRateBonus(relicIds: readonly string[]): number {
  let bonus = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'pack_craft_rate_bonus') bonus += eff.bonus;
    }
  }
  return bonus;
}

export function hasDoubleFirstYellowBackstageRelic(relicIds: readonly string[]): boolean {
  return getOwnedRelicDefs(relicIds).some((r) =>
    r.effects?.some((eff) => eff.type === 'double_first_backstage_perform_yellow'),
  );
}

export function getRelicMemberLv2PlusTeamPermBonus(relicIds: readonly string[]): number {
  let bonus = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'on_member_lv2_plus_team_perm_bonus') bonus += eff.amount;
    }
  }
  return bonus;
}

/** V5.2 预留遗物增幅钩子：每分配 1 点排练点额外增加的基础能力值（1★/2★ 原值，3★ 同步双倍） */
export function getRelicRehearsalPointBonus(relicIds: readonly string[]): number {
  let bonus = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'rehearsal_point_score_bonus') bonus += eff.amount;
    }
  }
  return bonus;
}

export interface RollRelicOptions {
  act?: 1 | 2 | 3;
  rarities?: readonly RelicRarity[];
  /** 限定抽取的遗物池（默认 ['common']，严防事件专属遗物泄漏到通用池） */
  pools?: readonly RelicPool[];
}

/** 从指定幕、池与稀有度中确定性抽取 1 件尚未持有的遗物（池空返回 null） */
export function rollRelicFromPool(
  ownedRelicIds: readonly string[],
  options: RollRelicOptions,
  rng: SeededRngStream,
  pool: readonly RelicDef[] = ACT1_RELICS,
): RelicDef | null {
  const owned = new Set(ownedRelicIds);
  const allowedRarities = options.rarities ? new Set(options.rarities) : null;
  const allowedPools = new Set<RelicPool>(options.pools ?? ['common']);
  const candidates = pool.filter((r) => {
    if (owned.has(r.id)) return false;
    if (r.excludeFromRandomRoll) return false;
    const minAct = r.minAct ?? r.act ?? 1;
    if (options.act !== undefined && minAct > options.act) return false;
    if (allowedRarities && !allowedRarities.has(r.rarity)) return false;
    const effectivePool: RelicPool = r.relicPool ?? 'common';
    return allowedPools.has(effectivePool);
  });
  if (candidates.length === 0) return null;

  const buckets: Record<Exclude<RelicRarity, 'boss'>, RelicDef[]> = {
    common: candidates.filter((r) => r.rarity === 'common'),
    uncommon: candidates.filter((r) => r.rarity === 'uncommon'),
    rare: candidates.filter((r) => r.rarity === 'rare'),
  };
  const active = (['common', 'uncommon', 'rare'] as const).filter((r) => buckets[r].length > 0);
  if (active.length === 0) return rng.pick(candidates);

  const totalWeight = active.reduce((sum, r) => sum + RELIC_ROLL_WEIGHTS[r], 0);
  let roll = rng.next() * totalWeight;
  let chosen: Exclude<RelicRarity, 'boss'> = active[active.length - 1]!;
  for (const r of active) {
    roll -= RELIC_ROLL_WEIGHTS[r];
    if (roll <= 0) {
      chosen = r;
      break;
    }
  }
  return rng.pick(buckets[chosen]);
}

/** 为精英/Boss 战后奖励按 4 池分流抽取遗物（普通战返回 null，绝不抽事件池） */
export function rollBattleRewardRelic(
  tier: 'normal' | 'elite' | 'boss',
  ownedRelicIds: readonly string[],
  act: 1 | 2 | 3,
  rng: SeededRngStream,
): string | null {
  if (tier === 'normal') return null;
  if (tier === 'boss') {
    const boss = rollRelicFromPool(ownedRelicIds, { act, pools: ['boss'] }, rng);
    if (boss) return boss.id;
    const eliteFallback = rollRelicFromPool(ownedRelicIds, { act, pools: ['elite'] }, rng);
    if (eliteFallback) return eliteFallback.id;
    return rollRelicFromPool(ownedRelicIds, { act, pools: ['common'] }, rng)?.id ?? null;
  }
  const elite = rollRelicFromPool(ownedRelicIds, { act, pools: ['elite'] }, rng);
  if (elite) return elite.id;
  return rollRelicFromPool(ownedRelicIds, { act, pools: ['common'] }, rng)?.id ?? null;
}
