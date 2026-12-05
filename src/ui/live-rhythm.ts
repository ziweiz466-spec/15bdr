/**
 * P2-3c 音游化 Live 演出纯逻辑层（零 DOM 依赖，支持 Vitest 完整单测）
 * 涵盖：三档能力值编曲密度分级、1→5 号位乐器轨映射、打牌音游判定特效、终局判定词
 */
import type { BattleState, CardInstance, ScoreStep } from '../game/battle-types';
import { deduplicateMemberTracks, type TrackVoiceVariant } from './live-presets';

export type InstrumentTrackId =
  | 'bass'
  | 'drums'
  | 'vocal'
  | 'rhythm_guitar'
  | 'lead_guitar'
  | 'backstage_synth';

export type IntensityTier = 1 | 2 | 3;

export type JudgementRank = 'GOOD' | 'GREAT' | 'PERFECT!' | 'ALL PERFECT!!';

export type CardHitCueKind = 'hit' | 'critical' | 'sync' | 'boost' | 'max';

export interface CardHitCue {
  kind: CardHitCueKind;
  label: string;
  accent: string;
  ringCount: 1 | 2;
  heavy: boolean;
}

export interface LiveTrackSlotState {
  trackId: InstrumentTrackId;
  shortLabel: string;
  instrumentName: string;
  memberId?: string;
  memberName?: string;
  slotIndex?: number;
  active: boolean;
  tier: IntensityTier;
  justCutIn: boolean;
  color: string;
  voiceVariant?: TrackVoiceVariant;
}

export interface LiveMixSnapshot {
  tracks: LiveTrackSlotState[];
  activeCount: number;
  peakTier: IntensityTier;
  backstageActive: boolean;
}

export interface LiveJudgement {
  rank: JudgementRank;
  ratio: number;
  turnScore: number;
  targetScore: number;
  victory: boolean;
  sublabel: string;
  tierClass: 'good' | 'great' | 'perfect' | 'all-perfect';
}

const FALLBACK_SLOT_TRACKS: readonly InstrumentTrackId[] = [
  'bass',
  'drums',
  'vocal',
  'rhythm_guitar',
  'lead_guitar',
];

const MEMBER_INSTRUMENT_MAP: Readonly<Record<string, InstrumentTrackId>> = {
  member_soyo: 'bass',
  member_taki: 'drums',
  member_tomori: 'vocal',
  member_anon: 'rhythm_guitar',
  member_rana: 'lead_guitar',
};

const MEMBER_ACCENT_MAP: Readonly<Record<string, string>> = {
  member_anon: '#ff7b9c',
  member_tomori: '#6ca0d8',
  member_soyo: '#f5b841',
  member_taki: '#9b72cf',
  member_rana: '#58c996',
};

const TRACK_META: Readonly<Record<InstrumentTrackId, { shortLabel: string; instrumentName: string; defaultColor: string }>> = {
  bass: { shortLabel: 'BASS', instrumentName: '贝斯', defaultColor: '#f5b841' },
  drums: { shortLabel: 'DRUMS', instrumentName: '鼓组', defaultColor: '#9b72cf' },
  vocal: { shortLabel: 'VOCAL', instrumentName: '主唱', defaultColor: '#6ca0d8' },
  rhythm_guitar: { shortLabel: 'R.GT', instrumentName: '节奏吉他', defaultColor: '#ff7b9c' },
  lead_guitar: { shortLabel: 'L.GT', instrumentName: '主音吉他', defaultColor: '#58c996' },
  backstage_synth: { shortLabel: 'SYNTH', instrumentName: '舞台合声', defaultColor: '#d9f926' },
};

export function getInstrumentMeta(trackId: InstrumentTrackId): { shortLabel: string; instrumentName: string; defaultColor: string } {
  return TRACK_META[trackId];
}

