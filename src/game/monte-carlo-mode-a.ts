/**
 * D-044 模式 A：单卡 / 单角色蒙特卡洛隔离回归模拟器（默认 N = 1000 场 6 回合对局）
 * 纯逻辑模块，严禁依赖 DOM 或 Math.random。
 */
import {
  ALL_MEMBERS,
  buildStarterDeck,
  CARD_BY_ID,
  ENEMY_BY_ID,
  getMemberBoundCardId,
  MEMBER_BY_ID,
  PHASE1_CARDS,
} from '../content/catalog';
import type { CardDef, EnemyDef, MemberDef, MemberStar } from '../content/types';
import { MultiStreamRng } from '../core/rng';
import { runAutoBattle, type BattleBotSkill } from './ai-battle-bot';
import { BattleSession } from './battle';
import {
  classifyModeAAlerts,
  computeModeAFitness,
  type ModeABatchMetrics,
  type ModeAEvaluationResult,
  type ModeAOptions,
  type ModeASweepReport,
} from './monte-carlo-mode-a-report';
import { getGeneralRewardPool } from './reward-pool';
import { evaluateCardStaticValue } from './value-baseline';

export type {
  ModeAAlertKind,
  ModeABatchMetrics,
  ModeAEvaluationResult,
  ModeAHealthStatus,
  ModeAOptions,
  ModeASweepReport,
} from './monte-carlo-mode-a-report';

const MODE_A_ENEMY_POOL_IDS = [
  'enemy_act1_nyanpasu',
  'enemy_act1_bolange',
  'enemy_act1_maodie',
  'enemy_act1_mianjin',
] as const;

const MODE_A_DEFAULT_TARGET_SCORE = 315;
const MODE_A_MEMBER_TARGET_SCORE = 290;

function resolveModeAEnemy(index: number, targetScoreOverride?: number, enemyPoolIds?: readonly string[]): EnemyDef {
  const pool = enemyPoolIds && enemyPoolIds.length > 0 ? enemyPoolIds : MODE_A_ENEMY_POOL_IDS;
  const id = pool[index % pool.length]!;
  const base = ENEMY_BY_ID.get(id)!;
  return {
    ...base,
    targetScore: targetScoreOverride ?? MODE_A_DEFAULT_TARGET_SCORE,
    maxTurns: 6,
  };
}

export function buildBaselineCardTeam(): { members: MemberDef[]; boundCardIds: string[] } {
  const memberIds = [
    'npc_no_pick_bass',
    'npc_thermos_drummer',
    'member_anon',
    'npc_gear_photographer',
    'npc_ac_roadie',
  ];
  const members = memberIds.map((id) => MEMBER_BY_ID.get(id)!);
  const boundCardIds = members.map((m) => getMemberBoundCardId(m, 1));
  return { members, boundCardIds };
}

function buildMemberIsolationTeam(member?: MemberDef, star: MemberStar = 1): { members: MemberDef[]; stars: MemberStar[]; boundCardIds: string[] } {
  const npcIds = [
    'npc_no_pick_bass',
    'npc_thermos_drummer',
    'npc_c_chord_newbie',
    'npc_gear_photographer',
    'npc_ac_roadie',
  ];
  const members = npcIds.map((id) => MEMBER_BY_ID.get(id)!);
  const stars: MemberStar[] = [1, 1, 1, 1, 1];
  if (member) {
    const slot = member.id === 'member_bocchi' ? 0 : member.id === 'member_azusa' ? 1 : 2;
    members[slot] = member;
    stars[slot] = star;
  }
  const boundCardIds = members.map((m, idx) => getMemberBoundCardId(m, stars[idx] ?? 1));
  return { members, stars, boundCardIds };
}

