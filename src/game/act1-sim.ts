/**
 * 第一幕（Act 1）自动化全流程批量模拟器（纯逻辑，零 DOM / Math.random 依赖）
 * 驱动 RunController 真实跑完第 1–10 层全闭环（地图/战斗/奖励/排练室/商店/宝箱/事件/结算），
 * 产出胜率曲线、分节点回合/得分分布、死因分布与卡牌/遗物胜率归因报告。
 */
import { CARD_BY_ID, MEMBER_BY_ID, RELIC_BY_ID } from '../content/catalog';
import type { StorageAdapter } from '../core/save';
import {
  chooseNextMapNode,
  decideSimPackCards,
  handleSimEvent,
  handleSimRehearsal,
  handleSimShop,
  spendSimRehearsalPointsAnytime,
  type SimPlayerProfile,
} from './act1-sim-policy';
import { runAutoBattle, type BattleBotSkill } from './ai-battle-bot';
import { BattleSession } from './battle';
import { resolveRunBattleEnemy } from './battle-scaling';
import { claimSponsorChest, ensureChestRoom, leaveChestRoom, openSponsorChest } from './chest';
import { getSelectableNodeIds } from './map-gen';
import {
  claimRewardGold,
  claimRewardRehearsal,
  claimRewardRelic,
  confirmRewardPack,
  decideRewardPackCard,
  enterBattleReward,
  leaveRewardRoom,
  openRewardPack,
} from './reward';
import { RunController } from './run-state';
import type { RunNodeKind, RunPhase } from './run-types';
import { enterDefeatSummary } from './summary';

export type { SimPlayerProfile };

export interface SimBattleBucket {
  fights: number;
  wins: number;
  totalTurns: number;
  totalScore: number;
  fastWins: number;
}

export interface SimAttributionRow {
  id: string;
  name: string;
  runs: number;
  wins: number;
  winRate: number;
}

