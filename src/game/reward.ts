/**
 * V5.1 战后奖励结算纯逻辑（紧缩底薪/封顶回合奖 + 遗物 + 5 选 1 混搭卡包）
 * 卡包交互动作拆至 ./reward-pack-actions.ts，严守 350 行红线。
 */
import { CARD_BY_ID, ENEMY_BY_ID, PHASE1_CARDS } from '../content/catalog';
import type { CardCraftKind, CardDef } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import { resolveRunBattleEnemy } from './battle-scaling';
import { isEliteKind } from './map-config';
import { generateMixedPack, resolveMixedPackTierForNode } from './mixed-pack';
import {
  getRelicPostBattleGoldBonus,
  getRelicRemainingTurnGoldBonus,
  getRelicRemainingTurnThresholdBonusGold,
  rollBattleRewardRelic,
  rollRelicFromPool,
} from './relics';
import { hasDisablePostBattleGoldRelic } from './relic-hooks-extra';
import { getGeneralRewardPool, getUnlockedExclusivePool, pickWeightedUniqueCard } from './reward-pool';
import { recordHistoryBattleOutcome, recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type { BattleMvpSummary, BattleRewardPayload, RewardCardOption, RunNodeKind, RunState } from './run-types';

export { getGeneralRewardPool, getUnlockedExclusivePool };
export {
  abandonRewardCharPack,
  abandonRewardMixedPack,
  confirmRewardMixedPack,
  confirmRewardPack,
  decideRewardPackCard,
  openRewardCharPack,
  openRewardMixedPack,
  openRewardPack,
  pickRewardCard,
  pickRewardCharPackMember,
  recycleAllRewardPackCards,
  recycleRewardMixedPackSlot,
  skipRewardCard,
} from './reward-pack-actions';

export const GOLD_PER_REMAINING_TURN = 5;
export const MAX_TURN_BONUS_GOLD = 10;
export const DEFAULT_BATTLE_MAX_TURNS = 6;

const BASE_GOLD_BY_NODE: Readonly<Partial<Record<RunNodeKind, number>>> = {
  battle_easy: 20,
  battle_hard: 28,
  elite: 38,
  elite_headliner: 48,
  boss: 60,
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

export function calcRemainingTurnBonusGold(remainingTurns: number): number {
  return Math.min(Math.max(0, Math.floor(remainingTurns)) * GOLD_PER_REMAINING_TURN, MAX_TURN_BONUS_GOLD);
}

function resolveTier(nodeKind: RunNodeKind): 'normal' | 'elite' | 'boss' {
  if (nodeKind === 'boss') return 'boss';
  if (isEliteKind(nodeKind)) return 'elite';
  return 'normal';
}

export function getBaseGoldForNode(nodeKind: RunNodeKind, enemyId?: string): number {
  if (nodeKind === 'battle_easy' && enemyId && ENEMY_BY_ID.get(enemyId)?.pool === 'hard') {
    return 26;
  }
  return BASE_GOLD_BY_NODE[nodeKind] ?? 20;
}

export function getRehearsalRewardForNode(_nodeKind: RunNodeKind): number {
  return 0;
}

/** 确定性生成 V5.1 战后奖励载荷（金币 + 遗物 + 5 选 1 混搭卡包 + 特殊战附加奖励） */
export function generateBattleReward(
  state: Pick<RunState, 'members' | 'currentRoom'> &
    Partial<Pick<RunState, 'relicIds' | 'act' | 'floor' | 'charPity' | 'cardPity' | 'rarePityBonus'>>,
  input: BattleVictoryInput,
  rng: SeededRngStream,
  cardPool: readonly CardDef[] = PHASE1_CARDS,
): BattleRewardPayload {
  const nodeKind = input.nodeKind ?? state.currentRoom?.nodeKind ?? 'battle_easy';
  const enemyId = input.enemyId ?? state.currentRoom?.enemyId ?? 'enemy_act1_nyanpasu';
  const enemyDef = ENEMY_BY_ID.get(enemyId);
  const maxTurns = Math.max(1, input.maxTurns ?? enemyDef?.maxTurns ?? DEFAULT_BATTLE_MAX_TURNS);
  const turnsUsed = Math.min(maxTurns, Math.max(1, Math.floor(input.turnsUsed)));
  const remainingTurns = Math.max(0, maxTurns - turnsUsed);
  const special = state.currentRoom?.specialReward;

  const ownedRelics = state.relicIds ?? [];
  const disableGold = hasDisablePostBattleGoldRelic(ownedRelics);
  const goldMult = special?.goldMultiplier ?? 1;
  const rawBaseGold = getBaseGoldForNode(nodeKind, enemyId) + (special?.bonusGold ?? 0);
  const baseGold = disableGold ? 0 : Math.round(rawBaseGold * goldMult);
  const turnBonusGold = disableGold ? 0 : Math.round(calcRemainingTurnBonusGold(remainingTurns) * goldMult);
  const relicBonusGold = disableGold
    ? 0
    : getRelicPostBattleGoldBonus(ownedRelics) +
      remainingTurns * getRelicRemainingTurnGoldBonus(ownedRelics) +
      getRelicRemainingTurnThresholdBonusGold(ownedRelics, remainingTurns);
  const totalGold = baseGold + turnBonusGold + relicBonusGold;

  const tier = resolveTier(nodeKind);
  let relicId = rollBattleRewardRelic(tier, ownedRelics, state.act ?? 1, rng);
  if (!relicId && special?.bonusRelicPool) {
    relicId =
      rollRelicFromPool(ownedRelics, { act: state.act ?? 1, pools: [special.bonusRelicPool] }, rng)?.id ?? null;
  }
  let bonusRelicId: string | null = null;
  if ((special?.bonusRelicCount ?? 0) >= 2) {
    const exclude = relicId ? [...ownedRelics, relicId] : ownedRelics;
    bonusRelicId =
      rollRelicFromPool(exclude, { act: state.act ?? 1, pools: ['elite', 'common'] }, rng)?.id ?? null;
  }

  const mixedTier =
    special?.bonusMixedPackTier ??
    special?.bonusCardPackTier ??
    resolveMixedPackTierForNode(nodeKind, rng, state.floor ?? 1);
  const isFloor1FirstBattle = (state.floor ?? 0) === 1 && nodeKind === 'battle_easy';
  const mixedPack = generateMixedPack(state, mixedTier, rng, {
    cardPool,
    isBattleReward: true,
    isFloor1FirstBattle,
    guaranteeRoleRarity: special?.guaranteeRoleRarity,
  });

  const cardOptions: RewardCardOption[] = mixedPack.slots
    .filter((s): s is Extract<typeof s, { kind: 'card' }> => s.kind === 'card')
    .map((s, idx) => ({
      cardId: s.cardId,
      slotIndex: idx as 0 | 1 | 2 | 3,
      slotKind: 'general',
      craft: s.craft,
      recycleGold: s.recycleGold ?? 0,
      decision: null,
    }));

  let bonusCraftedCard: BattleRewardPayload['bonusCraftedCard'] = null;
  if (special?.bonusCraftedRareCard) {
    const rareCard = pickWeightedUniqueCard(
      getGeneralRewardPool(cardPool),
      new Set(),
      { common: 0, uncommon: 0, rare: 100 },
      rng,
    );
    if (rareCard) {
      const crafts: CardCraftKind[] = ['foil', 'emboss', 'holo', 'full_art'];
      bonusCraftedCard = { cardId: rareCard.id, craft: rng.pick(crafts), claimed: false };
    }
  }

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
    rehearsalPoints: 0,
    goldClaimed: disableGold,
    rehearsalClaimed: true,
    relicId,
    relicClaimed: !relicId,
    bonusRelicId,
    bonusRelicClaimed: !bonusRelicId,
    mixedPack,
    pack: undefined,
    charPack: null,
    bonusCraftedCard,
    cardOptions,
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
      if (state.blessingId === 'blessing_warmup_mic') {
        state.relicCounters = state.relicCounters ?? {};
        state.relicCounters.warmupBattlesUsed = (state.relicCounters.warmupBattlesUsed ?? 0) + 1;
      }
      if (state.act === 1 && reward.isBossVictory) run.markAct1BossReached();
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
  if (!reward) return { ok: false, relicId: null };
  if (reward.relicId && !reward.relicClaimed) {
    reward.relicClaimed = true;
    run.addRelic(reward.relicId);
    run.saveCheckpoint('CLAIM_REWARD_RELIC');
    return { ok: true, relicId: reward.relicId };
  }
  if (reward.bonusRelicId && !reward.bonusRelicClaimed) {
    reward.bonusRelicClaimed = true;
    run.addRelic(reward.bonusRelicId);
    run.saveCheckpoint('CLAIM_REWARD_RELIC');
    return { ok: true, relicId: reward.bonusRelicId };
  }
  return { ok: false, relicId: null };
}

export function claimRewardBonusCraftedCard(run: RunController): { ok: boolean; cardId: string | null } {
  const reward = getActiveReward(run.state);
  const bonus = reward?.bonusCraftedCard;
  if (!reward || !bonus || bonus.claimed) return { ok: false, cardId: null };
  bonus.claimed = true;
  const def = CARD_BY_ID.get(bonus.cardId);
  run.addCardToDeck(bonus.cardId, {
    origin: 'reward',
    acquiredFloor: run.state.floor,
    craft: bonus.craft,
    permRetain: bonus.craft === 'emboss' && !def?.retain ? true : undefined,
  });
  recordHistoryNote(run.state, `特殊战附加奖励：获得工艺稀有卡【${def?.name ?? bonus.cardId}】`, reward.nodeKind);
  run.saveCheckpoint('CLAIM_REWARD_BONUS_CARD');
  return { ok: true, cardId: bonus.cardId };
}

export function leaveRewardRoom(run: RunController): 'map' | 'summary' {
  const reward = getActiveReward(run.state);
  const advanceNextAct = Boolean(reward?.isBossVictory && run.state.act < 3);
  const nextPhase: 'map' | 'summary' = reward?.isBossVictory && !advanceNextAct ? 'summary' : 'map';
  run.transitionTo(nextPhase, {
    room: nextPhase === 'summary' ? { outcome: 'victory' } : null,
    mutate: (state) => {
      if (reward) {
        if (!reward.goldClaimed) { reward.goldClaimed = true; run.addGold(reward.totalGold); }
        if (reward.relicId && !reward.relicClaimed) { reward.relicClaimed = true; run.addRelic(reward.relicId); }
        if (reward.bonusRelicId && !reward.bonusRelicClaimed) { reward.bonusRelicClaimed = true; run.addRelic(reward.bonusRelicId); }
        if (reward.bonusCraftedCard && !reward.bonusCraftedCard.claimed) {
          reward.bonusCraftedCard.claimed = true;
          run.addCardToDeck(reward.bonusCraftedCard.cardId, { origin: 'reward', acquiredFloor: state.floor, craft: reward.bonusCraftedCard.craft });
        }
      }
      if (advanceNextAct) {
        state.act = (state.act + 1) as 2 | 3;
        state.floor = 0;
        state.map = null;
        state.seenEnemyIds = [];
      }
      syncHistorySnapshot(state);
    },
  });
  return nextPhase;
}