export function runIsolatedBatch(params: {
  runs: number;
  seedPrefix: string;
  members: readonly MemberDef[];
  stars: readonly MemberStar[];
  extraCardIds: readonly string[];
  trackedCardIds: ReadonlySet<string>;
  skill: BattleBotSkill;
  targetScoreOverride?: number;
  enemyPoolIds?: readonly string[];
  initialNervousStacks?: number;
}): ModeABatchMetrics {
  let wins = 0;
  let effectiveTurnsSum = 0;
  let winScoreSum = 0;
  let overkillSum = 0;
  let playedTracked = 0;
  let unplayedTracked = 0;

  for (let i = 0; i < params.runs; i += 1) {
    const enemy = resolveModeAEnemy(i, params.targetScoreOverride, params.enemyPoolIds);
    const rng = new MultiStreamRng(`${params.seedPrefix}-${i}`);
    const deck: CardDef[] = [
      ...buildStarterDeck(),
      ...params.extraCardIds.map((id) => CARD_BY_ID.get(id)!).filter(Boolean),
    ];
    const session = new BattleSession({
      enemy,
      runFloor: 3,
      initialGold: 120,
      members: [...params.members],
      memberStars: [...params.stars],
      deck,
      initialNervousStacks: params.initialNervousStacks ?? 0,
      initialStamina: 0,
      rng,
    });
    const res = runAutoBattle(session, params.skill, {
      onCardPlayed: (_state, card) => {
        if (params.trackedCardIds.has(card.defId)) playedTracked += 1;
      },
      onBeforePerform: (state) => {
        const isLastTurn = state.turn >= state.maxTurns;
        for (const c of state.hand) {
          if (!params.trackedCardIds.has(c.defId)) continue;
          // 保留牌在非终局回合故意留手等待配合时不计为废牌；仅非保留牌每回合弃掉或保留牌终局仍未打出计入 DeadHand
          if (!c.retain || isLastTurn) {
            unplayedTracked += 1;
          }
        }
      },
    });
    const isWin = res.outcome === 'victory';
    if (isWin) {
      wins += 1;
      effectiveTurnsSum += res.turnsUsed;
      winScoreSum += res.totalScore;
      overkillSum += Math.max(0, (res.totalScore - enemy.targetScore) / Math.max(1, enemy.targetScore));
    } else {
      effectiveTurnsSum += 7;
    }
  }

  const appearancesInHand = playedTracked + unplayedTracked;
  return {
    runs: params.runs,
    wins,
    winRate: wins / params.runs,
    avgEffectiveTurns: effectiveTurnsSum / params.runs,
    avgWinScore: wins > 0 ? winScoreSum / wins : 0,
    overkillRatio: wins > 0 ? overkillSum / wins : 0,
    appearancesInHand,
    unplayedAtPerform: unplayedTracked,
    deadHandRate: appearancesInHand > 0 ? unplayedTracked / appearancesInHand : 0,
  };
}

/** 模式 A：单卡隔离回归评估（N=1000 对照实验，Common Random Numbers） */
export function evaluateCardIsolation(cardId: string, options: ModeAOptions = {}): ModeAEvaluationResult {
  const def: CardDef | undefined = CARD_BY_ID.get(cardId);
  if (!def) throw new Error(`Mode A unknown card: ${cardId}`);
  const runs = Math.max(10, Math.floor(options.runs ?? 1000));
  const copies = Math.max(1, Math.floor(options.copies ?? 2));
  const skill = options.skill ?? 'smart';
  const seedPrefix = options.seedPrefix ?? 'MODE-A-CARD';

  const team = buildBaselineCardTeam();
  const baseBatch = runIsolatedBatch({
    runs,
    seedPrefix,
    members: team.members,
    stars: [1, 1, 1, 1, 1],
    extraCardIds: team.boundCardIds,
    trackedCardIds: new Set<string>(),
    skill,
    targetScoreOverride: options.targetScoreOverride,
  });

  const extra = [...team.boundCardIds, ...Array.from({ length: copies }, () => def.id)];
  const treatBatch = runIsolatedBatch({
    runs,
    seedPrefix,
    members: team.members,
    stars: [1, 1, 1, 1, 1],
    extraCardIds: extra,
    trackedCardIds: new Set([def.id]),
    skill,
    targetScoreOverride: options.targetScoreOverride,
  });

  const deltaWinRate = treatBatch.winRate - baseBatch.winRate;
  const deltaTurnsSaved = baseBatch.avgEffectiveTurns - treatBatch.avgEffectiveTurns;
  const fitness = computeModeAFitness(deltaWinRate, deltaTurnsSaved, treatBatch.deadHandRate, treatBatch.overkillRatio);
  const { alerts, status } = classifyModeAAlerts(deltaWinRate, fitness, treatBatch.deadHandRate);

  return {
    subjectKind: 'card',
    id: def.id,
    name: def.name,
    rarity: def.rarity,
    colorOrBand: def.color,
    runs,
    copiesOrStar: copies,
    baselineWinRate: Number(baseBatch.winRate.toFixed(4)),
    treatmentWinRate: Number(treatBatch.winRate.toFixed(4)),
    deltaWinRate: Number(deltaWinRate.toFixed(4)),
    deltaTurnsSaved: Number(deltaTurnsSaved.toFixed(3)),
    deadHandRate: Number(treatBatch.deadHandRate.toFixed(4)),
    overkillRatio: Number(treatBatch.overkillRatio.toFixed(4)),
    fitness,
    staticNetValueAct1: evaluateCardStaticValue(def, 1).netValue,
    alerts,
    status,
  };
}