/** 角色 ID → 专属乐器音轨（未来新乐队按站位平滑回退） */
export function resolveMemberInstrument(memberDefId: string, slotIndex: number): InstrumentTrackId {
  return MEMBER_INSTRUMENT_MAP[memberDefId] ?? FALLBACK_SLOT_TRACKS[((slotIndex % 5) + 5) % 5]!;
}

/** 角色当次能力值三档编曲密度：Tier 1 (<15) / Tier 2 (15~34) / Tier 3 (>=35) */
export function calcMemberIntensityTier(score: number): IntensityTier {
  if (score >= 35) return 3;
  if (score >= 15) return 2;
  return 1;
}

/** 后台与倍率高潮轨强度分级 */
export function calcBackstageIntensityTier(combinedMult: number, flatBonus = 0): IntensityTier {
  if (combinedMult >= 2.2 || flatBonus >= 50) return 3;
  if (combinedMult >= 1.4 || flatBonus >= 20) return 2;
  return 1;
}

/** 构建演奏初始 6 轨清单（按 1→5 号位顺序 + 同轨去重分流 + 第 6 轨后台高潮轨） */
export function createInitialLiveMix(state: BattleState): LiveMixSnapshot {
  const ordered = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const deduped = deduplicateMemberTracks(
    ordered.map((m) => ({
      memberId: m.defId,
      preferredTrack: resolveMemberInstrument(m.defId, m.slotIndex),
    })),
  );
  const tracks: LiveTrackSlotState[] = ordered.map((m, idx) => {
    const assign = deduped[idx]!;
    const trackId = assign.assignedTrack;
    const meta = TRACK_META[trackId];
    return {
      trackId,
      shortLabel: meta.shortLabel,
      instrumentName: meta.instrumentName,
      memberId: m.defId,
      memberName: m.name,
      slotIndex: m.slotIndex,
      active: false,
      tier: 1,
      justCutIn: false,
      color: MEMBER_ACCENT_MAP[m.defId] ?? meta.defaultColor,
      voiceVariant: assign.voiceVariant,
    };
  });
  tracks.push({
    trackId: 'backstage_synth',
    shortLabel: TRACK_META.backstage_synth.shortLabel,
    instrumentName: TRACK_META.backstage_synth.instrumentName,
    active: false,
    tier: 1,
    justCutIn: false,
    color: TRACK_META.backstage_synth.defaultColor,
  });
  return { tracks, activeCount: 0, peakTier: 1, backstageActive: false };
}

/** 推进演奏步骤时的 6 轨叠轨状态（返回新快照及本步切入信息） */
export function advanceLiveMixForStep(
  prev: LiveMixSnapshot,
  step: ScoreStep,
  combinedMult: number,
  flatBonus: number,
): { next: LiveMixSnapshot; cutInTrack?: InstrumentTrackId; cutInTier?: IntensityTier } {
  const tracks = prev.tracks.map((t) => ({ ...t, justCutIn: false }));
  let cutInTrack: InstrumentTrackId | undefined;
  let cutInTier: IntensityTier | undefined;

  if (step.block === 'members') {
    const target = tracks.find((t) => t.memberId === step.sourceId);
    if (target) {
      const scoreVal = step.deltaScore ?? (step.indepMult ? 42 : step.deltaBaseMult ? 22 : 10);
      const nextTier = calcMemberIntensityTier(scoreVal);
      target.tier = target.active ? (Math.max(target.tier, nextTier) as IntensityTier) : nextTier;
      target.active = true;
      target.justCutIn = true;
      cutInTrack = target.trackId;
      cutInTier = target.tier;
    }
  } else if (step.block === 'backstage' || step.block === 'hand') {
    const isPositive =
      (step.deltaBaseMult !== undefined && step.deltaBaseMult > 0) ||
      (step.indepMult !== undefined && step.indepMult > 1) ||
      (step.deltaScore !== undefined && step.deltaScore > 0);
    if (isPositive) {
      const synth = tracks.find((t) => t.trackId === 'backstage_synth');
      if (synth) {
        const tier = calcBackstageIntensityTier(combinedMult, flatBonus);
        synth.tier = synth.active ? (Math.max(synth.tier, tier) as IntensityTier) : tier;
        synth.active = true;
        synth.justCutIn = true;
        cutInTrack = synth.trackId;
        cutInTier = synth.tier;
      }
    }
  }

  let activeCount = 0;
  let peakTier: IntensityTier = 1;
  for (const t of tracks) {
    if (t.active) {
      activeCount += 1;
      if (t.tier > peakTier) peakTier = t.tier;
    }
  }
  const backstageActive = Boolean(tracks.find((t) => t.trackId === 'backstage_synth')?.active);

  return {
    next: { tracks, activeCount, peakTier, backstageActive },
    cutInTrack,
    cutInTier,
  };
}

