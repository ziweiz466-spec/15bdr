/**
 * V4.5 MyGO!!!!! 5 人终版被动与后台支援事件触发（LV1 / LV3）
 * 严格遵循零硬绑定原则，仅通过站位、颜色、保留与后台进出事件驱动。
 */
import { cardMatchesColor, pushToBackstage } from './backstage';
import type { BackstageLeaveReason, BattleState, CardInstance, MemberSlot } from './battle-types';

export const PEBBLE_CARD_ID = 'token_pebble';
export const PARFAIT_CARD_ID = 'token_matcha_parfait';
export const MAX_HAND_LIMIT = 10;

export interface MemberPassiveHooks {
  drawCards: (count: number) => CardInstance[];
  createCardById: (id: string) => CardInstance | null;
  pickRandomIndex: (length: number) => number;
  nextRandom: () => number;
  recordEnterBackstage: () => void;
  hasOverflowRelic: () => boolean;
  onBackstageEvicted: (evicted: CardInstance) => void;
}

export interface BackstageLeaveEffectHooks {
  drawCards?: (count: number) => void;
}

function findMemberById(state: BattleState, defId: string): MemberSlot | undefined {
  return state.members.find((m) => m.defId === defId && !m.absent);
}

/** 强制将指定角色移动至目标站位并施加本回合「锁位」（用于角色被动/事件等系统级强占席位） */
export function relocateAndLockMember(state: BattleState, memberDefId: string, targetSlot: number): boolean {
  const member = findMemberById(state, memberDefId);
  const occupant = state.members[targetSlot];
  if (!member || !occupant) return false;
  if (member.slotIndex !== targetSlot) {
    const oldSlot = member.slotIndex;
    state.members[targetSlot] = member;
    state.members[oldSlot] = occupant;
    member.slotIndex = targetSlot;
    occupant.slotIndex = oldSlot;
  }
  member.locked = true;
  return true;
}

function addTokenToHand(state: BattleState, cardDefId: string, count: number, createCardById: (id: string) => CardInstance | null): void {
  const limit = state.handLimit || MAX_HAND_LIMIT;
  for (let i = 0; i < count; i += 1) {
    if (state.hand.length >= limit) break;
    const token = createCardById(cardDefId);
    if (!token) break;
    state.hand.push(token);
  }
}

/** 回合开始触发角色被动（要乐奈 LV1/LV3：随机占 1 格并锁位，生成 1/2 张「抹茶芭菲」） */
export function onMemberPassivesTurnStart(state: BattleState, hooks: MemberPassiveHooks): void {
  const rana = findMemberById(state, 'member_rana');
  if (!rana || rana.level < 1 || state.members.length === 0) return;

  const targetSlot = hooks.pickRandomIndex(state.members.length);
  relocateAndLockMember(state, 'member_rana', targetSlot);
  const parfaitCount = rana.level >= 3 ? 2 : 1;
  addTokenToHand(state, PARFAIT_CARD_ID, parfaitCount, hooks.createCardById);
}

/** 打牌后触发角色被动与后台支援（椎名立希每 3 牌抽 1 / 要乐奈 LV3 芭菲再生 / 粉红电吉他首红抽 1） */
export function onMemberPassivesCardPlayed(
  state: BattleState,
  card: CardInstance,
  playCountDelta: number,
  hooks: MemberPassiveHooks,
): void {
  // 椎名立希 LV1/LV3：每回合每打出第 3 张牌，抽 1 张牌（支持双踩加速/曲速拉满跨格触发）
  const taki = findMemberById(state, 'member_taki');
  if (taki && taki.level >= 1 && playCountDelta > 0) {
    const prev = state.turnCounters.cardsPlayed - playCountDelta;
    const drawTimes = Math.floor(state.turnCounters.cardsPlayed / 3) - Math.floor(prev / 3);
    if (drawTimes > 0) {
      hooks.drawCards(drawTimes);
    }
  }

  // 要乐奈 LV3：打出「抹茶芭菲」时 50% 概率再生成 1 张（每回合最多 2 次）
  const rana = findMemberById(state, 'member_rana');
  if (
    rana &&
    rana.level >= 3 &&
    card.defId === PARFAIT_CARD_ID &&
    state.turnCounters.ranaParfaitRegenCount < 2
  ) {
    if (hooks.nextRandom() < 0.5) {
      state.turnCounters.ranaParfaitRegenCount += 1;
      addTokenToHand(state, PARFAIT_CARD_ID, 1, hooks.createCardById);
    }
  }

  // 后台支援【粉红电吉他】：每回合首张红牌额外抽 1 张（不含拍出粉红电吉他本身）
  if (card.backstageTrigger !== 'pink_guitar' && cardMatchesColor(card.color, 'red')) {
    state.turnCounters.nonGuitarRedPlayed += 1;
    if (state.turnCounters.nonGuitarRedPlayed === 1) {
      const guitarCount = state.backstage.filter(
        (c) => c.backstageSupport && c.backstageTrigger === 'pink_guitar',
      ).length;
      if (guitarCount > 0) {
        hooks.drawCards(guitarCount);
      }
    }
  }
}

