/**
 * V4.5 遗物钩子引擎（纯逻辑，严禁依赖 DOM 或浏览器 API）
 * 数据驱动执行 src/content/relics.json 中的 RelicEffectSpec。
 */
import { CARD_BY_ID } from '../content/catalog';
import type { RelicDef } from '../content/types';
import { cardMatchesColor, isStatusCard, pushToBackstage } from './backstage';
import type { BackstageLeaveReason, BattleState, CardInstance, MemberSlot } from './battle-types';
import { isPurePurpleStatusId } from './battle-purple-mechanics';
import { applyEnemyBackstageLeftTrait, CENTER_SLOT_INDEX } from './enemy-traits';
import { onSupportBackstageRetrieved } from './card-keywords';
import { onBackstageCardLeftEffects } from './member-passives';
import { recordPurpleConsumed, syncBattleQuests } from './quest-engine';
import {
  getOwnedRelicDefs,
  getRelicBackstagePushOptions,
  hasBackstageOverflowRelic,
  hasPurpleEnterTopRelic,
} from './relic-helpers';
import {
  applyRelicsBattleStartExtra,
  collectExtraRelicPerformModifiers,
  onRelicCardExhausted,
} from './relic-hooks-extra';
import { applyRelicTurn1WarmupScore } from './relic-hooks-v65';
import { advanceBurstCountdownsByTrigger, triggerBrewEvent } from './brew-countdown-v65';
import { applyRelicsTurnStartBaseMultBonus } from './relic-hooks-v6';
import { getMemberCurrentScore, multiplyMemberScore } from './scoring';
import { onBlessingPurpleLeft } from './starter-blessings';

export * from './relic-helpers';
export { applyRelicsTurnEndRetain } from './relic-hooks-extra';

export interface RelicBattleHooks {
  drawCards: (count: number) => void;
  createStatusInstance: (id: string, name: string, stacks: number) => CardInstance;
  createCardById: (id: string) => CardInstance | null;
  recordEnterBackstage: () => void;
  pickRandomIndex?: (length: number) => number;
  shuffleCardIntoDrawPile?: (card: CardInstance) => void;
}

export interface RelicLeaveHooks {
  drawCards?: (count: number) => void;
  pickRandomIndex?: (length: number) => number;
}

function resolveMemberTargets(state: BattleState, target: 'all' | 'center'): MemberSlot[] {
  if (target === 'center') {
    const center = state.members[CENTER_SLOT_INDEX];
    return center && !center.absent ? [center] : [];
  }
  return state.members.filter((m) => !m.absent);
}

/** 检查「超频功放」等角色乘算修正（previewOnly=true 时不消耗本回合次数） */
export function resolveRelicMemberMultiplyFactor(
  state: BattleState,
  factor: number,
  previewOnly = false,
): { factor: number; overriddenBy?: RelicDef } {
  if (state.turnCounters.overclockAmpUsedThisTurn || factor <= 1) return { factor };
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'bonus_first_member_mult') {
        if (!previewOnly) state.turnCounters.overclockAmpUsedThisTurn = true;
        return { factor: Number((factor + eff.addFactor).toFixed(4)), overriddenBy: relic };
      }
      if (eff.type === 'override_first_member_mult') {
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
  }
  return { factor };
}

function pushRelicCardToBackstage(
  state: BattleState,
  card: CardInstance,
  position: 'top' | 'bottom',
  hooks: Pick<RelicBattleHooks, 'drawCards' | 'recordEnterBackstage' | 'pickRandomIndex'>,
): void {
  const pushOpts = getRelicBackstagePushOptions(state.relicIds);
  const res = pushToBackstage(state.backstage, card, position, state.discardPile, state.backstageCapacity, pushOpts);
  if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', { drawCards: hooks.drawCards, pickRandomIndex: hooks.pickRandomIndex });
  if (res.pushed) hooks.recordEnterBackstage();
}

/** 战斗开局触发遗物钩子（抽牌 / 状态入后台 / 衍生入后台 / 边路加分 / 塞废牌入库） */
export function applyRelicsBattleStart(state: BattleState, hooks: RelicBattleHooks): void {
  for (const relic of getOwnedRelicDefs(state.relicIds, state.blessingId)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'battle_start_draw') {
        hooks.drawCards(eff.count);
      } else if (eff.type === 'battle_start_status') {
        const card = hooks.createStatusInstance(eff.statusId, eff.statusName, eff.stacks);
        const pos = isStatusCard(card) || isPurePurpleStatusId(eff.statusId) ? 'bottom' : (eff.position ?? 'top');
        pushRelicCardToBackstage(state, card, pos, hooks);
      } else if (eff.type === 'battle_start_token_backstage' && CARD_BY_ID.has(eff.cardId)) {
        const count = Math.max(1, eff.count ?? 1);
        for (let i = 0; i < count; i += 1) {
          const token = hooks.createCardById(eff.cardId);
          if (token) {
            token.originNote = `来源：遗物【${relic.name}】`;
            pushRelicCardToBackstage(state, token, eff.position ?? 'top', hooks);
          }
        }
      } else if (eff.type === 'battle_start_edge_perm_score') {
        for (const m of state.members) {
          if (!m.absent && (m.slotIndex === 0 || m.slotIndex === 4)) m.permBonus += eff.amount;
        }
      } else if (eff.type === 'battle_start_shuffle_card' && CARD_BY_ID.has(eff.cardId)) {
        for (let i = 0; i < eff.count; i += 1) {
          const card = hooks.createCardById(eff.cardId);
          if (!card) break;
          if (hooks.shuffleCardIntoDrawPile) hooks.shuffleCardIntoDrawPile(card);
          else state.drawPile.push(card);
        }
      }
    }
  }
  applyRelicsBattleStartExtra(state);
}

