/**
 * D-7 扩展遗物钩子模块（纯逻辑，严禁依赖 DOM 或浏览器 API）
 * 统一承接 23 件新增遗物及重做遗物的 10 类扩展生命周期钩子，避免挤压已有 350 行红线文件。
 */
import type { RelicDef } from '../content/types';
import { countBackstageColorStacks, countBackstageDistinctColors, isStatusCard } from './backstage';
import type { BattleState, CardInstance, MemberAbilityStep, MemberSlot } from './battle-types';
import { isBackstageTimeStopped } from './enemy-traits';
import { recordMemberScoreDiff } from './perform-ability-steps';
import { recordCardExhaustedForQuests } from './quest-engine';
import { isPlayerBurstCountdown, triggerBrewEvent } from './brew-countdown-v65';
import { getOwnedRelicDefs } from './relic-helpers';
import { collectV6RelicPerformModifiers } from './relic-hooks-v6';
import { collectV65RelicPerformModifiers } from './relic-hooks-v65';
import { recordHistoryNote } from './run-history';
import type { RunController } from './run-state';

export interface PerformModifierOut {
  flatScoreBonuses: { relic: RelicDef; amount: number; note: string }[];
  baseMultBonuses: { relic: RelicDef; amount: number }[];
  indepMultBonuses: { relic: RelicDef; amount: number }[];
}

function getExtraFlags(state: BattleState): Record<string, number | boolean> {
  state.battleCounters.extraFlags ??= {};
  return state.battleCounters.extraFlags;
}

/** 战斗开局扩展钩子：检测「疯狂星期四收据」入战低金币条件 */
export function applyRelicsBattleStartExtra(state: BattleState): void {
  const gold = state.enemyState?.availableGold;
  if (typeof gold !== 'number') return;
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'perform_battle_start_low_gold_base_mult' && gold <= eff.maxGold) {
        getExtraFlags(state).crazyThursdayActive = true;
      }
    }
  }
}

/** 每当有卡牌被「消耗」时触发（如「电子木鱼」本场战斗基本分 +6） */
export function onRelicCardExhausted(state: BattleState, count = 1): void {
  if (count <= 0) return;
  const flags = getExtraFlags(state);
  flags.exhaustedCount = Number(flags.exhaustedCount ?? 0) + count;
  triggerBrewEvent(state, 'exhaust', count);
  recordCardExhaustedForQuests(state, count);
}

/** 每当有紫牌生成进入后台时触发（如「灵魂宝石」本回合演奏倍率 +0.2） */
export function onRelicPurpleGenerated(state: BattleState): void {
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'on_purple_generated_base_mult') {
        state.teamBaseMult = Number((state.teamBaseMult + eff.amount).toFixed(4));
        state.turnCounters.soulGemTriggersThisTurn = (state.turnCounters.soulGemTriggersThisTurn ?? 0) + 1;
      }
    }
  }
}

/** 查询遗物施加的单回合最多出牌张数上限（如「防沉迷手环」限 5 张；无限制返回 Infinity） */
export function getRelicTurnPlayCap(relicIds: readonly string[]): number {
  let cap = Infinity;
  for (const relic of getOwnedRelicDefs(relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'turn_max_plays_cap') cap = Math.min(cap, eff.maxPlays);
    }
  }
  return cap;
}

/** 是否持有「每回合首张打出牌额外触发 1 次效果」遗物（超载零帧踏板） */
export function hasFirstCardEchoRelic(relicIds: readonly string[]): boolean {
  return getOwnedRelicDefs(relicIds).some((r) =>
    r.effects?.some((eff) => eff.type === 'first_card_echo_per_turn'),
  );
}

/** 是否持有「不再获得战后金币」遗物（黑卡预支券） */
export function hasDisablePostBattleGoldRelic(relicIds: readonly string[]): boolean {
  return getOwnedRelicDefs(relicIds).some((r) =>
    r.effects?.some((eff) => eff.type === 'disable_post_battle_gold'),
  );
}

