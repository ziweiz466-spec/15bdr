/**
 * V5.0 MyGO!!!!! 5 人三档（1★/2★/3★）被动、6 名 N 卡路人被动与后台支援事件触发
 * 严格遵循零硬绑定原则，仅通过站位、颜色、保留与后台进出事件驱动。
 */
import { cardMatchesColor, pushToBackstage } from './backstage';
import type { BackstageLeaveReason, BattleState, CardInstance, MemberSlot } from './battle-types';
import { getWhiteTokenAmpBonuses } from './card-auras-v61';
import { isTeamLockImmuneBySupport } from './card-keywords';
import {
  onExpPassivesBackstageLeft,
  onExpPassivesCardPlayed,
  onExpPassivesDerivativeEnteredBackstage,
  onExpPassivesTurnEnd,
  onExpPassivesTurnStart,
} from './member-passives-exp';
import { onAveBackstageEntered, onAveBackstageLeft, initFlipProgressState, onGbcAndAveCardPlayed, onGbcAndAveTurnEnd, onGbcAndAveTurnStart } from './member-passives-flip';
import { getRelicBackstagePushOptions } from './relics';

export const PEBBLE_CARD_ID = 'token_pebble';
export const PARFAIT_CARD_ID = 'token_matcha_parfait';
export const BLANK_PREP_CARD_ID = 'token_blank_prep';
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
  pickRandomIndex?: (length: number) => number;
  onAutoLeave?: (card: CardInstance, reason: BackstageLeaveReason) => void;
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
  if (!isTeamLockImmuneBySupport(state)) member.locked = true;
  return true;
}

function addTokenToHand(state: BattleState, cardDefId: string, count: number, createCardById: (id: string) => CardInstance | null): void {
  const totalCount = count + getWhiteTokenAmpBonuses(state).extraGenerate;
  for (let i = 0; i < totalCount; i += 1) {
    const token = createCardById(cardDefId);
    if (!token) break;
    state.hand.push(token);
  }
}

/** 战斗开始时触发角色被动（Ave Mujica 翻面阈值初始化 / N 卡搬运工生成空白筹备） */
export function onMemberPassivesBattleStart(state: BattleState, hooks: MemberPassiveHooks): void {
  initFlipProgressState(state);
  const roadie = findMemberById(state, 'npc_ac_roadie');
  if (!roadie) return;
  const blank = hooks.createCardById(BLANK_PREP_CARD_ID);
  if (!blank) return;
  blank.originNote = `来源：队友【${roadie.name}】开场被动`;
  const res = pushToBackstage(
    state.backstage,
    blank,
    'top',
    state.discardPile,
    state.backstageCapacity,
    getRelicBackstagePushOptions(state.relicIds, hooks.hasOverflowRelic()),
  );
  if (res.evicted) hooks.onBackstageEvicted(res.evicted);
  if (res.pushed) hooks.recordEnterBackstage();
}

/** 回合开始触发角色被动（要乐奈 1★–3★ / N 卡贝斯路人 T1 / N 卡养生鼓手 T3+） */
export function onMemberPassivesTurnStart(state: BattleState, hooks: MemberPassiveHooks): void {
  const rana = findMemberById(state, 'member_rana');
  if (rana && rana.level >= 1 && state.members.length > 0) {
    const targetSlot = hooks.pickRandomIndex(state.members.length);
    relocateAndLockMember(state, 'member_rana', targetSlot);
    const parfaitCount = rana.level >= 3 ? 2 : 1;
    addTokenToHand(state, PARFAIT_CARD_ID, parfaitCount, hooks.createCardById);
  }

  // N 卡【拨片路人】：第 1 回合开始时，自身能力值 +2
  if (state.turn === 1) {
    const bassNpc = findMemberById(state, 'npc_no_pick_bass');
    if (bassNpc) bassNpc.tempBonus += 2;
  }

  // N 卡【养生鼓手】：第 3 回合起，自身能力值 +2
  if (state.turn >= 3) {
    const drummerNpc = findMemberById(state, 'npc_thermos_drummer');
    if (drummerNpc) drummerNpc.tempBonus += 2;
  }
  onExpPassivesTurnStart(state, hooks);
  onGbcAndAveTurnStart(state, hooks);
}