export interface Act1SimBatchReport {
  profile: SimPlayerProfile;
  totalRuns: number;
  wins: number;
  winRate: number;
  avgFloorReached: number;
  avgDeckSizeOnWin: number;
  avgGoldEarnedOnWin: number;
  avgRelicsOnWin: number;
  avgTotalLvOnWin: number;
  avgTurnsOnWin: number;
  deathByKind: Record<string, number>;
  battleBuckets: Record<string, SimBattleBucket>;
  topCards: SimAttributionRow[];
  bottomCards: SimAttributionRow[];
  relicStats: SimAttributionRow[];
}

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
  let winDeckSum = 0;
  let winGoldSum = 0;
  let winRelicSum = 0;
  let winLvSum = 0;
  let winTurnSum = 0;
  const deathByKind: Record<string, number> = {};
  const battleBuckets: Record<string, SimBattleBucket> = {};
  const cardRuns = new Map<string, { runs: number; wins: number }>();
  const relicRuns = new Map<string, { runs: number; wins: number }>();

  for (let i = 0; i < count; i += 1) {
    const run = RunController.startNew(createNoopStorage(), { seed: `${seedPrefix}-${i + 1}`, devMode: false });
    run.transitionTo('map');

    let guard = 0;
    let lastDeathKind = 'unknown';
    while (run.state.phase === 'map' && guard < 24) {
      guard += 1;
      spendSimRehearsalPointsAnytime(run, i, profile);
      const map = run.state.map!;
      const selectable = getSelectableNodeIds(map);
      if (selectable.length === 0) break;
      run.enterMapNode(chooseNextMapNode(map.nodes, selectable, profile));

      const phase = run.state.phase as RunPhase;
      if (phase === 'battle') {
        const s = run.state;
        const kind = s.currentRoom?.nodeKind ?? 'battle_easy';
        const enemy = resolveRunBattleEnemy(s);
        const sortedMembers = [...s.members].sort((a, b) => a.slotIndex - b.slotIndex);
        const initialNervousStacks = Number(s.eventFlags?.nextBattleNervous ?? 0);
        if (initialNervousStacks > 0 && s.eventFlags) s.eventFlags.nextBattleNervous = 0;
        const session = new BattleSession({
          enemy,
          members: sortedMembers.map((m) => MEMBER_BY_ID.get(m.defId)!),
          memberLevels: sortedMembers.map((m) => m.level),
          memberPermBonuses: sortedMembers.map((m) => m.permBaseScoreBonus ?? 0),
          memberCrafts: sortedMembers.map((m) => m.craft),
          relicIds: s.relicIds,
          relicCounters: s.relicCounters,
          initialNervousStacks,
          runDeck: s.deck,
          rng: run.rng,
        });
        const res = runAutoBattle(session, skill);
        const bKey = getBucketKey(kind, s.floor);
        const bucket = (battleBuckets[bKey] ??= { fights: 0, wins: 0, totalTurns: 0, totalScore: 0, fastWins: 0 });
        bucket.fights += 1;
        bucket.totalTurns += res.turnsUsed;
        bucket.totalScore += res.totalScore;
        if (res.outcome === 'victory') {
          bucket.wins += 1;
          if (res.turnsUsed <= 4) bucket.fastWins += 1;
          const reward = enterBattleReward(run, {
            turnsUsed: res.turnsUsed,
            maxTurns: enemy.maxTurns,
            scoreEarned: res.totalScore,
          });
          claimRewardGold(run);
          if (reward.rehearsalPoints > 0) claimRewardRehearsal(run);
          if (reward.relicId) claimRewardRelic(run);
          if (reward.pack) {
            openRewardPack(run);
            decideSimPackCards(reward.pack, s.deck.length, profile, (slot, dec) => decideRewardPackCard(run, slot, dec));
            confirmRewardPack(run);
          }
          leaveRewardRoom(run);
        } else {
          lastDeathKind = bKey;
          enterDefeatSummary(run, { turnsUsed: res.turnsUsed, scoreEarned: res.totalScore });
        }
      } else if (phase === 'chest') {
        ensureChestRoom(run);
        openSponsorChest(run);
        claimSponsorChest(run);
        leaveChestRoom(run);
      } else if (phase === 'rehearsal') {
        handleSimRehearsal(run, i, profile);
      } else if (phase === 'shop') {
        handleSimShop(run, profile);
      } else if (phase === 'event') {
        handleSimEvent(run, profile);
      }
    }

    const s = run.state;
    const isWin = s.currentRoom?.outcome === 'victory' || s.stats.bossesWon > 0;
    sumFloor += s.floor;
    if (isWin) {
      wins += 1;
      winDeckSum += s.deck.length;
      winGoldSum += s.stats.goldEarned;
      winRelicSum += s.relicIds.length;
      winLvSum += s.members.reduce((sum, m) => sum + m.level, 0);
      winTurnSum += s.stats.turnsUsed;
    } else {
      deathByKind[lastDeathKind] = (deathByKind[lastDeathKind] ?? 0) + 1;
    }

    const uniqueNonStarterCards = new Set(
      s.deck.map((c) => c.defId).filter((id) => CARD_BY_ID.get(id)?.rarity !== 'starter'),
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

  return {
    profile,
    totalRuns: count,
    wins,
    winRate: wins / count,
    avgFloorReached: sumFloor / count,
    avgDeckSizeOnWin: wins > 0 ? winDeckSum / wins : 0,
    avgGoldEarnedOnWin: wins > 0 ? winGoldSum / wins : 0,
    avgRelicsOnWin: wins > 0 ? winRelicSum / wins : 0,
    avgTotalLvOnWin: wins > 0 ? winLvSum / wins : 0,
    avgTurnsOnWin: wins > 0 ? winTurnSum / wins : 0,
    deathByKind,
    battleBuckets,
    topCards: cardRows.slice(0, 8),
    bottomCards: [...cardRows].reverse().slice(0, 6),
    relicStats: relicRows,
  };
}
