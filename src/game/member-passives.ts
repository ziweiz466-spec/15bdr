/**
 * V4 MyGO!!!!! 5 人角色被动结算（LV1 / LV3）
 * 严格遵循零硬绑定原则，仅通过站位、颜色、后台事件触发。
 */
import { cardMatchesColor } from './backstage';
import type { BattleState, CardInstance, CardPlayTarget, MemberSlot } from './battle-types';
import { CENTER_SLOT_INDEX } from './enemy-traits';
import { multiplyMemberScore } from './scoring';

function findMemberById(state: BattleState, defId: string): MemberSlot | undefined {
  return state.members.find((m) => m.defId === defId && !m.absent);
}

/** 打牌后触发角色被动（千早爱音 / 要乐奈） */
export function onMemberPassivesCardPlayed(
  state: BattleState,
  card: CardInstance,
  target: CardPlayTarget | undefined,
  drawCards: (count: number) => void,
): void {
  // 千早爱音：位于 3 号位时
  const anon = findMemberById(state, 'member_anon');
  if (anon && anon.level >= 1 && anon.slotIndex === CENTER_SLOT_INDEX) {
    // LV1: 每回合打出的第 1 张牌额外抽 1 张牌
    if (state.turnCounters.cardsPlayed === 1) {
      drawCards(1);
    }
    // LV3: 每回合首次打牌后若剩余手牌 <= 2 张，抽 1 张牌
    if (anon.level >= 3 && state.turnCounters.cardsPlayed === 1 && state.hand.length <= 2) {
      drawCards(1);
    }
  }

  // 高松灯 LV3：位于 3 号位时，所有红牌额外使其本回合能力值 +3
  if (cardMatchesColor(card.color, 'red')) {
    const tomori = findMemberById(state, 'member_tomori');
    if (tomori && tomori.level >= 3 && tomori.slotIndex === CENTER_SLOT_INDEX) {
      tomori.tempBonus += 3;
    }
  }

  // 要乐奈：同一回合内，从对要乐奈打出的第 2 张红牌起，额外提升其本回合能力倍率
  if (cardMatchesColor(card.color, 'red') && target?.memberSlot !== undefined) {
    const hitMember = state.members[target.memberSlot];
    if (hitMember && !hitMember.absent && hitMember.defId === 'member_rana' && hitMember.level >= 1) {
      const prevHits = state.turnCounters.redHitsByMember[hitMember.defId] ?? 0;
      const nextHits = prevHits + 1;
      state.turnCounters.redHitsByMember[hitMember.defId] = nextHits;
      if (nextHits >= 2) {
        const factor = hitMember.level >= 3 ? 1.4 : 1.25;
        multiplyMemberScore(hitMember, factor);
      }
    }
  }
}

/** 卡牌进入后台时触发角色被动（高松灯：收集小石头 / 一辈子的呐喊） */
export function onMemberPassivesBackstageEntered(state: BattleState): void {
  const tomori = findMemberById(state, 'member_tomori');
  if (!tomori || tomori.level < 1) return;

  if (tomori.level >= 3) {
    tomori.permBonus += 1;
  } else if (state.turnCounters.backstageEnteredThisTurn === 1) {
    tomori.permBonus += 1;
  }
}

/**
 * 解放或消耗后台卡牌时触发角色被动：
 * - 长崎素世 LV1/LV3（首次 +4/+6，LV3 累计 >= 2 张倍率 ×2）
 * - 椎名立希 LV1/LV3（每通过打牌解放/消耗，立希与相邻角色 +2，LV3 立希 +4）
 */
export function onMemberPassivesBackstagePaid(state: BattleState, paidCount: number): void {
  if (paidCount <= 0) return;

  const soyo = findMemberById(state, 'member_soyo');
  if (soyo && soyo.level >= 1) {
    const prevPaid = state.turnCounters.liberatedCount - paidCount;
    if (prevPaid === 0) {
      soyo.tempBonus += soyo.level >= 3 ? 6 : 4;
    }
    if (soyo.level >= 3 && prevPaid < 2 && state.turnCounters.liberatedCount >= 2) {
      multiplyMemberScore(soyo, 2);
    }
  }

  const taki = findMemberById(state, 'member_taki');
  if (taki && taki.level >= 1) {
    const selfGain = (taki.level >= 3 ? 4 : 2) * paidCount;
    const adjGain = 2 * paidCount;
    taki.tempBonus += selfGain;
    const left = state.members[taki.slotIndex - 1];
    const right = state.members[taki.slotIndex + 1];
    if (left && !left.absent) left.tempBonus += adjGain;
    if (right && !right.absent) right.tempBonus += adjGain;
  }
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
