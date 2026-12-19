/**
 * V4.5 后台区双端堆栈与状态牌规则（默认 6 格硬上限不挤出；仅特化「顶出/溢出」动词支持溢出）
 * index 0 为顶部（投入/解放/取回），末尾为底部（埋入）。
 */
import type { CardColor } from '../content/types';
import type { BattleState, CardInstance } from './battle-types';

export const BACKSTAGE_CAPACITY = 6;

export interface PushBackstageOptions {
  /** 是否允许满格时顶出另一端（仅特化「顶出/溢出」动词开启，默认 false 严格执行硬上限） */
  allowOverflow?: boolean;
  /** 魔改堆叠机箱代价：紫牌改为从后台顶部进入（不再插入栈底） */
  purpleEnterTop?: boolean;
  /** 强制使用调用方指定位置（如波澜哥/大树守卫将「音频啸叫」强行投入栈顶） */
  forcePosition?: boolean;
}

export interface PushBackstageResult {
  /** 是否成功进入后台（含同名状态合并）；默认硬上限满格且无法合并时为 false */
  pushed: boolean;
  /** 是否与已有同名状态牌合并叠层（未占新格） */
  merged: boolean;
  /** 是否因后台满格硬上限而被阻挡 */
  blocked: boolean;
  /** 开启 allowOverflow 时被从另一端顶出的卡牌（默认硬上限下始终为 null） */
  evicted: CardInstance | null;
}

/** 判定一张牌是否为状态牌（绿色正面状态或紫色负面状态：离开后台直接销毁，同名自动合并叠层；排除非 status 的任务卡等真实牌） */
export function isStatusCard(card: Pick<CardInstance, 'color'> & { rarity?: CardInstance['rarity'] }): boolean {
  if (card.rarity && card.rarity !== 'status') return false;
  return card.color === 'green' || card.color === 'purple';
}

/** 判定一张牌是否默认插入后台栈底（绿色正面状态、纯净紫牌与敌方注入后台紫牌均默认入底） */
export function isStatusBottomCard(
  card: Pick<CardInstance, 'defId' | 'color'> & { rarity?: CardInstance['rarity']; unplayable?: boolean },
): boolean {
  return isStatusCard(card) || isPurpleBottomCard(card);
}

/** 判定一张牌是否默认插入后台栈底（三张纯净紫牌与敌方注入后台紫牌均默认入底） */
export function isPurpleBottomCard(
  card: Pick<CardInstance, 'defId' | 'color'> & { rarity?: CardInstance['rarity']; unplayable?: boolean },
): boolean {
  if (card.defId === 'status_nervous' || card.defId === 'status_off_pitch' || card.defId === 'status_distracted' || card.defId === 'status_stiff') return true;
  return card.color === 'purple' && (card.rarity === 'status' || card.rarity === 'token' || Boolean(card.unplayable));
}

/** 判定一张牌离开后台时是否直接销毁（状态牌或带「离场销毁」的衍生资源牌，如小石头/空白筹备） */
export function isDestroyedOnBackstageLeave(
  card: Pick<CardInstance, 'color' | 'destroyOnLeaveBackstage'> & { rarity?: CardInstance['rarity'] },
): boolean {
  return isStatusCard(card) || Boolean(card.destroyOnLeaveBackstage);
}

/** 判定卡牌颜色是否匹配目标三原色（彩/全色牌 prism 视为红/黄/蓝三色） */
export function cardMatchesColor(color: CardColor, target: 'red' | 'blue' | 'yellow'): boolean {
  return color === target || color === 'prism';
}

/** 统计后台当前存在的不同颜色种类（V6.5：普通彩牌 prism 仅计 1 种独立色；仅带 countsAsThreeColors 的海铃 3★ 视作红/黄/蓝三色） */
export function countBackstageDistinctColors(
  backstage: readonly (Pick<CardInstance, 'color'> & Partial<Pick<CardInstance, 'defId' | 'countsAsThreeColors'>>)[],
): number {
  const colors = new Set<CardColor>();
  for (const card of backstage) {
    if (card.countsAsThreeColors || card.defId === 'sig_umiri_3') {
      colors.add('red');
      colors.add('yellow');
      colors.add('blue');
    } else {
      colors.add(card.color);
    }
  }
  return colors.size;
}

