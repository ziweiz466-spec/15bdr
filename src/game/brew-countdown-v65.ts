/**
 * V6.5 新版【酝酿】（条件即刻触发 + 单回合上限 + 本战永久）与【倒计时】两极化（光环型 / 爆发型）引擎
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API，严守 350 行红线。
 */
import type { BrewSpec, BrewTriggerKind, CountdownAccelTrigger } from '../content/types';
import { isStatusCard, pushToBackstage, resetCardCountdown } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import { isBackstageTimeStopped } from './enemy-traits';
import { getOwnedRelicDefs, getRelicBackstagePushOptions } from './relic-helpers';

export const DEFAULT_BREW_MAX_PER_TURN = 4;

/** 判定是否为【光环型倒计时】（进场即享持续强增益，绝不受加速效果缩短） */
export function isAuraCountdown(card: Pick<CardInstance, 'initialCountdown' | 'cdType'>): boolean {
  return typeof card.initialCountdown === 'number' && card.cdType === 'aura';
}

/** 判定是否为己方【爆发型倒计时】（支持加速卡与流派动作条件推进） */
export function isPlayerBurstCountdown(
  card: Pick<CardInstance, 'initialCountdown' | 'cdType' | 'color' | 'unplayable'>,
): boolean {
  return (
    typeof card.initialCountdown === 'number' &&
    card.cdType !== 'aura' &&
    card.color !== 'purple' &&
    !card.unplayable
  );
}

/** 判定倒计时牌归 0 后是否需要在本回合演奏阶段结算并离场 */
export function hasCountdownPerformEffects(
  card: Pick<CardInstance, 'performEffects' | 'zeroCountdownPerformEffects'>,
): boolean {
  return Boolean(
    (card.performEffects && card.performEffects.length > 0) ||
    (card.zeroCountdownPerformEffects && card.zeroCountdownPerformEffects.length > 0),
  );
}

/** 查询当前是否持有《陈酿母带盒》（每回合首次触发任意酝酿成长时额外再酝酿 1 次） */
export function hasAgedTapeRelic(relicIds: readonly string[]): boolean {
  return getOwnedRelicDefs(relicIds).some((r) =>
    r.effects?.some((eff) => eff.type === 'first_brew_extra_tick_per_turn'),
  );
}

/** 查询《二倍速播放键》在当前回合初对【爆发型倒计时】的推进回合数 */
export function getRelicBurstCountdownTurnStartAdvance(state: BattleState): number {
  let advance = 0;
  for (const relic of getOwnedRelicDefs(state.relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type === 'turn_start_burst_countdown_on_turns' && eff.turns.includes(state.turn)) {
        advance += eff.amount;
      }
    }
  }
  return advance;
}

/** 查询《未拆封的应援花篮》等遗物在成员升至 2★ / 3★ 时赋予该角色自身的永久加值 */
export function getRelicMemberStarUpSelfBonus(relicIds: readonly string[], newStar: number): number {
  let bonus = 0;
  for (const relic of getOwnedRelicDefs(relicIds)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type !== 'on_member_star_up_self_perm_bonus') continue;
      if (newStar === 2) bonus += eff.star2Bonus;
      else if (newStar >= 3) bonus += eff.star3Bonus;
    }
  }
  return bonus;
}

/** 查询《双卡转录》等驻场光环赋予的【酝酿】成长数值放大系数（如 1.5x） */
export function getBrewGainMult(state: BattleState): number {
  if (isBackstageTimeStopped(state)) return 1;
  let mult = 1;
  for (const c of state.backstage) {
    if (c.backstageSupport && c.supportAura?.type === 'brew_extra_tick_and_retrieve_draw') {
      const m = c.supportAura.gainMult;
      if (typeof m === 'number' && m > 1) mult *= m;
    }
  }
  return Number(mult.toFixed(4));
}

/** 对单次【酝酿】成长数值应用《双卡转录》放大（+50% 向上取整） */
export function scaleBrewDelta(state: BattleState, kind: BrewSpec['kind'], rawDelta: number): number {
  const mult = getBrewGainMult(state);
  if (mult === 1) return rawDelta;
  if (kind === 'temp_score') return Math.ceil(rawDelta * mult);
  return Number((Math.ceil(rawDelta * mult * 100) / 100).toFixed(4));
}

