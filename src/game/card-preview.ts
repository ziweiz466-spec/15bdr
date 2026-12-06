/**
 * V4.5 卡面动态数值、条件亮边、前置代价与满格顶出预览（纯逻辑，严禁依赖 DOM）
 */
import type { CardColor } from '../content/types';
import {
  cardMatchesColor,
  getCardBackstageBlockedReason,
  getStatusStacks,
  isDestroyedOnBackstageLeave,
  previewBackstageEviction,
} from './backstage';
import { getAffixFirstRedBonus } from './battle-affixes';
import type { BattleState, CardInstance } from './battle-types';
import { MOMENTUM_BONUS_PER_STACK, MOMENTUM_STATUS_ID } from './card-effects';
import { countCardsInExhaustById } from './card-effects-extra';
import { canTargetMemberSlot, getBackstageCostDelta, getEnemyMaxPlaysPerTurn } from './enemy-traits';
import { PARFAIT_CARD_ID, PEBBLE_CARD_ID } from './member-passives';
import { isMemberInCenter } from './perform-members';
import { hasBackstageOverflowRelic, resolveRelicMemberMultiplyFactor } from './relics';
import { NERVOUS_STATUS_ID } from './scoring';

export { getProjectedPerformSummary, type ProjectedPerformSummary } from './perform-preview';

export interface DynamicTextToken {
  text: string;
  tone?: 'buff' | 'nerf';
}

export interface ModifierNote {
  label: string;
  detail: string;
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
}

export interface EvictionPreview {
  evicted: CardInstance;
  position: 'top' | 'bottom';
  destroysStatus: boolean;
}

const COLOR_ZH: Partial<Record<CardColor, string>> = {
  red: '红', blue: '蓝', yellow: '黄', green: '绿', purple: '紫', black: '黑', gray: '灰', white: '白', prism: '彩',
};

function getEffectiveBackstageCost(state: BattleState, card: CardInstance, baseCount: number): number {
  if (cardMatchesColor(card.color, 'yellow') && state.turnCounters.nextYellowSkipBackstageCost) return 0;
  return baseCount + getBackstageCostDelta(state.enemy);
}

