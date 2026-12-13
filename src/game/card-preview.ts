/**
 * V4.5 卡面动态数值、条件亮边、前置代价与满格顶出预览（纯逻辑，严禁依赖 DOM）
 * 动态文案 Token 与条件亮边拆至 card-preview-text.ts，演奏预估拆至 perform-preview.ts。
 */
import type { CardColor } from '../content/types';
import {
  cardMatchesColor,
  countBackstageColorStacks,
  getCardBackstageBlockedReason,
  isDestroyedOnBackstageLeave,
  isStatusBottomCard,
  previewBackstageEviction,
} from './backstage';
import { hasPlayableBlackCardAura, isContractLimitBlocked } from './card-auras-v61';
import { isBrewOrCountdownCard } from './card-effects-v61';
import { isPurePurpleStatusId } from './battle-purple-mechanics';
import type { BattleState, CardInstance } from './battle-types';
import { buildDynamicCardTokens, evaluateConditionHighlight } from './card-preview-text';
import {
  canPlayCardByEnemyTrait,
  canTargetMemberSlot,
  getBackstageCostDelta,
  getEnemyMaxPlaysPerTurn,
} from './enemy-traits';
import { hasBackstageOverflowRelic, hasPurpleEnterTopRelic } from './relics';
import { getRelicTurnPlayCap } from './relic-hooks-extra';
import { hasBlindfoldConsoleRelic, hasOverloadProtocolRelic } from './relic-hooks-v6';
import { NERVOUS_STATUS_ID } from './scoring';

export { getProjectedPerformSummary, type ProjectedPerformSummary } from './perform-preview';

export interface DynamicTextToken {
  text: string;
  tone?: 'buff' | 'nerf' | 'granted';
}

export interface ModifierNote {
  label: string;
  detail: string;
}

export interface EnemyCardBadge {
  text: string;
  tone: 'buff' | 'nerf' | 'ban' | 'warn';
  colorTag?: CardColor;
}

export interface CardDisplayInfo {
  playable: boolean;
  unplayableReason?: string;
  needsMemberTarget: boolean;
  needsDiscardChoice: boolean;
  discardChoiceCount: number;
  conditionActive: boolean;
  conditionBadge?: string;
  dynamicText: string;
  dynamicTokens: DynamicTextToken[];
  costBadge?: string;
  costBadgeTone?: 'buff' | 'nerf';
  modifierNotes: ModifierNote[];
  enemyBadge?: EnemyCardBadge;
}

export interface EvictionPreview {
  evicted: CardInstance;
  position: 'top' | 'bottom';
  destroysStatus: boolean;
}

const COLOR_ZH: Partial<Record<CardColor, string>> = {
  red: '红', blue: '蓝', yellow: '黄', green: '绿', purple: '紫', black: '黑', white: '白', prism: '彩',
};

function getEffectiveBackstageCost(state: BattleState, card: CardInstance, baseCount: number, overloadSkip = false): number {
  if (overloadSkip) return 0;
  if (cardMatchesColor(card.color, 'yellow') && state.turnCounters.nextYellowSkipBackstageCost) return 0;
  return baseCount + getBackstageCostDelta(state.enemy);
}

