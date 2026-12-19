/**
 * V5.1 八色状态（紧张/破音/余韵/和声）、任务光环与拓展演出效果结算模块
 * 从 scoring.ts 拆分，严守单文件 350 行红线，严禁依赖 DOM 或浏览器 API。
 */
import type { CardEffectSpec } from '../content/types';
import { cardMatchesColor, countBackstageColorStacks, isStatusCard, resetCardCountdown } from './backstage';
import type { BattleState, CardInstance, ScoreStep } from './battle-types';
import { AFTERGLOW_MULT_PER_STACK, AFTERGLOW_STATUS_ID, countBackstageDistinctColors, HARMONY_SCORE_PER_MEMBER, HARMONY_STATUS_ID } from './card-keywords';
import { scaleGreenStatusIntYield, scaleGreenStatusMultYield } from './card-auras-v61';
import { getCardFlatPerformScoreFactor, OFF_PITCH_MULT_PENALTY, OFF_PITCH_STATUS_ID } from './enemy-traits';
import { isDerivativeCard, onExpPassivesDerivativeTriggered, onExpPassivesWhiteTriggered } from './member-passives-exp';
import { getCompletedQuestCount, getQuestColorfulIndepMult, isPurpleInverted } from './quest-engine';
import { getRelicPostPerformStatusClear, notifyBackstageLeave } from './relics';
import { onRelicCardExhausted } from './relic-hooks-extra';
import { onBlessingPurpleLeft } from './starter-blessings';

export interface PerformAcc {
  flatBonus: number;
  nervousPenalty: number;
  backstageSnapshot: readonly CardInstance[];
  drawCount?: number;
  discardCount?: number;
}

export interface PerformMutators {
  addBaseMult: (block: 'members' | 'hand' | 'backstage', sourceId: string, sourceName: string, amount: number, note?: string) => void;
  addIndepMult: (block: 'members' | 'hand' | 'backstage', sourceId: string, sourceName: string, amount: number, note?: string) => void;
}

/** 结算后台状态牌（紫：紧张/破音，支持任务反转；绿：余韵/和声）；命中返回 true */
export function resolveBackstageStatusPerform(
  card: CardInstance,
  state: BattleState,
  steps: ScoreStep[],
  acc: PerformAcc,
  timeStopped: boolean,
  remainingBackstage: CardInstance[],
  mutators: PerformMutators,
  nervousId: string,
  nervousPerStack: number,
): boolean {
  const inverted = isPurpleInverted(state);

  if (card.defId === nervousId && card.stacks > 0) {
    const val = card.stacks * nervousPerStack;
    const relicClear = getRelicPostPerformStatusClear(state.relicIds, nervousId);
    if (inverted) {
      acc.flatBonus += val;
      steps.push({
        block: 'backstage',
        sourceId: card.uid,
        sourceName: card.name,
        deltaScore: val,
        note: `「紧张」×${card.stacks} 层（任务反转）：演奏分 +${val}`,
      });
    } else {
      acc.nervousPenalty += val;
      steps.push({
        block: 'backstage',
        sourceId: card.uid,
        sourceName: card.name,
        deltaScore: -val,
        note: relicClear > 0 ? `「紧张」×${card.stacks} 层：演奏分 -${val}（遗物清除 ${relicClear} 层）` : `「紧张」×${card.stacks} 层：演奏分 -${val}`,
      });
    }
    card.stacks -= relicClear;
    if (relicClear > 0) onBlessingPurpleLeft(state, 1, undefined, true);
    if (card.stacks > 0) remainingBackstage.push(card);
    return true;
  }

  if (card.defId === OFF_PITCH_STATUS_ID && card.stacks > 0) {
    const delta = Number((card.stacks * OFF_PITCH_MULT_PENALTY).toFixed(4));
    if (inverted) {
      mutators.addBaseMult('backstage', card.uid, card.name, delta, `「破音」×${card.stacks} 层（任务反转）：演奏倍率 +${delta}`);
    } else {
      mutators.addBaseMult('backstage', card.uid, card.name, -delta, `「破音」×${card.stacks} 层：演奏倍率 -${delta}`);
    }
    remainingBackstage.push(card);
    return true;
  }

  if (card.defId === AFTERGLOW_STATUS_ID && card.stacks > 0) {
    if (!timeStopped) {
      const gain = scaleGreenStatusMultYield(state, card.stacks * AFTERGLOW_MULT_PER_STACK);
      mutators.addBaseMult('backstage', card.uid, card.name, gain, `「余韵」×${card.stacks} 层：演奏倍率 +${gain}（演后 -1 层）`);
      card.stacks -= 1;
    }
    if (card.stacks > 0) remainingBackstage.push(card);
    return true;
  }

  if (card.defId === HARMONY_STATUS_ID && card.stacks > 0) {
    if (!timeStopped) {
      const activeCount = state.members.filter((m) => !m.absent).length;
      const perMember = scaleGreenStatusIntYield(state, HARMONY_SCORE_PER_MEMBER * card.stacks);
      const gain = activeCount * perMember;
      if (gain > 0) {
        acc.flatBonus += gain;
        steps.push({
          block: 'backstage',
          sourceId: card.uid,
          sourceName: card.name,
          deltaScore: gain,
          note: `「和声」×${card.stacks} 层：全队基础分 +${perMember}/人（+${gain}）`,
        });
      }
    }
    remainingBackstage.push(card);
    return true;
  }

  return false;
}

