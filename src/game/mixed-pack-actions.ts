/**
 * V5.2 1+3 混搭包与商店角色卡包最终确认结算动作（原子预检 + 满 5 人替换 + 回收换金 + 冷落记录）
 * 槽位检视与单向回收拆至 ./mixed-pack-inspect.ts，严守 350 行红线。
 */
import {
  CARD_BY_ID,
  getMemberAllBoundCardIds,
  getMemberBoundCardId,
  MEMBER_BY_ID,
} from '../content/catalog';
import {
  addMemberStarPoints,
  getMemberRecycleGold,
  getRequiredPointsForNextStar,
  markMemberShunned,
} from './member-roster';
import {
  getSlotRecycleGold,
  inspectMixedPackSlot,
  openMixedPack,
  previewMixedPack,
  recycleMixedPackSlot,
  type MixedPackPreview,
  type MixedPackSlotCheck,
  type RecycleMixedPackSlotResult,
} from './mixed-pack-inspect';
import { MIXED_PACK_TIER_META, type MixedPackPayload } from './mixed-pack-types';
import { getRelicPackAbandonBonusGold } from './relic-helpers';
import { recordHistoryNote } from './run-history';
import type { RunController } from './run-state';
import type { RunCardOrigin, RunMemberState, RunNodeKind } from './run-types';

export {
  getSlotRecycleGold,
  inspectMixedPackSlot,
  openMixedPack,
  previewMixedPack,
  recycleMixedPackSlot,
  type MixedPackPreview,
  type MixedPackSlotCheck,
  type RecycleMixedPackSlotResult,
};

export interface ConfirmMixedPackOptions {
  replaceMemberId?: string;
  replaceSlotIndex?: number;
  origin?: RunCardOrigin;
  nodeKind?: RunNodeKind;
}

export interface ConfirmMixedPackResult {
  ok: boolean;
  reason?: string;
  needsReplacement?: boolean;
  pendingMemberDefId?: string;
  keptCardIds: string[];
  keptMemberDefId?: string | null;
  memberMode?: 'added' | 'star_up' | 'max_star_bonus' | 'replaced' | 'duplicate_n_skipped';
  replacedMemberDefId?: string | null;
  recycledGold: number;
  replaceRecycleGold: number;
  abandonBonusGold: number;
  totalGoldGained: number;
  summary?: string;
}

function emptyConfirmFail(extra: Partial<ConfirmMixedPackResult>): ConfirmMixedPackResult {
  return {
    ok: false,
    keptCardIds: [],
    recycledGold: 0,
    replaceRecycleGold: 0,
    abandonBonusGold: 0,
    totalGoldGained: 0,
    ...extra,
  };
}

/**
 * 最终确认领取混搭包 / 角色卡包（原子校验：满 5 人替换未指定目标时零改动返回 needsReplacement=true）：
 * - 结算所有 kept 卡牌入库；
 * - 结算 kept 角色入队 / 同名升星 / 3★ 重复 +4 永久能力值 / 替换旧队友（移出旧绑定牌、非 N 计入冷落池、发放旧队友回收金）；
 * - 结算所有 recycled 槽位回收金（非 N 角色槽被回收时计入冷落池）与全回收遗物补助。
 */
