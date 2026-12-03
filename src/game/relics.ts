/**
 * V4 遗物钩子引擎（纯逻辑，严禁依赖 DOM 或浏览器 API）
 * 数据驱动执行 src/content/relics.json 中的 RelicEffectSpec。
 */
import { ACT1_RELICS, RELIC_BY_ID } from '../content/catalog';
import type { RelicDef, RelicRarity } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import { pushToBackstage } from './backstage';
import type { BattleState, CardInstance, MemberSlot } from './battle-types';
import { CENTER_SLOT_INDEX } from './enemy-traits';
import { type BackstageLeaveReason, triggerEchoBlankOnLeave } from './hidden-mechanics';

export interface RelicBattleHooks {
  drawCards: (count: number) => void;
  createStatusInstance: (id: string, name: string, stacks: number) => CardInstance;
  recordEnterBackstage: () => void;
}

export function getOwnedRelicDefs(relicIds: readonly string[]): RelicDef[] {
  const defs: RelicDef[] = [];
  for (const id of relicIds) {
    const def = RELIC_BY_ID.get(id);
    if (def) defs.push(def);
  }
  return defs;
}

function resolveMemberTargets(state: BattleState, target: 'all' | 'center'): MemberSlot[] {
  if (target === 'center') {
    const center = state.members[CENTER_SLOT_INDEX];
    return center && !center.absent ? [center] : [];
  }
  return state.members.filter((m) => !m.absent);
}

/** 从指定幕与稀有度池中确定性抽取 1 件尚未持有的遗物（池空返回 null） */
export function rollRelicFromPool(
  ownedRelicIds: readonly string[],
  options: { act?: 1 | 2 | 3; rarities?: readonly RelicRarity[] },
  rng: SeededRngStream,
  pool: readonly RelicDef[] = ACT1_RELICS,
): RelicDef | null {
  const owned = new Set(ownedRelicIds);
  const allowedRarities = options.rarities ? new Set(options.rarities) : null;
  const candidates = pool.filter((r) => {
    if (owned.has(r.id)) return false;
    if (options.act !== undefined && r.act !== undefined && r.act !== options.act) return false;
    if (allowedRarities && !allowedRarities.has(r.rarity)) return false;
    return true;
  });
  if (candidates.length === 0) return null;

  const commons = candidates.filter((r) => r.rarity === 'common');
  const rares = candidates.filter((r) => r.rarity === 'rare');
  const bosses = candidates.filter((r) => r.rarity === 'boss');

  if (commons.length > 0 && rares.length > 0) {
    const bucket = rng.next() < 0.7 ? commons : rares;
    return rng.pick(bucket);
  }
  if (bosses.length > 0 && commons.length === 0 && rares.length === 0) {
    return rng.pick(bosses);
  }
  return rng.pick(candidates);
}

/** 战斗开局触发遗物钩子（开局状态牌 / 第 1 回合额外抽牌） */
export function applyRelicsBattleStart(state: BattleState, hooks: RelicBattleHooks): void {
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'battle_start_draw') {
        hooks.drawCards(eff.count);
      } else if (eff.type === 'battle_start_status') {
        const card = hooks.createStatusInstance(eff.statusId, eff.statusName, eff.stacks);
        const res = pushToBackstage(
          state.backstage,
          card,
          eff.position ?? 'top',
          state.discardPile,
          state.backstageCapacity,
        );
        if (res.evicted) triggerEchoBlankOnLeave(state, res.evicted, 'evict', hooks.drawCards);
        hooks.recordEnterBackstage();
      }
    }
  }
}

/** 每回合开始触发遗物钩子 */
export function applyRelicsTurnStart(state: BattleState): void {
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'turn_start_member_temp') {
        for (const m of resolveMemberTargets(state, eff.target)) {
          m.tempBonus += eff.amount;
        }
      } else if (eff.type === 'turn_start_member_personal_mult') {
        for (const m of resolveMemberTargets(state, eff.target)) {
          m.personalMult = Number((m.personalMult + eff.amount).toFixed(4));
        }
      }
    }
  }
}