/** 结算 V5.1 拓展演出效果原语（彩虹颜色数/满2格独立倍率/指定色独立倍率等）；命中返回 true */
export function applyExpPerformEffect(
  eff: CardEffectSpec,
  sourceCard: Pick<CardInstance, 'uid' | 'name' | 'color' | 'zeroedByEnemy'>,
  block: 'hand' | 'backstage',
  state: BattleState,
  steps: ScoreStep[],
  acc: PerformAcc,
  scaleBase: (v: number) => number,
  scaleIndep: (v: number) => number,
  mutators: PerformMutators,
  remainingBackstage?: CardInstance[],
): boolean {
  const sourceId = sourceCard.uid;
  const sourceName = sourceCard.name;
  if (eff.type === 'perform_team_flat_per_member') {
    const activeMembers = state.members.filter((m) => !m.absent).length;
    const gain = Math.floor(eff.amount * activeMembers * getCardFlatPerformScoreFactor(state, sourceCard));
    if (gain !== 0) {
      acc.flatBonus += gain;
      steps.push({ block, sourceId, sourceName, deltaScore: gain, note: `全队 ${activeMembers} 名成员各 +${eff.amount}：基本分 +${gain}` });
    }
    return true;
  }
  if (eff.type === 'perform_scaling_indep_mult') {
    state.battleCounters.extraFlags ??= {};
    const prev = Number(state.battleCounters.extraFlags[eff.counterKey] ?? 0);
    const rawMult = Number((eff.baseMult + prev * eff.stepBonus).toFixed(4));
    state.battleCounters.extraFlags[eff.counterKey] = prev + 1;
    const m = scaleIndep(rawMult);
    if (m !== 1) mutators.addIndepMult(block, sourceId, sourceName, m, `第 ${prev + 1} 次触发：独立倍率 ×${m}`);
    return true;
  }
  if (eff.type === 'perform_uika_mourning_stardust') {
    const handRetain = state.hand.filter((c) => Boolean(c.retain)).length;
    const bsWhitePurple = countBackstageColorStacks(acc.backstageSnapshot, ['white', 'purple']);
    const units = handRetain + bsWhitePurple;
    if (units > 0) {
      const baseGain = scaleBase(units * eff.baseMultPerUnit);
      if (baseGain !== 0) mutators.addBaseMult(block, sourceId, sourceName, baseGain, `保留 ${handRetain}+白紫 ${bsWhitePurple}：基础倍率 +${baseGain}`);
      const singleIndep = scaleIndep(eff.indepMultPerUnit);
      const totalIndep = Number(Math.pow(singleIndep, units).toFixed(4));
      if (totalIndep !== 1) mutators.addIndepMult(block, sourceId, sourceName, totalIndep, `保留 ${handRetain}+白紫 ${bsWhitePurple}：独立倍率 ×${totalIndep}`);
    }
    return true;
  }
  if (eff.type === 'add_turn_indep_mult_per_turn_derivative') {
    const count = state.turnCounters.derivativesTriggeredThisTurn ?? 0;
    const groups = eff.divisor > 0 ? Math.floor(count / eff.divisor) : 0;
    if (groups > 0) {
      const single = scaleIndep(eff.mult);
      const total = Number(Math.pow(single, groups).toFixed(4));
      if (total !== 1) mutators.addIndepMult(block, sourceId, sourceName, total, `本回合衍生物 ${count} 次（每 ${eff.divisor}）：独立倍率 ×${total}`);
    }
    return true;
  }
  if (eff.type === 'perform_per_distinct_color_base_mult') {
    const distinct = countBackstageDistinctColors(acc.backstageSnapshot);
    const gain = scaleBase(distinct * eff.amount);
    if (distinct > 0 && gain !== 0) {
      mutators.addBaseMult(block, sourceId, sourceName, gain, `后台 ${distinct} 种颜色：演奏倍率 +${gain}`);
    }
    return true;
  }
  if (eff.type === 'perform_per_backstage_pair_indep_mult') {
    const pairs = Math.floor(acc.backstageSnapshot.length / 2);
    if (pairs > 0) {
      const single = scaleIndep(eff.multPerPair);
      const total = Number(Math.pow(single, pairs).toFixed(4));
      if (total !== 1) {
        mutators.addIndepMult(block, sourceId, sourceName, total, `后台满 ${pairs * 2} 格：独立倍率 ×${total}`);
      }
    }
    return true;
  }
  if (eff.type === 'perform_per_backstage_crafted_indep_mult') {
    const crafted = acc.backstageSnapshot.filter((c) => Boolean(c.craft)).length;
    if (crafted > 0) {
      const single = scaleIndep(eff.multPerCard);
      const total = Number(Math.pow(single, crafted).toFixed(4));
      if (total !== 1) {
        mutators.addIndepMult(block, sourceId, sourceName, total, `后台 ${crafted} 张工艺牌：独立倍率 ×${total}`);
      }
    }
    return true;
  }
  if (eff.type === 'perform_per_backstage_color_indep_mult') {
    const count = countBackstageColorStacks(acc.backstageSnapshot, eff.colors);
    if (count > 0) {
      const single = scaleIndep(eff.multPerCard);
      const total = Number(Math.pow(single, count).toFixed(4));
      if (total !== 1) {
        mutators.addIndepMult(block, sourceId, sourceName, total, `后台 ${count} 层/张指定色牌：独立倍率 ×${total}`);
      }
    }
    return true;
  }
  if (eff.type === 'perform_per_backstage_color_base_mult') {
    const count = countBackstageColorStacks(acc.backstageSnapshot, eff.colors);
    const gain = scaleBase(count * eff.amount);
    if (count > 0 && gain !== 0) {
      mutators.addBaseMult(block, sourceId, sourceName, gain, `后台 ${count} 层/张指定色牌：演奏倍率 +${gain}`);
    }
    return true;
  }
  if (eff.type === 'perform_per_pile_base_mult') {
    const pileLen = eff.pile === 'draw' ? (acc.drawCount ?? 0) : (acc.discardCount ?? 0);
    const units = eff.divisor > 0 ? Math.floor(pileLen / eff.divisor) : 0;
    const gain = scaleBase(units * eff.amountPerUnit);
    if (units > 0 && gain !== 0) {
      const pileName = eff.pile === 'draw' ? '牌库' : '弃牌堆';
      mutators.addBaseMult(block, sourceId, sourceName, gain, `${pileName} ${pileLen} 张：演奏倍率 +${gain}`);
    }
    return true;
  }
  if (remainingBackstage && eff.type === 'clear_backstage_by_color') {
    for (let i = remainingBackstage.length - 1; i >= 0; i -= 1) {
      if (remainingBackstage[i]!.color === eff.color) remainingBackstage.splice(i, 1);
    }
    for (let i = state.backstage.length - 1; i >= 0; i -= 1) {
      if (state.backstage[i]!.color === eff.color) {
        const [item] = state.backstage.splice(i, 1);
        if (item && !isStatusCard(item) && !item.destroyOnLeaveBackstage) state.discardPile.push(item);
      }
    }
    steps.push({ block, sourceId, sourceName, note: `${sourceName}：清空后台全部${eff.color === 'purple' ? '紫' : eff.color}牌` });
    return true;
  }
  return false;
}

