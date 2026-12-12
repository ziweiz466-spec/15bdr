/**
 * V4.5 演奏阶段角色区站位规则改写快照与角色演奏被动（纯逻辑，不修改 BattleState）
 * 严格遵循 GAME_SPEC.md §9.5 顺序：
 * 1. 双C位宣言（2 号位也视为 3 号位）
 * 2. 千早爱音 C 位复制（LV1 复制相邻较高 / LV3 变为左右相邻之和）
 * 3. Anon Tokyo（1/5 号位复制 3 号位最终结算分）
 * 4. 椎名立希 LV3（打牌 ≥6 张，左侧角色额外结算 1 次）
 * 5. 长崎素世 LV1/LV3（本回合后台每离场 1 牌，基础倍率 +0.3 / 独立倍率 ×1.3）
 */
import type { BattleState, MemberAbilityStep, MemberSlot } from './battle-types';
import { adjustMemberPerformScoresByEnemy, CENTER_SLOT_INDEX, MADARA_MEMBER_SCORE_CAP } from './enemy-traits';
import { applyExpPassivesToPerformSnapshot } from './member-passives-exp';
import { collectPerformExtraTriggers, recordMemberScoreDiff } from './perform-ability-steps';
import { getQuestGuitarHeroBonusFactor } from './quest-engine';
import { applyRelicMemberPerformBonuses, getRelicMemberPerformThresholdFactor } from './relic-hooks-extra';
import type { BattleMvpSummary } from './run-room-types';

export const DUAL_CENTER_SLOT_INDEX = 1; // 2 号位（0-based index 1）

export interface MemberPerformEntry {
  member: MemberSlot;
  score: number;
  memberMultFactor?: number;
  note: string;
}

export interface MemberPerformSnapshot {
  dualCenter: boolean;
  anonTokyoActive: boolean;
  entries: MemberPerformEntry[];
  abilitySteps: MemberAbilityStep[];
  extraTrigger?: {
    sourceMember: MemberSlot;
    targetMember: MemberSlot;
    score: number;
    note: string;
  };
  extraTriggers?: {
    sourceMember: MemberSlot;
    targetMember: MemberSlot;
    score: number;
    note: string;
  }[];
  soyoBaseMult?: { member: MemberSlot; amount: number; leftCount: number };
  soyoIndepMult?: { member: MemberSlot; mult: number; leftCount: number };
  extraBaseMults?: { member: MemberSlot; amount: number; note: string }[];
  extraIndepMults?: { member: MemberSlot; mult: number; note: string }[];
  madaraTruncatedCount?: number;
}

/** 查询角色当前即时能力值（含 N 卡萌新 1/5 号位 +2 站位被动，最低为 0） */
export function getMemberRawScore(member: MemberSlot): number {
  if (member.absent) return 0;
  const npcEdgeBonus =
    member.defId === 'npc_c_chord_newbie' && (member.slotIndex === 0 || member.slotIndex === 4) ? 2 : 0;
  return Math.max(0, member.baseScore + member.permBonus + member.tempBonus + npcEdgeBonus);
}

/** 判定本回合/演奏中是否激活「双C位宣言」（2 号位也视为 3 号位） */
export function isDualCenterActive(state: BattleState): boolean {
  if (state.turnCounters.dualCenterActive) return true;
  return state.backstage.some(
    (card) =>
      (card.backstagePerform || card.backstageSupport) &&
      card.performEffects?.some((eff) => eff.type === 'perform_rule_dual_center'),
  );
}

/** 判定角色当前是否视为位于 3 号位（C 位） */
export function isMemberInCenter(state: BattleState, member: MemberSlot): boolean {
  if (member.absent) return false;
  if (member.slotIndex === CENTER_SLOT_INDEX) return true;
  return isDualCenterActive(state) && member.slotIndex === DUAL_CENTER_SLOT_INDEX;
}

/** 判定后台是否存在激活的《Anon Tokyo》（全量复制） */
export function isAnonTokyoActive(state: BattleState): boolean {
  return state.backstage.some(
    (card) =>
      (card.backstageSupport || card.backstagePerform) &&
      card.performEffects?.some((eff) => eff.type === 'perform_rule_anon_tokyo'),
  );
}

