/**
 * V5.1 混搭卡包交互结算动作（从 mixed-pack.ts 拆分，严守 350 行红线）
 * 强互斥 5 选 1、同名升星 +1、满 3★ 禁选、满 5 人无偿换人、0 回收金与盲盒指南全弃补助。
 */
import {
  CARD_BY_ID,
  getMemberAllBoundCardIds,
  getMemberBoundCardId,
  MEMBER_BY_ID,
} from '../content/catalog';
import { addMemberStarPoints, getRequiredPointsForNextStar } from './member-roster';
import type { MixedPackPayload, MixedPackTier } from './mixed-pack-types';
import { getRelicPackAbandonBonusGold } from './relic-helpers';
import { recordHistoryNote } from './run-history';
import type { RunController } from './run-state';
import type { RunCardOrigin, RunMemberState, RunNodeKind, RunState } from './run-types';

const MIXED_PACK_LABELS: Readonly<Record<MixedPackTier, string>> = {
  common: '普通混搭包',
  select: '精选混搭包',
  master: '黑金典藏包',
};

export function openMixedPack(pack: MixedPackPayload): boolean {
  if (pack.opened) return false;
  pack.opened = true;
  return true;
}

export interface MixedPackSlotCheck {
  ok: boolean;
  mode?: 'card' | 'member_add' | 'member_star_up' | 'member_replace';
  reason?: string;
}

/** 检查混搭包指定槽位是否允许选择及将触发的操作模式（供 UI 置灰满 3★ 或已在队 N 卡） */
export function inspectMixedPackSlot(
  state: Pick<RunState, 'members'>,
  pack: MixedPackPayload,
  slotIndex: number,
): MixedPackSlotCheck {
  if (pack.resolved) return { ok: false, reason: '该混搭包已完成选择' };
  const slot = pack.slots.find((s) => s.slotIndex === slotIndex);
  if (!slot) return { ok: false, reason: '无效的卡包槽位' };
  if (slot.kind === 'card') return { ok: true, mode: 'card' };

  const def = MEMBER_BY_ID.get(slot.memberDefId);
  if (!def) return { ok: false, reason: '未知角色定义' };
  const dup = state.members.find((m) => m.defId === slot.memberDefId);
  if (dup) {
    if (def.rarity === 'N') return { ok: false, reason: '已在队中（N 卡锁死 1★ 不可升星）' };
    // V5.2 D-038：未满星同名 +1 升星点，已满 3★ 同名入队改为永久 +4 能力值
    return { ok: true, mode: 'member_star_up' };
  }
  return state.members.length < 5 ? { ok: true, mode: 'member_add' } : { ok: true, mode: 'member_replace' };
}

export interface PickMixedPackResult {
  ok: boolean;
  reason?: string;
  mode?: 'card' | 'member_add' | 'member_star_up' | 'member_replace';
  pickedCardId?: string;
  pickedMemberDefId?: string;
  summary?: string;
}

