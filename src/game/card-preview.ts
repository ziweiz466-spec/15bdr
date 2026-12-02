/**
 * V4 卡面动态数值、条件亮边、前置代价与满格顶出预览（纯逻辑，严禁依赖 DOM）
 */
import { getStatusStacks, previewBackstageEviction } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import { MOMENTUM_BONUS_PER_STACK, MOMENTUM_STATUS_ID } from './card-effects';
import { canTargetMemberSlot, CENTER_SLOT_INDEX, getBackstageCostDelta, isPerformMultLocked } from './enemy-traits';
import { calcMemberSegment, calcTeamIndepMultProduct, NERVOUS_PENALTY_PER_STACK, NERVOUS_STATUS_ID } from './scoring';

export interface CardDisplayInfo {
  playable: boolean;
  unplayableReason?: string;
  needsMemberTarget: boolean;
  needsDiscardChoice: boolean;
  conditionActive: boolean;
  conditionBadge?: string;
  dynamicText: string;
  costBadge?: string;
}

export interface EvictionPreview {
  evicted: CardInstance;
  position: 'top' | 'bottom';
  destroysStatus: boolean;
}

export interface ProjectedPerformSummary {
  sumMembers: number;
  baseMult: number;
  indepMult: number;
  enemyPenalty: number;
  multLocked: boolean;
  projectedTurnScore: number;
}

function getEffectiveBackstageCost(state: BattleState, card: CardInstance, baseCount: number): number {
  if (card.color === 'yellow' && state.turnCounters.nextYellowSkipBackstageCost) return 0;
  return baseCount + getBackstageCostDelta(state.enemy);
}

/** 预览打出此卡时，后台是否会被满格顶出另一端卡牌（考虑先支付解放/消耗代价后的余量） */
export function previewCardBackstageEviction(state: BattleState, card: CardInstance): EvictionPreview | null {
  let paidCount = 0;
  const skipYellow = card.color === 'yellow' && state.turnCounters.nextYellowSkipBackstageCost;
  const costDelta = getBackstageCostDelta(state.enemy);
  for (const cost of card.costs ?? []) {
    if ((cost.type === 'liberate_backstage' || cost.type === 'consume_backstage') && !skipYellow) {
      paidCount += cost.count + costDelta;
    } else if (cost.type === 'retrieve_backstage_top') {
      paidCount += cost.count;
    }
  }
  if (paidCount > 0) return null;

  for (const eff of card.playEffects ?? []) {
    if (eff.type === 'put_self_backstage') {
      const evicted = previewBackstageEviction(state.backstage, card, eff.position, state.backstageCapacity);
      if (evicted) return { evicted, position: eff.position, destroysStatus: evicted.color === 'status' };
    } else if (eff.type === 'steal_spotlight_pose') {
      const center = state.members[CENTER_SLOT_INDEX];
      const cap = center ? center.baseScore + center.permBonus + center.tempBonus : 0;
      if (cap > eff.centerCap) {
        const evicted = previewBackstageEviction(state.backstage, card, 'top', state.backstageCapacity);
        if (evicted) return { evicted, position: 'top', destroysStatus: evicted.color === 'status' };
      }
    } else if (eff.type === 'add_status_backstage') {
      const pos = eff.position ?? 'top';
      const evicted = previewBackstageEviction(state.backstage, { defId: eff.statusId, color: 'status' }, pos, state.backstageCapacity);
      if (evicted) return { evicted, position: pos, destroysStatus: evicted.color === 'status' };
    } else if (eff.type === 'improv_arrange') {
      const evicted = previewBackstageEviction(
        state.backstage,
        { defId: MOMENTUM_STATUS_ID, color: 'status' },
        'top',
        state.backstageCapacity,
      );
      if (evicted) return { evicted, position: 'top', destroysStatus: evicted.color === 'status' };
    } else if (eff.type === 'bury_hand_card') {
      const evicted = previewBackstageEviction(
        state.backstage,
        { defId: '__bury_preview__', color: 'blue' },
        'bottom',
        state.backstageCapacity,
      );
      if (evicted) return { evicted, position: 'bottom', destroysStatus: evicted.color === 'status' };
    }
  }
  return null;
}

