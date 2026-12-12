/**
 * D-044 模式 B：整局生态监控看板模拟器（默认 N = 2000 整局，覆盖第 1–3 幕 F1–F30）
 * 监控指标：角色 3★ 通关率(45%~65%)、初始 4 类卡第 2/3 幕留存率、紫牌致死率与紫牌流胜率(15%~30%)。
 * 纯逻辑模块，严禁依赖 DOM 或 Math.random。
 */
import { MEMBER_BY_ID } from '../content/catalog';
import {
  chooseNextMapNode,
  decideSimPackCards,
  handleSimEvent,
  handleSimShop,
  resolveSimCharPack,
  type SimPlayerProfile,
} from './act1-sim-policy';
import { resolveSimMixedPack } from './act1-sim-scoring';
import { runAutoBattle } from './ai-battle-bot';
import { BattleSession } from './battle';
import { getInitialBlankPrepForFloor, resolveRunBattleEnemy } from './battle-scaling';
import { RARITY_RANK } from './char-pack';
import { claimSponsorChest, ensureChestRoom, leaveChestRoom, openSponsorChest } from './chest';
import { getSelectableNodeIds } from './map-gen';
import { getMemberRunPermScoreBonus } from './member-roster';
import {
  buildActDefeatTurn6Stats,
  buildMemberStatRows,
  buildStarterRetentionRows,
  classifyPurpleBand,
  inspectDefeatPurpleImpact,
  snapshotStarterCounts,
  STARTER_INITIAL_COUNTS,
  type ModeBReport,
} from './monte-carlo-mode-b-report';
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
import type { RunPhase } from './run-types';
import { createNoopStorage, handleModeBRehearsal, isPurpleArchetypeRun } from './sim-member-policy';
import { enterDefeatSummary } from './summary';

export type { ModeBReport } from './monte-carlo-mode-b-report';

export interface ModeBOptions {
  runs?: number;
  maxAct?: 1 | 2 | 3;
  profile?: SimPlayerProfile;
  seedPrefix?: string;
}