/** 从混搭包中强互斥选取 1 格（1 名角色或 1 张卡牌），放弃其余全部且 0 回收金 */
export function pickMixedPackSlot(
  run: RunController,
  pack: MixedPackPayload,
  slotIndex: number,
  opts?: { replaceSlotIndex?: number; origin?: RunCardOrigin; nodeKind?: RunNodeKind },
): PickMixedPackResult {
  if (!pack.opened) return { ok: false, reason: '请先拆开混搭卡包' };
  const check = inspectMixedPackSlot(run.state, pack, slotIndex);
  if (!check.ok) return { ok: false, reason: check.reason };
  const slot = pack.slots.find((s) => s.slotIndex === slotIndex)!;
  const packName = MIXED_PACK_LABELS[pack.tier];

  if (slot.kind === 'card') {
    const def = CARD_BY_ID.get(slot.cardId);
    if (!def) return { ok: false, reason: '未知卡牌定义' };
    run.addCardToDeck(slot.cardId, {
      origin: opts?.origin ?? 'reward',
      acquiredFloor: run.state.floor,
      craft: slot.craft,
      permRetain: slot.craft === 'emboss' && !def.retain ? true : undefined,
    });
    const summary = `收入卡牌【${def.name}】`;
    pack.resolved = true;
    pack.pickedSlotIndex = slotIndex;
    pack.resultSummary = summary;
    recordHistoryNote(run.state, `拆封${packName}：${summary}`, opts?.nodeKind);
    return { ok: true, mode: 'card', pickedCardId: slot.cardId, summary };
  }

  const newDef = MEMBER_BY_ID.get(slot.memberDefId)!;
  if (check.mode === 'member_star_up') {
    const res = addMemberStarPoints(run, slot.memberDefId, 1, `${packName}同名招募`);
    if (!res.ok) return { ok: false, reason: res.reason };
    const summary = res.maxStarScoreBonus
      ? `${newDef.name}（3★）同名强化，永久能力值 +${res.maxStarScoreBonus}！`
      : res.promoted
        ? `${newDef.name} 同名突破至 ${res.newStar}★！`
        : `${newDef.name} 升星进度 +1（${res.starPoints}/${getRequiredPointsForNextStar(res.newStar ?? 1)}）`;
    pack.resolved = true;
    pack.pickedSlotIndex = slotIndex;
    pack.resultSummary = summary;
    return { ok: true, mode: 'member_star_up', pickedMemberDefId: slot.memberDefId, summary };
  }

  if (check.mode === 'member_add') {
    const usedSlots = new Set(run.state.members.map((m) => m.slotIndex));
    const slotIdx = !usedSlots.has(2) ? 2 : [0, 1, 2, 3, 4].find((s) => !usedSlots.has(s)) ?? run.state.members.length;
    const entry: RunMemberState = { defId: slot.memberDefId, level: 1, star: 1, starPoints: 0, slotIndex: slotIdx };
    run.state.members.push(entry);
    run.state.members.sort((a, b) => a.slotIndex - b.slotIndex);
    run.addCardToDeck(getMemberBoundCardId(newDef, 1), {
      origin: newDef.rarity === 'N' ? 'member_tool' : 'member_signature',
      acquiredFloor: run.state.floor,
    });
    const summary = `${newDef.name}（${newDef.rarity} · 1★）加入乐队`;
    pack.resolved = true;
    pack.pickedSlotIndex = slotIndex;
    pack.resultSummary = summary;
    recordHistoryNote(run.state, `拆封${packName}：${summary}`, opts?.nodeKind);
    return { ok: true, mode: 'member_add', pickedMemberDefId: slot.memberDefId, summary };
  }

  const rep = opts?.replaceSlotIndex;
  if (typeof rep !== 'number' || rep < 0 || rep > 4) {
    return { ok: false, reason: '队伍已满 5 人，请选择要替换离队的站位' };
  }
  const oldIdx = run.state.members.findIndex((m) => m.slotIndex === rep);
  if (oldIdx < 0) return { ok: false, reason: '指定的替换站位无效' };
  const oldMember = run.state.members[oldIdx]!;
  const oldDef = MEMBER_BY_ID.get(oldMember.defId);
  if (oldDef) run.removeCardsByDefIds(getMemberAllBoundCardIds(oldDef));
  run.state.members[oldIdx] = { defId: slot.memberDefId, level: 1, star: 1, starPoints: 0, slotIndex: rep };
  run.state.members.sort((a, b) => a.slotIndex - b.slotIndex);
  run.addCardToDeck(getMemberBoundCardId(newDef, 1), {
    origin: newDef.rarity === 'N' ? 'member_tool' : 'member_signature',
    acquiredFloor: run.state.floor,
  });
  const summary = `${newDef.name}（${newDef.rarity}）无偿替换 ${oldDef?.name ?? oldMember.defId}`;
  pack.resolved = true;
  pack.pickedSlotIndex = slotIndex;
  pack.replacedSlotIndex = rep;
  pack.resultSummary = summary;
  recordHistoryNote(run.state, `拆封${packName}：${summary}`, opts?.nodeKind);
  return { ok: true, mode: 'member_replace', pickedMemberDefId: slot.memberDefId, summary };
}

/** 放弃整包混搭卡包（默认 0 金；持有【周边盲盒指南】全弃得 +12 金） */
export function abandonMixedPack(
  run: RunController,
  pack: MixedPackPayload,
  nodeKind?: RunNodeKind,
): { ok: boolean; reason?: string; goldGained: number } {
  if (!pack.opened) return { ok: false, reason: '请先拆开混搭卡包', goldGained: 0 };
  if (pack.resolved) return { ok: false, reason: '该混搭包已完成处理', goldGained: 0 };

  const bonusGold = getRelicPackAbandonBonusGold(run.state.relicIds);
  if (bonusGold > 0) run.addGold(bonusGold);
  pack.resolved = true;
  pack.abandoned = true;
  pack.abandonBonusGold = bonusGold;
  pack.resultSummary = bonusGold > 0 ? `放弃整包（周边盲盒指南 +${bonusGold} 金）` : '放弃整包（0 回收金）';
  recordHistoryNote(
    run.state,
    bonusGold > 0 ? `放弃混搭卡包：盲盒指南补助 +${bonusGold} 金` : '放弃混搭卡包（0 回收金）',
    nodeKind,
  );
  return { ok: true, goldGained: bonusGold };
}