/** 演奏阶段注入已完成任务的光环加成（五彩斑斓的Live 每色 ×1.15） */
export function applyQuestPerformModifiers(
  state: BattleState,
  mutators: PerformMutators,
  backstageCards?: readonly CardInstance[],
): void {
  const colorfulMult = getQuestColorfulIndepMult(state, backstageCards);
  if (colorfulMult > 1) {
    const count = getCompletedQuestCount(state, 'quest_colorful_live');
    const note = count > 1 ? `任务达成 ×${count}：独立倍率 ×${colorfulMult}` : `任务达成：独立倍率 ×${colorfulMult}`;
    mutators.addIndepMult('backstage', 'quest_colorful_live', '【任务】五彩斑斓的Live', colorfulMult, note);
  }
}

/** 结算《黑料变流量》后台黑牌独立倍率 */
export function applyBlackCardSupportPerform(
  card: CardInstance,
  state: BattleState,
  scaleIndep: (v: number) => number,
  mutators: PerformMutators,
): void {
  if (!card.backstageSupport || card.supportAura?.type !== 'black_card_indep_mult_and_playable') return;
  const blackCount =
    state.hand.filter((c) => c.color === 'black').length +
    state.drawPile.filter((c) => c.color === 'black').length;
  if (blackCount <= 0) return;
  const rawMult = Number(Math.pow(card.supportAura.indepMultPerBlack, blackCount).toFixed(4));
  const scaled = scaleIndep(rawMult);
  if (scaled !== 1) {
    mutators.addIndepMult('backstage', card.uid, card.name, scaled, `黑牌 ${blackCount} 张：独立倍率 ×${scaled}`);
  }
}

/** 演出结束后处理「后台演出」与「0T倒计时激活态」卡牌的离场、入堆与通知 */
export function finalizeBackstageCardAfterPerform(
  state: BattleState,
  card: CardInstance,
  isZeroCountdownActive: boolean,
  remainingBackstage: CardInstance[],
): void {
  if (!card.backstagePerform && !isZeroCountdownActive) {
    remainingBackstage.push(card);
    return;
  }
  card.zeroedByEnemy = false;
  if (isZeroCountdownActive) resetCardCountdown(card);
  if (card.exhaust) {
    state.exhaustPile.push(card);
    onRelicCardExhausted(state, 1);
    if (card.color === 'white') onExpPassivesWhiteTriggered(state, 1);
    if (isDerivativeCard(card)) onExpPassivesDerivativeTriggered(state, 1);
  } else if (!isStatusCard(card) && !card.destroyOnLeaveBackstage) {
    state.discardPile.push(card);
  }
  if (isZeroCountdownActive) notifyBackstageLeave(state, card, 'perform_end');
}