/** 判定后台是否存在激活的 V5.0 3★《Anon Tokyo》（1/5 号位各复制 3 号位 50%） */
export function isAnonTokyoHalfActive(state: BattleState): boolean {
  return state.backstage.some(
    (card) =>
      (card.backstageSupport || card.backstagePerform) &&
      card.performEffects?.some((eff) => eff.type === 'perform_rule_anon_tokyo_half'),
  );
}

/** 计算演奏阶段角色区的完整快照（供计分引擎与预期预览共用） */
export function computeMemberPerformSnapshot(state: BattleState): MemberPerformSnapshot {
  const ordered = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const scores = ordered.map((m) => getMemberRawScore(m));
  const notes = ordered.map((m, idx) => `${m.slotIndex + 1}号位 ${m.name}: ${scores[idx]}`);

  const dualCenter = isDualCenterActive(state);
  const anonTokyoActive = isAnonTokyoActive(state);
  const anonTokyoHalfActive = isAnonTokyoHalfActive(state);
  const abilitySteps: MemberAbilityStep[] = [];
  const expExtras = applyExpPassivesToPerformSnapshot(state, ordered, scores, notes, abilitySteps);
  applyRelicMemberPerformBonuses(state, ordered, scores, notes, abilitySteps);

  // 1. 千早爱音 V5.1 C 位复制（1★ 左右邻位较低者 100% / 2★ 左右之和 60% / 3★ 左右之和 100%，均不低于自身）
  const anonIdx = ordered.findIndex((m) => m.defId === 'member_anon' && !m.absent && m.level >= 1);
  if (anonIdx >= 0) {
    const anon = ordered[anonIdx]!;
    if (isMemberInCenter(state, anon)) {
      const before = [...scores];
      const leftMember = ordered[anonIdx - 1];
      const rightMember = ordered[anonIdx + 1];
      const leftScore = leftMember && !leftMember.absent ? scores[anonIdx - 1]! : 0;
      const rightScore = rightMember && !rightMember.absent ? scores[anonIdx + 1]! : 0;
      const selfScore = scores[anonIdx]!;
      if (anon.level >= 3) {
        const merged = Math.max(selfScore, leftScore + rightScore);
        scores[anonIdx] = merged;
        notes[anonIdx] = `${anon.slotIndex + 1}号位 ${anon.name}【圣爱音】: 左右之和 ${leftScore}+${rightScore} → ${merged}`;
      } else if (anon.level === 2) {
        const boosted = Math.max(selfScore, Math.floor((leftScore + rightScore) * 0.6));
        scores[anonIdx] = boosted;
        notes[anonIdx] = `${anon.slotIndex + 1}号位 ${anon.name}【我要当 C 位 2★】: 左右之和 60% → ${boosted}`;
      } else {
        const copied = Math.max(selfScore, Math.min(leftScore, rightScore));
        scores[anonIdx] = copied;
        notes[anonIdx] = `${anon.slotIndex + 1}号位 ${anon.name}【我要当 C 位】: 复制左右较低者 ${copied}`;
      }
      recordMemberScoreDiff(abilitySteps, ordered, before, scores, {
        sourceKind: 'member',
        sourceId: anon.defId,
        sourceName: anon.name,
        label: anon.level >= 3 ? '圣爱音' : '我要当 C 位',
      });
    }
  }

  // 2. Anon Tokyo（全量复制 / V5.0 3★ 招牌卡：1/5 号位各复制 3 号位 50%）
  if (anonTokyoActive || anonTokyoHalfActive) {
    const before = [...scores];
    const slot3Score = ordered[CENTER_SLOT_INDEX] && !ordered[CENTER_SLOT_INDEX]!.absent ? scores[CENTER_SLOT_INDEX]! : 0;
    const slot2Score =
      dualCenter && ordered[DUAL_CENTER_SLOT_INDEX] && !ordered[DUAL_CENTER_SLOT_INDEX]!.absent
        ? scores[DUAL_CENTER_SLOT_INDEX]!
        : 0;
    const centerCopyScore = dualCenter ? Math.max(slot2Score, slot3Score) : slot3Score;
    const edgeScore = anonTokyoActive ? centerCopyScore : Math.floor(centerCopyScore * 0.5);
    const label = anonTokyoActive ? `复制 C 位 ${edgeScore}` : `复制 C 位 50% → ${edgeScore}`;
    for (const edgeIdx of [0, 4]) {
      const edgeMember = ordered[edgeIdx];
      if (edgeMember && !edgeMember.absent) {
        scores[edgeIdx] = edgeScore;
        notes[edgeIdx] = `${edgeMember.slotIndex + 1}号位 ${edgeMember.name}【Anon Tokyo】: ${label}`;
      }
    }
    const bsCard = state.backstage.find(
      (c) =>
        (c.backstageSupport || c.backstagePerform) &&
        c.performEffects?.some((e) => e.type === 'perform_rule_anon_tokyo' || e.type === 'perform_rule_anon_tokyo_half'),
    );
    recordMemberScoreDiff(abilitySteps, ordered, before, scores, {
      sourceKind: 'backstage',
      sourceId: bsCard?.uid ?? 'anon_tokyo',
      sourceName: bsCard?.name ?? 'Anon Tokyo',
      label: 'Anon Tokyo',
    });
  }

  const enemyAdj = adjustMemberPerformScoresByEnemy(state, ordered, scores);
  recordMemberScoreDiff(abilitySteps, ordered, scores, enemyAdj.scores, {
    sourceKind: 'enemy',
    sourceId: state.enemy.id,
    sourceName: state.enemy.name,
    label: state.enemy.traitTitle || '敌方特质',
  });
  const preThresholdScores = [...enemyAdj.scores];
  const postHeroScores = [...enemyAdj.scores];
  const heroFactors = new Map<string, number>();
  const scouterBefore = [...enemyAdj.scores];
  const scouterAfter = [...enemyAdj.scores];
  const scouterFactors = new Map<string, number>();

  const entries: MemberPerformEntry[] = ordered.map((member, idx) => {
    let finalScore = enemyAdj.scores[idx]!;
    let multFactor = expExtras.memberMultFactors?.get(member.defId) ?? 1;
    const suffix = enemyAdj.notes[idx];
    let finalNote = suffix ? `${notes[idx]} (${suffix})` : notes[idx]!;
    const heroFactor = getQuestGuitarHeroBonusFactor(state, finalScore);
    if (heroFactor > 1) {
      finalScore = Math.floor(finalScore * heroFactor);
      postHeroScores[idx] = finalScore;
      scouterBefore[idx] = finalScore;
      heroFactors.set(member.defId, heroFactor);
      multFactor = Number((multFactor * heroFactor).toFixed(4));
      finalNote = `${finalNote} [吉他英雄 ×${heroFactor} → ${finalScore}]`;
    }
    const scouterFactor = getRelicMemberPerformThresholdFactor(state.relicIds, finalScore);
    if (scouterFactor > 1) {
      finalScore = Math.floor(finalScore * scouterFactor);
      scouterAfter[idx] = finalScore;
      scouterFactors.set(member.defId, scouterFactor);
      multFactor = Number((multFactor * scouterFactor).toFixed(4));
      finalNote = `${finalNote} [战力探测 ×${scouterFactor} → ${finalScore}]`;
    } else {
      scouterAfter[idx] = finalScore;
    }
    return {
      member,
      score: finalScore,
      memberMultFactor: multFactor !== 1 ? multFactor : undefined,
      note: finalNote,
    };
  });
  recordMemberScoreDiff(
    abilitySteps, ordered, preThresholdScores, postHeroScores,
    { sourceKind: 'quest', sourceId: 'quest_guitar_hero', sourceName: '吉他英雄之路', label: '任务光环' },
    heroFactors,
  );
  recordMemberScoreDiff(
    abilitySteps, ordered, scouterBefore, scouterAfter,
    { sourceKind: 'relic', sourceId: 'relic_scouter', sourceName: '战斗力探测器', label: '战力探测' },
    scouterFactors,
  );

  let madaraTruncatedCount = 0;
  if (state.enemy.traitId === 'act3_madara') {
    const beforeMadara = entries.map((e) => e.score);
    const afterMadara = entries.map((e) => {
      if (!e.member.absent && e.score > MADARA_MEMBER_SCORE_CAP) {
        madaraTruncatedCount += 1;
        e.score = MADARA_MEMBER_SCORE_CAP;
        e.note = `${e.note} [宇智波斑单核限伤→${MADARA_MEMBER_SCORE_CAP}]`;
      }
      return e.score;
    });
    if (madaraTruncatedCount > 0) {
      recordMemberScoreDiff(abilitySteps, ordered, beforeMadara, afterMadara, {
        sourceKind: 'enemy', sourceId: state.enemy.id, sourceName: state.enemy.name, label: '单核限伤',
      });
    }
  }

  // 3. 椎名立希 V5.1 3★ + 后台【返场重奏】站位安可额外结算
  const extraTriggers = collectPerformExtraTriggers(state, ordered, entries);
  const extraTrigger = extraTriggers[0];

  // 4. 长崎素世 V5.1 1★/2★/3★：本回合后台每离场 2 牌，基础倍率 +0.4 / +0.5 / 独立倍率 ×1.25
  let soyoBaseMult: MemberPerformSnapshot['soyoBaseMult'];
  let soyoIndepMult: MemberPerformSnapshot['soyoIndepMult'];
  const leftCount = state.turnCounters.backstageLeftCount;
  const leaveGroups = Math.floor(leftCount / 2);
  const soyo = ordered.find((m) => m.defId === 'member_soyo' && !m.absent && m.level >= 1);
  if (soyo && leaveGroups > 0) {
    if (soyo.level >= 3) {
      soyoIndepMult = {
        member: soyo,
        mult: Number(Math.pow(1.25, leaveGroups).toFixed(4)),
        leftCount,
      };
    } else {
      const perGroup = soyo.level === 2 ? 0.5 : 0.4;
      soyoBaseMult = {
        member: soyo,
        amount: Number((perGroup * leaveGroups).toFixed(4)),
        leftCount,
      };
    }
  }

  return {
    dualCenter,
    anonTokyoActive: anonTokyoActive || anonTokyoHalfActive,
    entries,
    abilitySteps,
    extraTrigger,
    extraTriggers,
    soyoBaseMult,
    soyoIndepMult,
    extraBaseMults: expExtras.extraBaseMults,
    extraIndepMults: expExtras.extraIndepMults,
    madaraTruncatedCount,
  };
}

