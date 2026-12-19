/**
 * V5.1 八色状态（余韵/和声/灵感）、衍生（星屑/草莓蛋糕）与进阶关键词引擎（驻场/倒计时/酝酿）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import type { BrewSpec, CardColor, CardEffectSpec } from '../content/types';
import { clearBottomPurpleLayer, countBackstageDistinctColors, isStatusCard, pushToBackstage, resetCardCountdown } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import { applyTurnStartFixedCameraAura, getBrewExtraTicks, getBrewRetrieveDrawCount, getCountdownBurstEncoreBonus, getGreenStatusAmpBonuses, getWhiteTokenAmpBonuses, isGeneratableWhiteOrTokenDef, scaleGreenStatusIntYield } from './card-auras-v61';
import { getRelicBurstCountdownTurnStartAdvance, hasCountdownPerformEffects, isAuraCountdown, isPlayerBurstCountdown, removeImmediateBurstCountdownCard, resetTurnBrewAndDoublePlayState, triggerEndTurnHandBrewV65 } from './brew-countdown-v65';
import { resolveTurnEndNegativeQuests, resolveTurnStartDistracted } from './battle-purple-mechanics';
import { resolveTurnStartStiff } from './card-encore';
import { isBackstageTimeStopped } from './enemy-traits';
import { onExpPassivesCountdownBurst, onExpPassivesWhiteTriggered } from './member-passives-exp';
import { recordPurpleGenerated, syncBattleQuests } from './quest-engine';
import { getRelicBackstagePushOptions } from './relics';
import { applyRelicTurnStartCountdownAndBrew, onRelicCardExhausted } from './relic-hooks-extra';

export { countBackstageDistinctColors };

export const AFTERGLOW_STATUS_ID = 'status_afterglow';
export const AFTERGLOW_MULT_PER_STACK = 0.15;

export const HARMONY_STATUS_ID = 'status_harmony';
export const HARMONY_SCORE_PER_MEMBER = 2;

export const INSPIRATION_STATUS_ID = 'status_inspiration';
export const INSPIRATION_MAX_STACKS = 2;

export const STARDUST_CARD_ID = 'token_stardust';
export const STRAWBERRY_CAKE_CARD_ID = 'token_strawberry_cake';

export const DEFAULT_RANDOM_WHITE_TOKEN_POOL = [
  'token_pebble',
  STARDUST_CARD_ID,
  'token_blank_prep',
  'token_matcha_parfait',
  STRAWBERRY_CAKE_CARD_ID,
  'token_yui_snack',
] as const;

export function isPurpleStatusId(statusId: string): boolean {
  return statusId === 'status_nervous' || statusId === 'status_off_pitch' || statusId === 'status_distracted' || statusId === 'status_stiff';
}

/** 读取卡牌经过【酝酿】成长后的最终有效值（供出牌与卡面预览共用） */
export function getBrewedEffectValue(
  card: Pick<CardInstance, 'brewSpec' | 'brewBonus' | 'handBrewPerTurn'>,
  kind: BrewSpec['kind'],
  base: number,
): number {
  const matchesHandBrew = kind === 'temp_score' && typeof card.handBrewPerTurn === 'number' && card.handBrewPerTurn > 0;
  if ((!card.brewSpec || card.brewSpec.kind !== kind) && !matchesHandBrew) return base;
  if (!card.brewBonus) return base;
  return Number((base + card.brewBonus).toFixed(4));
}

export interface KeywordTurnHooks {
  drawCards: (count: number) => CardInstance[];
  createStatusInstance: (id: string, name: string, stacks: number) => CardInstance;
  createCardById: (id: string) => CardInstance | null;
  pickRandomIndex: (length: number) => number;
  hasOverflowRelic: () => boolean;
  recordEnterBackstage: (card?: CardInstance) => void;
  onBackstageLeave: (card: CardInstance, reason: 'liberate' | 'consume' | 'evict' | 'retrieve' | 'perform_end') => void;
  applyEffect: (card: CardInstance, eff: CardEffectSpec) => void;
  syncHandLimit: () => void;
}

/** 驻场光环：当前全队是否因【驻场】免疫锁位（如安和昴 3★） */
export function isTeamLockImmuneBySupport(state: BattleState): boolean {
  if (isBackstageTimeStopped(state)) return false;
  return state.backstage.some(
    (c) => c.backstageSupport && c.supportAura?.type === 'turn_start_team_score_and_immune_lock',
  );
}

