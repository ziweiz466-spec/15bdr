/**
 * V4.5 遗物钩子引擎（纯逻辑，严禁依赖 DOM 或浏览器 API）
 * 数据驱动执行 src/content/relics.json 中的 RelicEffectSpec。
 */
import { ACT1_RELICS, CARD_BY_ID, RELIC_BY_ID } from '../content/catalog';
import type { RelicDef, RelicRarity } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import { cardMatchesColor, isStatusCard, pushToBackstage } from './backstage';
import type { BackstageLeaveReason, BattleState, CardInstance, MemberSlot } from './battle-types';
import { CENTER_SLOT_INDEX } from './enemy-traits';
import { onBackstageCardLeftEffects } from './member-passives';
import { getMemberCurrentScore, multiplyMemberScore } from './scoring';

export interface RelicBattleHooks {
  drawCards: (count: number) => void;
  createStatusInstance: (id: string, name: string, stacks: number) => CardInstance;
  createCardById: (id: string) => CardInstance | null;
  recordEnterBackstage: () => void;
}

export interface RelicLeaveHooks {
  drawCards?: (count: number) => void;
}

const RELIC_ROLL_WEIGHTS: Readonly<Record<Exclude<RelicRarity, 'boss'>, number>> = {
  common: 55,
  uncommon: 30,
  rare: 15,
};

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

/** 查询遗物提供的后台容量加成（如「加长插线板」+1 格） */
export function getRelicBackstageCapacityBonus(relicIds: readonly string[]): number {
  let bonus = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'backstage_capacity_bonus') bonus += eff.amount;
    }
  }
  return bonus;
}

/** 是否持有允许后台满格顶出溢出的遗物（如「魔改堆叠机箱」） */
export function hasBackstageOverflowRelic(relicIds: readonly string[]): boolean {
  return getOwnedRelicDefs(relicIds).some((r) =>
    r.effects?.some((eff) => eff.type === 'backstage_allow_overflow'),
  );
}

/** 检查「超频功放」等角色乘算覆写（previewOnly=true 时不消耗本回合次数） */
export function resolveRelicMemberMultiplyFactor(
  state: BattleState,
  factor: number,
  previewOnly = false,
): { factor: number; overriddenBy?: RelicDef } {
  if (state.turnCounters.overclockAmpUsedThisTurn) return { factor };
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type !== 'override_first_member_mult') continue;
      const matches =
        eff.fromFactor !== undefined
          ? Math.abs(factor - eff.fromFactor) < 1e-6
          : factor > 1 && factor < eff.toFactor;
      if (matches) {
        if (!previewOnly) state.turnCounters.overclockAmpUsedThisTurn = true;
        return { factor: eff.toFactor, overriddenBy: relic };
      }
    }
  }
  return { factor };
}

/** 查询演奏结束后对指定状态牌的额外清除层数（如「隔音耳塞」额外清除 1 层「紧张」） */
export function getRelicPostPerformStatusClear(relicIds: readonly string[], statusId: string): number {
  let extra = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'post_perform_clear_status' && eff.statusId === statusId) extra += eff.stacks;
    }
  }
  return extra;
}

/** 从指定幕与稀有度池中确定性抽取 1 件尚未持有的遗物（池空返回 null） */
export function rollRelicFromPool(
  ownedRelicIds: readonly string[],
  options: { act?: 1 | 2 | 3; rarities?: readonly RelicRarity[] },
  rng: SeededRngStream,
  pool: readonly RelicDef[] = ACT1_RELICS,
): RelicDef | null {
  const owned = new Set(ownedRelicIds);
  const allowed = options.rarities ? new Set(options.rarities) : null;
  const candidates = pool.filter(
    (r) => !owned.has(r.id) && (options.act === undefined || r.act === undefined || r.act === options.act) && (!allowed || allowed.has(r.rarity)),
  );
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

function pushRelicCardToBackstage(
  state: BattleState,
  card: CardInstance,
  position: 'top' | 'bottom',
  hooks: Pick<RelicBattleHooks, 'drawCards' | 'recordEnterBackstage'>,
): void {
  const allowOverflow = hasBackstageOverflowRelic(state.relicIds);
  const res = pushToBackstage(state.backstage, card, position, state.discardPile, state.backstageCapacity, { allowOverflow });
  if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', { drawCards: hooks.drawCards });
  if (res.pushed) hooks.recordEnterBackstage();
}

/** 战斗开局触发遗物钩子（开局状态牌 / 开局衍生牌入后台 / 第 1 回合额外抽牌） */
export function applyRelicsBattleStart(state: BattleState, hooks: RelicBattleHooks): void {
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'battle_start_draw') {
        hooks.drawCards(eff.count);
      } else if (eff.type === 'battle_start_status') {
        const card = hooks.createStatusInstance(eff.statusId, eff.statusName, eff.stacks);
        pushRelicCardToBackstage(state, card, eff.position ?? 'top', hooks);
      } else if (eff.type === 'battle_start_token_backstage' && CARD_BY_ID.has(eff.cardId)) {
        const token = hooks.createCardById(eff.cardId);
        if (token) pushRelicCardToBackstage(state, token, eff.position ?? 'top', hooks);
      }
    }
  }
}

/** 每回合开始触发遗物钩子 */
export function applyRelicsTurnStart(state: BattleState): void {
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'turn_start_member_temp') {
        for (const m of resolveMemberTargets(state, eff.target)) m.tempBonus += eff.amount;
      } else if (eff.type === 'turn_start_member_multiply') {
        for (const m of resolveMemberTargets(state, eff.target)) {
          multiplyMemberScore(m, resolveRelicMemberMultiplyFactor(state, eff.factor).factor);
        }
      }
    }
  }
}

