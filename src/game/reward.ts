/**
 * 战后奖励结算纯逻辑（P2-1d）
 * - 剩余回合折算金币（15 金币 / 回合）+ 节点基础金币 + 精英/Boss 排练点
 * - 战后【2 + 1】三选一卡池隔离：左 2 永远通用池，右 1 仅 LV2+ 角色专属池（无 LV2+ 或专属池为空时优雅降级为通用池）
 * - 所有领取与选卡操作均幂等并触发房间级自动存档，支持刷新 SL 无损恢复
 */
import { ENEMY_BY_ID, PHASE1_CARDS } from '../content/catalog';
import type { CardDef, CardRarity } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import { isEliteKind } from './map-config';
import { getRelicPostBattleGoldBonus, getRelicRemainingTurnGoldBonus, rollBattleRewardRelic } from './relics';
import type { RunController } from './run-state';
import type { BattleRewardPayload, RewardCardOption, RunMemberState, RunNodeKind, RunState } from './run-types';

export const GOLD_PER_REMAINING_TURN = 15;
export const DEFAULT_BATTLE_MAX_TURNS = 6;

const BASE_GOLD_BY_NODE: Readonly<Partial<Record<RunNodeKind, number>>> = {
  battle_easy: 25,
  battle_hard: 35,
  elite: 45,
  elite_headliner: 60,
  boss: 80,
};

type RewardRarity = 'common' | 'uncommon' | 'rare';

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

function isRewardRarity(rarity: CardRarity): rarity is RewardRarity {
  return rarity === 'common' || rarity === 'uncommon' || rarity === 'rare';
}

/** 通用战后掉落池（永不被角色专属卡污染） */
export function getGeneralRewardPool(cards: readonly CardDef[] = PHASE1_CARDS): CardDef[] {
  return cards.filter((card) => !card.ownerMemberId && isRewardRarity(card.rarity));
}

/** 根据队伍当前 LV2+ 成员筛选已解锁的角色专属掉落池 */
export function getUnlockedExclusivePool(
  members: readonly RunMemberState[],
  cards: readonly CardDef[] = PHASE1_CARDS,
): { hasLv2Member: boolean; pool: CardDef[] } {
  const levelByMember = new Map<string, number>();
  let hasLv2Member = false;
  for (const member of members) {
    if (member.level >= 2) {
      hasLv2Member = true;
      levelByMember.set(member.defId, member.level);
    }
  }
  if (!hasLv2Member) {
    return { hasLv2Member: false, pool: [] };
  }

  const pool = cards.filter((card) => {
    if (!card.ownerMemberId || !isRewardRarity(card.rarity)) return false;
    const memberLevel = levelByMember.get(card.ownerMemberId);
    if (!memberLevel) return false;
    const requiredLevel = card.unlockLevel ?? (card.rarity === 'rare' ? 3 : 2);
    return memberLevel >= requiredLevel;
  });

  return { hasLv2Member: true, pool };
}

function pickWeightedUniqueCard(
  pool: readonly CardDef[],
  usedIds: ReadonlySet<string>,
  weights: Readonly<Record<RewardRarity, number>>,
  rng: SeededRngStream,
): CardDef | null {
  const available = pool.filter((card) => !usedIds.has(card.id));
  if (available.length === 0) return null;

  const buckets: Record<RewardRarity, CardDef[]> = {
    common: [],
    uncommon: [],
    rare: [],
  };
  for (const card of available) {
    if (isRewardRarity(card.rarity)) {
      buckets[card.rarity].push(card);
    }
  }

  const activeRarities = (['common', 'uncommon', 'rare'] as const).filter(
    (rarity) => buckets[rarity].length > 0 && weights[rarity] > 0,
  );
  if (activeRarities.length === 0) {
    return rng.pick(available);
  }

  const totalWeight = activeRarities.reduce((sum, r) => sum + weights[r], 0);
  let roll = rng.next() * totalWeight;
  let chosenRarity: RewardRarity = activeRarities[activeRarities.length - 1]!;
  for (const rarity of activeRarities) {
    roll -= weights[rarity];
    if (roll <= 0) {
      chosenRarity = rarity;
      break;
    }
  }

  return rng.pick(buckets[chosenRarity]);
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
  const reward = generateBattleReward(run.state, input, run.rng.stream('reward'), cardPool);

  run.transitionTo('reward', {
    room: {
      nodeId: prevRoom?.nodeId,
      nodeKind: reward.nodeKind,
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
      if (typeof input.scoreEarned === 'number' && input.scoreEarned > 0) {
        state.stats.totalScore += Math.floor(input.scoreEarned);
      }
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
  run.state.rehearsalPoints += reward.rehearsalPoints;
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
  } else {
    reward.skippedCard = true;
  }
  if (run.state.currentRoom) run.state.currentRoom.rewardClaimedCard = true;
  run.saveCheckpoint(pickedCardId ? 'PICK_REWARD_CARD' : 'SKIP_REWARD_CARD');
}

/** 从战后三选一中选 1 张牌加入主牌组（幂等，自动落盘存档） */
export function pickRewardCard(run: RunController, cardId: string): { ok: boolean; reason?: string } {
  const reward = getActiveReward(run.state);
  if (!reward) return { ok: false, reason: '当前不在战后奖励阶段' };
  if (reward.pickedCardId || reward.skippedCard) return { ok: false, reason: '本场战后选卡已完成' };
  if (!reward.cardOptions.some((opt) => opt.cardId === cardId)) return { ok: false, reason: '无效的战后选卡目标' };
  finishCardChoice(run, reward, cardId);
  return { ok: true };
}

/** 跳过战后选卡（不加入任何卡牌，自动落盘存档） */
export function skipRewardCard(run: RunController): { ok: boolean; reason?: string } {
  const reward = getActiveReward(run.state);
  if (!reward) return { ok: false, reason: '当前不在战后奖励阶段' };
  if (reward.pickedCardId || reward.skippedCard) return { ok: false, reason: '本场战后选卡已完成' };
  finishCardChoice(run, reward, null);
  return { ok: true };
}

/** 离开奖励房间：自动补领尚未领取的金币/排练点，随后返回路线图（Boss 胜利则进入战绩结算） */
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
        state.rehearsalPoints += reward.rehearsalPoints;
      }
      if (reward.relicId && !reward.relicClaimed) {
        reward.relicClaimed = true;
        run.addRelic(reward.relicId);
      }
    },
  });

  return nextPhase;
}