/** 模式 A：单角色隔离回归评估（N=1000 对照实验，测试角色被动 + 对应星级招牌卡整体净贡献） */
export function evaluateMemberIsolation(memberId: string, options: ModeAOptions = {}): ModeAEvaluationResult {
  const member = MEMBER_BY_ID.get(memberId);
  if (!member) throw new Error(`Mode A unknown member: ${memberId}`);
  const runs = Math.max(10, Math.floor(options.runs ?? 1000));
  const star: MemberStar = options.star ?? 1;
  const skill = options.skill ?? 'smart';
  const seedPrefix = options.seedPrefix ?? 'MODE-A-MEM';

  const baseTeam = buildMemberIsolationTeam(undefined, 1);
  const baseBatch = runIsolatedBatch({
    runs,
    seedPrefix,
    members: baseTeam.members,
    stars: baseTeam.stars,
    extraCardIds: baseTeam.boundCardIds,
    trackedCardIds: new Set<string>(),
    skill,
    targetScoreOverride: options.targetScoreOverride ?? MODE_A_MEMBER_TARGET_SCORE,
  });

  const treatTeam = buildMemberIsolationTeam(member, star);
  const boundCardId = getMemberBoundCardId(member, star);
  const treatBatch = runIsolatedBatch({
    runs,
    seedPrefix,
    members: treatTeam.members,
    stars: treatTeam.stars,
    extraCardIds: treatTeam.boundCardIds,
    trackedCardIds: new Set([boundCardId]),
    skill,
    targetScoreOverride: options.targetScoreOverride ?? MODE_A_MEMBER_TARGET_SCORE,
  });

  const deltaWinRate = treatBatch.winRate - baseBatch.winRate;
  const deltaTurnsSaved = baseBatch.avgEffectiveTurns - treatBatch.avgEffectiveTurns;
  const fitness = computeModeAFitness(deltaWinRate, deltaTurnsSaved, treatBatch.deadHandRate, treatBatch.overkillRatio);
  const { alerts, status } = classifyModeAAlerts(deltaWinRate, fitness, treatBatch.deadHandRate);

  return {
    subjectKind: 'member',
    id: member.id,
    name: member.name,
    rarity: member.rarity,
    colorOrBand: member.bandId,
    runs,
    copiesOrStar: star,
    baselineWinRate: Number(baseBatch.winRate.toFixed(4)),
    treatmentWinRate: Number(treatBatch.winRate.toFixed(4)),
    deltaWinRate: Number(deltaWinRate.toFixed(4)),
    deltaTurnsSaved: Number(deltaTurnsSaved.toFixed(3)),
    deadHandRate: Number(treatBatch.deadHandRate.toFixed(4)),
    overkillRatio: Number(treatBatch.overkillRatio.toFixed(4)),
    fitness,
    alerts,
    status,
  };
}

/** 批量运行 54 张通用卡与 25 名核心角色的模式 A 隔离回归扫描 */
export function runModeASweep(options: ModeAOptions & { includeMembers?: boolean } = {}): ModeASweepReport {
  const runs = Math.max(10, Math.floor(options.runs ?? 1000));
  const commonCards = getGeneralRewardPool(PHASE1_CARDS);
  const cards = commonCards
    .map((c) => evaluateCardIsolation(c.id, { ...options, runs }))
    .sort((a, b) => b.fitness - a.fitness);

  const members = options.includeMembers
    ? ALL_MEMBERS.filter((m) => m.rarity !== 'N')
        .map((m) => evaluateMemberIsolation(m.id, { ...options, runs }))
        .sort((a, b) => b.fitness - a.fitness)
    : [];

  return {
    runsPerSubject: runs,
    baselineWinRate: cards[0]?.baselineWinRate ?? 0,
    cards,
    members,
    overpoweredCards: cards.filter((c) => c.status === 'overpowered' || c.status === 'anomalous'),
    underpoweredCards: cards.filter((c) => c.status === 'underpowered' || c.status === 'anomalous'),
  };
}
