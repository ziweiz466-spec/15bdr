/**
 * 演奏前「角色能力发动结算」步骤收集器与 GBC/Ave 演奏快照计算
 * 从 member-passives-flip.ts 拆分，严守单文件 350 行红线，严禁依赖 DOM。
 */
import { cardMatchesColor, countBackstageColorStacks } from './backstage';
import type { BattleState, MemberAbilityStep, MemberAbilityTargetDelta, MemberSlot } from './battle-types';
import { countBackstageDistinctColors } from './card-keywords';
import { isBackstageTimeStopped } from './enemy-traits';
import type { ExpMemberPerformExtra } from './member-passives-exp';
import { hasDoubleFirstYellowBackstageRelic } from './relics';

export interface AbilityStepMeta {
  sourceKind: MemberAbilityStep['sourceKind'];
  sourceId: string;
  sourceName: string;
  label: string;
  notePrefix?: string;
}

/** 比对前后能力值数组并生成一条 MemberAbilityStep（无任何角色能力值变动则忽略） */
export function recordMemberScoreDiff(
  steps: MemberAbilityStep[] | undefined,
  ordered: readonly MemberSlot[],
  beforeScores: readonly number[],
  afterScores: readonly number[],
  meta: AbilityStepMeta,
  factorByDefId?: ReadonlyMap<string, number>,
): void {
  if (!steps) return;
  const targets: MemberAbilityTargetDelta[] = [];
  for (let i = 0; i < ordered.length; i += 1) {
    const m = ordered[i]!;
    if (m.absent) continue;
    const beforeScore = beforeScores[i] ?? 0;
    const afterScore = afterScores[i] ?? 0;
    const delta = afterScore - beforeScore;
    if (delta === 0) continue;
    targets.push({
      memberDefId: m.defId,
      memberName: m.name,
      slotIndex: m.slotIndex,
      beforeScore,
      afterScore,
      delta,
      factor: factorByDefId?.get(m.defId),
    });
  }
  if (targets.length === 0) return;

  const summary =
    targets.length === 1
      ? `${targets[0]!.memberName} ${targets[0]!.delta > 0 ? `+${targets[0]!.delta}` : targets[0]!.delta}（→${targets[0]!.afterScore}）`
      : targets
          .map((t) => `${t.memberName}${t.delta > 0 ? `+${t.delta}` : t.delta}`)
          .join(' / ');
  const prefix = meta.notePrefix ?? `${meta.sourceName}【${meta.label}】`;
  steps.push({
    sourceKind: meta.sourceKind,
    sourceId: meta.sourceId,
    sourceName: meta.sourceName,
    label: meta.label,
    note: `${prefix}：${summary}`,
    targets,
  });
}

