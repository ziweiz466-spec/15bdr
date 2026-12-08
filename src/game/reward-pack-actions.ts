/**
 * 战后卡包交互动作（V5.2 1+3 默认全收/单向回收混搭包 + 旧版通用/角色包兼容层）
 * SL 保护（D-038）：openRewardMixedPack / recycleRewardMixedPackSlot 绝不落盘，仅在 confirmRewardMixedPack 完成后落盘。
 */
import { CARD_BY_ID } from '../content/catalog';
import { confirmCardPackAllocation, openCardPack, recycleAllPackCards, setPackCardDecision } from './card-pack';
import { abandonCharPack, openCharPack, recruitMemberFromCharPack, type RecruitMemberResult } from './char-pack';
import {
  abandonMixedPack,
  confirmMixedPack,
  openMixedPack,
  recycleMixedPackSlot,
  type ConfirmMixedPackOptions,
  type ConfirmMixedPackResult,
  type RecycleMixedPackSlotResult,
} from './mixed-pack';
import type { RunController } from './run-state';
import type { BattleRewardPayload, RunState } from './run-types';

function activeReward(state: RunState): BattleRewardPayload | null {
  return state.phase === 'reward' ? (state.currentRoom?.reward ?? null) : null;
}

/** 撕开战后混搭包（不落盘存档，支持刷新 SL 恢复至未拆包状态） */
export function openRewardMixedPack(run: RunController): { ok: boolean } {
  const reward = activeReward(run.state);
  if (!reward?.mixedPack || !openMixedPack(reward.mixedPack)) return { ok: false };
  return { ok: true };
}

/** 战后混搭包内单向回收指定槽位（不落盘存档） */
export function recycleRewardMixedPackSlot(run: RunController, slotIndex: number): RecycleMixedPackSlotResult {
  const reward = activeReward(run.state);
  if (!reward?.mixedPack) return { ok: false, reason: '当前没有待结算混搭卡包', recycleGold: 0 };
  return recycleMixedPackSlot(reward.mixedPack, slotIndex, run.state.relicIds);
}

/** 战后混搭包最终确认领取并落盘存档 */
export function confirmRewardMixedPack(
  run: RunController,
  replaceTarget?: string | ConfirmMixedPackOptions,
): ConfirmMixedPackResult {
  const reward = activeReward(run.state);
  if (!reward?.mixedPack) {
    return {
      ok: false,
      reason: '当前没有待结算混搭卡包',
      keptCardIds: [],
      recycledGold: 0,
      replaceRecycleGold: 0,
      abandonBonusGold: 0,
      totalGoldGained: 0,
    };
  }
  const res = confirmMixedPack(run, reward.mixedPack, replaceTarget, {
    origin: 'reward',
    nodeKind: reward.nodeKind,
  });
  if (res.ok) {
    reward.pickedCardId = res.keptCardIds[0] ?? null;
    reward.skippedCard = res.keptCardIds.length === 0 && !res.keptMemberDefId;
    if (run.state.currentRoom) run.state.currentRoom.rewardClaimedCard = true;
    run.saveCheckpoint('CONFIRM_REWARD_MIXED_PACK');
  }
  return res;
}

/** 战后混搭包一键全部回收并确认落盘 */
export function abandonRewardMixedPack(run: RunController): { ok: boolean; reason?: string; goldGained: number } {
  const reward = activeReward(run.state);
  if (!reward?.mixedPack) return { ok: false, reason: '当前没有待结算混搭卡包', goldGained: 0 };
  const res = abandonMixedPack(run, reward.mixedPack, reward.nodeKind);
  if (res.ok) {
    reward.skippedCard = true;
    if (run.state.currentRoom) run.state.currentRoom.rewardClaimedCard = true;
    run.saveCheckpoint('CONFIRM_REWARD_MIXED_PACK');
  }
  return res;
}

export function openRewardPack(run: RunController): { ok: boolean } {
  const reward = activeReward(run.state);
  if (reward?.mixedPack) return openRewardMixedPack(run);
  if (!reward?.pack || !openCardPack(reward.pack)) return { ok: false };
  return { ok: true };
}

export function decideRewardPackCard(run: RunController, slotIndex: number, decision: 'keep' | 'recycle'): { ok: boolean } {
  const reward = activeReward(run.state);
  if (!reward?.pack || !setPackCardDecision(reward.pack, slotIndex, decision)) return { ok: false };
  return { ok: true };
}

export function recycleAllRewardPackCards(run: RunController): { ok: boolean } {
  const reward = activeReward(run.state);
  if (!reward?.pack || !recycleAllPackCards(reward.pack)) return { ok: false };
  return { ok: true };
}