/** 预览打出此卡时，后台是否会被满格顶出另一端卡牌（仅在特化溢出或持有魔改堆叠机箱时生效） */
export function previewCardBackstageEviction(state: BattleState, card: CardInstance): EvictionPreview | null {
  if (hasBlindfoldConsoleRelic(state.relicIds)) return null;
  let paidCount = 0;
  const skipYellow = cardMatchesColor(card.color, 'yellow') && state.turnCounters.nextYellowSkipBackstageCost;
  const overloadSkip = hasOverloadProtocolRelic(state.relicIds);
  const costDelta = getBackstageCostDelta(state.enemy);
  for (const cost of card.costs ?? []) {
    if ((cost.type === 'liberate_backstage' || cost.type === 'liberate_backstage_bottom' || cost.type === 'consume_backstage') && !skipYellow && !overloadSkip) {
      paidCount += cost.count + costDelta;
    } else if ((cost.type === 'liberate_backstage_color' || cost.type === 'consume_backstage_color') && !skipYellow && !overloadSkip) {
      paidCount += cost.count + costDelta;
    } else if (cost.type === 'retrieve_backstage_top') {
      paidCount += cost.count;
    }
  }
  if (paidCount > 0) return null;

  const globalOverflow = hasBackstageOverflowRelic(state.relicIds);
  const purpleEnterTop = hasPurpleEnterTopRelic(state.relicIds);
  for (const eff of card.playEffects ?? []) {
    if (eff.type === 'put_self_backstage' && (eff.allowOverflow || globalOverflow)) {
      const evicted = previewBackstageEviction(state.backstage, card, eff.position, state.backstageCapacity, true, purpleEnterTop);
      if (evicted) return { evicted, position: eff.position, destroysStatus: isDestroyedOnBackstageLeave(evicted) };
    } else if (eff.type === 'add_status_backstage' && (eff.allowOverflow || globalOverflow)) {
      const statusColor = isPurePurpleStatusId(eff.statusId) ? 'purple' : 'green';
      const pos = isStatusBottomCard({ defId: eff.statusId, color: statusColor }) ? 'bottom' : (eff.position ?? 'top');
      const evicted = previewBackstageEviction(
        state.backstage,
        { defId: eff.statusId, color: statusColor },
        pos,
        state.backstageCapacity,
        true,
        purpleEnterTop,
      );
      if (evicted) return { evicted, position: pos, destroysStatus: isDestroyedOnBackstageLeave(evicted) };
    } else if ((eff.type === 'bury_hand_card' || eff.type === 'put_hand_card_backstage') && (eff.allowOverflow || globalOverflow)) {
      const pos = eff.type === 'bury_hand_card' ? 'bottom' : eff.position;
      const evicted = previewBackstageEviction(
        state.backstage,
        { defId: '__hand_preview__', color: 'blue' },
        pos,
        state.backstageCapacity,
        true,
        purpleEnterTop,
      );
      if (evicted) return { evicted, position: pos, destroysStatus: isDestroyedOnBackstageLeave(evicted) };
    }
  }
  return null;
}