/** 运行模式 B：整局生态监控看板（默认 N = 2000 整局，跑通第 1–3 幕） */
export function runModeBEcosystemMonitor(options: ModeBOptions = {}): ModeBReport {
  const totalRuns = Math.max(10, Math.floor(options.runs ?? 2000));
  const maxAct: 1 | 2 | 3 = options.maxAct ?? 3;
  const profile: SimPlayerProfile = options.profile ?? 'balanced';
  const seedPrefix = options.seedPrefix ?? `MODE-B-${profile.toUpperCase()}`;

  let act1Clears = 0;
  let act2Clears = 0;
  let act3Clears = 0;
  let actReachedSum = 0;
  let totalFloorSum = 0;
  let staminaUsedAllSum = 0;
  let winDeckSum = 0;
  let winGoldSum = 0;
  let winRelicSum = 0;

  let totalDefeats = 0;
  let purplePresentOnDefeatCount = 0;
  let purpleCausedDefeatCount = 0;
  let purpleArchetypeRuns = 0;
  let purpleArchetypeWins = 0;

  let act2ReachedRuns = 0;
  let act3ReachedRuns = 0;
  const act2DefeatScores: number[] = [];
  const act2BossDefeatScores: number[] = [];
  const act3DefeatScores: number[] = [];
  const act3BossDefeatScores: number[] = [];
  const act2StarterSums: Record<string, number> = {};
  const act3StarterSums: Record<string, number> = {};
  for (const id of Object.keys(STARTER_INITIAL_COUNTS)) {
    act2StarterSums[id] = 0;
    act3StarterSums[id] = 0;
  }

  const ownedMap = new Map<string, { runs: number; wins: number }>();
  const threeStarMap = new Map<string, { runs: number; wins: number }>();

  for (let i = 0; i < totalRuns; i += 1) {
    const run = RunController.startNew(createNoopStorage(), { seed: `${seedPrefix}-${i + 1}`, devMode: false });
    let staminaConsumed = 0;
    if (run.state.starterCharPack) {
      run.openStarterCharPack();
      const opts = run.state.starterCharPack.options;
      const pick = [...opts].sort((a, b) => RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity])[0]!;
      run.pickStarterMember(pick.memberDefId);
    }
    run.transitionTo('map');

    let reachedAct2 = false;
    let reachedAct3 = false;
    let act2Snap: Record<string, number> | null = null;
    let act3Snap: Record<string, number> | null = null;
    const peakOwned = new Set<string>();
    const peakThreeStar = new Set<string>();
    let defeatPurple = { purplePresent: false, purpleCaused: false };

    let guard = 0;
    while (run.state.phase !== 'summary' && run.state.act <= maxAct && guard < 120) {
      guard += 1;
      for (const m of run.state.members) {
        const def = MEMBER_BY_ID.get(m.defId);
        if (!def || def.rarity === 'N') continue;
        peakOwned.add(m.defId);
        if (m.star >= 3) peakThreeStar.add(m.defId);
      }
      if (run.state.act >= 2) {
        reachedAct2 = true;
        if (run.state.act === 2) act2Snap = snapshotStarterCounts(run.state);
      }
      if (run.state.act >= 3) {
        reachedAct3 = true;
        act3Snap = snapshotStarterCounts(run.state);
      }

      if (run.state.phase === 'map') {
        const map = run.state.map!;
        const selectable = getSelectableNodeIds(map);
        if (selectable.length === 0) break;
        run.enterMapNode(chooseNextMapNode(map.nodes, selectable, profile, run.state));
      }

      const phase = run.state.phase as RunPhase;
      if (phase === 'battle') {
        const s = run.state;
        const enemy = resolveRunBattleEnemy(s);
        const sortedMembers = [...s.members].sort((a, b) => a.slotIndex - b.slotIndex);
        const initialNervousStacks = Number(s.eventFlags?.nextBattleNervous ?? 0);
        if (initialNervousStacks > 0 && s.eventFlags) s.eventFlags.nextBattleNervous = 0;
        const session = new BattleSession({
          enemy,
          runFloor: (s.act - 1) * 10 + s.floor,
          specialAffix: s.currentRoom?.specialAffix,
          initialGold: s.gold,
          members: sortedMembers.map((m) => MEMBER_BY_ID.get(m.defId)!),
          memberLevels: sortedMembers.map((m) => m.level),
          memberStars: sortedMembers.map((m) => m.star ?? 1),
          memberPermBonuses: sortedMembers.map((m) => getMemberRunPermScoreBonus(m)),
          memberCrafts: sortedMembers.map((m) => m.craft),
          relicIds: s.relicIds,
          relicCounters: s.relicCounters,
          initialNervousStacks,
          initialBlankPrepCount: getInitialBlankPrepForFloor(s.floor, s.act),
          initialStamina: s.stamina,
          onConsumeStamina: () => {
            const ok = run.consumeStamina(1);
            if (ok) staminaConsumed += 1;
            return ok;
          },
          runDeck: s.deck,
          rng: run.rng,
        });
        const res = runAutoBattle(session, 'smart');
        if (res.outcome === 'victory') {
          const reward = enterBattleReward(run, {
            turnsUsed: res.turnsUsed,
            maxTurns: session.state.maxTurns,
            scoreEarned: res.totalScore,
          });
          claimRewardGold(run);
          if (reward.relicId) claimRewardRelic(run);
          if (reward.bonusCraftedCard) claimRewardBonusCraftedCard(run);
          if (reward.mixedPack) {
            openRewardMixedPack(run);
            resolveSimMixedPack(
              run,
              reward.mixedPack,
              profile,
              (slotIndex) => { recycleRewardMixedPackSlot(run, slotIndex); },
              (replaceSlot) => {
                confirmRewardMixedPack(run, typeof replaceSlot === 'number' ? { replaceSlotIndex: replaceSlot } : undefined);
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
          defeatPurple = inspectDefeatPurpleImpact(session);
          if (s.act === 2) {
            act2DefeatScores.push(res.scoreAtTurn6);
            if (enemy.tier === 'boss') act2BossDefeatScores.push(res.scoreAtTurn6);
          } else if (s.act === 3) {
            act3DefeatScores.push(res.scoreAtTurn6);
            if (enemy.tier === 'boss') act3BossDefeatScores.push(res.scoreAtTurn6);
          }
          enterDefeatSummary(run, { turnsUsed: res.turnsUsed, scoreEarned: res.totalScore });
        }
      } else if (phase === 'chest') {
        ensureChestRoom(run);
        openSponsorChest(run);
        claimSponsorChest(run);
        leaveChestRoom(run);
      } else if (phase === 'rehearsal') {
        handleModeBRehearsal(run);
      } else if (phase === 'shop') {
        handleSimShop(run, profile);
      } else if (phase === 'event') {
        handleSimEvent(run, profile);
      } else {
        break;
      }
    }

    const s = run.state;
    for (const m of s.members) {
      const def = MEMBER_BY_ID.get(m.defId);
      if (!def || def.rarity === 'N') continue;
      peakOwned.add(m.defId);
      if (m.star >= 3) peakThreeStar.add(m.defId);
    }

    const clearedAct1 = s.act > 1 || (maxAct === 1 && s.currentRoom?.outcome === 'victory');
    const clearedAct2 = s.act > 2 || (maxAct === 2 && s.currentRoom?.outcome === 'victory');
    const clearedAct3 = s.act > maxAct || (s.act === maxAct && s.currentRoom?.outcome === 'victory');
    const isFullWin = maxAct === 3 ? clearedAct3 && s.stats.bossesWon >= 3 : clearedAct3;

    if (clearedAct1) act1Clears += 1;
    if (clearedAct2) act2Clears += 1;
    if (clearedAct3) act3Clears += 1;

    const finalAct = Math.min(maxAct, s.act);
    const totalFloor = s.act > maxAct ? maxAct * 10 : (finalAct - 1) * 10 + s.floor;
    actReachedSum += finalAct;
    totalFloorSum += totalFloor;
    staminaUsedAllSum += staminaConsumed;

    if (isFullWin) {
      winDeckSum += s.deck.length;
      winGoldSum += s.stats.goldEarned;
      winRelicSum += s.relicIds.length;
    } else {
      totalDefeats += 1;
      if (defeatPurple.purplePresent) purplePresentOnDefeatCount += 1;
      if (defeatPurple.purpleCaused) purpleCausedDefeatCount += 1;
    }

    if (isPurpleArchetypeRun(s)) {
      purpleArchetypeRuns += 1;
      if (isFullWin) purpleArchetypeWins += 1;
    }

    if (reachedAct2 && act2Snap) {
      act2ReachedRuns += 1;
      for (const id of Object.keys(STARTER_INITIAL_COUNTS)) act2StarterSums[id] = (act2StarterSums[id] ?? 0) + (act2Snap[id] ?? 0);
    }
    if (reachedAct3 && act3Snap) {
      act3ReachedRuns += 1;
      for (const id of Object.keys(STARTER_INITIAL_COUNTS)) act3StarterSums[id] = (act3StarterSums[id] ?? 0) + (act3Snap[id] ?? 0);
    }

    for (const id of peakOwned) {
      const rec = ownedMap.get(id) ?? { runs: 0, wins: 0 };
      rec.runs += 1;
      if (isFullWin) rec.wins += 1;
      ownedMap.set(id, rec);
    }
    for (const id of peakThreeStar) {
      const rec = threeStarMap.get(id) ?? { runs: 0, wins: 0 };
      rec.runs += 1;
      if (isFullWin) rec.wins += 1;
      threeStarMap.set(id, rec);
    }
  }

  const memberThreeStarStats = buildMemberStatRows(ownedMap, threeStarMap);
  const lowAmmoMembers = memberThreeStarStats.filter((m) => m.healthStatus === 'missing_ammo');
  const { starterCategoryRetention, starterCardRetention } = buildStarterRetentionRows(
    act2StarterSums,
    act3StarterSums,
    act2ReachedRuns,
    act3ReachedRuns,
  );

  const purpleWinRate = purpleArchetypeRuns > 0 ? purpleArchetypeWins / purpleArchetypeRuns : 0;
  return {
    totalRuns,
    maxAct,
    act1ClearRate: Number((act1Clears / totalRuns).toFixed(4)),
    act2ClearRate: Number((act2Clears / totalRuns).toFixed(4)),
    act3ClearRate: Number((act3Clears / totalRuns).toFixed(4)),
    avgActReached: Number((actReachedSum / totalRuns).toFixed(2)),
    avgTotalFloorReached: Number((totalFloorSum / totalRuns).toFixed(2)),
    avgDeckSizeOnWin: act3Clears > 0 ? Number((winDeckSum / act3Clears).toFixed(1)) : 0,
    avgGoldEarnedOnWin: act3Clears > 0 ? Number((winGoldSum / act3Clears).toFixed(0)) : 0,
    avgRelicsOnWin: act3Clears > 0 ? Number((winRelicSum / act3Clears).toFixed(1)) : 0,
    avgStaminaUsedAll: Number((staminaUsedAllSum / totalRuns).toFixed(2)),
    act2ReachedRuns,
    act3ReachedRuns,
    act2DefeatTurn6: buildActDefeatTurn6Stats(act2DefeatScores, act2BossDefeatScores),
    act3DefeatTurn6: buildActDefeatTurn6Stats(act3DefeatScores, act3BossDefeatScores),
    memberThreeStarStats,
    lowAmmoMembers,
    starterCategoryRetention,
    starterCardRetention,
    purpleStats: {
      totalDefeats,
      purplePresentOnDefeatCount,
      purplePresentOnDefeatRate: totalDefeats > 0 ? Number((purplePresentOnDefeatCount / totalDefeats).toFixed(4)) : 0,
      purpleCausedDefeatCount,
      purpleCausedDefeatRate: totalDefeats > 0 ? Number((purpleCausedDefeatCount / totalDefeats).toFixed(4)) : 0,
      purpleLethalityOverallRate: Number((purpleCausedDefeatCount / totalRuns).toFixed(4)),
      purpleArchetypeRuns,
      purpleArchetypeWins,
      purpleArchetypeWinRate: Number(purpleWinRate.toFixed(4)),
      purpleWinBandStatus: classifyPurpleBand(purpleArchetypeRuns, purpleWinRate),
    },
  };
}
