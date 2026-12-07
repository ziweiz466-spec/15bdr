/**
 * V5.0 战后奖励结算纯逻辑（3 档通用卡包 + 角色卡包掉落 + 特殊战附加奖励 + 退场排练点）
 * 严禁依赖 DOM 或浏览器 API；所有操作幂等并自动写入房间级存档。
 */
import { CARD_BY_ID, ENEMY_BY_ID, PHASE1_CARDS } from '../content/catalog';
import type { CardCraftKind, CardDef, CharPackTier } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import { resolveRunBattleEnemy } from './battle-scaling';
import { confirmCardPackAllocation, generateCardPack, openCardPack, recycleAllPackCards, resolvePackTierForNode, setPackCardDecision } from './card-pack';
import { abandonCharPack, generateCharPack, openCharPack, recruitMemberFromCharPack, type RecruitMemberResult } from './char-pack';
import { isEliteKind } from './map-config';
import { getRelicPostBattleGoldBonus, getRelicRemainingTurnGoldBonus, rollBattleRewardRelic, rollRelicFromPool } from './relics';
import { getGeneralRewardPool, getUnlockedExclusivePool, pickWeightedUniqueCard } from './reward-pool';
import { recordHistoryBattleOutcome, recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type { BattleMvpSummary, BattleRewardPayload, RunNodeKind, RunState } from './run-types';

export { getGeneralRewardPool, getUnlockedExclusivePool };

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

export function calcRemainingTurnBonusGold(remainingTurns: number): number {
  return Math.min(Math.max(0, Math.floor(remainingTurns)) * GOLD_PER_REMAINING_TURN, MAX_TURN_BONUS_GOLD);
}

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
  return BASE_GOLD_BY_NODE[nodeKind] ?? 20;
}

/** V5.0 已废除排练点，战后不再发放排练点 */
export function getRehearsalRewardForNode(_nodeKind: RunNodeKind): number {
  return 0;
}

function resolveCharPackDropForBattle(
  nodeKind: RunNodeKind,
  floor: number,
  bonusTier?: CharPackTier,
): { tier: CharPackTier; isBossPack?: boolean } | null {
  if (bonusTier) return { tier: bonusTier, isBossPack: nodeKind === 'boss' };
  if (nodeKind === 'boss') return { tier: 'high', isBossPack: true };
  if (isEliteKind(nodeKind)) return { tier: 'high' };
  if (floor === 1 && nodeKind === 'battle_easy') return { tier: 'normal' };
  return null;
}

