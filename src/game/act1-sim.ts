/**
 * V5.2 第一幕（Act 1）自动化全流程批量模拟器（纯逻辑，零 DOM / Math.random 依赖）
 * 驱动 RunController 真实跑完开局新手拆包 + 第 1–10 层全闭环：
 * 局外 3 体力超时续命 / 排练室二选一与排练点解耦分配 / F6 纯遗物宝箱 / 1+3 回收包 / 3 栏商店 / 11 事件。
 */
import { CARD_BY_ID, MEMBER_BY_ID, RELIC_BY_ID } from '../content/catalog';
import type { StorageAdapter } from '../core/save';
import {
  chooseNextMapNode,
  decideSimPackCards,
  handleSimEvent,
  handleSimRehearsal,
  handleSimShop,
  resolveSimCharPack,
  type SimPlayerProfile,
  type SimRunTracker,
} from './act1-sim-policy';
import {
  runShopPackArbitrageCheck,
  type Act1SimBatchReport,
  type SimAttributionRow,
  type SimBattleBucket,
  type SimPackArbitrageRow,
} from './act1-sim-report';
import { resolveSimMixedPack } from './act1-sim-scoring';
import { runAutoBattle, type BattleBotSkill } from './ai-battle-bot';
import { BattleSession } from './battle';
import { getInitialBlankPrepForFloor, resolveRunBattleEnemy } from './battle-scaling';
import { RARITY_RANK } from './char-pack';
import { claimSponsorChest, ensureChestRoom, leaveChestRoom, openSponsorChest } from './chest';
import { getSelectableNodeIds } from './map-gen';
import { getMemberRunPermScoreBonus } from './member-roster';
import {
  abandonRewardCharPack,
  claimRewardBonusCraftedCard,
  claimRewardGold,
  claimRewardRelic,
  confirmRewardMixedPack,
  confirmRewardPack,
  decideRewardPackCard,
  enterBattleReward,
  leaveRewardRoom,
  openRewardCharPack,
  openRewardMixedPack,
  openRewardPack,
  pickRewardCharPackMember,
  recycleRewardMixedPackSlot,
} from './reward';
import { RunController } from './run-state';
import type { RunNodeKind, RunPhase } from './run-types';
import { enterDefeatSummary } from './summary';

export {
  runShopPackArbitrageCheck,
  type Act1SimBatchReport,
  type SimAttributionRow,
  type SimBattleBucket,
  type SimPackArbitrageRow,
  type SimPlayerProfile,
};

function createNoopStorage(): StorageAdapter {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, v); },
    removeItem: (k) => { store.delete(k); },
  };
}

function getBucketKey(kind: RunNodeKind, floor: number): string {
  if (kind === 'battle_easy') return floor <= 1 ? 'F1_easy' : 'F2-3_easy';
  if (kind === 'battle_hard') return 'F4-8_hard';
  if (kind === 'elite') return 'elite';
  if (kind === 'elite_headliner') return 'elite_headliner';
  return 'boss';
}