/** 计算单张手牌的动态卡面文案、亮边条件与可用性 */
export function getCardDisplayInfo(state: BattleState, card: CardInstance): CardDisplayInfo {
  const needsMemberTarget = Boolean(card.requiresTarget) || Boolean(card.playEffects?.some((e) => 'target' in e && e.target === 'selected'));
  const needsDiscardChoice = Boolean(card.costs?.some((c) => c.type === 'discard_other_hand'));
  const skipYellow = card.color === 'yellow' && state.turnCounters.nextYellowSkipBackstageCost;
  const costDelta = getBackstageCostDelta(state.enemy);

  let unplayableReason: string | undefined;
  if (state.phase !== 'setup') unplayableReason = '当前不在操作阶段';
  else if (state.pendingChoice) unplayableReason = '请先完成当前选牌';

  const costBadges: string[] = [];
  for (const cost of card.costs ?? []) {
    if (cost.type === 'discard_other_hand') {
      costBadges.push(`需弃${cost.count}牌`);
      if (!unplayableReason && state.hand.length - 1 < cost.count) unplayableReason = `需至少 ${cost.count} 张其他手牌`;
    } else if (cost.type === 'liberate_backstage' || cost.type === 'consume_backstage') {
      const label = cost.type === 'liberate_backstage' ? '解放' : '消耗';
      const need = getEffectiveBackstageCost(state, card, cost.count);
      costBadges.push(need === 0 ? '免后台代价' : `${label}${need}${costDelta > 0 ? '(+1)' : ''}`);
      if (!unplayableReason && !skipYellow && state.backstage.length < need) {
        unplayableReason = `需要后台至少 ${need} 张牌`;
      }
    } else if (cost.type === 'retrieve_backstage_top') {
      costBadges.push(`取回${cost.count}`);
      if (!unplayableReason && state.backstage.length < cost.count) unplayableReason = '后台为空，无法取回';
    } else if (cost.type === 'require_backstage_full') {
      costBadges.push(`需满${state.backstageCapacity}格`);
      if (!unplayableReason && state.backstage.length < state.backstageCapacity) {
        unplayableReason = `需要后台满 ${state.backstageCapacity} 格`;
      }
    }
  }
  const costBadge = costBadges.length > 0 ? costBadges.join(' · ') : undefined;

  if (!unplayableReason && needsMemberTarget) {
    const hasLegal = state.members.some((m) => !m.absent && canTargetMemberSlot(state.enemy, card, m.slotIndex));
    if (!hasLegal) unplayableReason = '场上无合法角色目标';
  }

  const momentum = card.color === 'red' ? getStatusStacks(state.backstage, MOMENTUM_STATUS_ID) * MOMENTUM_BONUS_PER_STACK : 0;
  let dynamicText = card.text;
  if (momentum > 0 && card.color === 'red') {
    dynamicText = dynamicText.replace(/\+(\d+)/, (_, n) => `+${Number(n) + momentum}(含气势+${momentum})`);
  }
  if (costDelta > 0 && !skipYellow) {
    dynamicText = dynamicText.replace(
      /(解放|消耗)后台 (\d+) 张牌/g,
      (_, verb, n) => `${verb}后台 ${Number(n) + costDelta} 张牌(+${costDelta})`,
    );
  } else if (skipYellow && card.costs?.some((c) => c.type === 'liberate_backstage' || c.type === 'consume_backstage')) {
    dynamicText = `【已免除后台代价】${dynamicText}`;
  }
  if (card.defId === 'blue_full_flood' && state.backstageCapacity !== 6) {
    dynamicText = dynamicText.replace(/已满 6 格/g, `已满 ${state.backstageCapacity} 格`);
  }

  let conditionActive = false;
  let conditionBadge: string | undefined;
  const center = state.members[CENTER_SLOT_INDEX];
  const centerCap = center ? center.baseScore + center.permBonus + center.tempBonus : 0;

  if (card.defId === 'starter_spotlight_center' && centerCap >= 14) {
    conditionActive = true;
    conditionBadge = 'C位≥14触发 +0.4倍率';
  } else if (card.defId === 'starter_legato' && state.turnCounters.lastCardColor === 'red') {
    conditionActive = true;
    conditionBadge = '红牌连奏 +0.25倍率';
  } else if (card.defId === 'mygo_anon_pose' && centerCap <= 10) {
    conditionActive = true;
    conditionBadge = 'C位≤10 再抽1张';
  } else if (card.defId === 'mygo_taki_huh' && state.turnCounters.backstageLeftThisTurn) {
    conditionActive = true;
    conditionBadge = '已离场强化 +10/+0.3';
  } else if (card.defId === 'red_duo_harmony' && state.turnCounters.lastCardColor === 'blue') {
    conditionActive = true;
    conditionBadge = '蓝牌接力 各+8';
  } else if (card.defId === 'blue_full_flood' && state.backstage.length >= state.backstageCapacity) {
    conditionActive = true;
    conditionBadge = '满格可泄洪';
  } else if (card.defId === 'mygo_rana_parfait') {
    const focused = new Set(state.turnCounters.redTargetMemberIds).size <= 1;
    conditionActive = focused;
    conditionBadge = focused ? '聚焦单核 ×1.35' : '分散目标 ×1.1';
  } else if (card.defId === 'yellow_ready_to_go') {
    const bonus = (state.backstage.length * 0.1).toFixed(1);
    conditionActive = state.backstage.length > 0;
    conditionBadge = `当前 +${bonus} 倍率`;
  } else if (card.defId === 'yellow_encore_frenzy') {
    const paid = skipYellow ? 0 : 3 + costDelta;
    const solo = !unplayableReason && state.backstage.length === paid;
    conditionActive = skipYellow || solo;
    conditionBadge = solo ? '独守后台额外+0.5' : skipYellow ? '免解放可打出' : undefined;
  } else if (skipYellow && card.costs?.some((c) => c.type === 'liberate_backstage' || c.type === 'consume_backstage')) {
    conditionActive = true;
    conditionBadge = '免后台代价';
  }

  return {
    playable: !unplayableReason,
    unplayableReason,
    needsMemberTarget,
    needsDiscardChoice,
    conditionActive,
    conditionBadge,
    dynamicText,
    costBadge,
  };
}