/** 获取商店删牌折扣系数（如「闲鱼捡漏卡」返回 0.5） */
export function getRelicShopRemoveDiscountFactor(relicIds: readonly string[]): number {
  let factor = 1;
  for (const relic of getOwnedRelicDefs(relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'shop_remove_discount_factor') factor *= eff.factor;
    }
  }
  return factor;
}

/** 触发「体力续打」进入追加回合时登记下一回合的续打倍率加成（退！退！退！大妈扇） */
export function onRelicStaminaOvertime(state: BattleState): void {
  const hasOvertimeRelic = getOwnedRelicDefs(state.relicIds).some((r) =>
    r.effects?.some((eff) => eff.type === 'overtime_turn_indep_mult'),
  );
  if (!hasOvertimeRelic) return;
  getExtraFlags(state).overtimeBoostTurn = state.turn + 1;
}

/** 回合初额外推进后台【爆发型倒计时】（兼容旧 turn_start_extra_countdown_tick；V6.5 二倍速与陈酿已迁入新原语） */
export function applyRelicTurnStartCountdownAndBrew(state: BattleState): void {
  if (isBackstageTimeStopped(state)) return;
  let extraCountdown = 0;
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'turn_start_extra_countdown_tick') extraCountdown += eff.amount;
    }
  }
  if (extraCountdown <= 0) return;
  for (const card of state.backstage) {
    if (isPlayerBurstCountdown(card) && typeof card.countdown === 'number' && card.countdown > 0) {
      card.countdown = Math.max(0, card.countdown - extraCountdown);
      if (card.countdown === 0) card.countdownReady = true;
    }
  }
}

/** 演奏阶段角色能力值遗物加成（防啸叫抑制器 / 防喷罩） */
export function applyRelicMemberPerformBonuses(
  state: BattleState,
  ordered: readonly MemberSlot[],
  scores: number[],
  notes: string[],
  abilitySteps?: MemberAbilityStep[],
): void {
  let purplePerMember = 0;
  let lockedMemberBonus = 0;
  let suppressorRelic: RelicDef | undefined;
  let popFilterRelic: RelicDef | undefined;
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'perform_per_purple_team_member_score') {
        purplePerMember += eff.amount;
        suppressorRelic = relic;
      } else if (eff.type === 'perform_locked_member_score') {
        lockedMemberBonus += eff.amount;
        popFilterRelic = relic;
      }
    }
  }
  const purpleCount = purplePerMember > 0 ? countBackstageColorStacks(state.backstage, ['purple']) : 0;
  const purpleTotal = purpleCount * purplePerMember;
  if (purpleTotal > 0) {
    const before = [...scores];
    ordered.forEach((m, idx) => {
      if (!m.absent) {
        scores[idx] = scores[idx]! + purpleTotal;
        notes[idx] = `${notes[idx]} [紫牌×${purpleCount}: +${purpleTotal}]`;
      }
    });
    recordMemberScoreDiff(abilitySteps, ordered, before, scores, {
      sourceKind: 'relic',
      sourceId: suppressorRelic?.id ?? 'relic_feedback_suppressor',
      sourceName: suppressorRelic?.name ?? '防啸叫抑制器',
      label: `紫牌×${purpleCount}`,
    });
  }
  if (lockedMemberBonus > 0) {
    const before = [...scores];
    ordered.forEach((m, idx) => {
      if (!m.absent && m.locked) {
        scores[idx] = scores[idx]! + lockedMemberBonus;
        notes[idx] = `${notes[idx]} [防喷罩: +${lockedMemberBonus}]`;
      }
    });
    recordMemberScoreDiff(abilitySteps, ordered, before, scores, {
      sourceKind: 'relic',
      sourceId: popFilterRelic?.id ?? 'relic_pop_filter',
      sourceName: popFilterRelic?.name ?? '防喷罩',
      label: '锁位增益',
    });
  }
}