/** 预览打出此卡时，后台是否会被满格顶出另一端卡牌（仅在特化溢出或持有魔改堆叠机箱时生效） */
export function previewCardBackstageEviction(state: BattleState, card: CardInstance): EvictionPreview | null {
  let paidCount = 0;
  const skipYellow = cardMatchesColor(card.color, 'yellow') && state.turnCounters.nextYellowSkipBackstageCost;
  const costDelta = getBackstageCostDelta(state.enemy);
  for (const cost of card.costs ?? []) {
    if ((cost.type === 'liberate_backstage' || cost.type === 'consume_backstage') && !skipYellow) {
      paidCount += cost.count + costDelta;
    } else if (cost.type === 'liberate_backstage_color' && !skipYellow) {
      paidCount += cost.count;
    } else if (cost.type === 'retrieve_backstage_top') {
      paidCount += cost.count;
    }
  }
  if (paidCount > 0) return null;

  const globalOverflow = hasBackstageOverflowRelic(state.relicIds);
  for (const eff of card.playEffects ?? []) {
    if (eff.type === 'put_self_backstage' && (eff.allowOverflow || globalOverflow)) {
      const evicted = previewBackstageEviction(state.backstage, card, eff.position, state.backstageCapacity, true);
      if (evicted) return { evicted, position: eff.position, destroysStatus: isDestroyedOnBackstageLeave(evicted) };
    } else if (eff.type === 'add_status_backstage' && (eff.allowOverflow || globalOverflow)) {
      const pos = eff.position ?? 'top';
      const statusColor = eff.statusId === NERVOUS_STATUS_ID ? 'purple' : 'green';
      const evicted = previewBackstageEviction(
        state.backstage,
        { defId: eff.statusId, color: statusColor },
        pos,
        state.backstageCapacity,
        true,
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
  const discardCost = card.costs?.find((c) => c.type === 'discard_other_hand');
  const discardChoiceCount = discardCost?.type === 'discard_other_hand' ? discardCost.count : 0;
  const needsDiscardChoice = discardChoiceCount > 0;
  const skipYellow = cardMatchesColor(card.color, 'yellow') && state.turnCounters.nextYellowSkipBackstageCost;
  const costDelta = getBackstageCostDelta(state.enemy);
  const globalOverflow = hasBackstageOverflowRelic(state.relicIds);

  let unplayableReason: string | undefined;
  const maxPlays = getEnemyMaxPlaysPerTurn(state.enemy);
  if (state.phase !== 'setup') unplayableReason = '当前不在操作阶段';
  else if (state.pendingChoice) unplayableReason = '请先完成当前选牌';
  else if (card.unplayable || card.color === 'black') unplayableReason = '诅咒牌无法打出';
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
    } else if (cost.type === 'discard_random_other_hand') {
      costBadges.push(`随机弃${cost.count}牌`);
      if (!unplayableReason && state.hand.length - 1 < cost.count) {
        unplayableReason = `需至少 ${cost.count} 张其他手牌`;
      }
    } else if (cost.type === 'liberate_backstage' || cost.type === 'consume_backstage') {
      const label = cost.type === 'liberate_backstage' ? '解放' : '消耗';
      const need = getEffectiveBackstageCost(state, card, cost.count);
      if (need === 0) {
        costBadges.push('免后台代价');
        costBadgeTone = 'buff';
        modifierNotes.push({ label: '代价减免', detail: `原需${label} ${cost.count} 张，当前效果已免除后台代价` });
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
      if (!unplayableReason && !skipYellow && state.backstage.length < need) {
        unplayableReason = `需要后台至少 ${need} 张牌`;
      }
    } else if (cost.type === 'liberate_backstage_color') {
      const colorName = COLOR_ZH[cost.color] ?? cost.color;
      costBadges.push(`解放${cost.count}${colorName}`);
      if (!unplayableReason && !skipYellow) {
        const matchCount = state.backstage.filter((c) => c.color === cost.color).length;
        if (matchCount < cost.count) unplayableReason = `需要后台至少 ${cost.count} 张${colorName}牌`;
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

  const retrievesBeforePut =
    Boolean(card.costs?.some((c) => c.type === 'retrieve_backstage_top')) ||
    (Boolean(card.playEffects?.some((e) => e.type === 'retrieve_backstage_up_to')) && state.backstage.length > 0);
  if (!unplayableReason && !retrievesBeforePut && card.playEffects?.some((e) => e.type === 'put_hand_card_backstage') && state.hand.length < 2) {
    unplayableReason = '需要至少 1 张其他手牌';
  }
  if (!unplayableReason) {
    const blocked = getCardBackstageBlockedReason(state, card, skipYellow, costDelta, globalOverflow);
    if (blocked) unplayableReason = blocked;
  }
  if (!unplayableReason && needsMemberTarget) {
    const hasLegal = state.members.some((m) => !m.absent && canTargetMemberSlot(state.enemy, card, m.slotIndex));
    if (!hasLegal) unplayableReason = '场上无合法角色目标';
  }

  let dynamicTokens: DynamicTextToken[] = [{ text: card.text }];
  const isRed = cardMatchesColor(card.color, 'red');
  const momentumStacks = isRed ? getStatusStacks(state.backstage, MOMENTUM_STATUS_ID) : 0;
  const momentum = momentumStacks * MOMENTUM_BONUS_PER_STACK;
  const affixRedBonus = isRed ? getAffixFirstRedBonus(state.specialAffix, state.turnCounters.redPlayedThisTurn) : 0;
  const totalRedBonus = momentum + affixRedBonus;
  if (totalRedBonus > 0 && isRed) {
    const m = /\+(\d+)/.exec(card.text);
    if (m) {
      const baseVal = Number(m[1]);
      const totalVal = baseVal + totalRedBonus;
      if (momentum > 0) modifierNotes.push({ label: '气势加成', detail: `气势(${momentumStacks}层) +${momentum}` });
      if (affixRedBonus > 0) modifierNotes.push({ label: '秘密擂台', detail: `本回合首张红牌能力值额外 +${affixRedBonus}` });
      dynamicTokens = [];
      const before = card.text.slice(0, m.index);
      const after = card.text.slice(m.index + m[0].length);
      if (before) dynamicTokens.push({ text: before });
      dynamicTokens.push({ text: `+${totalVal}`, tone: 'buff' });
      if (after) dynamicTokens.push({ text: after });
    }
  }

  // 超频功放动态预览：本回合首次角色乘算倍率额外 +0.4
  const multEff = card.playEffects?.find((e) => e.type === 'multiply_member_score');
  if (multEff?.type === 'multiply_member_score') {
    const previewMult = resolveRelicMemberMultiplyFactor(state, multEff.factor, true);
    if (previewMult.overriddenBy && previewMult.factor !== multEff.factor) {
      modifierNotes.push({
        label: previewMult.overriddenBy.name,
        detail: `本回合首次角色乘算（×${multEff.factor}）强化为 ×${previewMult.factor}`,
      });
      const fromText = `×${multEff.factor}`;
      const toText = `×${previewMult.factor}`;
      const nextTokens: DynamicTextToken[] = [];
      for (const tok of dynamicTokens) {
        if (tok.tone || !tok.text.includes(fromText)) {
          nextTokens.push(tok);
          continue;
        }
        const [head, ...rest] = tok.text.split(fromText);
        if (head) nextTokens.push({ text: head });
        nextTokens.push({ text: toText, tone: 'buff' });
        const tail = rest.join(fromText);
        if (tail) nextTokens.push({ text: tail });
      }
      dynamicTokens = nextTokens;
    }
  }

  if (costDelta > 0 && !skipYellow) {
    const nextTokens: DynamicTextToken[] = [];
    for (const tok of dynamicTokens) {
      if (tok.tone) {
        nextTokens.push(tok);
        continue;
      }
      const re = /(解放|消耗)后台(?:顶)? (\d+) 张牌/g;
      let lastIdx = 0;
      let match: RegExpExecArray | null;
      while ((match = re.exec(tok.text)) !== null) {
        if (match.index > lastIdx) nextTokens.push({ text: tok.text.slice(lastIdx, match.index) });
        const totalNeed = Number(match[2]) + costDelta;
        const prefix = match[0].includes('后台顶') ? `${match[1]}后台顶 ` : `${match[1]}后台 `;
        nextTokens.push({ text: prefix });
        nextTokens.push({ text: `${totalNeed}`, tone: 'nerf' });
        nextTokens.push({ text: ' 张牌' });
        lastIdx = match.index + match[0].length;
      }
      if (lastIdx < tok.text.length) nextTokens.push({ text: tok.text.slice(lastIdx) });
    }
    dynamicTokens = nextTokens;
  } else if (skipYellow && card.costs?.some((c) => c.type === 'liberate_backstage' || c.type === 'consume_backstage')) {
    dynamicTokens = [
      { text: '免后台代价，', tone: 'buff' },
      ...dynamicTokens.map((tok) =>
        tok.tone ? tok : { text: tok.text.replace(/(解放|消耗)后台(?:顶)? (\d+) 张牌，?/g, '') },
      ),
    ];
  }

  const dynamicText = dynamicTokens.map((t) => t.text).join('');
  const { conditionActive, conditionBadge } = evaluateConditionHighlight(state, card, skipYellow);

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
  };
}

function evaluateConditionHighlight(
  state: BattleState,
  card: CardInstance,
  skipYellow: boolean,
): { conditionActive: boolean; conditionBadge?: string } {
  if (card.defId === 'yellow_deep_breath' && state.backstage.some((c) => c.color === 'purple')) {
    return { conditionActive: true, conditionBadge: '紫牌可解放 +1.2倍率' };
  }
  if (card.defId === 'sig_anon_1') {
    const anon = state.members.find((m) => m.defId === 'member_anon' && !m.absent);
    if (anon && isMemberInCenter(state, anon)) return { conditionActive: true, conditionBadge: '爱音C位 +0.6倍率' };
  }
  if (card.defId === 'sig_taki_3' && state.turnCounters.cardsPlayed + 2 >= 6) {
    return { conditionActive: true, conditionBadge: '打牌≥6 左侧×1.8' };
  }
  if (card.defId === 'red_eject_energy' && state.turnCounters.backstageLeftCount > 0) {
    const total = (state.turnCounters.backstageLeftCount + 1) * 6;
    return { conditionActive: true, conditionBadge: `预计 +${total}` };
  }
  if (card.playEffects?.some((e) => e.type === 'consume_all_backstage_by_id' && e.cardDefId === PEBBLE_CARD_ID)) {
    const pebbles = state.backstage.filter((c) => c.defId === PEBBLE_CARD_ID).length;
    if (pebbles > 0) return { conditionActive: true, conditionBadge: `可消耗 ${pebbles} 颗小石头` };
  }
  if (card.defId === 'sig_rana_3') {
    const exhausted = countCardsInExhaustById(state, PARFAIT_CARD_ID);
    if (exhausted > 0) return { conditionActive: true, conditionBadge: `已消耗 ${exhausted} 杯芭菲` };
  }
  const multPlayEff = card.playEffects?.find((e) => e.type === 'multiply_member_score');
  if (multPlayEff?.type === 'multiply_member_score') {
    const preview = resolveRelicMemberMultiplyFactor(state, multPlayEff.factor, true);
    if (preview.overriddenBy) return { conditionActive: true, conditionBadge: `${preview.overriddenBy.name} ×${preview.factor}` };
  }
  if (skipYellow && card.costs?.some((c) => c.type === 'liberate_backstage' || c.type === 'consume_backstage')) {
    return { conditionActive: true, conditionBadge: '免后台代价' };
  }
  return { conditionActive: false };
}

/** 预览后台区卡牌在本次演奏中是否预期可触发效果（供后台流光提示使用） */
export function getBackstageTriggerPreview(
  _state: BattleState,
  card: CardInstance,
): { willTrigger: boolean; badge?: string } {
  if (!card.backstageSupport && !card.backstagePerform) return { willTrigger: false };
  if (card.backstageTrigger === 'tea_charge') {
    return { willTrigger: true, badge: `计数: ${card.counter ?? 0}` };
  }
  return { willTrigger: true, badge: card.backstagePerform ? '后台演出 · 演后回弃' : '后台支援 · 常驻' };
}