/** 预览当前场面的预期演奏总分（不修改任何状态） */
export function getProjectedPerformSummary(state: BattleState): ProjectedPerformSummary {
  let sumMembers = 0;
  const ordered = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const rawByDef = new Map<string, number>();
  for (const m of ordered) {
    sumMembers += calcMemberSegment(m);
    rawByDef.set(m.defId, m.baseScore + m.permBonus + m.tempBonus);
  }

  let baseMult = state.teamBaseMult;
  const indepMults = [...state.teamIndepMults];

  const taki = ordered.find((m) => m.defId === 'member_taki' && !m.absent);
  if (taki && taki.level >= 3 && state.turnCounters.cardsPlayed >= 6) baseMult += 0.4;

  const rana = ordered.find((m) => m.defId === 'member_rana' && !m.absent);
  const center = ordered[CENTER_SLOT_INDEX];
  if (rana && rana.level >= 3 && center && !center.absent && rana.slotIndex !== CENTER_SLOT_INDEX) {
    if ((rawByDef.get(rana.defId) ?? 0) > (rawByDef.get(center.defId) ?? 0)) indepMults.push(1.25);
  }

  const scanPerform = (effects: CardInstance['performEffects']) => {
    for (const eff of effects ?? []) {
      if (eff.type === 'perform_team_base_mult') baseMult += eff.amount;
      else if (eff.type === 'perform_team_indep_mult') indepMults.push(eff.amount);
      else if (eff.type === 'perform_per_backstage_base_mult') baseMult += eff.amount * state.backstage.length;
      else if (eff.type === 'perform_encore_frenzy') {
        indepMults.push(eff.indepMult);
        if (state.backstage.length === 1) baseMult += eff.soloBaseMultBonus;
      } else if (eff.type === 'perform_matcha_parfait') {
        const focused = new Set(state.turnCounters.redTargetMemberIds).size <= 1;
        indepMults.push(focused ? eff.focusedMult : eff.fallbackMult);
      }
    }
  };

  for (const c of state.hand) if (!c.backstageSupport && !c.backstagePerform) scanPerform(c.performEffects);
  for (const c of state.backstage) if (c.backstageSupport || c.backstagePerform) scanPerform(c.performEffects);

  const enemyPenalty = getStatusStacks(state.backstage, NERVOUS_STATUS_ID) * NERVOUS_PENALTY_PER_STACK;
  const multLocked = isPerformMultLocked(state.enemy, state.turn);
  const finalBase = multLocked ? 1.0 : Number(baseMult.toFixed(2));
  const finalIndep = multLocked ? 1.0 : Number(calcTeamIndepMultProduct(indepMults).toFixed(2));
  const projectedTurnScore = Math.max(0, Math.floor((sumMembers - enemyPenalty) * finalBase * finalIndep));

  return { sumMembers, baseMult: finalBase, indepMult: finalIndep, enemyPenalty, multLocked, projectedTurnScore };
}