/** 执行单次酝酿数值累加，并自动检测是否触发《陈酿母带盒》每回合首次额外 +1 次 */
export function applySingleBrewGrowth(
  state: BattleState,
  card: CardInstance,
  kind: BrewSpec['kind'],
  rawDelta: number,
  options?: { bypassTurnCap?: boolean; skipAgedTape?: boolean },
): boolean {
  const maxPerTurn = card.brewSpec?.maxPerTurn ?? DEFAULT_BREW_MAX_PER_TURN;
  if (!options?.bypassTurnCap && card.brewSpec?.triggers && card.brewSpec.triggers.length > 0) {
    if ((card.brewTriggersThisTurn ?? 0) >= maxPerTurn) return false;
  }
  const scaled = scaleBrewDelta(state, kind, rawDelta);
  card.brewTurns = (card.brewTurns ?? 0) + 1;
  card.brewBonus = Number(((card.brewBonus ?? 0) + scaled).toFixed(4));
  if (card.brewSpec?.triggers && card.brewSpec.triggers.length > 0) {
    card.brewTriggersThisTurn = (card.brewTriggersThisTurn ?? 0) + 1;
  }
  if (!options?.skipAgedTape && !state.turnCounters.agedTapeUsedThisTurn && hasAgedTapeRelic(state.relicIds)) {
    state.turnCounters.agedTapeUsedThisTurn = true;
    card.brewTurns = (card.brewTurns ?? 0) + 1;
    card.brewBonus = Number(((card.brewBonus ?? 0) + scaled).toFixed(4));
  }
  return true;
}

/** 触发所有在后台监听指定事件类型的【酝酿】牌（单回合每卡受 maxPerTurn 保护，默认 4） */
export function triggerBrewEvent(state: BattleState, trigger: BrewTriggerKind, count = 1): number {
  if (count <= 0 || isBackstageTimeStopped(state)) return 0;
  let triggeredTotal = 0;
  for (const card of state.backstage) {
    const spec = card.brewSpec;
    if (!spec?.triggers || !spec.triggers.includes(trigger)) continue;
    for (let i = 0; i < count; i += 1) {
      const ok = applySingleBrewGrowth(state, card, spec.kind, spec.perTurn);
      if (!ok) break;
      triggeredTotal += 1;
    }
  }
  return triggeredTotal;
}

/** 回合末结算手牌【酝酿】（如秋山澪招牌卡：本回合每有 1 张手牌被保留，永久加值 +4/+6/+8） */
export function triggerEndTurnHandBrewV65(state: BattleState, retainedCount: number): number {
  if (retainedCount <= 0) return 0;
  let triggered = 0;
  for (const card of state.hand) {
    if (typeof card.handBrewPerTurn !== 'number' || card.handBrewPerTurn <= 0) continue;
    const perUnit = scaleBrewDelta(state, 'temp_score', card.handBrewPerTurn);
    let totalGain = perUnit * retainedCount;
    let totalTurns = retainedCount;
    if (!state.turnCounters.agedTapeUsedThisTurn && hasAgedTapeRelic(state.relicIds)) {
      state.turnCounters.agedTapeUsedThisTurn = true;
      totalGain += perUnit;
      totalTurns += 1;
    }
    card.brewTurns = (card.brewTurns ?? 0) + totalTurns;
    card.brewBonus = Number(((card.brewBonus ?? 0) + totalGain).toFixed(4));
    triggered += 1;
  }
  return triggered;
}