/** 每次演奏结算时累加各角色演出贡献分并刷新单回合峰值（供战后 MVP 展示） */
export function recordMemberContribution(state: BattleState, snapshot: MemberPerformSnapshot): void {
  const turnScores: Record<string, number> = {};
  for (const entry of snapshot.entries) {
    if (entry.score <= 0) continue;
    turnScores[entry.member.defId] = (turnScores[entry.member.defId] ?? 0) + entry.score;
  }
  for (const trig of snapshot.extraTriggers ?? (snapshot.extraTrigger ? [snapshot.extraTrigger] : [])) {
    if (trig.score > 0) {
      const id = trig.sourceMember.defId;
      turnScores[id] = (turnScores[id] ?? 0) + trig.score;
    }
  }
  const contrib = state.battleCounters.memberContribution;
  const peak = state.battleCounters.memberPeakTurn;
  for (const [defId, score] of Object.entries(turnScores)) {
    contrib[defId] = (contrib[defId] ?? 0) + score;
    peak[defId] = Math.max(peak[defId] ?? 0, score);
  }
}

/** 计算本场战斗的 MVP 成员与高光数据（若未发生演奏则按当前即时能力值回退） */
export function computeBattleMvp(state: BattleState): BattleMvpSummary | undefined {
  const members = [...state.members].filter((m) => !m.absent).sort((a, b) => a.slotIndex - b.slotIndex);
  if (members.length === 0) return undefined;

  const contrib = state.battleCounters.memberContribution;
  const peak = state.battleCounters.memberPeakTurn;
  const recordedTotal = members.reduce((sum, m) => sum + Math.max(0, contrib[m.defId] ?? 0), 0);

  const scoreOf = (m: MemberSlot): number =>
    recordedTotal > 0 ? Math.max(0, contrib[m.defId] ?? 0) : getMemberRawScore(m);
  const peakOf = (m: MemberSlot): number =>
    recordedTotal > 0 ? Math.max(0, peak[m.defId] ?? 0) : getMemberRawScore(m);

  const total = members.reduce((sum, m) => sum + scoreOf(m), 0);
  let best = members[0]!;
  for (const m of members.slice(1)) {
    const diff = scoreOf(m) - scoreOf(best);
    if (diff > 0 || (diff === 0 && peakOf(m) > peakOf(best))) best = m;
  }

  const bestScore = scoreOf(best);
  return {
    memberDefId: best.defId,
    memberName: best.name,
    contributionScore: bestScore,
    sharePercent: total > 0 ? Math.round((bestScore / total) * 100) : Math.round(100 / members.length),
    peakSingleTurnScore: peakOf(best),
  };
}