/** 每回合开始触发遗物钩子 */
export function applyRelicsTurnStart(state: BattleState): void {
  applyRelicTurn1WarmupScore(state);
  applyRelicsTurnStartBaseMultBonus(state);
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'turn_start_member_temp') {
        for (const m of resolveMemberTargets(state, eff.target)) m.tempBonus += eff.amount;
      } else if (eff.type === 'turn_start_member_multiply') {
        for (const m of resolveMemberTargets(state, eff.target)) {
          multiplyMemberScore(m, resolveRelicMemberMultiplyFactor(state, eff.factor).factor, state);
        }
      }
    }
  }
}

/** 支付弃牌前置代价后触发遗物钩子 */
export function onRelicsDiscardCostPaid(state: BattleState, drawCards: (count: number) => void): void {
  if (state.battleCounters.firstDiscardCostTriggered) return;
  state.battleCounters.firstDiscardCostTriggered = true;
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'on_first_discard_cost_draw') drawCards(eff.count);
    }
  }
}

/** 手动换位触发遗物钩子（如「双轨混音台」每回合限 2 次各 +6） */
export function onRelicsMembersSwapped(state: BattleState, memberA: MemberSlot, memberB: MemberSlot): void {
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type !== 'on_swap_members_buff') continue;
      if (state.turnCounters.dualMixerTriggers >= eff.maxPerTurn) continue;
      state.turnCounters.dualMixerTriggers += 1;
      if (!memberA.absent) memberA.tempBonus += eff.amount;
      if (!memberB.absent) memberB.tempBonus += eff.amount;
    }
  }
}

/** 打牌后触发遗物钩子（荧光棒 / 效果器踏板 / 无线返听耳机 / 连打加分） */
export function onRelicsCardPlayed(
  state: BattleState,
  card: CardInstance,
  hooks?: Pick<RelicBattleHooks, 'createStatusInstance' | 'recordEnterBackstage' | 'drawCards'>,
  wasZeroedByEnemy = false,
): void {
  const isFirstYellow = cardMatchesColor(card.color, 'yellow') && !state.turnCounters.yellowPlayedThisTurn;
  if (isFirstYellow) state.turnCounters.yellowPlayedThisTurn = true;
  const isFirstRed = cardMatchesColor(card.color, 'red') && !state.turnCounters.redPlayedThisTurn;
  if (isFirstRed) state.turnCounters.redPlayedThisTurn = true;
  const isFirstBlue = cardMatchesColor(card.color, 'blue') && !state.turnCounters.bluePlayedThisTurn;
  if (isFirstBlue) state.turnCounters.bluePlayedThisTurn = true;

  // 同色连打计数（用于「无线返听耳机」3 连同色触发；五条悟归 0 牌不可触发连击）
  if (wasZeroedByEnemy) {
    state.turnCounters.colorStreakColor = undefined;
    state.turnCounters.colorStreakCount = 0;
  } else {
    const prevColor = state.turnCounters.colorStreakColor;
    const sameColor =
      prevColor !== undefined &&
      (card.color === prevColor || card.color === 'prism' || prevColor === 'prism');
    if (sameColor) {
      state.turnCounters.colorStreakCount += 1;
    } else {
      state.turnCounters.colorStreakColor = card.color;
      state.turnCounters.colorStreakCount = 1;
    }
  }

  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'on_first_yellow_played_status' && isFirstYellow && hooks) {
        const status = hooks.createStatusInstance(eff.statusId, eff.statusName, eff.stacks);
        const pos = isStatusCard(status) || isPurePurpleStatusId(eff.statusId) ? 'bottom' : (eff.position ?? 'top');
        pushRelicCardToBackstage(state, status, pos, hooks);
      } else if (eff.type === 'on_first_color_played_base_mult') {
        const hit =
          (eff.color === 'red' && isFirstRed) ||
          (eff.color === 'blue' && isFirstBlue) ||
          (eff.color === 'yellow' && isFirstYellow);
        if (hit) state.teamBaseMult = Number((state.teamBaseMult + eff.amount).toFixed(4));
      } else if (
        !wasZeroedByEnemy &&
        eff.type === 'on_first_same_color_streak' &&
        !state.battleCounters.iemMonitorTriggered &&
        state.turnCounters.colorStreakCount >= eff.streak
      ) {
        state.battleCounters.iemMonitorTriggered = true;
        if (eff.drawCount > 0) hooks?.drawCards(eff.drawCount);
        state.teamIndepMults.push(eff.indepMult);
      } else if (
        eff.type === 'on_card_played_threshold' &&
        state.turnCounters.cardsPlayed > 0 &&
        state.turnCounters.cardsPlayed % eff.every === 0
      ) {
        for (const m of resolveMemberTargets(state, 'all')) m.tempBonus += eff.amount;
      }
    }
  }
}