/** 打牌后触发遗物钩子（如每打出第 N 张牌全队加分） */
export function onRelicsCardPlayed(state: BattleState): void {
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (
        eff.type === 'on_card_played_threshold' &&
        state.turnCounters.cardsPlayed > 0 &&
        state.turnCounters.cardsPlayed % eff.every === 0
      ) {
        for (const m of resolveMemberTargets(state, 'all')) {
          m.tempBonus += eff.amount;
        }
      }
    }
  }
}

/** 卡牌进入后台时触发遗物钩子 */
export function onRelicsBackstageEntered(state: BattleState): void {
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type !== 'on_backstage_enter_bonus') continue;
      if (eff.oncePerTurn && state.turnCounters.relicEnterTriggered) continue;
      if (eff.oncePerTurn) state.turnCounters.relicEnterTriggered = true;
      for (const m of resolveMemberTargets(state, eff.target)) {
        m.tempBonus += eff.amount;
      }
    }
  }
}

/** 卡牌离开后台时触发遗物钩子（解放 / 消耗 / 取回 / 顶出） */
export function onRelicsBackstageLeft(state: BattleState): void {
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type !== 'on_backstage_leave_bonus') continue;
      if (eff.oncePerTurn && state.turnCounters.relicLeaveTriggered) continue;
      if (eff.oncePerTurn) state.turnCounters.relicLeaveTriggered = true;
      if (eff.reward === 'team_base_mult') {
        state.teamBaseMult = Number((state.teamBaseMult + eff.amount).toFixed(4));
      }
    }
  }
}

/** 统一处理后台离场事件（记录标记 + 隐藏离场触发 + 遗物钩子） */
export function notifyBackstageLeave(
  state: BattleState,
  leftCard: CardInstance,
  reason: BackstageLeaveReason,
  drawCards: (count: number) => void,
): void {
  state.turnCounters.backstageLeftThisTurn = true;
  triggerEchoBlankOnLeave(state, leftCard, reason, drawCards);
  onRelicsBackstageLeft(state);
}

/** 收集演奏阶段的遗物倍率修正（供计分引擎与实时预览共用，避免重复逻辑） */
export function collectRelicPerformModifiers(
  state: BattleState,
  backstageCountAtPerformStart: number,
): {
  baseMultBonuses: { relic: RelicDef; amount: number }[];
  indepMultBonuses: { relic: RelicDef; amount: number }[];
} {
  const baseMultBonuses: { relic: RelicDef; amount: number }[] = [];
  const indepMultBonuses: { relic: RelicDef; amount: number }[] = [];
  const center = state.members[CENTER_SLOT_INDEX];
  const centerCap = center && !center.absent ? center.baseScore + center.permBonus + center.tempBonus : 0;

  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'perform_bonus_base_mult') {
        const ok = eff.condition === 'always' || (eff.condition === 'backstage_nonempty' && backstageCountAtPerformStart > 0);
        if (ok) baseMultBonuses.push({ relic, amount: eff.amount });
      } else if (eff.type === 'perform_bonus_indep_mult') {
        const threshold = eff.centerThreshold ?? 18;
        const ok =
          eff.condition === 'backstage_full_or_center_cap' &&
          (backstageCountAtPerformStart >= state.backstageCapacity || centerCap >= threshold);
        if (ok) indepMultBonuses.push({ relic, amount: eff.amount });
      }
    }
  }

  return { baseMultBonuses, indepMultBonuses };
}

/** 计算战后遗物附加金币（如 LiveHouse 票根 +15） */
export function getRelicPostBattleGoldBonus(relicIds: readonly string[]): number {
  let bonus = 0;
  for (const relic of getOwnedRelicDefs(relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'post_battle_bonus_gold') {
        bonus += eff.amount;
      }
    }
  }
  return bonus;
}

/** 为精英/Boss 战后奖励抽取遗物（普通战返回 null） */
export function rollBattleRewardRelic(
  tier: 'normal' | 'elite' | 'boss',
  ownedRelicIds: readonly string[],
  act: 1 | 2 | 3,
  rng: SeededRngStream,
): string | null {
  if (tier === 'normal') return null;
  if (tier === 'boss') {
    const boss = rollRelicFromPool(ownedRelicIds, { act, rarities: ['boss'] }, rng);
    if (boss) return boss.id;
  }
  const fallback = rollRelicFromPool(ownedRelicIds, { act, rarities: ['common', 'rare'] }, rng);
  return fallback?.id ?? null;
}