/** 支付弃牌前置代价后触发遗物钩子（如「二手调音器」每场首次弃牌代价抽 1） */
export function onRelicsDiscardCostPaid(state: BattleState, drawCards: (count: number) => void): void {
  if (state.battleCounters.firstDiscardCostTriggered) return;
  state.battleCounters.firstDiscardCostTriggered = true;
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'on_first_discard_cost_draw') drawCards(eff.count);
    }
  }
}

/** 打牌后触发遗物钩子（如「应援荧光棒」首张黄牌入气势 / 每打出第 N 张牌加分） */
export function onRelicsCardPlayed(
  state: BattleState,
  card: CardInstance,
  hooks?: Pick<RelicBattleHooks, 'createStatusInstance' | 'recordEnterBackstage' | 'drawCards'>,
): void {
  const isFirstYellow = cardMatchesColor(card.color, 'yellow') && !state.turnCounters.yellowPlayedThisTurn;
  if (isFirstYellow) state.turnCounters.yellowPlayedThisTurn = true;

  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'on_first_yellow_played_status' && isFirstYellow && hooks) {
        const status = hooks.createStatusInstance(eff.statusId, eff.statusName, eff.stacks);
        pushRelicCardToBackstage(state, status, eff.position ?? 'top', hooks);
      } else if (eff.type === 'on_card_played_threshold' && state.turnCounters.cardsPlayed > 0 && state.turnCounters.cardsPlayed % eff.every === 0) {
        for (const m of resolveMemberTargets(state, 'all')) m.tempBonus += eff.amount;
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
      for (const m of resolveMemberTargets(state, eff.target)) m.tempBonus += eff.amount;
    }
  }
}

/** 卡牌离开后台时触发遗物钩子（解放 / 消耗 / 取回 / 顶出） */
export function onRelicsBackstageLeft(
  state: BattleState,
  leftCard: CardInstance,
  reason: BackstageLeaveReason,
  hooks?: RelicLeaveHooks,
): void {
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'on_liberate_status_bonus') {
        if (reason === 'liberate' && isStatusCard(leftCard)) {
          if (eff.drawCount > 0) hooks?.drawCards?.(eff.drawCount);
          if (eff.teamBaseMult !== 0) state.teamBaseMult = Number((state.teamBaseMult + eff.teamBaseMult).toFixed(4));
        }
      } else if (eff.type === 'on_backstage_leave_bonus') {
        if (eff.oncePerTurn && state.turnCounters.relicLeaveTriggered) continue;
        if (eff.oncePerTurn) state.turnCounters.relicLeaveTriggered = true;
        if (eff.reward === 'team_base_mult') state.teamBaseMult = Number((state.teamBaseMult + eff.amount).toFixed(4));
      }
    }
  }
}

/** 统一处理后台离场事件（记录离场标记/计数 + 角色被动/后台支援计数 + 遗物钩子） */
export function notifyBackstageLeave(
  state: BattleState,
  leftCard: CardInstance,
  reason: BackstageLeaveReason,
  hooks?: RelicLeaveHooks,
): void {
  state.turnCounters.backstageLeftThisTurn = true;
  state.turnCounters.backstageLeftCount += 1;
  onBackstageCardLeftEffects(state, leftCard, reason, hooks);
  onRelicsBackstageLeft(state, leftCard, reason, hooks);
}

/** 收集演奏阶段的遗物倍率修正（供计分引擎与实时预览共用） */
export function collectRelicPerformModifiers(
  state: BattleState,
  backstageCountAtPerformStart: number,
): { baseMultBonuses: { relic: RelicDef; amount: number }[]; indepMultBonuses: { relic: RelicDef; amount: number }[] } {
  const baseMultBonuses: { relic: RelicDef; amount: number }[] = [];
  const indepMultBonuses: { relic: RelicDef; amount: number }[] = [];
  const center = state.members[CENTER_SLOT_INDEX];
  const centerCap = center && !center.absent ? getMemberCurrentScore(center) : 0;

  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'perform_bonus_base_mult') {
        if (eff.condition === 'always' || (eff.condition === 'backstage_nonempty' && backstageCountAtPerformStart > 0)) {
          baseMultBonuses.push({ relic, amount: eff.amount });
        }
      } else if (eff.type === 'perform_bonus_indep_mult') {
        if (eff.condition === 'backstage_full_or_center_cap' && (backstageCountAtPerformStart >= state.backstageCapacity || centerCap >= (eff.centerThreshold ?? 18))) {
          indepMultBonuses.push({ relic, amount: eff.amount });
        }
      }
    }
  }
  return { baseMultBonuses, indepMultBonuses };
}

/** 计算提前胜利时每剩余 1 回合的遗物附加金币（如「门票存根」+10 金/回合） */
export function getRelicRemainingTurnGoldBonus(relicIds: readonly string[]): number {
  let perTurn = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'remaining_turn_bonus_gold') perTurn += eff.amountPerTurn;
    }
  }
  return perTurn;
}

/** 计算战后固定遗物附加金币（兼容旧遗物字段） */
export function getRelicPostBattleGoldBonus(relicIds: readonly string[]): number {
  let bonus = 0;
  for (const r of getOwnedRelicDefs(relicIds)) {
    for (const eff of r.effects ?? []) {
      if (eff.type === 'post_battle_bonus_gold') bonus += eff.amount;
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
    const rare = rollRelicFromPool(ownedRelicIds, { act, rarities: ['rare'] }, rng);
    if (rare) return rare.id;
  }
  return rollRelicFromPool(ownedRelicIds, { act, rarities: ['common', 'uncommon', 'rare'] }, rng)?.id ?? null;
}