/** 演奏阶段单名角色能力值达标乘算（战斗力探测器 ≥30 → ×1.25） */
export function getRelicMemberPerformThresholdFactor(relicIds: readonly string[], memberScore: number): number {
  let factor = 1;
  for (const relic of getOwnedRelicDefs(relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'perform_member_threshold_mult' && memberScore >= eff.minScore) {
        factor *= eff.factor;
      }
    }
  }
  return factor;
}

/** 收集新增遗物在演奏阶段提供的基本分、基础倍率与独立倍率 */
export function collectExtraRelicPerformModifiers(
  state: BattleState,
  backstageList: readonly CardInstance[],
  out: PerformModifierOut,
): void {
  const flags = state.battleCounters.extraFlags;
  const totalFloor = state.runFloor ?? 1;

  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'perform_early_turns_flat_score' && state.turn <= eff.maxTurn) {
        out.flatScoreBonuses.push({ relic, amount: eff.amount, note: `前 ${eff.maxTurn} 回合：基本分 +${eff.amount}` });
      } else if (eff.type === 'on_card_exhausted_battle_score') {
        const cnt = Number(flags?.exhaustedCount ?? 0);
        if (cnt > 0) {
          const amt = cnt * eff.amount;
          out.flatScoreBonuses.push({ relic, amount: amt, note: `消耗 ${cnt} 张：基本分 +${amt}` });
        }
      } else if (eff.type === 'perform_min_floor_base_mult' && totalFloor >= eff.minTotalFloor) {
        out.baseMultBonuses.push({ relic, amount: eff.amount });
      } else if (eff.type === 'perform_distinct_colors_indep_mult') {
        if (countBackstageDistinctColors(backstageList) >= eff.minColors) {
          out.indepMultBonuses.push({ relic, amount: eff.mult });
        }
      } else if (eff.type === 'perform_per_flipped_member_indep_mult') {
        const flippedCount = state.members.filter((m) => !m.absent && Boolean(m.flipped)).length;
        if (flippedCount > 0) {
          out.indepMultBonuses.push({ relic, amount: Number(Math.pow(eff.multPerMember, flippedCount).toFixed(4)) });
        }
      } else if (eff.type === 'perform_cards_played_threshold_indep_mult' && state.turnCounters.cardsPlayed >= eff.minCards) {
        out.indepMultBonuses.push({ relic, amount: eff.mult });
      } else if (eff.type === 'perform_bonus_indep_mult' && eff.condition === 'always') {
        out.indepMultBonuses.push({ relic, amount: eff.amount });
      } else if (eff.type === 'perform_low_stamina_indep_mult') {
        if (typeof state.staminaRemaining === 'number' && state.staminaRemaining <= eff.maxStamina) {
          out.indepMultBonuses.push({ relic, amount: eff.mult });
        }
      } else if (eff.type === 'perform_per_npc_tool_or_white_score') {
        const allCards = [...state.drawPile, ...state.hand, ...state.discardPile, ...backstageList];
        const count = allCards.filter((c) => c.rarity === 'npc_tool' || c.color === 'white').length;
        if (count > 0) {
          const amt = count * eff.amount;
          out.flatScoreBonuses.push({ relic, amount: amt, note: `工具/白牌 ${count} 张：基本分 +${amt}` });
        }
      } else if (eff.type === 'perform_battle_start_low_gold_base_mult' && flags?.crazyThursdayActive) {
        out.baseMultBonuses.push({ relic, amount: eff.amount });
      } else if (eff.type === 'overtime_turn_indep_mult' && flags?.overtimeBoostTurn === state.turn) {
        out.indepMultBonuses.push({ relic, amount: eff.mult });
      }
    }
  }
  collectV6RelicPerformModifiers(state, backstageList, out);
  collectV65RelicPerformModifiers(state, backstageList, out);
}