/** 统计单张后台牌在「层数/张数」口径下的有效数量（状态牌按 stacks 层数计，普通牌按 1 张计） */
export function getBackstageCardEffectiveCount(
  card: Pick<CardInstance, 'color' | 'stacks'> & { rarity?: CardInstance['rarity'] },
): number {
  return isStatusCard(card) ? Math.max(1, card.stacks) : 1;
}

/** 按颜色统计后台卡牌的总层数/张数（状态牌按叠层数累计，非状态牌每张计 1） */
export function countBackstageColorStacks(
  backstage: readonly (Pick<CardInstance, 'color' | 'stacks'> & { rarity?: CardInstance['rarity'] })[],
  colors: readonly CardColor[],
): number {
  let total = 0;
  for (const item of backstage) {
    if (colors.includes(item.color)) total += getBackstageCardEffectiveCount(item);
  }
  return total;
}

/** 将倒计时卡牌重置为初始倒计时（离场或再次打出入后台时调用，确保非消耗倒计时卡循环重新计时） */
export function resetCardCountdown(
  card: Pick<CardInstance, 'initialCountdown' | 'countdown' | 'countdownReady'>,
): void {
  if (typeof card.initialCountdown === 'number') {
    card.countdown = card.initialCountdown;
    card.countdownReady = false;
  }
}

/** 判断某张牌当前是否能进入后台（同名状态合并豁免满格；特化 allowOverflow 豁免满格） */
export function canPushToBackstage(
  backstage: readonly CardInstance[],
  incoming: Pick<CardInstance, 'defId' | 'color'> & { rarity?: CardInstance['rarity'] },
  capacity = BACKSTAGE_CAPACITY,
  allowOverflow = false,
): boolean {
  if (allowOverflow) return true;
  if (isStatusCard(incoming) && backstage.some((item) => item.defId === incoming.defId)) {
    return true;
  }
  return backstage.length < capacity;
}

/**
 * 预览将某张牌投入/埋入后台时，是否会触发满格顶出以及将被顶出的牌。
 * V4.5 默认硬上限不挤出，仅 allowOverflow=true 时才返回将被顶出的卡牌。
 */
export function previewBackstageEviction(
  backstage: readonly CardInstance[],
  incoming: Pick<CardInstance, 'defId' | 'color'> & { rarity?: CardInstance['rarity']; unplayable?: boolean },
  position: 'top' | 'bottom',
  capacity = BACKSTAGE_CAPACITY,
  allowOverflow = false,
  purpleEnterTop = false,
): CardInstance | null {
  if (!allowOverflow) return null;
  if (isStatusCard(incoming) && backstage.some((item) => item.defId === incoming.defId)) {
    return null;
  }
  if (backstage.length < capacity) {
    return null;
  }
  const isPurple = isPurpleBottomCard(incoming) || incoming.color === 'purple';
  const effectivePos = purpleEnterTop && isPurple ? 'top' : isStatusBottomCard(incoming) ? 'bottom' : position;
  return effectivePos === 'top'
    ? (backstage[backstage.length - 1] ?? null)
    : (backstage[0] ?? null);
}

/**
 * 将卡牌投入后台：
 * - 同名状态牌自动合并叠层数，不占新格子，不受满格硬上限阻挡。
 * - 默认（allowOverflow=false）：满格时严格阻挡入场，不挤出任何已有卡牌。
 * - 特化溢出（allowOverflow=true）：满格时顶出另一端（顶部投入挤掉底部，底部埋入挤掉顶部）。
 * - 被顶出的状态牌直接销毁（不进弃牌堆），普通牌放入 discardPile。
 */
