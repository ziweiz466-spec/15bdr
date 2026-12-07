/**
 * 战后卡包交互动作（V5.1 5 选 1 混搭卡包 + 旧版通用/角色包兼容层）
 * 从 reward.ts 拆分，严守 350 行红线。
 */
import { CARD_BY_ID } from '../content/catalog';
import { confirmCardPackAllocation, openCardPack, recycleAllPackCards, setPackCardDecision } from './card-pack';
import { abandonCharPack, openCharPack, recruitMemberFromCharPack, type RecruitMemberResult } from './char-pack';
import {
  abandonMixedPack,
  openMixedPack,
  pickMixedPackSlot,
  type PickMixedPackResult,
} from './mixed-pack';
import type { RunController } from './run-state';
import type { BattleRewardPayload, RunState } from './run-types';

function activeReward(state: RunState): BattleRewardPayload | null {
  return state.phase === 'reward' ? (state.currentRoom?.reward ?? null) : null;
}

export function openRewardMixedPack(run: RunController): { ok: boolean } {
  const reward = activeReward(run.state);
  if (!reward?.mixedPack || !openMixedPack(reward.mixedPack)) return { ok: false };
  run.saveCheckpoint('OPEN_REWARD_MIXED_PACK');
  return { ok: true };
}

export function pickRewardMixedPackSlot(
  run: RunController,
  slotIndex: number,
  replaceSlotIndex?: number,
): PickMixedPackResult {
  const reward = activeReward(run.state);
  if (!reward?.mixedPack) return { ok: false, reason: '当前没有待拆混搭卡包' };
  const res = pickMixedPackSlot(run, reward.mixedPack, slotIndex, {
    replaceSlotIndex,
    origin: 'reward',
    nodeKind: reward.nodeKind,
  });
  if (res.ok) {
    reward.pickedCardId = res.pickedCardId ?? null;
    if (run.state.currentRoom) run.state.currentRoom.rewardClaimedCard = true;
    run.saveCheckpoint('PICK_REWARD_MIXED_PACK');
  }
  return res;
}

export function abandonRewardMixedPack(run: RunController): { ok: boolean; reason?: string; goldGained: number } {
  const reward = activeReward(run.state);
  if (!reward?.mixedPack) return { ok: false, reason: '当前没有待拆混搭卡包', goldGained: 0 };
  const res = abandonMixedPack(run, reward.mixedPack, reward.nodeKind);
  if (res.ok) {
    reward.skippedCard = true;
    if (run.state.currentRoom) run.state.currentRoom.rewardClaimedCard = true;
    run.saveCheckpoint('ABANDON_REWARD_MIXED_PACK');
  }
  return res;
}

export function openRewardPack(run: RunController): { ok: boolean } {
  const reward = activeReward(run.state);
  if (reward?.mixedPack) return openRewardMixedPack(run);
  if (!reward?.pack || !openCardPack(reward.pack)) return { ok: false };
  run.saveCheckpoint('OPEN_REWARD_PACK');
  return { ok: true };
}

export function decideRewardPackCard(run: RunController, slotIndex: number, decision: 'keep' | 'recycle'): { ok: boolean } {
  const reward = activeReward(run.state);
  if (!reward?.pack || !setPackCardDecision(reward.pack, slotIndex, decision)) return { ok: false };
  run.saveCheckpoint('DECIDE_REWARD_PACK_CARD');
  return { ok: true };
}

export function recycleAllRewardPackCards(run: RunController): { ok: boolean } {
  const reward = activeReward(run.state);
  if (!reward?.pack || !recycleAllPackCards(reward.pack)) return { ok: false };
  run.saveCheckpoint('RECYCLE_ALL_REWARD_PACK');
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
  run.saveCheckpoint('OPEN_REWARD_CHAR_PACK');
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
    const res = pickRewardMixedPackSlot(run, slot.slotIndex);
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
