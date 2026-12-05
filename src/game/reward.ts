/**
 * 战后奖励结算纯逻辑（D-026 升级：3 档 TCG 卡包、逐卡入库/回收、MVP 与单页战利品）
 * 严禁依赖 DOM 或浏览器 API；所有操作幂等并自动写入房间级存档。
 */
import { CARD_BY_ID, ENEMY_BY_ID, PHASE1_CARDS } from '../content/catalog';
import type { CardDef } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import { resolveRunBattleEnemy } from './battle-scaling';
import {
  confirmCardPackAllocation,
  generateCardPack,
  openCardPack,
  recycleAllPackCards,
  resolvePackTierForNode,
  setPackCardDecision,
} from './card-pack';
import { isEliteKind } from './map-config';
import { getRelicPostBattleGoldBonus, getRelicRemainingTurnGoldBonus, rollBattleRewardRelic } from './relics';
import { getGeneralRewardPool, getUnlockedExclusivePool } from './reward-pool';
import { recordHistoryBattleOutcome, recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type { BattleMvpSummary, BattleRewardPayload, RunNodeKind, RunState } from './run-types';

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

export interface BattleVictoryInput {
  nodeKind?: RunNodeKind;
  enemyId?: string;
  turnsUsed: number;
  maxTurns?: number;
  scoreEarned?: number;
  targetScore?: number;
  mvp?: BattleMvpSummary;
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

/** 确定性生成战后奖励载荷（金币 + 排练点 + 精英/Boss遗物 + 3档TCG卡包 + MVP） */
export function generateBattleReward(
  state: Pick<RunState, 'members' | 'currentRoom'> & Partial<Pick<RunState, 'relicIds' | 'act' | 'rarePityBonus'>>,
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
  const packTier = resolvePackTierForNode(nodeKind);
  const pack = generateCardPack(state, packTier, rng, { cardPool, isBattleReward: true });

  return {
    nodeKind,
    enemyId,
    enemyName: enemyDef?.name ?? enemyId,
    turnsUsed,
    maxTurns,
    remainingTurns,
    scoreEarned: input.scoreEarned,
    targetScore: input.targetScore ?? enemyDef?.targetScore,
    mvp: input.mvp,
    baseGold,
    turnBonusGold,
    relicBonusGold,
    totalGold,
    rehearsalPoints,
    goldClaimed: false,
    rehearsalClaimed: rehearsalPoints <= 0,
    relicId,
    relicClaimed: !relicId,
    pack,
    cardOptions: pack.cards,
    pickedCardId: null,
    skippedCard: false,
    isBossVictory: nodeKind === 'boss',
  };
}

export function enterBattleReward(
  run: RunController,
  input: BattleVictoryInput,
  cardPool: readonly CardDef[] = PHASE1_CARDS,
): BattleRewardPayload {
  const prevRoom = run.state.currentRoom;
  const enemyResolved = resolveRunBattleEnemy(run.state);
  const reward = generateBattleReward(
    run.state,
    { ...input, targetScore: input.targetScore ?? enemyResolved.targetScore },
    run.rng.stream('reward'),
    cardPool,
  );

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

export function claimRewardGold(run: RunController): { ok: boolean; amount: number } {
  const reward = getActiveReward(run.state);
  if (!reward || reward.goldClaimed) return { ok: false, amount: 0 };
  reward.goldClaimed = true;
  run.addGold(reward.totalGold);
  run.saveCheckpoint('CLAIM_REWARD_GOLD');
  return { ok: true, amount: reward.totalGold };
}

export function claimRewardRehearsal(run: RunController): { ok: boolean; amount: number } {
  const reward = getActiveReward(run.state);
  if (!reward || reward.rehearsalClaimed || reward.rehearsalPoints <= 0) return { ok: false, amount: 0 };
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

/** 撕开战后卡包 */
export function openRewardPack(run: RunController): { ok: boolean } {
  const reward = getActiveReward(run.state);
  if (!reward?.pack || !openCardPack(reward.pack)) return { ok: false };
  run.saveCheckpoint('OPEN_REWARD_PACK');
  return { ok: true };
}

/** 切换战后卡包内单张卡牌的「收入卡组 / 回收换金」状态 */
export function decideRewardPackCard(
  run: RunController,
  slotIndex: number,
  decision: 'keep' | 'recycle',
): { ok: boolean } {
  const reward = getActiveReward(run.state);
  if (!reward?.pack || !setPackCardDecision(reward.pack, slotIndex, decision)) return { ok: false };
  run.saveCheckpoint('DECIDE_REWARD_PACK_CARD');
  return { ok: true };
}

/** 一键全部回收战后卡包卡牌 */
export function recycleAllRewardPackCards(run: RunController): { ok: boolean } {
  const reward = getActiveReward(run.state);
  if (!reward?.pack || !recycleAllPackCards(reward.pack)) return { ok: false };
  run.saveCheckpoint('RECYCLE_ALL_REWARD_PACK');
  return { ok: true };
}

/** 确认结算战后卡包分配（入库 + 回收金币） */
export function confirmRewardPack(run: RunController): { ok: boolean; reason?: string; keptCount: number; recycledGold: number } {
  const reward = getActiveReward(run.state);
  if (!reward?.pack) return { ok: false, reason: '当前没有战后卡包', keptCount: 0, recycledGold: 0 };
  const res = confirmCardPackAllocation(run, reward.pack, 'reward', reward.nodeKind);
  if (!res.ok) return res;
  reward.pickedCardId = reward.pack.keptCardIds[0] ?? null;
  reward.skippedCard = reward.pack.keptCardIds.length === 0;
  if (run.state.currentRoom) run.state.currentRoom.rewardClaimedCard = true;
  run.saveCheckpoint('CONFIRM_REWARD_PACK');
  return res;
}

function finishCardChoice(run: RunController, reward: BattleRewardPayload, pickedCardId: string | null): void {
  if (pickedCardId) {
    const opt = reward.cardOptions.find((o) => o.cardId === pickedCardId);
    run.addCardToDeck(pickedCardId, { origin: 'reward', acquiredFloor: run.state.floor, craft: opt?.craft });
    reward.pickedCardId = pickedCardId;
    if (reward.pack) {
      reward.pack.opened = true;
      reward.pack.confirmed = true;
      reward.pack.keptCardIds = [pickedCardId];
    }
    const name = CARD_BY_ID.get(pickedCardId)?.name ?? pickedCardId;
    recordHistoryNote(run.state, `战后选卡【${name}】`, reward.nodeKind);
  } else {
    reward.skippedCard = true;
    if (reward.pack) {
      reward.pack.opened = true;
      reward.pack.confirmed = true;
    }
    recordHistoryNote(run.state, '跳过战后三选一', reward.nodeKind);
  }
  if (run.state.currentRoom) run.state.currentRoom.rewardClaimedCard = true;
  run.saveCheckpoint(pickedCardId ? 'PICK_REWARD_CARD' : 'SKIP_REWARD_CARD');
}

export function pickRewardCard(run: RunController, cardId: string): { ok: boolean; reason?: string } {
  const reward = getActiveReward(run.state);
  if (!reward) return { ok: false, reason: '当前不在战后奖励阶段' };
  if (reward.pickedCardId || reward.skippedCard || reward.pack?.confirmed) return { ok: false, reason: '本场战后选卡已完成' };
  if (!reward.cardOptions.some((opt) => opt.cardId === cardId)) return { ok: false, reason: '无效的战后选卡目标' };
  finishCardChoice(run, reward, cardId);
  return { ok: true };
}

export function skipRewardCard(run: RunController): { ok: boolean; reason?: string } {
  const reward = getActiveReward(run.state);
  if (!reward) return { ok: false, reason: '当前不在战后奖励阶段' };
  if (reward.pickedCardId || reward.skippedCard || reward.pack?.confirmed) return { ok: false, reason: '本场战后选卡已完成' };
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
      if (!reward.goldClaimed) { reward.goldClaimed = true; run.addGold(reward.totalGold); }
      if (!reward.rehearsalClaimed && reward.rehearsalPoints > 0) { reward.rehearsalClaimed = true; run.addRehearsalPoints(reward.rehearsalPoints); }
      if (reward.relicId && !reward.relicClaimed) { reward.relicClaimed = true; run.addRelic(reward.relicId); }
      syncHistorySnapshot(state);
    },
  });
  return nextPhase;
}