export function pushToBackstage(
  backstage: CardInstance[],
  card: CardInstance,
  position: 'top' | 'bottom',
  discardPile: CardInstance[],
  capacity = BACKSTAGE_CAPACITY,
  options?: PushBackstageOptions,
): PushBackstageResult {
  if (isStatusCard(card)) {
    const capStacks = card.defId === 'status_inspiration' ? 2 : Infinity;
    const existing = backstage.find((item) => item.defId === card.defId);
    if (existing) {
      existing.stacks = Math.min(capStacks, existing.stacks + Math.max(1, card.stacks));
      return { pushed: true, merged: true, blocked: false, evicted: null };
    }
    card.stacks = Math.min(capStacks, Math.max(1, card.stacks));
  }

  const isPurple = isPurpleBottomCard(card) || card.color === 'purple';
  const effectivePos: 'top' | 'bottom' =
    options?.forcePosition
      ? position
      : options?.purpleEnterTop && isPurple
        ? 'top'
        : isStatusBottomCard(card)
          ? 'bottom'
          : position;
  let evicted: CardInstance | null = null;
  if (backstage.length >= capacity) {
    if (!options?.allowOverflow) {
      return { pushed: false, merged: false, blocked: true, evicted: null };
    }
    evicted = effectivePos === 'top' ? (backstage.pop() ?? null) : (backstage.shift() ?? null);
    if (evicted) {
      resetCardCountdown(evicted);
      if (!isDestroyedOnBackstageLeave(evicted)) discardPile.push(evicted);
    }
  }

  if (effectivePos === 'top') {
    backstage.unshift(card);
  } else {
    backstage.push(card);
  }

  return { pushed: true, merged: false, blocked: false, evicted };
}

/**
 * 校验打出卡牌时是否会撞上后台硬上限（考虑先支付解放/消耗/取回代价后的剩余格子，支持 1 换 1 置换）。
 * 若被阻挡返回中文原因，否则返回 null。
 */
export function getCardBackstageBlockedReason(
  state: BattleState,
  card: CardInstance,
  skipBackstageCost: boolean,
  costDelta: number,
  globalAllowOverflow = false,
  overloadSkipBackstageCost = false,
): string | null {
  const skipPaidCost = skipBackstageCost || overloadSkipBackstageCost;
  const remaining = [...state.backstage];
  for (const cost of card.costs ?? []) {
    if ((cost.type === 'liberate_backstage' || cost.type === 'consume_backstage') && !skipPaidCost) {
      remaining.splice(0, cost.count + costDelta);
    } else if (cost.type === 'liberate_backstage_bottom' && !skipPaidCost) {
      const n = cost.count + costDelta;
      remaining.splice(Math.max(0, remaining.length - n), n);
    } else if ((cost.type === 'liberate_backstage_color' || cost.type === 'consume_backstage_color') && !skipPaidCost) {
      for (let i = 0; i < cost.count + costDelta; i += 1) {
        const idx = remaining.findIndex((item) => item.color === cost.color);
        if (idx >= 0) remaining.splice(idx, 1);
      }
    } else if (cost.type === 'retrieve_backstage_top') {
      remaining.splice(0, cost.count);
    } else if (cost.type === 'consume_backstage_color_stack' && !skipPaidCost) {
      let need = cost.count + costDelta;
      for (let i = 0; i < remaining.length && need > 0; i += 1) {
        const item = remaining[i]!;
        if (item.color !== cost.color) continue;
        const avail = isStatusCard(item) ? Math.max(1, item.stacks) : 1;
        if (avail <= need) { remaining.splice(i, 1); i -= 1; }
        need -= Math.min(avail, need);
      }
    }
  }

  const cap = state.backstageCapacity;
  const fullReason = `后台已满 ${cap}/${cap} 格，请先清理栈顶`;

  for (const eff of card.playEffects ?? []) {
    if (eff.type === 'retrieve_backstage_up_to') {
      remaining.splice(0, eff.maxCount);
    } else if (eff.type === 'put_self_backstage') {
      if (!canPushToBackstage(remaining, card, cap, Boolean(eff.allowOverflow) || globalAllowOverflow)) return fullReason;
    } else if (eff.type === 'add_status_backstage') {
      const color: CardColor =
        eff.statusId === 'status_nervous' || eff.statusId === 'status_off_pitch' || eff.statusId === 'status_distracted' || eff.statusId === 'status_stiff'
          ? 'purple'
          : 'green';
      if (!canPushToBackstage(remaining, { defId: eff.statusId, color }, cap, Boolean(eff.allowOverflow) || globalAllowOverflow)) {
        return fullReason;
      }
    } else if (eff.type === 'generate_token_backstage') {
      if (!eff.allowOverflow && !globalAllowOverflow && remaining.length >= cap) return fullReason;
    } else if (eff.type === 'bury_hand_card' || eff.type === 'put_hand_card_backstage') {
      if (!eff.allowOverflow && !globalAllowOverflow && remaining.length >= cap) return fullReason;
    }
  }
  return null;
}