/** 终局音游判定词计算（按单回合得分占目标分比例与是否提前斩杀） */
export function evaluateLiveJudgement(turnScore: number, targetScore: number, victory: boolean): LiveJudgement {
  const safeTarget = Math.max(1, targetScore);
  const safeTurn = Math.max(0, turnScore);
  const ratio = Number((safeTurn / safeTarget).toFixed(4));

  if (ratio >= 1.0 || (victory && ratio >= 0.55)) {
    return {
      rank: 'ALL PERFECT!!',
      ratio,
      turnScore: safeTurn,
      targetScore: safeTarget,
      victory,
      sublabel: ratio >= 1.0 ? 'ONE-TURN OVERKILL' : 'ENCORE FINISHER',
      tierClass: 'all-perfect',
    };
  }
  if (ratio >= 0.5 || victory) {
    return {
      rank: 'PERFECT!',
      ratio,
      turnScore: safeTurn,
      targetScore: safeTarget,
      victory,
      sublabel: victory ? 'STAGE CLEAR' : 'HIGH VOLTAGE',
      tierClass: 'perfect',
    };
  }
  if (ratio >= 0.25) {
    return {
      rank: 'GREAT',
      ratio,
      turnScore: safeTurn,
      targetScore: safeTarget,
      victory,
      sublabel: 'GROOVE ON',
      tierClass: 'great',
    };
  }
  return {
    rank: 'GOOD',
    ratio,
    turnScore: safeTurn,
    targetScore: safeTarget,
    victory,
    sublabel: 'KEEP THE BEAT',
    tierClass: 'good',
  };
}

/** 操作阶段打牌音游判定特效分级（不设无机制意义的 Combo 计数） */
export function resolveCardHitCue(
  card: CardInstance,
  opts?: { multed?: boolean; hadEvict?: boolean },
): CardHitCue {
  const hasMultEffect = Boolean(
    opts?.multed ||
      card.playEffects?.some(
        (e) =>
          e.type === 'multiply_member_score' ||
          e.type === 'conditional_multiply_member_score' ||
          (e.type === 'consume_all_backstage_by_id' && e.perCardMode === 'member_multiply'),
      ),
  );
  if (hasMultEffect || (card.color === 'red' && card.rarity === 'rare')) {
    return { kind: 'critical', label: 'CRITICAL!', accent: '#ff335c', ringCount: 2, heavy: true };
  }
  if (card.rarity === 'rare' || card.exhaust || card.color === 'prism') {
    return { kind: 'max', label: 'MAX!!', accent: '#d9f926', ringCount: 2, heavy: true };
  }
  if (card.color === 'red') {
    return { kind: 'hit', label: 'HIT!', accent: '#ff335c', ringCount: 1, heavy: false };
  }
  if (card.color === 'blue') {
    return { kind: 'sync', label: 'SYNC!', accent: '#1890ff', ringCount: 1, heavy: false };
  }
  if (card.color === 'yellow') {
    return { kind: 'boost', label: 'BOOST!', accent: '#f59e0b', ringCount: 1, heavy: false };
  }
  return { kind: 'hit', label: 'BEAT!', accent: '#12c978', ringCount: 1, heavy: false };
}
