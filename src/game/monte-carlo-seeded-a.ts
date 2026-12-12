/**
 * D-053 Seeded Mode A：流派机制协同卡种子卡组回归模拟器（默认 N = 500 场 6 回合）
 * 对标为「增幅回路」或「桥接」的 12+2 张机制协同卡，在预设含 2–3 张同轴核心组件的种子卡组下
 * 评估边际 ΔWinRate、DeadHandRate 与 Fitness，避免孤立塞入初始 12 卡被误判为废卡。
 * 纯逻辑模块，严禁依赖 DOM 或 Math.random。
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import type { CardDef, MemberDef, MemberStar } from '../content/types';
import { buildBaselineCardTeam, runIsolatedBatch, type ModeAEvaluationResult, type ModeAOptions } from './monte-carlo-mode-a';
import { classifyModeAAlerts, computeModeAFitness } from './monte-carlo-mode-a-report';
import { evaluateCardStaticValue } from './value-baseline';

export type SeededCardRole = 'amp_loop' | 'bridge';

export interface SeededArchetypePreset {
  cardId: string;
  archetype: string;
  role: SeededCardRole;
  seedCoreCardIds: readonly string[];
  targetScore: number;
  copies?: number;
  initialNervousStacks?: number;
  enemyPoolIds?: readonly string[];
  memberSlotOverrides?: Readonly<Record<number, { memberId: string; star: MemberStar }>>;
}

export interface SeededModeAResult extends ModeAEvaluationResult {
  archetype: string;
  role: SeededCardRole;
  seedCoreCardIds: readonly string[];
  targetScore: number;
}

export interface SeededModeASweepReport {
  runsPerSubject: number;
  results: SeededModeAResult[];
  overpoweredCards: SeededModeAResult[];
  underpoweredCards: SeededModeAResult[];
}

/** V6.1 12+2 张协作链与黑牌交互卡的同轴种子卡组预设 */
export const SEEDED_MODE_A_PRESETS: readonly SeededArchetypePreset[] = [
  // 1. 酝酿流
  {
    cardId: 'yellow_dual_deck_dub',
    archetype: '酝酿流',
    role: 'amp_loop',
    copies: 1,
    seedCoreCardIds: ['red_underground_demo', 'red_trump_solo', 'blue_master_remaster', 'blue_force_cut'],
    targetScore: 345,
  },
  {
    cardId: 'blue_master_remaster',
    archetype: '酝酿流',
    role: 'bridge',
    copies: 1,
    seedCoreCardIds: ['red_underground_demo', 'red_underground_demo', 'red_trump_solo', 'blue_tape_swap'],
    targetScore: 350,
  },
  // 2. 白牌/衍生流
  {
    cardId: 'yellow_merch_reprint',
    archetype: '白牌/衍生流',
    role: 'amp_loop',
    copies: 1,
    seedCoreCardIds: ['blue_plant_mines', 'token_strawberry_cake', 'event_faded_lyrics'],
    targetScore: 430,
    memberSlotOverrides: { 0: { memberId: 'member_yui', star: 1 } },
  },
  {
    cardId: 'yellow_lightstick_sea',
    archetype: '白牌/衍生流',
    role: 'bridge',
    copies: 1,
    seedCoreCardIds: ['yellow_tea_table', 'blue_plant_mines', 'token_strawberry_cake'],
    targetScore: 435,
    memberSlotOverrides: { 0: { memberId: 'member_yui', star: 1 }, 1: { memberId: 'member_rana', star: 1 } },
  },
  // 3. 绿状态流
  {
    cardId: 'yellow_reverb_amp',
    archetype: '绿状态流',
    role: 'amp_loop',
    copies: 1,
    seedCoreCardIds: ['red_full_momentum', 'blue_midnight_compose', 'prism_improv_mod'],
    targetScore: 375,
  },
  {
    cardId: 'blue_soundfield_filter',
    archetype: '绿状态流',
    role: 'bridge',
    copies: 1,
    seedCoreCardIds: ['red_full_momentum', 'blue_midnight_compose', 'prism_improv_mod'],
    targetScore: 350,
    initialNervousStacks: 2,
  },
  // 4. 倒计时流
  {
    cardId: 'blue_sustain_pedal',
    archetype: '倒计时流',
    role: 'amp_loop',
    copies: 1,
    seedCoreCardIds: ['blue_delay_pedal', 'yellow_resonance_doubler', 'yellow_finale_countdown'],
    targetScore: 390,
  },
  {
    cardId: 'red_pickup_cutin',
    archetype: '倒计时流',
    role: 'bridge',
    copies: 1,
    seedCoreCardIds: ['blue_delay_pedal', 'yellow_resonance_doubler', 'yellow_finale_countdown'],
    targetScore: 390,
  },
  // 5. 站位/锁位流
  {
    cardId: 'yellow_fixed_camera',
    archetype: '站位/锁位流',
    role: 'amp_loop',
    copies: 1,
    seedCoreCardIds: ['red_mic_grab', 'yellow_full_mic', 'red_duo_spotlight'],
    targetScore: 355,
    enemyPoolIds: ['enemy_act1_dingzhen', 'enemy_act1_dingzhen', 'enemy_act1_nyanpasu'],
  },
  {
    cardId: 'blue_stage_sprint',
    archetype: '站位/锁位流',
    role: 'bridge',
    copies: 1,
    seedCoreCardIds: ['red_mic_grab', 'red_mic_grab', 'red_mic_grab', 'yellow_full_mic'],
    targetScore: 475,
    enemyPoolIds: ['enemy_act1_dingzhen', 'enemy_act1_dingzhen', 'enemy_act1_nyanpasu'],
    memberSlotOverrides: { 0: { memberId: 'member_bocchi', star: 1 }, 1: { memberId: 'member_subaru', star: 1 } },
  },
  // 6. 保留控手流
  {
    cardId: 'blue_score_bookmark',
    archetype: '保留控手流',
    role: 'amp_loop',
    copies: 1,
    seedCoreCardIds: ['blue_auto_mixer', 'blue_lyrics_sticky', 'red_headbang'],
    targetScore: 365,
    memberSlotOverrides: { 0: { memberId: 'member_uika', star: 1 } },
  },
  {
    cardId: 'prism_breath_rest',
    archetype: '保留控手流',
    role: 'bridge',
    copies: 1,
    seedCoreCardIds: ['blue_auto_mixer', 'blue_lyrics_sticky', 'yellow_freeze_note', 'red_headbang'],
    targetScore: 350,
    initialNervousStacks: 2,
  },
  // 7. 诅咒/黑牌流（+2 黑牌交互卡）
  {
    cardId: 'yellow_scandal_traffic',
    archetype: '黑牌诅咒流',
    role: 'amp_loop',
    copies: 1,
    seedCoreCardIds: ['curse_high_pitch', 'curse_lyric_freeze', 'curse_joint_default'],
    targetScore: 300,
  },
  {
    cardId: 'blue_pr_delete_post',
    archetype: '黑牌诅咒流',
    role: 'bridge',
    copies: 1,
    seedCoreCardIds: ['curse_high_pitch', 'curse_lyric_freeze', 'curse_joint_default', 'red_emotional_outburst'],
    targetScore: 265,
    initialNervousStacks: 1,
  },
];