function popBackstageEnd(
  backstage: CardInstance[],
  end: 'top' | 'bottom',
  destination: 'discard' | 'hand' | 'exhaust',
  discardPile: CardInstance[],
  hand: CardInstance[],
  exhaustPile: CardInstance[],
): CardInstance | null {
  const picked = end === 'top' ? backstage.shift() : backstage.pop();
  if (!picked) return null;
  resetCardCountdown(picked);
  if (isDestroyedOnBackstageLeave(picked) || destination === 'exhaust') {
    if (!isDestroyedOnBackstageLeave(picked) && destination === 'exhaust') exhaustPile.push(picked);
    return picked;
  }
  if (destination === 'hand') hand.push(picked);
  else discardPile.push(picked);
  return picked;
}

/** 从后台顶部解放、取回或消耗单张卡牌 */
export function popBackstageTop(backstage: CardInstance[], destination: 'discard' | 'hand' | 'exhaust', discardPile: CardInstance[], hand: CardInstance[], exhaustPile: CardInstance[]): CardInstance | null {
  return popBackstageEnd(backstage, 'top', destination, discardPile, hand, exhaustPile);
}

/** 从后台底部解放、取回或消耗单张卡牌 */
export function popBackstageBottom(backstage: CardInstance[], destination: 'discard' | 'hand' | 'exhaust', discardPile: CardInstance[], hand: CardInstance[], exhaustPile: CardInstance[]): CardInstance | null {
  return popBackstageEnd(backstage, 'bottom', destination, discardPile, hand, exhaustPile);
}

/** 从后台优先解放/消耗最靠顶的指定颜色卡牌（如《深呼吸别慌》消耗最靠顶的 1 张紫牌） */
export function popBackstageByColor(
  backstage: CardInstance[],
  color: CardColor,
  discardPile: CardInstance[],
  destination: 'discard' | 'exhaust' = 'discard',
  exhaustPile?: CardInstance[],
): CardInstance | null {
  const idx = backstage.findIndex((item) => item.color === color);
  if (idx < 0) return null;
  const [picked] = backstage.splice(idx, 1);
  if (!picked) return null;
  resetCardCountdown(picked);
  if (!isDestroyedOnBackstageLeave(picked)) {
    if (destination === 'exhaust' && exhaustPile) exhaustPile.push(picked);
    else discardPile.push(picked);
  }
  return picked;
}

/** 从后台底部清除 1 层紫牌（状态牌优先 -1 层并在归 0 时离场；非状态紫牌直接移出） */
export function clearBottomPurpleLayer(
  backstage: CardInstance[],
  discardPile: CardInstance[],
): { cleared: boolean; leftCard: CardInstance | null } {
  for (let i = backstage.length - 1; i >= 0; i -= 1) {
    const item = backstage[i];
    if (!item || item.color !== 'purple') continue;
    if (isStatusCard(item) && item.stacks > 1) {
      item.stacks -= 1;
      return { cleared: true, leftCard: null };
    }
    backstage.splice(i, 1);
    resetCardCountdown(item);
    if (!isDestroyedOnBackstageLeave(item)) discardPile.push(item);
    return { cleared: true, leftCard: item };
  }
  return { cleared: false, leftCard: null };
}

/** 获取后台中指定状态牌的总层数（如「气势」「紧张」） */
export function getStatusStacks(backstage: readonly CardInstance[], statusDefId: string): number {
  let total = 0;
  for (const item of backstage) {
    if (item.defId === statusDefId) {
      total += item.stacks;
    }
  }
  return total;
}
