/**
 * V5.2 混搭包槽位检视、单向不可逆回收与结算预览（从 mixed-pack-actions.ts 拆分，严守 350 行红线）
 * 严禁修改存档或发钱，金币与冷落记录统一由 confirmMixedPack 原子结算。
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import { calcCardRecycleGold } from './card-pack';
import { getMemberRecycleGold } from './member-roster';
import type { MixedPackPayload, MixedPackSlot } from './mixed-pack-types';
import { getRelicPackAbandonBonusGold } from './relic-helpers';
import type { RunState } from './run-types';

/** 计算单槽回收金（若槽位未预填则按规则动态计算） */
export function getSlotRecycleGold(slot: MixedPackSlot, ownedRelicIds: readonly string[] = []): number {
  if (typeof slot.recycleGold === 'number') return slot.recycleGold;
  if (slot.kind === 'member') return getMemberRecycleGold(slot.rarity);
  const def = CARD_BY_ID.get(slot.cardId);
  return calcCardRecycleGold(def?.rarity ?? 'common', slot.craft, ownedRelicIds);
}

/** 撕开卡包：默认全部槽位为 kept（收入），不落盘存档 */
export function openMixedPack(pack: MixedPackPayload): boolean {
  if (pack.opened) return false;
  pack.opened = true;
  for (const slot of pack.slots) {
    if (!slot.state) slot.state = 'kept';
  }
  return true;
}

export interface RecycleMixedPackSlotResult {
  ok: boolean;
  reason?: string;
  slotIndex?: number;
  recycleGold: number;
}

/**
 * 单向不可逆回收指定槽位（kept → recycled）：
 * - 绝不提供反悔撤销函数；
 * - 绝不修改存档或发钱，金币与冷落记录统一在 confirmMixedPack 时原子结算。
 */
export function recycleMixedPackSlot(
  pack: MixedPackPayload,
  slotIndex: number,
  ownedRelicIds: readonly string[] = [],
): RecycleMixedPackSlotResult {
  if (!pack.opened) return { ok: false, reason: '请先拆开卡包', recycleGold: 0 };
  if (pack.resolved) return { ok: false, reason: '该卡包已完成结算', recycleGold: 0 };
  const slot = pack.slots.find((s) => s.slotIndex === slotIndex);
  if (!slot) return { ok: false, reason: '无效的卡包槽位', recycleGold: 0 };
  if (slot.state === 'recycled') return { ok: false, reason: '该槽位已回收，不可重复操作', recycleGold: 0 };

  const gold = getSlotRecycleGold(slot, ownedRelicIds);
  slot.recycleGold = gold;
  slot.state = 'recycled';
  return { ok: true, slotIndex, recycleGold: gold };
}

export interface MixedPackSlotCheck {
  ok: boolean;
  mode?: 'card' | 'member_add' | 'member_star_up' | 'member_max_star_bonus' | 'member_replace' | 'member_dup_n';
  state: 'kept' | 'recycled';
  recycleGold: number;
  reason?: string;
}

export function inspectMixedPackSlot(
  state: Pick<RunState, 'members'> & Partial<Pick<RunState, 'relicIds'>>,
  pack: MixedPackPayload,
  slotIndex: number,
): MixedPackSlotCheck {
  const slot = pack.slots.find((s) => s.slotIndex === slotIndex);
  if (!slot) return { ok: false, state: 'recycled', recycleGold: 0, reason: '无效的卡包槽位' };
  const slotState = slot.state ?? 'kept';
  const recycleGold = getSlotRecycleGold(slot, state.relicIds ?? []);
  if (pack.resolved) return { ok: false, state: slotState, recycleGold, reason: '该卡包已完成结算' };
  if (slot.kind === 'card') return { ok: slotState === 'kept', mode: 'card', state: slotState, recycleGold };

  const def = MEMBER_BY_ID.get(slot.memberDefId);
  if (!def) return { ok: false, state: slotState, recycleGold, reason: '未知角色定义' };
  const dup = state.members.find((m) => m.defId === slot.memberDefId);
  if (dup) {
    if (def.rarity === 'N') {
      const dupGold = recycleGold > 0 ? recycleGold : getMemberRecycleGold('N', true);
      slot.recycleGold = dupGold;
      return {
        ok: false,
        mode: 'member_dup_n',
        state: slotState,
        recycleGold: dupGold,
        reason: `已在队中（重复 N 卡可回收 +${dupGold} 金）`,
      };
    }
    return {
      ok: slotState === 'kept',
      mode: dup.star >= 3 ? 'member_max_star_bonus' : 'member_star_up',
      state: slotState,
      recycleGold,
    };
  }
  const mode = state.members.length < 5 ? 'member_add' : 'member_replace';
  return { ok: slotState === 'kept', mode, state: slotState, recycleGold };
}

export interface MixedPackPreview {
  keptCardCount: number;
  keptMemberDefId: string | null;
  needsReplacement: boolean;
  pendingMemberDefId: string | null;
  recycledCount: number;
  slotRecycleGold: number;
  abandonBonusGold: number;
  allRecycled: boolean;
}

export function previewMixedPack(
  state: Pick<RunState, 'members'> & Partial<Pick<RunState, 'relicIds'>>,
  pack: MixedPackPayload,
): MixedPackPreview {
  const ownedRelics = state.relicIds ?? [];
  let keptCardCount = 0;
  let keptMemberDefId: string | null = null;
  let needsReplacement = false;
  let pendingMemberDefId: string | null = null;
  let recycledCount = 0;
  let slotRecycleGold = 0;

  for (const slot of pack.slots) {
    const slotState = slot.state ?? 'kept';
    if (slotState === 'recycled') {
      recycledCount += 1;
      slotRecycleGold += getSlotRecycleGold(slot, ownedRelics);
      continue;
    }
    if (slot.kind === 'card') {
      keptCardCount += 1;
    } else {
      keptMemberDefId = slot.memberDefId;
      const inParty = state.members.some((m) => m.defId === slot.memberDefId);
      if (!inParty && state.members.length >= 5) {
        needsReplacement = true;
        pendingMemberDefId = slot.memberDefId;
      }
    }
  }
  const allRecycled = pack.slots.length > 0 && recycledCount === pack.slots.length;
  const abandonBonusGold = allRecycled && pack.tier !== 'character' ? getRelicPackAbandonBonusGold(ownedRelics) : 0;
  return {
    keptCardCount,
    keptMemberDefId,
    needsReplacement,
    pendingMemberDefId,
    recycledCount,
    slotRecycleGold,
    abandonBonusGold,
    allRecycled,
  };
}