/** 演奏快照叠加：海老冢智、RUPA、若叶睦(表/里)、三角初华(里)、八幡海铃(里) */
export function applyGbcAndAvePerformSnapshot(
  state: BattleState,
  ordered: readonly MemberSlot[],
  scores: number[],
  notes: string[],
  out: ExpMemberPerformExtra,
  abilitySteps?: MemberAbilityStep[],
): void {
  // 1. 海老冢智：演奏时手牌 <= 2 张，1★自身+10 / 2★自身+15 / 3★全队+8
  const tomoIdx = ordered.findIndex((m) => m.defId === 'member_tomo' && !m.absent && m.level >= 1);
  if (tomoIdx >= 0 && state.hand.length <= 2) {
    const before = [...scores];
    const tomo = ordered[tomoIdx]!;
    if (tomo.level >= 3) {
      ordered.forEach((m, i) => {
        if (!m.absent) {
          scores[i] = scores[i]! + 8;
          notes[i] = `${notes[i]} [精打细算 +8]`;
        }
      });
    } else {
      const gain = tomo.level === 2 ? 15 : 10;
      scores[tomoIdx] = scores[tomoIdx]! + gain;
      notes[tomoIdx] = `${notes[tomoIdx]} [精打细算 +${gain}]`;
    }
    recordMemberScoreDiff(abilitySteps, ordered, before, scores, {
      sourceKind: 'member',
      sourceId: tomo.defId,
      sourceName: tomo.name,
      label: '精打细算',
    });
  }

  // 2. RUPA：后台每有 1 层/张绿/紫牌，自身与左右邻位演奏分 +3 / +4 / +5；3★ 且后台满 6 格时独立倍率 ×1.3
  const rupaIdx = ordered.findIndex((m) => m.defId === 'member_rupa' && !m.absent && m.level >= 1);
  if (rupaIdx >= 0) {
    const rupa = ordered[rupaIdx]!;
    const gpCount = countBackstageColorStacks(state.backstage, ['green', 'purple']);
    if (gpCount > 0) {
      const before = [...scores];
      const per = rupa.level >= 3 ? 5 : rupa.level === 2 ? 4 : 3;
      const gain = per * gpCount;
      for (const targetIdx of [rupaIdx - 1, rupaIdx, rupaIdx + 1]) {
        const target = ordered[targetIdx];
        if (!target || target.absent) continue;
        scores[targetIdx] = scores[targetIdx]! + gain;
        notes[targetIdx] = `${notes[targetIdx]} [微醺律动 +${gain}]`;
      }
      recordMemberScoreDiff(abilitySteps, ordered, before, scores, {
        sourceKind: 'member',
        sourceId: rupa.defId,
        sourceName: rupa.name,
        label: '微醺律动',
      });
    }
    if (rupa.level >= 3 && state.backstage.length >= 6) {
      out.extraIndepMults.push({ member: rupa, mult: 1.3, note: '【微醺律动 3★】后台满 6 格：独立倍率 ×1.3' });
    }
  }

  // 3. 若叶睦：表(锁位自身+12/+18/+26)；里 Mortis(每 1 锁位角色基础倍率 +0.35/+0.5/+0.7)
  const mutsumiIdx = ordered.findIndex((m) => m.defId === 'member_mutsumi' && !m.absent && m.level >= 1);
  if (mutsumiIdx >= 0) {
    const mutsumi = ordered[mutsumiIdx]!;
    if (!mutsumi.flipped && mutsumi.locked) {
      const before = [...scores];
      const gain = mutsumi.level >= 3 ? 26 : mutsumi.level === 2 ? 18 : 12;
      scores[mutsumiIdx] = scores[mutsumiIdx]! + gain;
      notes[mutsumiIdx] = `${notes[mutsumiIdx]} [沉默人偶 +${gain}]`;
      recordMemberScoreDiff(abilitySteps, ordered, before, scores, {
        sourceKind: 'member',
        sourceId: mutsumi.defId,
        sourceName: mutsumi.name,
        label: '沉默人偶',
      });
    } else if (mutsumi.flipped) {
      const lockedCount = ordered.filter((m) => !m.absent && m.locked).length;
      if (lockedCount > 0) {
        const per = mutsumi.level >= 3 ? 0.7 : mutsumi.level === 2 ? 0.5 : 0.35;
        const amt = Number((per * lockedCount).toFixed(4));
        out.extraBaseMults.push({ member: mutsumi, amount: amt, note: `【Mortis】场上 ${lockedCount} 锁位：基础倍率 +${amt}` });
      }
    }
  }

  // 4. 三角初华 [Doloris]：后台每有 1 层/张白/紫牌，独立倍率 ×1.08 / ×1.12 / ×1.18
  const uika = ordered.find((m) => m.defId === 'member_uika' && !m.absent && m.level >= 1 && m.flipped);
  if (uika) {
    const wpCount = countBackstageColorStacks(state.backstage, ['white', 'purple']);
    if (wpCount > 0) {
      const per = uika.level >= 3 ? 1.18 : uika.level === 2 ? 1.12 : 1.08;
      const mult = Number(Math.pow(per, wpCount).toFixed(4));
      out.extraIndepMults.push({ member: uika, mult, note: `【Doloris】后台 ${wpCount} 白/紫牌：独立倍率 ×${mult}` });
    }
  }

  // 5. 八幡海铃 [Timoris]：后台每有 1 种颜色，基础倍率 +0.25 / +0.35 / +0.5
  const umiri = ordered.find((m) => m.defId === 'member_umiri' && !m.absent && m.level >= 1 && m.flipped);
  if (umiri) {
    const colors = countBackstageDistinctColors(state.backstage);
    if (colors > 0) {
      const per = umiri.level >= 3 ? 0.5 : umiri.level === 2 ? 0.35 : 0.25;
      const amt = Number((per * colors).toFixed(4));
      out.extraBaseMults.push({ member: umiri, amount: amt, note: `【Timoris】后台 ${colors} 色：基础倍率 +${amt}` });
    }
  }
}

export interface PerformExtraTriggerEntry {
  sourceMember: MemberSlot;
  targetMember: MemberSlot;
  score: number;
  note: string;
}

/** 收集立希 3★ 与后台【返场重奏】等演奏期角色额外结算（安可）步骤 */
export function collectPerformExtraTriggers(
  state: BattleState,
  ordered: readonly MemberSlot[],
  entries: readonly { member: MemberSlot; score: number }[],
): PerformExtraTriggerEntry[] {
  const extraTriggers: PerformExtraTriggerEntry[] = [];
  const takiIdx = ordered.findIndex((m) => m.defId === 'member_taki' && !m.absent && m.level >= 3);
  if (takiIdx > 0 && state.turnCounters.cardsPlayed >= 8) {
    const leftMember = ordered[takiIdx - 1];
    if (leftMember && !leftMember.absent) {
      const extraScore = entries[takiIdx - 1]!.score;
      extraTriggers.push({
        sourceMember: ordered[takiIdx]!,
        targetMember: leftMember,
        score: extraScore,
        note: `【曲子是我写的】${leftMember.name} 额外结算 +${extraScore}`,
      });
    }
  }
  const timeStopped = isBackstageTimeStopped(state);
  const hasCondenserMic = hasDoubleFirstYellowBackstageRelic(state.relicIds);
  let condenserUsed = false;
  for (const bsCard of state.backstage) {
    const skipStop = timeStopped && (Boolean(bsCard.backstageSupport) || bsCard.color === 'green');
    if (skipStop || (!bsCard.backstageSupport && !bsCard.backstagePerform)) continue;
    const isFirstYellow =
      hasCondenserMic && !condenserUsed && Boolean(bsCard.backstagePerform) && cardMatchesColor(bsCard.color, 'yellow');
    if (isFirstYellow) condenserUsed = true;
    for (const eff of bsCard.performEffects ?? []) {
      if (eff.type !== 'perform_slot_encore') continue;
      const targetEntry = entries[eff.slotIndex];
      if (!targetEntry || targetEntry.member.absent) continue;
      const repeats = eff.encoreCount * (isFirstYellow ? 2 : 1);
      for (let i = 0; i < repeats; i += 1) {
        extraTriggers.push({
          sourceMember: targetEntry.member,
          targetMember: targetEntry.member,
          score: targetEntry.score,
          note: `【${bsCard.name}】${eff.slotIndex + 1}号位 ${targetEntry.member.name} 安可 +${targetEntry.score}`,
        });
      }
    }
  }
  return extraTriggers;
}