/** 计算单张手牌的动态卡面文案、亮边条件与可用性 */
export function getCardDisplayInfo(state: BattleState, card: CardInstance): CardDisplayInfo {
  const needsMemberTarget =
    Boolean(card.requiresTarget) ||
    Boolean(card.playEffects?.some((e) => 'target' in e && e.target === 'selected'));
  const discardCost = card.costs?.find((c) => c.type === 'discard_other_hand' || c.type === 'discard_other_hand_retain');
  const discardChoiceCount =
    discardCost && (discardCost.type === 'discard_other_hand' || discardCost.type === 'discard_other_hand_retain')
      ? discardCost.count
      : 0;
  const needsDiscardChoice = discardChoiceCount > 0;
  const skipYellow = cardMatchesColor(card.color, 'yellow') && state.turnCounters.nextYellowSkipBackstageCost;
  const overloadSkip = hasOverloadProtocolRelic(state.relicIds);
  const skipPaidCost = skipYellow || overloadSkip;
  const costDelta = getBackstageCostDelta(state.enemy);
  const globalOverflow = hasBackstageOverflowRelic(state.relicIds);

  let unplayableReason: string | undefined;
  const enemyPlayCheck = canPlayCardByEnemyTrait(state, card);
  const maxPlays = Math.min(getEnemyMaxPlaysPerTurn(state.enemy), getRelicTurnPlayCap(state.relicIds));
  const blackPlayable = card.color === 'black' && hasPlayableBlackCardAura(state);
  if (state.phase !== 'setup') unplayableReason = '当前不在操作阶段';
  else if (state.pendingChoice) unplayableReason = '请先完成当前选牌';
  else if ((card.unplayable || card.color === 'black') && !blackPlayable) unplayableReason = '诅咒牌无法打出';
  else if (isContractLimitBlocked(state)) unplayableReason = '合同限制：手牌存在「合同限制」，本回合至多再打出 4 张牌';
  else if (!enemyPlayCheck.ok) unplayableReason = enemyPlayCheck.reason;
  else if (state.turnCounters.actualCardsPlayed >= maxPlays) unplayableReason = `已达本回合出牌上限（${maxPlays} 张）`;

  const costBadges: string[] = [];
  let costBadgeTone: 'buff' | 'nerf' | undefined;
  const modifierNotes: ModifierNote[] = [];

  for (const cost of card.costs ?? []) {
    if (cost.type === 'discard_other_hand') {
      costBadges.push(`需弃${cost.count}牌`);
      if (!unplayableReason && state.hand.length - 1 < cost.count) {
        unplayableReason = `需至少 ${cost.count} 张其他手牌`;
      }
    } else if (cost.type === 'discard_other_hand_retain') {
      costBadges.push(`需弃${cost.count}保留`);
      if (!unplayableReason && state.hand.filter((c) => c.uid !== card.uid && Boolean(c.retain)).length < cost.count) {
        unplayableReason = `需至少 ${cost.count} 张其他「保留」手牌`;
      }
    } else if (cost.type === 'consume_backstage_color_stack') {
      const colorName = COLOR_ZH[cost.color] ?? cost.color;
      const need = getEffectiveBackstageCost(state, card, cost.count, overloadSkip);
      if (need === 0) {
        costBadges.push('免后台代价');
        costBadgeTone = 'buff';
      } else {
        costBadges.push(`消耗${need}${colorName}层`);
      }
      if (!unplayableReason && !skipPaidCost && countBackstageColorStacks(state.backstage, [cost.color]) < need) {
        unplayableReason = `需要后台至少 ${need} 层${colorName}状态`;
      }
    } else if (cost.type === 'discard_random_other_hand') {
      costBadges.push(`随机弃${cost.count}牌`);
      if (!unplayableReason && state.hand.length - 1 < cost.count) {
        unplayableReason = `需至少 ${cost.count} 张其他手牌`;
      }
    } else if (cost.type === 'liberate_backstage' || cost.type === 'liberate_backstage_bottom' || cost.type === 'consume_backstage') {
      const label =
        cost.type === 'liberate_backstage_bottom' ? '底解放' : cost.type === 'liberate_backstage' ? '解放' : '消耗';
      const need = getEffectiveBackstageCost(state, card, cost.count, overloadSkip);
      if (need === 0) {
        costBadges.push('免后台代价');
        costBadgeTone = 'buff';
        modifierNotes.push({
          label: overloadSkip ? '失控过载协议' : '代价减免',
          detail: overloadSkip
            ? `原需${label} ${cost.count} 张，已无视后台代价且结算后自身改为消耗`
            : `原需${label} ${cost.count} 张，当前效果已免除后台代价`,
        });
      } else {
        costBadges.push(`${label}${need}`);
        if (costDelta > 0) {
          costBadgeTone = 'nerf';
          modifierNotes.push({
            label: '代价增加',
            detail: `原需${label} ${cost.count} 张，${state.enemy.name}使后台代价 +${costDelta} → ${need} 张`,
          });
        }
      }
      if (!unplayableReason && !skipPaidCost && state.backstage.length < need) {
        unplayableReason = `需要后台至少 ${need} 张牌`;
      }
    } else if (cost.type === 'liberate_backstage_color' || cost.type === 'consume_backstage_color') {
      const actionLabel = cost.type === 'consume_backstage_color' ? '消耗' : '解放';
      const colorName = COLOR_ZH[cost.color] ?? cost.color;
      const need = getEffectiveBackstageCost(state, card, cost.count, overloadSkip);
      if (need === 0) {
        costBadges.push('免后台代价');
        costBadgeTone = 'buff';
        modifierNotes.push({
          label: overloadSkip ? '失控过载协议' : '代价减免',
          detail: overloadSkip
            ? `原需${actionLabel} ${cost.count} 张${colorName}牌，已无视后台代价且结算后自身改为消耗`
            : `原需${actionLabel} ${cost.count} 张${colorName}牌，当前效果已免除后台代价`,
        });
      } else {
        costBadges.push(`${actionLabel}${need}${colorName}`);
        if (costDelta > 0) {
          costBadgeTone = 'nerf';
          modifierNotes.push({
            label: '代价增加',
            detail: `原需${actionLabel} ${cost.count} 张${colorName}牌，${state.enemy.name}使后台代价 +${costDelta} → ${need} 张`,
          });
        }
      }
      if (!unplayableReason && !skipPaidCost) {
        const matchCount = state.backstage.filter((c) => c.color === cost.color).length;
        if (matchCount < need) unplayableReason = `需要后台至少 ${need} 张${colorName}牌`;
      }
    } else if (cost.type === 'retrieve_backstage_top') {
      costBadges.push(`取回${cost.count}`);
      if (!unplayableReason && state.backstage.length < cost.count) unplayableReason = '后台为空，无法取回';
    } else if (cost.type === 'require_backstage_full') {
      costBadges.push(`需满${state.backstageCapacity}格`);
      if (!unplayableReason && state.backstage.length < state.backstageCapacity) {
        unplayableReason = `需要后台满 ${state.backstageCapacity} 格`;
      }
    } else if (cost.type === 'spend_gold') {
      costBadges.push(`花${cost.amount}金`);
      const gold = state.enemyState?.availableGold ?? 0;
      if (!unplayableReason && gold < cost.amount) {
        unplayableReason = `金币不足（需要 ${cost.amount} 金）`;
      }
    }
  }

  const retrievesBeforePut =
    Boolean(card.costs?.some((c) => c.type === 'retrieve_backstage_top')) ||
    (Boolean(card.playEffects?.some((e) => e.type === 'retrieve_backstage_up_to')) && state.backstage.length > 0);
  const putHandEff = card.playEffects?.find((e) => e.type === 'put_hand_card_backstage');
  if (!unplayableReason && !retrievesBeforePut && putHandEff?.type === 'put_hand_card_backstage') {
    const discardCostCount = (card.costs ?? []).reduce(
      (sum, c) => sum + (c.type === 'discard_other_hand' || c.type === 'discard_random_other_hand' ? c.count : 0),
      0,
    );
    const others = state.hand.filter((c) => c.uid !== card.uid);
    if (others.length < discardCostCount + 1) {
      unplayableReason = `需要至少 ${discardCostCount + 1} 张其他手牌`;
    }
  }
  if (!unplayableReason) {
    const blocked = getCardBackstageBlockedReason(state, card, skipYellow, costDelta, globalOverflow, overloadSkip);
    if (blocked) unplayableReason = blocked;
    else if (card.playEffects?.some((e) => e.type === 'consume_backstage_bottom_up_to') && state.backstage.length === 0) {
      unplayableReason = '后台为空，无法消耗';
    } else if (card.playEffects?.some((e) => e.type === 'retrieve_brew_or_countdown_and_draw') && !state.backstage.some(isBrewOrCountdownCard)) {
      unplayableReason = '后台区没有【酝酿】或【倒计时】牌可取回';
    } else if (card.playEffects?.some((e) => e.type === 'copy_hand_card') && state.hand.filter((c) => c.uid !== card.uid).length === 0) {
      unplayableReason = '需要至少 1 张其他手牌才能复制';
    }
  }
  if (!unplayableReason && needsMemberTarget) {
    const hasLegal = state.members.some((m) => !m.absent && canTargetMemberSlot(state.enemy, card, m.slotIndex));
    if (!hasLegal) unplayableReason = '场上无合法角色目标';
  }

  const { tokens: dynamicTokens, enemyBadge } = buildDynamicCardTokens(state, card, skipYellow, costDelta, modifierNotes, overloadSkip);
  const dynamicText = dynamicTokens.map((t) => t.text).join('');
  const { conditionActive, conditionBadge } = evaluateConditionHighlight(state, card, skipPaidCost);

  return {
    playable: !unplayableReason,
    unplayableReason,
    needsMemberTarget,
    needsDiscardChoice,
    discardChoiceCount,
    conditionActive,
    conditionBadge,
    dynamicText,
    dynamicTokens,
    costBadge: costBadges.length > 0 ? costBadges.join(' · ') : undefined,
    costBadgeTone,
    modifierNotes,
    enemyBadge,
  };
}

/** 预览后台区卡牌在本次演奏中是否预期可触发效果（供后台流光提示使用） */
export function getBackstageTriggerPreview(
  _state: BattleState,
  card: CardInstance,
): { willTrigger: boolean; badge?: string } {
  if (card.questId) {
    return { willTrigger: false, badge: '任务追踪' };
  }
  if (typeof card.countdown === 'number') {
    return {
      willTrigger: card.countdown === 0,
      badge: card.countdown === 0 ? '0T 激活 · 本回合演后离场' : `倒计时 ${card.countdown} 回合`,
    };
  }
  if (card.brewSpec) {
    return { willTrigger: true, badge: card.brewBonus ? `酝酿 +${card.brewBonus}` : '酝酿中' };
  }
  if (!card.backstageSupport && !card.backstagePerform) return { willTrigger: false };
  if (card.backstageTrigger === 'tea_charge') {
    return { willTrigger: true, badge: `计数: ${card.counter ?? 0}` };
  }
  return { willTrigger: true, badge: card.backstagePerform ? '后台演出 · 演后回弃' : '后台驻场 · 常驻' };
}