function buildSeededTeam(preset: SeededArchetypePreset): {
  members: MemberDef[];
  stars: MemberStar[];
  boundCardIds: string[];
} {
  const base = buildBaselineCardTeam();
  const members = [...base.members];
  const stars: MemberStar[] = [1, 1, 1, 1, 1];
  if (preset.memberSlotOverrides) {
    for (const [slotStr, spec] of Object.entries(preset.memberSlotOverrides)) {
      const slot = Number(slotStr);
      const overrideMember = MEMBER_BY_ID.get(spec.memberId);
      if (overrideMember && slot >= 0 && slot < members.length) {
        members[slot] = overrideMember;
        stars[slot] = spec.star;
      }
    }
  }
  const boundCardIds = members.map((m, idx) => {
    const s = stars[idx] ?? 1;
    if (m.signatureCardIds && m.signatureCardIds.length > 0) {
      return m.signatureCardIds[Math.min(m.signatureCardIds.length - 1, s - 1)]!;
    }
    return m.starterCardId;
  });
  return { members, stars, boundCardIds };
}

/** 评估单张机制协同卡在预设种子卡组下的边际回归表现 */
export function evaluateSeededCardIsolation(
  preset: SeededArchetypePreset,
  options: ModeAOptions = {},
): SeededModeAResult {
  const def: CardDef | undefined = CARD_BY_ID.get(preset.cardId);
  if (!def) throw new Error(`Seeded Mode A unknown card: ${preset.cardId}`);

  const runs = Math.max(10, Math.floor(options.runs ?? 500));
  const copies = Math.max(1, Math.floor(options.copies ?? preset.copies ?? 1));
  const skill = options.skill ?? 'smart';
  const seedPrefix = `${options.seedPrefix ?? 'SEEDED-A'}-${preset.cardId}`;
  const targetScore = options.targetScoreOverride ?? preset.targetScore;
  const team = buildSeededTeam(preset);

  const baseExtra = [...team.boundCardIds, ...preset.seedCoreCardIds];
  const baseBatch = runIsolatedBatch({
    runs,
    seedPrefix,
    members: team.members,
    stars: team.stars,
    extraCardIds: baseExtra,
    trackedCardIds: new Set<string>(),
    skill,
    targetScoreOverride: targetScore,
    enemyPoolIds: preset.enemyPoolIds,
    initialNervousStacks: preset.initialNervousStacks,
  });

  const treatExtra = [...baseExtra, ...Array.from({ length: copies }, () => def.id)];
  const treatBatch = runIsolatedBatch({
    runs,
    seedPrefix,
    members: team.members,
    stars: team.stars,
    extraCardIds: treatExtra,
    trackedCardIds: new Set([def.id]),
    skill,
    targetScoreOverride: targetScore,
    enemyPoolIds: preset.enemyPoolIds,
    initialNervousStacks: preset.initialNervousStacks,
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
    archetype: preset.archetype,
    role: preset.role,
    seedCoreCardIds: [...preset.seedCoreCardIds],
    targetScore,
  };
}

/** 批量运行 V6.1 全部 12+2 张流派协作/黑牌交互卡的 Seeded Mode A 回归（默认 N=500） */
export function runSeededModeASweep(options: ModeAOptions = {}): SeededModeASweepReport {
  const runs = Math.max(10, Math.floor(options.runs ?? 500));
  const results = SEEDED_MODE_A_PRESETS.map((preset) => evaluateSeededCardIsolation(preset, { ...options, runs }));
  return {
    runsPerSubject: runs,
    results,
    overpoweredCards: results.filter((r) => r.status === 'overpowered' || r.status === 'anomalous'),
    underpoweredCards: results.filter((r) => r.status === 'underpowered' || r.status === 'anomalous'),
  };
}