/** 驻场光环：每回合首张红牌额外加分（如【失真效果器】+8）；previewOnly=true 时不消耗本回合次数 */
export function consumeSupportFirstRedBonus(state: BattleState, previewOnly = false): number {
  if (state.turnCounters.firstRedSupportBonusUsed || isBackstageTimeStopped(state)) return 0;
  let bonus = 0;
  for (const c of state.backstage) {
    if (c.backstageSupport && c.supportAura?.type === 'first_red_bonus_score') {
      bonus += c.supportAura.amount;
    }
  }
  if (bonus > 0 && !previewOnly) {
    state.turnCounters.firstRedSupportBonusUsed = true;
  }
  return bonus;
}

/** 驻场光环：每回合首次【取回】后台牌时触发抽牌（如【双卡录音座】） */
export function onSupportBackstageRetrieved(
  state: BattleState,
  drawCards?: (count: number) => void,
  retrievedCard?: Pick<CardInstance, 'brewSpec'>,
): void {
  const timeStopped = isBackstageTimeStopped(state);
  if (timeStopped) return;
  if (!state.turnCounters.firstRetrieveDrawUsed) {
    let totalDraw = 0;
    for (const c of state.backstage) {
      if (c.backstageSupport && c.supportAura?.type === 'first_retrieve_draw') {
        totalDraw += c.supportAura.count;
      }
    }
    if (totalDraw > 0) {
      state.turnCounters.firstRetrieveDrawUsed = true;
      drawCards?.(totalDraw);
    }
  }
  if (retrievedCard) {
    const brewDraw = getBrewRetrieveDrawCount(state, retrievedCard);
    if (brewDraw > 0) drawCards?.(brewDraw);
  }
}

/** 驻场光环：回合末保留手牌上限/自动额外保留（如【自动调音台】+2） */
export function applySupportAuraExtraRetain(
  state: BattleState,
  retained: CardInstance[],
  toDiscard: CardInstance[],
  pickRandomIndex: (length: number) => number,
): void {
  if (isBackstageTimeStopped(state)) return;
  let extraCount = 0;
  for (const c of state.backstage) {
    if (c.backstageSupport && c.supportAura?.type === 'turn_end_extra_retain') {
      extraCount += c.supportAura.count;
    }
  }
  for (let i = 0; i < extraCount; i += 1) {
    const candidates = toDiscard.filter((c) => !isStatusCard(c) && c.color !== 'black' && c.defId !== 'gray_scratched_disc');
    if (candidates.length === 0) break;
    const idx = Math.min(candidates.length - 1, Math.max(0, pickRandomIndex(candidates.length)));
    const picked = candidates[idx]!;
    const rawIdx = toDiscard.indexOf(picked);
    if (rawIdx >= 0) {
      toDiscard.splice(rawIdx, 1);
      retained.push(picked);
    }
  }
}

/** 激活单张已归 0 的【倒计时】卡牌：触发准备类效果；若无演奏效果（如《延时效果器》）则立即离场 */
export function activateCountdownZeroTurn(
  state: BattleState,
  card: CardInstance,
  hooks: Pick<KeywordTurnHooks, 'applyEffect' | 'syncHandLimit'> & { onBackstageLeave?: KeywordTurnHooks['onBackstageLeave'] },
): void {
  card.countdown = 0;
  card.countdownReady = false;
  const repeatCount = isPlayerBurstCountdown(card) ? 1 + getCountdownBurstEncoreBonus(state, card) : 1;
  for (let r = 0; r < repeatCount; r += 1) {
    for (const eff of card.countdownEffects ?? []) {
      hooks.applyEffect(card, eff);
    }
  }
  hooks.syncHandLimit();
  onExpPassivesCountdownBurst(state, card);
  if (!hasCountdownPerformEffects(card) && isPlayerBurstCountdown(card) && hooks.onBackstageLeave) {
    removeImmediateBurstCountdownCard(state, card, hooks.onBackstageLeave);
  }
}