/** 回合结束（弃牌前）触发角色被动（高松灯 LV1/LV3：每张手牌「保留」牌生成 1/2 张「小石头」投入后台） */
export function onMemberPassivesTurnEnd(state: BattleState, hooks: MemberPassiveHooks): void {
  const tomori = findMemberById(state, 'member_tomori');
  if (!tomori || tomori.level < 1) return;

  const retainCount = state.hand.filter((c) => Boolean(c.retain)).length;
  if (retainCount <= 0) return;

  const perRetain = tomori.level >= 3 ? 2 : 1;
  const totalPebbles = retainCount * perRetain;
  const allowOverflow = hooks.hasOverflowRelic();

  for (let i = 0; i < totalPebbles; i += 1) {
    const pebble = hooks.createCardById(PEBBLE_CARD_ID);
    if (!pebble) break;
    const res = pushToBackstage(
      state.backstage,
      pebble,
      'top',
      state.discardPile,
      state.backstageCapacity,
      { allowOverflow },
    );
    if (res.evicted) hooks.onBackstageEvicted(res.evicted);
    if (res.pushed) hooks.recordEnterBackstage();
    else break;
  }
}

/** 任意卡牌离开后台时触发角色被动与后台支援计数（高松灯 LV3 / 一辈子的宝物 / 红茶蓄力） */
export function onBackstageCardLeftEffects(
  state: BattleState,
  leftCard: CardInstance,
  reason: BackstageLeaveReason,
  hooks?: BackstageLeaveEffectHooks,
): void {
  // 高松灯 LV3：「小石头」离场时，全队永久能力值 +3
  if (leftCard.defId === PEBBLE_CARD_ID) {
    const tomori = findMemberById(state, 'member_tomori');
    if (tomori && tomori.level >= 3) {
      for (const m of state.members) {
        if (!m.absent) m.permBonus += 3;
      }
    }
    // 后台支援【一辈子的宝物】：消耗「小石头」时每张抽 1 牌
    if (reason === 'consume') {
      const treasureCount = state.backstage.filter(
        (c) => c.backstageSupport && c.backstageTrigger === 'lifetime_treasure',
      ).length;
      if (treasureCount > 0) {
        hooks?.drawCards?.(treasureCount);
      }
    }
  }

  // 后台支援【红茶蓄力】：自身离场抽等量牌；在场其余红茶蓄力计数 +1
  if (leftCard.backstageTrigger === 'tea_charge') {
    const stored = leftCard.counter ?? 0;
    leftCard.counter = 0;
    if (stored > 0) {
      hooks?.drawCards?.(stored);
    }
  }
  for (const card of state.backstage) {
    if (card.backstageSupport && card.backstageTrigger === 'tea_charge' && card.uid !== leftCard.uid) {
      card.counter = (card.counter ?? 0) + 1;
    }
  }
}

/** 保留兼容导出：卡牌进入后台时钩子（V4.5 高松灯改为回合末生成小石头，此处为安全空操作） */
export function onMemberPassivesBackstageEntered(_state: BattleState): void {
  // V4.5 保留扩展位
}

/** 保留兼容导出：支付后台代价时钩子（V4.5 素世/立希已升级为演奏离场倍率与每 3 牌抽 1） */
export function onMemberPassivesBackstagePaid(_state: BattleState, _paidCount: number): void {
  // V4.5 保留扩展位
}