/** 《和弦变奏》被弃置时：使手牌与后台随机 1 张【酝酿】牌立即酝酿 1 次（无则生 1 层「余韵」入底） */
export function triggerRandomBrewOrAfterglow(
  state: BattleState,
  fallbackStacks: number,
  hooks: {
    pickRandomIndex: (length: number) => number;
    createStatusInstance: (id: string, name: string, stacks: number) => CardInstance;
    recordEnterBackstage: () => void;
    onBackstageEvicted?: (card: CardInstance) => void;
    extraGreenStacks?: number;
  },
): 'brewed' | 'afterglow' {
  const candidates: CardInstance[] = [
    ...state.hand.filter((c) => typeof c.handBrewPerTurn === 'number' && c.handBrewPerTurn > 0),
    ...state.backstage.filter((c) => Boolean(c.brewSpec)),
  ];
  if (candidates.length > 0) {
    const idx = Math.min(candidates.length - 1, Math.max(0, hooks.pickRandomIndex(candidates.length)));
    const picked = candidates[idx]!;
    if (picked.brewSpec) {
      applySingleBrewGrowth(state, picked, picked.brewSpec.kind, picked.brewSpec.perTurn, { bypassTurnCap: true });
    } else if (typeof picked.handBrewPerTurn === 'number' && picked.handBrewPerTurn > 0) {
      applySingleBrewGrowth(state, picked, 'temp_score', picked.handBrewPerTurn, { bypassTurnCap: true });
    }
    return 'brewed';
  }
  const stacks = fallbackStacks + (hooks.extraGreenStacks ?? 0);
  const afterglow = hooks.createStatusInstance('status_afterglow', '余韵', stacks);
  const res = pushToBackstage(
    state.backstage,
    afterglow,
    'bottom',
    state.discardPile,
    state.backstageCapacity,
    getRelicBackstagePushOptions(state.relicIds),
  );
  if (res.evicted) hooks.onBackstageEvicted?.(res.evicted);
  if (res.pushed) hooks.recordEnterBackstage();
  return 'afterglow';
}

/** 立即将无演奏效果的 0T 爆发倒计时卡牌结算离场（如《延时效果器》归 0 抽 3 后立刻离场） */
export function removeImmediateBurstCountdownCard(
  state: BattleState,
  card: CardInstance,
  onLeave: (card: CardInstance, reason: 'perform_end') => void,
): void {
  const idx = state.backstage.indexOf(card);
  if (idx < 0) return;
  state.backstage.splice(idx, 1);
  resetCardCountdown(card);
  if (card.exhaust) {
    state.exhaustPile.push(card);
  } else if (!isStatusCard(card) && !card.destroyOnLeaveBackstage) {
    state.discardPile.push(card);
  }
  onLeave(card, 'perform_end');
}

/** 监听流派动作事件，推进后台对应的【爆发型倒计时】（绝不影响光环型） */
export function advanceBurstCountdownsByTrigger(
  state: BattleState,
  trigger: CountdownAccelTrigger,
  count: number,
  onReachedZero: (card: CardInstance) => void,
): number {
  if (count <= 0) return 0;
  let reachedZero = 0;
  const threshold = trigger === 'every_3_plays' ? 3 : trigger === 'every_2_red_or_blue' ? 2 : 1;
  for (const card of [...state.backstage]) {
    if (!isPlayerBurstCountdown(card) || card.cdAccelOn !== trigger) continue;
    if (typeof card.countdown !== 'number' || card.countdown <= 0) continue;
    let adv = 0;
    if (threshold === 1) {
      adv = count;
    } else {
      const next = (card.cdAccelProgress ?? 0) + count;
      adv = Math.floor(next / threshold);
      card.cdAccelProgress = next % threshold;
    }
    if (adv <= 0) continue;
    card.countdown = Math.max(0, card.countdown - adv);
    if (card.countdown === 0) {
      onReachedZero(card);
      reachedZero += 1;
    }
  }
  return reachedZero;
}

/** 回合结束清理：重置每回合酝酿触发上限计数与虹夏 3★ 本回合双倍打出标记 */
export function resetTurnBrewAndDoublePlayState(state: BattleState): void {
  const piles = [state.hand, state.drawPile, state.discardPile, state.backstage, state.exhaustPile];
  for (const pile of piles) {
    for (const c of pile) {
      if (c.brewTriggersThisTurn) c.brewTriggersThisTurn = 0;
      if (c.doubleNextPlay) c.doubleNextPlay = false;
      if (c.cdAccelProgress && c.cdAccelOn === 'every_3_plays') {
        c.cdAccelProgress = 0;
      }
    }
  }
}