/** 确定性生成 V5.0 战后奖励载荷（金币 + 遗物 + 通用卡包 + 角色卡包 + 特殊战附加奖励） */
export function generateBattleReward(
  state: Pick<RunState, 'members' | 'currentRoom'> &
    Partial<Pick<RunState, 'relicIds' | 'act' | 'floor' | 'charPity' | 'cardPity' | 'rarePityBonus'>>,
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
  const special = state.currentRoom?.specialReward;

  const ownedRelics = state.relicIds ?? [];
  const baseGold = getBaseGoldForNode(nodeKind) + (special?.bonusGold ?? 0);
  const turnBonusGold = calcRemainingTurnBonusGold(remainingTurns);
  const relicBonusGold =
    getRelicPostBattleGoldBonus(ownedRelics) + remainingTurns * getRelicRemainingTurnGoldBonus(ownedRelics);
  const totalGold = baseGold + turnBonusGold + relicBonusGold;

  const tier = resolveTier(nodeKind);
  let relicId = rollBattleRewardRelic(tier, ownedRelics, state.act ?? 1, rng);
  if (!relicId && special?.bonusRelicPool) {
    relicId =
      rollRelicFromPool(ownedRelics, { act: state.act ?? 1, pools: [special.bonusRelicPool] }, rng)?.id ?? null;
  }

  const packTier = special?.bonusCardPackTier ?? resolvePackTierForNode(nodeKind);
  const pack = generateCardPack(state, packTier, rng, { cardPool, isBattleReward: true });

  const charDrop = resolveCharPackDropForBattle(nodeKind, state.floor ?? 0, special?.bonusCharPackTier);
  const charPack = charDrop
    ? generateCharPack(state, charDrop.tier, rng, { isBossPack: charDrop.isBossPack })
    : null;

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
    goldClaimed: false,
    rehearsalClaimed: true,
    relicId,
    relicClaimed: !relicId,
    pack,
    charPack,
    bonusCraftedCard,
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

export function openRewardPack(run: RunController): { ok: boolean } {
  const reward = getActiveReward(run.state);
  if (!reward?.pack || !openCardPack(reward.pack)) return { ok: false };
  run.saveCheckpoint('OPEN_REWARD_PACK');
  return { ok: true };
}
export function decideRewardPackCard(run: RunController, slotIndex: number, decision: 'keep' | 'recycle'): { ok: boolean } {
  const reward = getActiveReward(run.state);
  if (!reward?.pack || !setPackCardDecision(reward.pack, slotIndex, decision)) return { ok: false };
  run.saveCheckpoint('DECIDE_REWARD_PACK_CARD');
  return { ok: true };
}
export function recycleAllRewardPackCards(run: RunController): { ok: boolean } {
  const reward = getActiveReward(run.state);
  if (!reward?.pack || !recycleAllPackCards(reward.pack)) return { ok: false };
  run.saveCheckpoint('RECYCLE_ALL_REWARD_PACK');
  return { ok: true };
}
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
export function openRewardCharPack(run: RunController): { ok: boolean } {
  const reward = getActiveReward(run.state);
  if (!reward?.charPack || !openCharPack(reward.charPack)) return { ok: false };
  run.saveCheckpoint('OPEN_REWARD_CHAR_PACK');
  return { ok: true };
}
export function pickRewardCharPackMember(run: RunController, memberDefId: string, replaceSlotIndex?: number): RecruitMemberResult {
  const reward = getActiveReward(run.state);
  if (!reward?.charPack) return { ok: false, reason: '当前没有待拆角色卡包', goldGained: 0 };
  const res = recruitMemberFromCharPack(run, reward.charPack, memberDefId, replaceSlotIndex);
  if (res.ok) run.saveCheckpoint('PICK_REWARD_CHAR_PACK');
  return res;
}
export function abandonRewardCharPack(run: RunController): { ok: boolean; reason?: string; goldGained: number } {
  const reward = getActiveReward(run.state);
  if (!reward?.charPack) return { ok: false, reason: '当前没有待拆角色卡包', goldGained: 0 };
  const res = abandonCharPack(run, reward.charPack);
  if (res.ok) run.saveCheckpoint('ABANDON_REWARD_CHAR_PACK');
  return res;
}

export function pickRewardCard(run: RunController, cardId: string): { ok: boolean; reason?: string } {
  const reward = getActiveReward(run.state);
  if (!reward) return { ok: false, reason: '当前不在战后奖励阶段' };
  if (reward.pickedCardId || reward.skippedCard || reward.pack?.confirmed) return { ok: false, reason: '本场战后选卡已完成' };
  const opt = reward.cardOptions.find((o) => o.cardId === cardId);
  if (!opt) return { ok: false, reason: '无效的战后选卡目标' };
  run.addCardToDeck(cardId, { origin: 'reward', acquiredFloor: run.state.floor, craft: opt.craft });
  reward.pickedCardId = cardId;
  if (reward.pack) { reward.pack.opened = true; reward.pack.confirmed = true; reward.pack.keptCardIds = [cardId]; }
  if (run.state.currentRoom) run.state.currentRoom.rewardClaimedCard = true;
  run.saveCheckpoint('PICK_REWARD_CARD');
  return { ok: true };
}

export function skipRewardCard(run: RunController): { ok: boolean; reason?: string } {
  const reward = getActiveReward(run.state);
  if (!reward) return { ok: false, reason: '当前不在战后奖励阶段' };
  if (reward.pickedCardId || reward.skippedCard || reward.pack?.confirmed) return { ok: false, reason: '本场战后选卡已完成' };
  reward.skippedCard = true;
  if (reward.pack) { reward.pack.opened = true; reward.pack.confirmed = true; }
  if (run.state.currentRoom) run.state.currentRoom.rewardClaimedCard = true;
  run.saveCheckpoint('SKIP_REWARD_CARD');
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
      if (reward.relicId && !reward.relicClaimed) { reward.relicClaimed = true; run.addRelic(reward.relicId); }
      if (reward.bonusCraftedCard && !reward.bonusCraftedCard.claimed) {
        reward.bonusCraftedCard.claimed = true;
        run.addCardToDeck(reward.bonusCraftedCard.cardId, { origin: 'reward', acquiredFloor: state.floor, craft: reward.bonusCraftedCard.craft });
      }
      syncHistorySnapshot(state);
    },
  });
  return nextPhase;
}