export function confirmMixedPack(
  run: RunController,
  pack: MixedPackPayload,
  replaceTarget?: string | ConfirmMixedPackOptions,
  extraOpts?: ConfirmMixedPackOptions,
): ConfirmMixedPackResult {
  if (!pack.opened) return emptyConfirmFail({ reason: '请先拆开卡包' });
  if (pack.resolved) return emptyConfirmFail({ reason: '该卡包已完成结算' });

  const opts: ConfirmMixedPackOptions =
    typeof replaceTarget === 'string'
      ? { ...extraOpts, replaceMemberId: replaceTarget }
      : { ...(replaceTarget ?? {}), ...(extraOpts ?? {}) };

  // 1) 原子预检：若存在需替换入队的 kept 角色且队伍已满 5 人，必须提供合法替换目标，否则零改动返回
  let resolvedReplaceIdx = -1;
  for (const slot of pack.slots) {
    if (slot.kind !== 'member' || (slot.state ?? 'kept') === 'recycled') continue;
    const def = MEMBER_BY_ID.get(slot.memberDefId);
    if (!def) return emptyConfirmFail({ reason: '未知角色定义' });
    const dup = run.state.members.find((m) => m.defId === slot.memberDefId);
    if (!dup && run.state.members.length >= 5) {
      if (typeof opts.replaceMemberId === 'string' && opts.replaceMemberId.length > 0) {
        resolvedReplaceIdx = run.state.members.findIndex((m) => m.defId === opts.replaceMemberId);
      } else if (typeof opts.replaceSlotIndex === 'number' && opts.replaceSlotIndex >= 0 && opts.replaceSlotIndex <= 4) {
        resolvedReplaceIdx = run.state.members.findIndex((m) => m.slotIndex === opts.replaceSlotIndex);
      }
      if (resolvedReplaceIdx < 0) {
        return emptyConfirmFail({
          needsReplacement: true,
          pendingMemberDefId: slot.memberDefId,
          reason: '队伍已满 5 人，请选择要替换离队的队友',
        });
      }
    }
  }

  const ownedRelics = run.state.relicIds;
  const packName = MIXED_PACK_TIER_META[pack.tier].name;
  const keptCardIds: string[] = [];
  let keptMemberDefId: string | null = null;
  let memberMode: ConfirmMixedPackResult['memberMode'];
  let replacedMemberDefId: string | null = null;
  let recycledGold = 0;
  let replaceRecycleGold = 0;
  const notes: string[] = [];

  for (const slot of pack.slots) {
    const slotState = slot.state ?? 'kept';
    slot.state = slotState;
    const slotGold = getSlotRecycleGold(slot, ownedRelics);
    slot.recycleGold = slotGold;

    if (slot.kind === 'card') {
      if (slotState === 'recycled') {
        recycledGold += slotGold;
      } else {
        const def = CARD_BY_ID.get(slot.cardId);
        if (!def) continue;
        run.addCardToDeck(slot.cardId, {
          origin: opts.origin ?? 'reward',
          acquiredFloor: run.state.floor,
          craft: slot.craft,
          permRetain: slot.craft === 'emboss' && !def.retain ? true : undefined,
        });
        keptCardIds.push(slot.cardId);
      }
      continue;
    }

    if (slotState === 'recycled') {
      recycledGold += slotGold;
      if (slot.rarity !== 'N') markMemberShunned(run.state, slot.memberDefId);
      continue;
    }

    const newDef = MEMBER_BY_ID.get(slot.memberDefId)!;
    const dup = run.state.members.find((m) => m.defId === slot.memberDefId);
    if (dup) {
      if (newDef.rarity === 'N') {
        memberMode = 'duplicate_n_skipped';
        notes.push(`${newDef.name}已在队中（N 卡锁死 1★）`);
      } else {
        keptMemberDefId = slot.memberDefId;
        const res = addMemberStarPoints(run, slot.memberDefId, 1, `${packName}同名招募`);
        if (res.maxStarScoreBonus) {
          memberMode = 'max_star_bonus';
          notes.push(`${newDef.name}（3★）永久能力值 +${res.maxStarScoreBonus}`);
        } else {
          memberMode = 'star_up';
          notes.push(
            res.promoted
              ? `${newDef.name}升至 ${res.newStar}★`
              : `${newDef.name}升星 +1（${res.starPoints}/${getRequiredPointsForNextStar(res.newStar ?? 1)}）`,
          );
        }
      }
    } else if (run.state.members.length < 5) {
      keptMemberDefId = slot.memberDefId;
      memberMode = 'added';
      const usedSlots = new Set(run.state.members.map((m) => m.slotIndex));
      const slotIdx = !usedSlots.has(2) ? 2 : [0, 1, 2, 3, 4].find((s) => !usedSlots.has(s)) ?? run.state.members.length;
      const entry: RunMemberState = { defId: slot.memberDefId, level: 1, star: 1, starPoints: 0, slotIndex: slotIdx };
      run.state.members.push(entry);
      run.state.members.sort((a, b) => a.slotIndex - b.slotIndex);
      run.addCardToDeck(getMemberBoundCardId(newDef, 1), {
        origin: newDef.rarity === 'N' ? 'member_tool' : 'member_signature',
        acquiredFloor: run.state.floor,
      });
      notes.push(`${newDef.name}入队`);
    } else {
      keptMemberDefId = slot.memberDefId;
      memberMode = 'replaced';
      const oldMember = run.state.members[resolvedReplaceIdx]!;
      const oldDef = MEMBER_BY_ID.get(oldMember.defId);
      replacedMemberDefId = oldMember.defId;
      if (oldDef) {
        run.removeCardsByDefIds(getMemberAllBoundCardIds(oldDef));
        if (oldDef.rarity !== 'N') markMemberShunned(run.state, oldMember.defId);
        replaceRecycleGold += getMemberRecycleGold(oldDef.rarity);
      }
      run.state.members[resolvedReplaceIdx] = {
        defId: slot.memberDefId,
        level: 1,
        star: 1,
        starPoints: 0,
        slotIndex: oldMember.slotIndex,
      };
      run.state.members.sort((a, b) => a.slotIndex - b.slotIndex);
      run.addCardToDeck(getMemberBoundCardId(newDef, 1), {
        origin: newDef.rarity === 'N' ? 'member_tool' : 'member_signature',
        acquiredFloor: run.state.floor,
      });
      pack.replacedSlotIndex = oldMember.slotIndex;
      pack.replacedMemberDefId = oldMember.defId;
      notes.push(`${newDef.name}替换 ${oldDef?.name ?? oldMember.defId}`);
    }
  }

  const allRecycled = pack.slots.length > 0 && pack.slots.every((s) => s.state === 'recycled');
  const abandonBonusGold = allRecycled && pack.tier !== 'character' ? getRelicPackAbandonBonusGold(ownedRelics) : 0;
  const totalGoldGained = recycledGold + replaceRecycleGold + abandonBonusGold;
  if (totalGoldGained > 0) run.addGold(totalGoldGained);

  if (keptCardIds.length > 0) notes.unshift(`收入 ${keptCardIds.length} 张卡`);
  if (totalGoldGained > 0) notes.push(`回收 +${totalGoldGained} 金`);
  const summary = notes.length > 0 ? notes.join(' · ') : '已完成领取';

  pack.resolved = true;
  pack.keptCardIds = keptCardIds;
  pack.keptMemberDefId = keptMemberDefId;
  pack.recycledGoldTotal = totalGoldGained;
  pack.abandonBonusGold = abandonBonusGold;
  pack.abandoned = allRecycled;
  pack.resultSummary = summary;
  recordHistoryNote(run.state, `拆封${packName}：${summary}`, opts.nodeKind);

  return {
    ok: true,
    keptCardIds,
    keptMemberDefId,
    memberMode,
    replacedMemberDefId,
    recycledGold,
    replaceRecycleGold,
    abandonBonusGold,
    totalGoldGained,
    summary,
  };
}

/** 一键全部回收并确认结算（所有剩余 kept 槽单向置为 recycled 并结算回收金与冷落记录） */
export function abandonMixedPack(
  run: RunController,
  pack: MixedPackPayload,
  nodeKind?: RunNodeKind,
): { ok: boolean; reason?: string; goldGained: number } {
  if (!pack.opened) return { ok: false, reason: '请先拆开卡包', goldGained: 0 };
  if (pack.resolved) return { ok: false, reason: '该卡包已完成结算', goldGained: 0 };
  for (const slot of pack.slots) {
    if ((slot.state ?? 'kept') === 'kept') {
      recycleMixedPackSlot(pack, slot.slotIndex, run.state.relicIds);
    }
  }
  const res = confirmMixedPack(run, pack, { nodeKind });
  return { ok: res.ok, reason: res.reason, goldGained: res.totalGoldGained };
}