/** 推进后台所有己方【爆发型倒计时】卡牌 N 回合（绝不缩短光环型） */
export function advanceAllBackstageCountdowns(
  state: BattleState,
  amount: number,
  hooks: Pick<KeywordTurnHooks, 'applyEffect' | 'syncHandLimit' | 'onBackstageLeave'>,
): number {
  if (amount <= 0) return 0;
  let triggered = 0;
  for (const card of [...state.backstage]) {
    if (!isPlayerBurstCountdown(card) || typeof card.countdown !== 'number' || card.countdown <= 0) continue;
    card.countdown = Math.max(0, card.countdown - amount);
    if (card.countdown === 0) {
      activateCountdownZeroTurn(state, card, hooks);
      triggered += 1;
    }
  }
  syncBattleQuests(state);
  return triggered;
}

/** 回合初执行：1. 绿状态「灵感」抽牌消去；2. 驻场回合初光环；3. 已归 0 的【倒计时】爆发并离场 */
export function runKeywordsTurnStart(state: BattleState, hooks: KeywordTurnHooks): void {
  const timeStopped = isBackstageTimeStopped(state);
  if (state.battleCounters.nextTurnIndepMults && state.battleCounters.nextTurnIndepMults.length > 0) {
    state.teamIndepMults.push(...state.battleCounters.nextTurnIndepMults);
    state.battleCounters.nextTurnIndepMults = [];
  }

  // 1. 绿状态「灵感」：每层多抽 1 牌（上限 2 层），触发后消去
  if (!timeStopped) {
    const inspIdx = state.backstage.findIndex((c) => c.defId === INSPIRATION_STATUS_ID && c.stacks > 0);
    if (inspIdx >= 0) {
      const [insp] = state.backstage.splice(inspIdx, 1);
      if (insp) {
        const stacks = Math.min(INSPIRATION_MAX_STACKS, insp.stacks);
        hooks.drawCards(scaleGreenStatusIntYield(state, stacks));
        hooks.onBackstageLeave(insp, 'perform_end');
      }
    }
  }

  // 2. 【驻场】回合初周期光环（随机衍生/全队加分/抽牌）
  if (!timeStopped) {
    for (const card of [...state.backstage]) {
      if (!card.backstageSupport || !card.supportAura) continue;
      const aura = card.supportAura;
      if (aura.type === 'turn_start_random_token') {
        const pool = aura.pool.length > 0 ? aura.pool : [...DEFAULT_RANDOM_WHITE_TOKEN_POOL];
        const pickedId = pool[Math.min(pool.length - 1, Math.max(0, hooks.pickRandomIndex(pool.length)))];
        if (pickedId) {
          const genCount = 1 + (isGeneratableWhiteOrTokenDef(pickedId) ? getWhiteTokenAmpBonuses(state).extraGenerate : 0);
          for (let g = 0; g < genCount; g += 1) {
            const token = hooks.createCardById(pickedId);
            if (token) state.hand.push(token);
          }
        }
      } else if (aura.type === 'turn_start_draw') {
        hooks.drawCards(aura.count);
      } else if (aura.type === 'turn_start_team_score_and_immune_lock') {
        for (const m of state.members) {
          if (!m.absent) {
            m.tempBonus += aura.amount;
            m.locked = false;
          }
        }
      }
    }
  }

  // 3. 【二倍速播放键】（第 1、3 回合初推进爆发型倒计时）与光环倒计时回合初清紫、归 0 爆发
  if (!timeStopped) {
    for (const c of state.backstage) {
      if (c.cdType === 'aura' && typeof c.initialCountdown === 'number' && c.defId.startsWith('sig_rupa_')) {
        const cleared = clearBottomPurpleLayer(state.backstage, state.discardPile);
        if (cleared.leftCard) hooks.onBackstageLeave(cleared.leftCard, 'evict');
      }
    }
  }
  const speedAdv = timeStopped ? 0 : getRelicBurstCountdownTurnStartAdvance(state);
  if (speedAdv > 0) advanceAllBackstageCountdowns(state, speedAdv, hooks);
  applyRelicTurnStartCountdownAndBrew(state);
  const readyCards = state.backstage.filter((c) => c.countdown === 0 && c.countdownReady);
  for (const card of readyCards) {
    activateCountdownZeroTurn(state, card, hooks);
  }

  resolveTurnStartDistracted(state, hooks);
  resolveTurnStartStiff(state, hooks);
  applyTurnStartFixedCameraAura(state);
  syncBattleQuests(state);
}