export function confirmRewardPack(run: RunController): { ok: boolean; reason?: string; keptCount: number; recycledGold: number } {
  const reward = activeReward(run.state);
  if (!reward?.pack) return { ok: false, reason: '当前没有战后卡包', keptCount: 0, recycledGold: 0 };
  const res = confirmCardPackAllocation(run, reward.pack, 'reward', reward.nodeKind);
  if (!res.ok) return res;
  reward.pickedCardId = reward.pack.keptCardIds[0] ?? null;
  reward.skippedCard = reward.pack.keptCardIds.length === 0;
  if (run.state.currentRoom) run.state.currentRoom.rewardClaimedCard = true;
  run.saveCheckpoint('CONFIRM_REWARD_PACK');
  return res;
}

export function openRewardCharPack(run: RunController): { ok: boolean } {
  const reward = activeReward(run.state);
  if (!reward?.charPack || !openCharPack(reward.charPack)) return { ok: false };
  return { ok: true };
}

export function pickRewardCharPackMember(run: RunController, memberDefId: string, replaceSlotIndex?: number): RecruitMemberResult {
  const reward = activeReward(run.state);
  if (!reward?.charPack) return { ok: false, reason: '当前没有待拆角色卡包', goldGained: 0 };
  const res = recruitMemberFromCharPack(run, reward.charPack, memberDefId, replaceSlotIndex);
  if (res.ok) run.saveCheckpoint('PICK_REWARD_CHAR_PACK');
  return res;
}

export function abandonRewardCharPack(run: RunController): { ok: boolean; reason?: string; goldGained: number } {
  const reward = activeReward(run.state);
  if (!reward?.charPack) return { ok: false, reason: '当前没有待拆角色卡包', goldGained: 0 };
  const res = abandonCharPack(run, reward.charPack);
  if (res.ok) run.saveCheckpoint('ABANDON_REWARD_CHAR_PACK');
  return res;
}

export function pickRewardCard(run: RunController, cardId: string): { ok: boolean; reason?: string } {
  const reward = activeReward(run.state);
  if (!reward) return { ok: false, reason: '当前不在战后奖励阶段' };
  if (reward.mixedPack) {
    if (!reward.mixedPack.opened) openMixedPack(reward.mixedPack);
    const slot = reward.mixedPack.slots.find((s) => s.kind === 'card' && s.cardId === cardId);
    if (!slot) return { ok: false, reason: '无效的战后选卡目标' };
    for (const other of reward.mixedPack.slots) {
      if (other.slotIndex !== slot.slotIndex && (other.state ?? 'kept') === 'kept') {
        recycleMixedPackSlot(reward.mixedPack, other.slotIndex, run.state.relicIds);
      }
    }
    const res = confirmRewardMixedPack(run);
    return { ok: res.ok, reason: res.reason };
  }
  if (reward.pickedCardId || reward.skippedCard || reward.pack?.confirmed) return { ok: false, reason: '本场战后选卡已完成' };
  const opt = reward.cardOptions.find((o) => o.cardId === cardId);
  if (!opt || !CARD_BY_ID.has(cardId)) return { ok: false, reason: '无效的战后选卡目标' };
  run.addCardToDeck(cardId, { origin: 'reward', acquiredFloor: run.state.floor, craft: opt.craft });
  reward.pickedCardId = cardId;
  if (reward.pack) { reward.pack.opened = true; reward.pack.confirmed = true; reward.pack.keptCardIds = [cardId]; }
  if (run.state.currentRoom) run.state.currentRoom.rewardClaimedCard = true;
  run.saveCheckpoint('PICK_REWARD_CARD');
  return { ok: true };
}

export function skipRewardCard(run: RunController): { ok: boolean; reason?: string } {
  const reward = activeReward(run.state);
  if (!reward) return { ok: false, reason: '当前不在战后奖励阶段' };
  if (reward.mixedPack) {
    if (!reward.mixedPack.opened) openMixedPack(reward.mixedPack);
    const res = abandonRewardMixedPack(run);
    return { ok: res.ok, reason: res.reason };
  }
  if (reward.pickedCardId || reward.skippedCard || reward.pack?.confirmed) return { ok: false, reason: '本场战后选卡已完成' };
  reward.skippedCard = true;
  if (reward.pack) { reward.pack.opened = true; reward.pack.confirmed = true; }
  if (run.state.currentRoom) run.state.currentRoom.rewardClaimedCard = true;
  run.saveCheckpoint('SKIP_REWARD_CARD');
  return { ok: true };
}