/** 打牌后触发角色被动与后台支援（立希 1★–3★ / 乐奈 2★–3★ / N 卡灯光小哥 / 副歌切入轨） */
export function onMemberPassivesCardPlayed(
  state: BattleState,
  card: CardInstance,
  playCountDelta: number,
  hooks: MemberPassiveHooks,
): void {
  // 椎名立希 V5.1 1★–3★：每回合每打出第 5 张牌抽 1 牌；2★ 时立希能力值 +4
  const taki = findMemberById(state, 'member_taki');
  if (taki && taki.level >= 1 && playCountDelta > 0) {
    const prev = state.turnCounters.cardsPlayed - playCountDelta;
    const drawTimes = Math.floor(state.turnCounters.cardsPlayed / 5) - Math.floor(prev / 5);
    if (drawTimes > 0) {
      hooks.drawCards(drawTimes);
      if (taki.level === 2) {
        taki.tempBonus += 4 * drawTimes;
      }
    }
  }

  // 要乐奈 V5.1 2★：打出「抹茶芭菲」时全队倍率额外 +0.1；3★：50% 再生成 1 张（每回合至多 1 次）
  const rana = findMemberById(state, 'member_rana');
  if (rana && card.defId === PARFAIT_CARD_ID) {
    if (rana.level === 2) {
      state.teamBaseMult = Number((state.teamBaseMult + 0.1).toFixed(4));
    } else if (rana.level >= 3 && state.turnCounters.ranaParfaitRegenCount < 1) {
      if (hooks.nextRandom() < 0.5) {
        state.turnCounters.ranaParfaitRegenCount += 1;
        addTokenToHand(state, PARFAIT_CARD_ID, 1, hooks.createCardById);
      }
    }
  }

  // N 卡【灯光小哥】：每场战斗首次打出黄牌时，演奏倍率额外 +0.1
  const lightingNpc = findMemberById(state, 'npc_parttime_lighting');
  if (lightingNpc && !state.battleCounters.npcLightingTriggered && cardMatchesColor(card.color, 'yellow')) {
    state.battleCounters.npcLightingTriggered = true;
    state.teamBaseMult = Number((state.teamBaseMult + 0.1).toFixed(4));
  }

  // 后台支援【副歌切入轨】：每回合首张红牌额外抽 1 张（不含拍出本牌本身）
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
  onExpPassivesCardPlayed(state, card, hooks);
  onGbcAndAveCardPlayed(state, card, hooks);
}

/** 回合结束（保留结算后）按最终留存实际手牌数触发角色被动（高松灯 / 秋山澪 / 三角初华等） */
export function onMemberPassivesTurnEnd(
  state: BattleState,
  hooks: MemberPassiveHooks,
  retainedCount?: number,
): void {
  const finalRetainCount = retainedCount ?? state.hand.filter((c) => Boolean(c.retain)).length;
  onExpPassivesTurnEnd(state, hooks, finalRetainCount);
  onGbcAndAveTurnEnd(state, hooks, finalRetainCount);
  const tomori = findMemberById(state, 'member_tomori');
  if (!tomori || tomori.level < 1) return;

  if (finalRetainCount <= 0) return;

  const basePebbles =
    tomori.level >= 3 ? Math.min(3, finalRetainCount) : Math.min(2, finalRetainCount);
  const totalPebbles = basePebbles + getWhiteTokenAmpBonuses(state).extraGenerate;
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
      getRelicBackstagePushOptions(state.relicIds, allowOverflow),
    );
    if (res.evicted) hooks.onBackstageEvicted(res.evicted);
    if (res.pushed) hooks.recordEnterBackstage();
    else break;
  }
}

/** 任意卡牌离开后台时触发角色被动与后台支援计数（高松灯 2★/3★、长崎素世 2★） */
export function onBackstageCardLeftEffects(
  state: BattleState,
  leftCard: CardInstance,
  reason: BackstageLeaveReason,
  hooks?: BackstageLeaveEffectHooks,
): void {
  // 高松灯 V6.5 2★/3★：「小石头」被消耗时，全队本战永久能力值 +1 / +2
  if (leftCard.defId === PEBBLE_CARD_ID && reason === 'consume') {
    const tomori = findMemberById(state, 'member_tomori');
    if (tomori && tomori.level >= 2) {
      const bonus = tomori.level >= 3 ? 2 : 1;
      for (const m of state.members) {
        if (!m.absent) m.permBonus += bonus;
      }
    }
    const treasureCount = state.backstage.filter(
      (c) => c.backstageSupport && c.backstageTrigger === 'lifetime_treasure',
    ).length;
    if (treasureCount > 0) {
      hooks?.drawCards?.(treasureCount);
    }
  }

  // 长崎素世 V5.1 2★：后台每离场 2 张牌，随机 1 名角色本回合能力值 +3
  const soyo = findMemberById(state, 'member_soyo');
  if (soyo && soyo.level === 2 && state.turnCounters.backstageLeftCount > 0 && state.turnCounters.backstageLeftCount % 2 === 0) {
    const active = state.members.filter((m) => !m.absent);
    if (active.length > 0) {
      const rawIdx = hooks?.pickRandomIndex
        ? hooks.pickRandomIndex(active.length)
        : Math.max(0, state.turnCounters.backstageLeftCount - 1) % active.length;
      const picked = active[Math.min(active.length - 1, Math.max(0, rawIdx))];
      if (picked) picked.tempBonus += 3;
    }
  }

  // 兼容后台支援【红茶蓄力】计数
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
  onExpPassivesBackstageLeft(state, leftCard, reason, hooks);
  onAveBackstageLeft(state, leftCard, reason);
}

/** 卡牌进入后台时钩子（N 卡器材党摄影 + 八幡海铃 3 色翻面检测 + 酝酿衍生物入后台触发） */
export function onMemberPassivesBackstageEntered(state: BattleState, enteredCard?: CardInstance): void {
  const photographer = findMemberById(state, 'npc_gear_photographer');
  if (photographer && !photographer.absent && !state.turnCounters.npcPhotographerTriggered) {
    state.turnCounters.npcPhotographerTriggered = true;
    photographer.tempBonus += 5;
  }
  onAveBackstageEntered(state);
  if (enteredCard) onExpPassivesDerivativeEnteredBackstage(state, enteredCard);
}

/** 保留兼容导出：支付后台代价时钩子（V4.5 素世/立希已升级为演奏离场倍率与每 3 牌抽 1） */
export function onMemberPassivesBackstagePaid(_state: BattleState, _paidCount: number): void {
  // V4.5 保留扩展位
}