/** 回合末执行：1. 驻场回合末光环（生成绿状态）；2. 负面任务卡未达成惩罚；3. 后台【酝酿】成长；4. 后台【倒计时】-1（归 0 标记下回合初爆发） */
export function runKeywordsTurnEnd(state: BattleState, hooks: KeywordTurnHooks): void {
  const timeStopped = isBackstageTimeStopped(state);
  const allowOverflow = hooks.hasOverflowRelic();

  // 1. 【驻场】回合末生成状态牌
  if (!timeStopped) {
    for (const card of [...state.backstage]) {
      if (!card.backstageSupport || card.supportAura?.type !== 'turn_end_add_status') continue;
      const aura = card.supportAura;
      const toPush = [{ id: aura.statusId, name: aura.statusName, stacks: aura.stacks }];
      if (aura.extraStatusId && aura.extraStatusName && aura.extraStacks) {
        toPush.push({ id: aura.extraStatusId, name: aura.extraStatusName, stacks: aura.extraStacks });
      }
      for (const spec of toPush) {
        const isPurple = isPurpleStatusId(spec.id);
        const effStacks = isPurple ? spec.stacks : spec.stacks + getGreenStatusAmpBonuses(state).extraStacks;
        const statusCard = hooks.createStatusInstance(spec.id, spec.name, effStacks);
        const pos = isStatusCard(statusCard) ? 'bottom' : 'top';
        const res = pushToBackstage(
          state.backstage,
          statusCard,
          pos,
          state.discardPile,
          state.backstageCapacity,
          getRelicBackstagePushOptions(state.relicIds, allowOverflow),
        );
        if (res.evicted) hooks.onBackstageLeave(res.evicted, 'evict');
        if (res.pushed) {
          if (statusCard.color === 'purple') recordPurpleGenerated(state, effStacks);
          hooks.recordEnterBackstage(statusCard);
        }
      }
    }
  }

  // 2. 负面任务卡未达成回合末惩罚
  resolveTurnEndNegativeQuests(state, hooks);

  // 3. 后台旧式无触发器【酝酿】兼容与【倒计时】递减（V6.5 触发型酝酿只在条件满足时即时成长）
  const brewTicks = 1 + getBrewExtraTicks(state);
  const expiredAuras: CardInstance[] = [];
  for (const card of state.backstage) {
    if (card.brewSpec && (!card.brewSpec.triggers || card.brewSpec.triggers.length === 0)) {
      card.brewTurns = (card.brewTurns ?? 0) + brewTicks;
      card.brewBonus = Number(((card.brewBonus ?? 0) + card.brewSpec.perTurn * brewTicks).toFixed(4));
    }
    if (typeof card.countdown === 'number' && card.countdown > 0) {
      card.countdown -= 1;
      if (card.countdown === 0) {
        if (isAuraCountdown(card)) expiredAuras.push(card);
        else card.countdownReady = true;
      }
    }
  }
  for (const card of expiredAuras) {
    removeImmediateBurstCountdownCard(state, card, hooks.onBackstageLeave);
  }
  resetTurnBrewAndDoublePlayState(state);
}

/** 回合末手牌【酝酿】（V6.5：按本回合被保留手牌数永久成长） */
export function applyTurnEndHandBrew(state: BattleState, retainedCount?: number): void {
  triggerEndTurnHandBrewV65(state, retainedCount ?? state.hand.length);
}

/** 清空后台所有指定颜色卡牌（如 RUPA 倒计时清空后台紫牌；先收集移出再触发离场回调，防止回调变更后台数组长度导致越界） */
export function clearBackstageByColor(
  state: BattleState,
  color: CardColor,
  onLeave: (card: CardInstance, reason: 'liberate') => void,
): number {
  const removedItems: CardInstance[] = [];
  for (let i = state.backstage.length - 1; i >= 0; i -= 1) {
    const item = state.backstage[i];
    if (!item || item.color !== color) continue;
    state.backstage.splice(i, 1);
    resetCardCountdown(item);
    if (!isStatusCard(item) && !item.destroyOnLeaveBackstage) {
      state.discardPile.push(item);
    }
    state.turnCounters.liberatedCount += 1;
    removedItems.push(item);
  }
  for (const item of removedItems) {
    onLeave(item, 'liberate');
  }
  return removedItems.length;
}