export function runAct1SimulationBatch(options: {
  count: number;
  profile?: SimPlayerProfile;
  seedPrefix?: string;
}): Act1SimBatchReport {
  const count = Math.max(1, Math.floor(options.count));
  const profile: SimPlayerProfile = options.profile ?? 'balanced';
  const skill: BattleBotSkill = profile === 'casual' ? 'casual' : 'smart';
  const seedPrefix = options.seedPrefix ?? `SIM-A1-${profile.toUpperCase()}`;

  let wins = 0;
  let sumFloor = 0;
  let sumStaminaUsedAll = 0;
  let totalRehearsalRest = 0;
  let totalRehearsalPoint = 0;
  let winDeckSum = 0;
  let winGoldSum = 0;
  let winRecycleSum = 0;
  let winRelicSum = 0;
  let winStarSum = 0;
  let winAllStarSum = 0;
  let winTwoStarSum = 0;
  let winThreeStarSum = 0;
  let winTurnSum = 0;
  let winStaminaUsedSum = 0;
  let winStaminaLeftSum = 0;
  let winRehearsalSpentSum = 0;
  const deathByKind: Record<string, number> = {};
  const deathByFloor: Record<number, number> = {};
  const deathByEnemy: Record<string, number> = {};
  const battleBuckets: Record<string, SimBattleBucket> = {};
  const cardRuns = new Map<string, { runs: number; wins: number }>();
  const relicRuns = new Map<string, { runs: number; wins: number }>();

  for (let i = 0; i < count; i += 1) {
    const run = RunController.startNew(createNoopStorage(), { seed: `${seedPrefix}-${i + 1}`, devMode: false, skipStarterBlessing: true });
    const tracker: SimRunTracker = {
      rehearsalRestCount: 0,
      rehearsalPointCount: 0,
      rehearsalPointsAllocated: 0,
      recycleGoldTotal: 0,
      shopPacksBought: 0,
      shopRelicsBought: 0,
      shopRelicGoldSpent: 0,
      shopRemovesUsed: 0,
      shopRemoveGoldSpent: 0,
    };
    let staminaConsumedInRun = 0;

    if (run.state.starterCharPack) {
      run.openStarterCharPack();
      const opts = run.state.starterCharPack.options;
      const pick =
        profile === 'casual'
          ? opts[0]!
          : [...opts].sort((a, b) => RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity])[0]!;
      run.pickStarterMember(pick.memberDefId);
    }
    run.transitionTo('map');

    let guard = 0;
    let lastDeathKind = 'unknown';
    let lastDeathEnemy = 'unknown';
    while (run.state.phase !== 'summary' && run.state.act === 1 && guard < 36) {
      guard += 1;
      if (run.state.phase === 'map') {
        const map = run.state.map!;
        const selectable = getSelectableNodeIds(map);
        if (selectable.length === 0) break;
        run.enterMapNode(chooseNextMapNode(map.nodes, selectable, profile, run.state));
      }

      const phase = run.state.phase as RunPhase;
      if (phase === 'battle') {
        const s = run.state;
        const kind = s.currentRoom?.nodeKind ?? 'battle_easy';
        const enemy = resolveRunBattleEnemy(s);
        const sortedMembers = [...s.members].sort((a, b) => a.slotIndex - b.slotIndex);
        const initialNervousStacks = Number(s.eventFlags?.nextBattleNervous ?? 0);
        const rawLocked = typeof s.eventFlags?.nextBattleLockedMemberIds === 'string' ? s.eventFlags.nextBattleLockedMemberIds : '';
        const initialLockedMemberIds = rawLocked ? rawLocked.split(',').filter(Boolean) : [];
        const rawBsCards = typeof s.eventFlags?.nextBattleBackstageCardIds === 'string' ? s.eventFlags.nextBattleBackstageCardIds : '';
        const initialBackstageCardIds = rawBsCards ? rawBsCards.split(',').filter(Boolean) : [];
        if (s.eventFlags) {
          if (initialNervousStacks > 0) s.eventFlags.nextBattleNervous = 0;
          if (rawLocked) s.eventFlags.nextBattleLockedMemberIds = '';
          if (rawBsCards) s.eventFlags.nextBattleBackstageCardIds = '';
        }
        const session = new BattleSession({
          enemy,
          runFloor: (s.act - 1) * 10 + s.floor,
          specialAffix: s.currentRoom?.specialAffix,
          initialGold: s.gold,
          members: sortedMembers.map((m) => MEMBER_BY_ID.get(m.defId)!),
          memberLevels: sortedMembers.map((m) => m.level),
          memberStars: sortedMembers.map((m) => m.star ?? 1),
          memberPermBonuses: sortedMembers.map((m) => getMemberRunPermScoreBonus(m)),
          relicIds: s.relicIds,
          relicCounters: s.relicCounters,
          initialNervousStacks,
          initialLockedMemberIds,
          initialBackstageCardIds,
          initialBlankPrepCount: getInitialBlankPrepForFloor(s.floor),
          initialStamina: s.stamina,
          onConsumeStamina: () => {
            const ok = run.consumeStamina(1);
            if (ok) staminaConsumedInRun += 1;
            return ok;
          },
          onRestoreStamina: (amount) => run.restoreStamina(amount),
          onConsumeRelic: (relicId) => { run.removeRelic(relicId); },
          runDeck: s.deck,
          rng: run.rng,
        });
        const res = runAutoBattle(session, skill);
        const bKey = s.currentRoom?.specialAffix ? `sp_${s.currentRoom.specialAffix}` : getBucketKey(kind, s.floor);
        const bucket = (battleBuckets[bKey] ??= {
          fights: 0, wins: 0, totalTurns: 0, totalScore: 0, fastWins: 0, overtimeFights: 0,
        });
        bucket.fights += 1;
        bucket.totalTurns += res.turnsUsed;
        bucket.totalScore += res.totalScore;
        if ((session.state.overtimeTurnsUsed ?? 0) > 0) bucket.overtimeFights += 1;
        if (res.outcome === 'victory') {
          bucket.wins += 1;
          if (res.turnsUsed <= 4) bucket.fastWins += 1;
          const reward = enterBattleReward(run, {
            turnsUsed: res.turnsUsed,
            maxTurns: session.state.maxTurns,
            scoreEarned: res.totalScore,
          });
          claimRewardGold(run);
          if (reward.relicId) claimRewardRelic(run);
          if (reward.bonusRelicId) claimRewardRelic(run);
          if (reward.bonusCraftedCard) claimRewardBonusCraftedCard(run);
          if (reward.mixedPack) {
            openRewardMixedPack(run);
            resolveSimMixedPack(
              run,
              reward.mixedPack,
              profile,
              (slotIndex) => { recycleRewardMixedPackSlot(run, slotIndex); },
              (replaceSlot) => {
                const cRes = confirmRewardMixedPack(run, typeof replaceSlot === 'number' ? { replaceSlotIndex: replaceSlot } : undefined);
                if (cRes.ok) tracker.recycleGoldTotal += cRes.totalGoldGained;
              },
            );
          }
          if (reward.charPack) {
            openRewardCharPack(run);
            resolveSimCharPack(run, reward.charPack, profile, (id, slot) => { pickRewardCharPackMember(run, id, slot); }, () => { abandonRewardCharPack(run); });
          }
          if (reward.pack) {
            openRewardPack(run);
            decideSimPackCards(reward.pack, s.deck.length, profile, (slot, dec) => decideRewardPackCard(run, slot, dec));
            confirmRewardPack(run);
          }
          leaveRewardRoom(run);
        } else if (res.outcome === 'retreat') {
          run.transitionTo('map', { room: null });
        } else {
          lastDeathKind = bKey;
          lastDeathEnemy = enemy.name;
          enterDefeatSummary(run, { turnsUsed: res.turnsUsed, scoreEarned: res.totalScore });
        }
      } else if (phase === 'chest') {
        ensureChestRoom(run);
        openSponsorChest(run);
        claimSponsorChest(run);
        leaveChestRoom(run);
      } else if (phase === 'rehearsal') {
        handleSimRehearsal(run, i, profile, tracker);
      } else if (phase === 'shop') {
        handleSimShop(run, profile, tracker);
      } else if (phase === 'event') {
        handleSimEvent(run, profile, tracker);
      } else {
        break;
      }
    }

    const s = run.state;
    const isWin = s.act > 1 || s.currentRoom?.outcome === 'victory' || s.stats.bossesWon > 0;
    const reachedFloor = s.act > 1 ? 10 : s.floor;
    sumFloor += reachedFloor;
    sumStaminaUsedAll += staminaConsumedInRun;
    totalRehearsalRest += tracker.rehearsalRestCount;
    totalRehearsalPoint += tracker.rehearsalPointCount;

    if (isWin) {
      wins += 1;
      winDeckSum += s.deck.length;
      winGoldSum += s.stats.goldEarned;
      winRecycleSum += tracker.recycleGoldTotal;
      winRelicSum += s.relicIds.length;
      winStarSum += s.members.reduce((sum, m) => sum + (MEMBER_BY_ID.get(m.defId)?.rarity === 'N' ? 0 : m.star), 0);
      winAllStarSum += s.members.reduce((sum, m) => sum + (m.star ?? 1), 0);
      winTwoStarSum += s.members.filter((m) => m.star === 2).length;
      winThreeStarSum += s.members.filter((m) => m.star >= 3).length;
      winTurnSum += s.stats.turnsUsed;
      winStaminaUsedSum += staminaConsumedInRun;
      winStaminaLeftSum += s.stamina;
      winRehearsalSpentSum += tracker.rehearsalPointsAllocated;
    } else {
      deathByKind[lastDeathKind] = (deathByKind[lastDeathKind] ?? 0) + 1;
      deathByFloor[reachedFloor] = (deathByFloor[reachedFloor] ?? 0) + 1;
      deathByEnemy[lastDeathEnemy] = (deathByEnemy[lastDeathEnemy] ?? 0) + 1;
    }

    const uniqueNonStarterCards = new Set(
      s.deck.map((c) => c.defId).filter((id) => {
        const r = CARD_BY_ID.get(id)?.rarity;
        return r !== 'starter' && r !== 'npc_tool';
      }),
    );
    for (const cid of uniqueNonStarterCards) {
      const rec = cardRuns.get(cid) ?? { runs: 0, wins: 0 };
      rec.runs += 1;
      if (isWin) rec.wins += 1;
      cardRuns.set(cid, rec);
    }
    for (const rid of s.relicIds) {
      const rec = relicRuns.get(rid) ?? { runs: 0, wins: 0 };
      rec.runs += 1;
      if (isWin) rec.wins += 1;
      relicRuns.set(rid, rec);
    }
  }

  const cardRows: SimAttributionRow[] = [...cardRuns.entries()]
    .filter(([, v]) => v.runs >= Math.max(5, Math.floor(count * 0.03)))
    .map(([id, v]) => ({ id, name: CARD_BY_ID.get(id)?.name ?? id, runs: v.runs, wins: v.wins, winRate: v.wins / v.runs }))
    .sort((a, b) => b.winRate - a.winRate);

  const relicRows: SimAttributionRow[] = [...relicRuns.entries()]
    .map(([id, v]) => ({ id, name: RELIC_BY_ID.get(id)?.name ?? id, runs: v.runs, wins: v.wins, winRate: v.wins / v.runs }))
    .sort((a, b) => b.winRate - a.winRate);

  const totalRehearsals = totalRehearsalRest + totalRehearsalPoint;
  return {
    profile,
    totalRuns: count,
    wins,
    winRate: wins / count,
    avgFloorReached: sumFloor / count,
    avgDeckSizeOnWin: wins > 0 ? winDeckSum / wins : 0,
    avgGoldEarnedOnWin: wins > 0 ? winGoldSum / wins : 0,
    avgRecycleGoldOnWin: wins > 0 ? winRecycleSum / wins : 0,
    avgRelicsOnWin: wins > 0 ? winRelicSum / wins : 0,
    avgTotalLvOnWin: wins > 0 ? winStarSum / wins : 0,
    avgTotalStarsAllOnWin: wins > 0 ? winAllStarSum / wins : 0,
    avgTwoStarOnWin: wins > 0 ? winTwoStarSum / wins : 0,
    avgThreeStarOnWin: wins > 0 ? winThreeStarSum / wins : 0,
    avgTurnsOnWin: wins > 0 ? winTurnSum / wins : 0,
    avgStaminaUsedAll: sumStaminaUsedAll / count,
    avgStaminaUsedOnWin: wins > 0 ? winStaminaUsedSum / wins : 0,
    avgStaminaLeftOnWin: wins > 0 ? winStaminaLeftSum / wins : 0,
    avgRehearsalPointsOnWin: wins > 0 ? winRehearsalSpentSum / wins : 0,
    rehearsalRestRate: totalRehearsals > 0 ? totalRehearsalRest / totalRehearsals : 0,
    deathByKind,
    deathByFloor,
    deathByEnemy,
    battleBuckets,
    topCards: cardRows.slice(0, 8),
    bottomCards: [...cardRows].reverse().slice(0, 6),
    relicStats: relicRows,
  };
}
