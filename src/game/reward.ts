/**
 * 战后奖励结算纯逻辑（P2-1d）
 * - 剩余回合折算金币（15 金币 / 回合）+ 节点基础金币 + 精英/Boss 排练点
 * - 战后【2 + 1】三选一卡池隔离：左 2 永远通用池，右 1 仅 LV2+ 角色专属池（无 LV2+ 或专属池为空时优雅降级为通用池）
 * - 所有领取与选卡操作均幂等并触发房间级自动存档，支持刷新 SL 无损恢复
 */
import { CARD_BY_ID, ENEMY_BY_ID, PHASE1_CARDS } from '../content/catalog';
import type { CardDef } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import { resolveRunBattleEnemy } from './battle-scaling';
import { isEliteKind } from './map-config';
import { getRelicPostBattleGoldBonus, getRelicRemainingTurnGoldBonus, rollBattleRewardRelic } from './relics';
import {
  getGeneralRewardPool,
  getUnlockedExclusivePool,
  pickWeightedUniqueCard,
  type RewardRarity,
} from './reward-pool';
import { recordHistoryBattleOutcome, recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type { BattleRewardPayload, RewardCardOption, RunNodeKind, RunState } from './run-types';

export { getGeneralRewardPool, getUnlockedExclusivePool };

export const GOLD_PER_REMAINING_TURN = 15;
export const DEFAULT_BATTLE_MAX_TURNS = 6;

const BASE_GOLD_BY_NODE: Readonly<Partial<Record<RunNodeKind, number>>> = {
  battle_easy: 25,
  battle_hard: 35,
  elite: 45,
  elite_headliner: 60,
  boss: 80,
};

const RARITY_WEIGHTS: Readonly<Record<'normal' | 'elite' | 'boss', Record<RewardRarity, number>>> = {
  normal: { common: 65, uncommon: 28, rare: 7 },
  elite: { common: 40, uncommon: 40, rare: 20 },
  boss: { common: 20, uncommon: 45, rare: 35 },
};

export interface BattleVictoryInput {
  nodeKind?: RunNodeKind;
  enemyId?: string;
  turnsUsed: number;
  maxTurns?: number;
  scoreEarned?: number;
}

function resolveTier(nodeKind: RunNodeKind): 'normal' | 'elite' | 'boss' {
  if (nodeKind === 'boss') return 'boss';
  if (isEliteKind(nodeKind)) return 'elite';
  return 'normal';
}

export function getBaseGoldForNode(nodeKind: RunNodeKind): number {
  return BASE_GOLD_BY_NODE[nodeKind] ?? 25;
}

export function getRehearsalRewardForNode(nodeKind: RunNodeKind): number {
  if (nodeKind === 'boss') return 2;
  if (isEliteKind(nodeKind)) return 1;
  return 0;
}

/** 确定性生成战后奖励载荷（金币 + 排练点 + 精英/Boss遗物 + 左 2 通用 + 右 1 LV2+ 专属三选一） */
export function generateBattleReward(
  state: Pick<RunState, 'members' | 'currentRoom'> & Partial<Pick<RunState, 'relicIds' | 'act'>>,
  input: BattleVictoryInput,
  rng: SeededRngStream,
  cardPool: readonly CardDef[] = PHASE1_CARDS,
): BattleRewardPayload {
  const nodeKind = input.nodeKind ?? state.currentRoom?.nodeKind ?? 'battle_easy';
  const enemyId = input.enemyId ?? state.currentRoom?.enemyId ?? 'enemy_cold_crowd';
  const enemyDef = ENEMY_BY_ID.get(enemyId);
  const maxTurns = Math.max(1, input.maxTurns ?? enemyDef?.maxTurns ?? DEFAULT_BATTLE_MAX_TURNS);
  const turnsUsed = Math.min(maxTurns, Math.max(1, Math.floor(input.turnsUsed)));
  const remainingTurns = Math.max(0, maxTurns - turnsUsed);

  const ownedRelics = state.relicIds ?? [];
  const baseGold = getBaseGoldForNode(nodeKind);
  const turnBonusGold = remainingTurns * GOLD_PER_REMAINING_TURN;
  const relicBonusGold =
    getRelicPostBattleGoldBonus(ownedRelics) + remainingTurns * getRelicRemainingTurnGoldBonus(ownedRelics);
  const totalGold = baseGold + turnBonusGold + relicBonusGold;
  const rehearsalPoints = getRehearsalRewardForNode(nodeKind);

  const tier = resolveTier(nodeKind);
  const relicId = rollBattleRewardRelic(tier, ownedRelics, state.act ?? 1, rng);
  const weights = RARITY_WEIGHTS[tier];
  const generalPool = getGeneralRewardPool(cardPool);
  const { hasLv2Member, pool: exclusivePool } = getUnlockedExclusivePool(state.members, cardPool);

  const usedIds = new Set<string>();
  const cardOptions: RewardCardOption[] = [];

  // 左侧 2 格：永远仅从通用卡池抽取
  for (const slotIndex of [0, 1] as const) {
    const picked = pickWeightedUniqueCard(generalPool, usedIds, weights, rng);
    if (picked) {
      usedIds.add(picked.id);
      cardOptions.push({ cardId: picked.id, slotIndex, slotKind: 'general' });
    }
  }

  // 右侧第 3 格：优先从已达 LV2+ 的角色专属池抽取；无 LV2+ 或池空时降级通用池
  const exclusivePicked =
    exclusivePool.length > 0 ? pickWeightedUniqueCard(exclusivePool, usedIds, weights, rng) : null;

  if (exclusivePicked) {
    usedIds.add(exclusivePicked.id);
    cardOptions.push({
      cardId: exclusivePicked.id,
      slotIndex: 2,
      slotKind: 'exclusive',
      ownerMemberId: exclusivePicked.ownerMemberId,
    });
  } else {
    const fallback = pickWeightedUniqueCard(generalPool, usedIds, weights, rng);
    if (fallback) {
      usedIds.add(fallback.id);
      cardOptions.push({
        cardId: fallback.id,
        slotIndex: 2,
        slotKind: 'exclusive_fallback',
        fallbackReason: hasLv2Member ? 'empty_exclusive_pool' : 'no_lv2_member',
      });
    }
  }

  return {
    nodeKind,
    enemyId,
    enemyName: enemyDef?.name ?? enemyId,
    turnsUsed,
    maxTurns,
    remainingTurns,
    baseGold,
    turnBonusGold,
    relicBonusGold,
    totalGold,
    rehearsalPoints,
    goldClaimed: false,
    rehearsalClaimed: rehearsalPoints <= 0,
    relicId,
    relicClaimed: !relicId,
    cardOptions,
    pickedCardId: null,
    skippedCard: false,
    isBossVictory: nodeKind === 'boss',
  };
}

/** 战斗胜利后进入 reward 房间，生成奖励、累加统计并立即落盘自动存档 */
export function enterBattleReward(
  run: RunController,
  input: BattleVictoryInput,
  cardPool: readonly CardDef[] = PHASE1_CARDS,
): BattleRewardPayload {
  const prevRoom = run.state.currentRoom;
  const enemyResolved = resolveRunBattleEnemy(run.state);
  const reward = generateBattleReward(run.state, input, run.rng.stream('reward'), cardPool);

  run.transitionTo('reward', {
    room: {
      nodeId: prevRoom?.nodeId,
      nodeKind: reward.nodeKind,
      fromQuestionMark: prevRoom?.fromQuestionMark,
      enemyId: reward.enemyId,
      rewardGold: reward.totalGold,
      rewardCardIds: reward.cardOptions.map((opt) => opt.cardId),
      rewardClaimedCard: false,
      reward,
    },
    mutate: (state) => {
      state.stats.battlesWon += 1;
      if (isEliteKind(reward.nodeKind)) state.stats.elitesWon += 1;
      if (reward.nodeKind === 'boss') state.stats.bossesWon += 1;
      state.stats.turnsUsed += reward.turnsUsed;
      const earned = typeof input.scoreEarned === 'number' && input.scoreEarned > 0 ? Math.floor(input.scoreEarned) : 0;
      if (earned > 0) state.stats.totalScore += earned;
      recordHistoryBattleOutcome(
        state,
        {
          enemyId: reward.enemyId,
          enemyName: reward.enemyName,
          targetScore: enemyResolved.targetScore,
          scoreEarned: earned,
          turnsUsed: reward.turnsUsed,
          maxTurns: reward.maxTurns,
          outcome: 'victory',
        },
        reward.nodeKind,
      );
    },
  });

  return reward;
}

export function getActiveReward(state: RunState): BattleRewardPayload | null {
  if (state.phase !== 'reward') return null;
  return state.currentRoom?.reward ?? null;
}

/** 领取战后金币（幂等，自动落盘存档） */
export function claimRewardGold(run: RunController): { ok: boolean; amount: number } {
  const reward = getActiveReward(run.state);
  if (!reward || reward.goldClaimed) return { ok: false, amount: 0 };
  reward.goldClaimed = true;
  run.addGold(reward.totalGold);
  run.saveCheckpoint('CLAIM_REWARD_GOLD');
  return { ok: true, amount: reward.totalGold };
}

/** 领取战后排练点（精英 +1 / Boss +2，幂等，自动落盘存档） */
export function claimRewardRehearsal(run: RunController): { ok: boolean; amount: number } {
  const reward = getActiveReward(run.state);
  if (!reward || reward.rehearsalClaimed || reward.rehearsalPoints <= 0) {
    return { ok: false, amount: 0 };
  }
  reward.rehearsalClaimed = true;
  run.addRehearsalPoints(reward.rehearsalPoints);
  run.saveCheckpoint('CLAIM_REWARD_REHEARSAL');
  return { ok: true, amount: reward.rehearsalPoints };
}

export function claimRewardRelic(run: RunController): { ok: boolean; relicId: string | null } {
  const reward = getActiveReward(run.state);
  if (!reward || !reward.relicId || reward.relicClaimed) return { ok: false, relicId: null };
  reward.relicClaimed = true;
  run.addRelic(reward.relicId);
  run.saveCheckpoint('CLAIM_REWARD_RELIC');
  return { ok: true, relicId: reward.relicId };
}

function finishCardChoice(run: RunController, reward: BattleRewardPayload, pickedCardId: string | null): void {
  if (pickedCardId) {
    run.addCardToDeck(pickedCardId, { origin: 'reward', acquiredFloor: run.state.floor });
    reward.pickedCardId = pickedCardId;
    const name = CARD_BY_ID.get(pickedCardId)?.name ?? pickedCardId;
    recordHistoryNote(run.state, `战后选卡【${name}】`, reward.nodeKind);
  } else {
    reward.skippedCard = true;
    recordHistoryNote(run.state, '跳过战后三选一', reward.nodeKind);
  }
  if (run.state.currentRoom) run.state.currentRoom.rewardClaimedCard = true;
  run.saveCheckpoint(pickedCardId ? 'PICK_REWARD_CARD' : 'SKIP_REWARD_CARD');
}

export function pickRewardCard(run: RunController, cardId: string): { ok: boolean; reason?: string } {
  const reward = getActiveReward(run.state);
  if (!reward) return { ok: false, reason: '当前不在战后奖励阶段' };
  if (reward.pickedCardId || reward.skippedCard) return { ok: false, reason: '本场战后选卡已完成' };
  if (!reward.cardOptions.some((opt) => opt.cardId === cardId)) return { ok: false, reason: '无效的战后选卡目标' };
  finishCardChoice(run, reward, cardId);
  return { ok: true };
}

export function skipRewardCard(run: RunController): { ok: boolean; reason?: string } {
  const reward = getActiveReward(run.state);
  if (!reward) return { ok: false, reason: '当前不在战后奖励阶段' };
  if (reward.pickedCardId || reward.skippedCard) return { ok: false, reason: '本场战后选卡已完成' };
  finishCardChoice(run, reward, null);
  return { ok: true };
}

export function leaveRewardRoom(run: RunController): 'map' | 'summary' {
  const reward = getActiveReward(run.state);
  const nextPhase: 'map' | 'summary' = reward?.isBossVictory ? 'summary' : 'map';

  run.transitionTo(nextPhase, {
    room: nextPhase === 'summary' ? { outcome: 'victory' } : null,
    mutate: (state) => {
      if (!reward) return;
      if (!reward.goldClaimed) {
        reward.goldClaimed = true;
        run.addGold(reward.totalGold);
      }
      if (!reward.rehearsalClaimed && reward.rehearsalPoints > 0) {
        reward.rehearsalClaimed = true;
        run.addRehearsalPoints(reward.rehearsalPoints);
      }
      if (reward.relicId && !reward.relicClaimed) {
        reward.relicClaimed = true;
        run.addRelic(reward.relicId);
      }
      syncHistorySnapshot(state);
    },
  });

  return nextPhase;
}