/** 触发后台入场遗物钩子 */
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
      } else if (eff.type === 'on_consume_status_bonus') {
        if (reason === 'consume' && isStatusCard(leftCard) && eff.teamBaseMult !== 0) {
          state.teamBaseMult = Number((state.teamBaseMult + eff.teamBaseMult).toFixed(4));
        }
      } else if (eff.type === 'on_backstage_leave_bonus') {
        if (eff.oncePerTurn && state.turnCounters.relicLeaveTriggered) continue;
        if (eff.oncePerTurn) state.turnCounters.relicLeaveTriggered = true;
        if (eff.reward === 'team_base_mult') state.teamBaseMult = Number((state.teamBaseMult + eff.amount).toFixed(4));
      }
    }
  }
}

export function notifyBackstageLeave(
  state: BattleState,
  leftCard: CardInstance,
  reason: BackstageLeaveReason,
  hooks?: RelicLeaveHooks,
): void {
  state.turnCounters.backstageLeftThisTurn = true;
  state.turnCounters.backstageLeftCount += 1;
  applyEnemyBackstageLeftTrait(state, reason);
  if (reason === 'liberate') {
    triggerBrewEvent(state, 'liberate', 1);
    advanceBurstCountdownsByTrigger(state, 'liberate', 1, (c) => { c.countdownReady = true; });
  }
  if (reason === 'consume') {
    onRelicCardExhausted(state, 1);
    if (leftCard.color === 'purple') recordPurpleConsumed(state, Math.max(1, leftCard.stacks));
  }
  if (leftCard.color === 'purple') onBlessingPurpleLeft(state, 1, hooks?.pickRandomIndex);
  if (reason === 'retrieve') onSupportBackstageRetrieved(state, hooks?.drawCards, leftCard);
  onBackstageCardLeftEffects(state, leftCard, reason, {
    ...hooks,
    onAutoLeave: (card, autoReason) => notifyBackstageLeave(state, card, autoReason, hooks),
  });
  onRelicsBackstageLeft(state, leftCard, reason, hooks);
  syncBattleQuests(state);
}

/** 收集演奏阶段的遗物基础分与倍率修正（供计分引擎与实时预览共用） */
export function collectRelicPerformModifiers(
  state: BattleState,
  backstageCountAtPerformStart: number,
  ctx?: { nervousPenalty?: number; backstageCards?: readonly CardInstance[] },
): {
  flatScoreBonuses: { relic: RelicDef; amount: number; note: string }[];
  baseMultBonuses: { relic: RelicDef; amount: number }[];
  indepMultBonuses: { relic: RelicDef; amount: number }[];
} {
  const flatScoreBonuses: { relic: RelicDef; amount: number; note: string }[] = [];
  const baseMultBonuses: { relic: RelicDef; amount: number }[] = [];
  const indepMultBonuses: { relic: RelicDef; amount: number }[] = [];
  const center = state.members[CENTER_SLOT_INDEX];
  const centerCap = center && !center.absent ? getMemberCurrentScore(center) : 0;
  const nervousPenalty = ctx?.nervousPenalty ?? 0;
  const backstageList = ctx?.backstageCards ?? state.backstage;

  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'perform_bonus_base_mult') {
        const ok =
          eff.condition === 'always' ||
          (eff.condition === 'backstage_nonempty' && backstageCountAtPerformStart > 0) ||
          (eff.condition === 'no_nervous_penalty' && nervousPenalty === 0);
        if (ok) baseMultBonuses.push({ relic, amount: eff.amount });
      } else if (eff.type === 'perform_bonus_indep_mult') {
        if (eff.condition === 'backstage_full_or_center_cap' && (backstageCountAtPerformStart >= state.backstageCapacity || centerCap >= (eff.centerThreshold ?? 18))) {
          indepMultBonuses.push({ relic, amount: eff.amount });
        }
      } else if (eff.type === 'perform_per_run_counter_score') {
        const stacks = state.relicCounters?.[eff.counterKey] ?? 0;
        if (stacks > 0) {
          const amount = stacks * eff.amountPerStack;
          flatScoreBonuses.push({ relic, amount, note: `集点 ${stacks} 层：基本分 +${amount}` });
        }
      } else if (eff.type === 'turn1_indep_mult_if_lv2_member') {
        if (state.turn === 1 && state.members.some((m) => !m.absent && m.level >= 2)) {
          indepMultBonuses.push({ relic, amount: eff.mult });
        }
      }
    }
  }
  collectExtraRelicPerformModifiers(state, backstageList, { flatScoreBonuses, baseMultBonuses, indepMultBonuses });
  return { flatScoreBonuses, baseMultBonuses, indepMultBonuses };
}