/** 获得遗物时的即时局外效果（黑卡预支券 +180 金与 7 折 / 燃魂续命契 最大体力 -1） */
export function onRelicAcquired(run: RunController, relicId: string): void {
  const [def] = getOwnedRelicDefs([relicId]);
  if (!def) return;
  for (const eff of def.effects ?? []) {
    if (eff.type === 'on_acquire_gold') {
      run.addGold(eff.amount);
      recordHistoryNote(run.state, `【${def.name}】触发：获得 +${eff.amount} 金币`);
    } else if (eff.type === 'on_acquire_shop_price_mult') {
      run.multiplyShopPrices(eff.factor);
      recordHistoryNote(run.state, `【${def.name}】触发：商店价格调整为 ×${eff.factor}`);
    } else if (eff.type === 'on_acquire_max_stamina_delta') {
      run.state.maxStamina = Math.max(1, run.state.maxStamina + eff.delta);
      run.state.stamina = Math.min(run.state.stamina, run.state.maxStamina);
      recordHistoryNote(run.state, `【${def.name}】代价：最大体力调整为 ${run.state.maxStamina}`);
    }
  }
}

/** 从卡组永久删除卡牌时触发（贤者之石：演奏基本分永久 +6 / 兼容旧全队永久加成） */
export function onRelicDeckCardRemoved(run: RunController): void {
  for (const relic of getOwnedRelicDefs(run.state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'on_deck_card_removed_flat_score') {
        run.state.relicCounters = run.state.relicCounters ?? {};
        run.state.relicCounters.philosopherRemovals = (run.state.relicCounters.philosopherRemovals ?? 0) + 1;
        recordHistoryNote(run.state, `【${relic.name}】触发：删牌使演奏基本分永久 +${eff.amount}`);
      } else if (eff.type === 'on_deck_card_removed_team_perm_score') {
        for (const m of run.state.members) {
          m.permBaseScoreBonus = (m.permBaseScoreBonus ?? 0) + eff.amount;
        }
        run.state.relicCounters = run.state.relicCounters ?? {};
        run.state.relicCounters.philosopherRemovals = (run.state.relicCounters.philosopherRemovals ?? 0) + 1;
        recordHistoryNote(run.state, `【${relic.name}】触发：删牌使全队永久能力值 +${eff.amount}`);
      }
    }
  }
}

/** 回合结束前执行「折叠谱架」额外保留与保留牌加分（从 relics.ts 迁移，严守 350 行红线） */
export function applyRelicsTurnEndRetain(
  state: BattleState,
  retained: CardInstance[],
  toDiscard: CardInstance[],
  pickRandomIndex: (length: number) => number,
): void {
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type !== 'turn_end_extra_retain_and_buff') continue;
      for (let i = 0; i < eff.retainCount; i += 1) {
        const candidates = toDiscard.filter((c) => !isStatusCard(c) && c.color !== 'black' && c.defId !== 'gray_scratched_disc');
        if (candidates.length === 0) break;
        const picked = candidates[Math.min(candidates.length - 1, Math.max(0, pickRandomIndex(candidates.length)))]!;
        const idx = toDiscard.indexOf(picked);
        if (idx >= 0) {
          toDiscard.splice(idx, 1);
          retained.push(picked);
        }
      }
      if (eff.bonusScore > 0) {
        for (const c of retained) c.permBonusScore = (c.permBonusScore ?? 0) + eff.bonusScore;
      }
    }
  }
}

/** 离开排练室时若体力已满触发（共享充电宝：改为获得 25 金币） */
export function onRelicLeaveRehearsal(run: RunController): number {
  if (run.state.stamina < run.state.maxStamina) return 0;
  let bonusGold = 0;
  for (const relic of getOwnedRelicDefs(run.state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type !== 'on_leave_rehearsal_full_stamina_gold') continue;
      run.addGold(eff.amount);
      bonusGold += eff.amount;
      run.state.relicCounters = run.state.relicCounters ?? {};
      run.state.relicCounters.powerBankTriggers = (run.state.relicCounters.powerBankTriggers ?? 0) + 1;
      recordHistoryNote(run.state, `【${relic.name}】满体力离开排练室：获得 +${eff.amount} 金币`, 'rehearsal');
    }
  }
  return bonusGold;
}
