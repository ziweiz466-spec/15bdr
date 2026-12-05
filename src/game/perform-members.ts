/**
 * V4.5 演奏阶段角色区站位规则改写快照与角色演奏被动（纯逻辑，不修改 BattleState）
 * 严格遵循 GAME_SPEC.md §9.5 顺序：
 * 1. 双C位宣言（2 号位也视为 3 号位）
 * 2. 千早爱音 C 位复制（LV1 复制相邻较高 / LV3 变为左右相邻之和）
 * 3. Anon Tokyo（1/5 号位复制 3 号位最终结算分）
 * 4. 椎名立希 LV3（打牌 ≥6 张，左侧角色额外结算 1 次）
 * 5. 长崎素世 LV1/LV3（本回合后台每离场 1 牌，基础倍率 +0.3 / 独立倍率 ×1.3）
 */
import type { BattleState, MemberSlot } from './battle-types';
import { CENTER_SLOT_INDEX, getEnemyPerformMemberFactor } from './enemy-traits';

export const DUAL_CENTER_SLOT_INDEX = 1; // 2 号位（0-based index 1）

export interface MemberPerformEntry {
  member: MemberSlot;
  score: number;
  note: string;
}

export interface MemberPerformSnapshot {
  dualCenter: boolean;
  anonTokyoActive: boolean;
  entries: MemberPerformEntry[];
  extraTrigger?: {
    sourceMember: MemberSlot;
    targetMember: MemberSlot;
    score: number;
    note: string;
  };
  soyoBaseMult?: { member: MemberSlot; amount: number; leftCount: number };
  soyoIndepMult?: { member: MemberSlot; mult: number; leftCount: number };
}

/** 查询角色当前即时能力值（由基础分 + 永久成长 + 本回合即时加减/乘算构成，最低为 0） */
export function getMemberRawScore(member: MemberSlot): number {
  if (member.absent) return 0;
  return Math.max(0, member.baseScore + member.permBonus + member.tempBonus);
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

/** 判定后台是否存在激活的《Anon Tokyo》 */
export function isAnonTokyoActive(state: BattleState): boolean {
  return state.backstage.some(
    (card) =>
      (card.backstageSupport || card.backstagePerform) &&
      card.performEffects?.some((eff) => eff.type === 'perform_rule_anon_tokyo'),
  );
}

/** 计算演奏阶段角色区的完整快照（供计分引擎与预期预览共用） */
export function computeMemberPerformSnapshot(state: BattleState): MemberPerformSnapshot {
  const ordered = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const scores = ordered.map((m) => getMemberRawScore(m));
  const notes = ordered.map((m, idx) => `${m.slotIndex + 1}号位 ${m.name}: ${scores[idx]}`);

  const dualCenter = isDualCenterActive(state);
  const anonTokyoActive = isAnonTokyoActive(state);

  // 1. 千早爱音 C 位复制（LV1 取相邻较高 / LV3 取左右相邻之和）
  const anonIdx = ordered.findIndex((m) => m.defId === 'member_anon' && !m.absent && m.level >= 1);
  if (anonIdx >= 0) {
    const anon = ordered[anonIdx]!;
    if (isMemberInCenter(state, anon)) {
      const leftMember = ordered[anonIdx - 1];
      const rightMember = ordered[anonIdx + 1];
      const leftScore = leftMember && !leftMember.absent ? scores[anonIdx - 1]! : 0;
      const rightScore = rightMember && !rightMember.absent ? scores[anonIdx + 1]! : 0;
      if (anon.level >= 3) {
        const merged = leftScore + rightScore;
        scores[anonIdx] = merged;
        notes[anonIdx] = `${anon.slotIndex + 1}号位 ${anon.name}【圣爱音】: ${leftScore}+${rightScore} = ${merged}`;
      } else {
        const copied = Math.max(leftScore, rightScore);
        scores[anonIdx] = copied;
        notes[anonIdx] = `${anon.slotIndex + 1}号位 ${anon.name}【我要当 C 位】: 复制相邻最高 ${copied}`;
      }
    }
  }

  // 2. Anon Tokyo（演奏时 1/5 号位复制 3 号位；若双 C 位生效则取 2/3 号位较高者）
  if (anonTokyoActive) {
    const slot3Score = ordered[CENTER_SLOT_INDEX] && !ordered[CENTER_SLOT_INDEX]!.absent ? scores[CENTER_SLOT_INDEX]! : 0;
    const slot2Score =
      dualCenter && ordered[DUAL_CENTER_SLOT_INDEX] && !ordered[DUAL_CENTER_SLOT_INDEX]!.absent
        ? scores[DUAL_CENTER_SLOT_INDEX]!
        : 0;
    const centerCopyScore = dualCenter ? Math.max(slot2Score, slot3Score) : slot3Score;
    for (const edgeIdx of [0, 4]) {
      const edgeMember = ordered[edgeIdx];
      if (edgeMember && !edgeMember.absent) {
        scores[edgeIdx] = centerCopyScore;
        notes[edgeIdx] = `${edgeMember.slotIndex + 1}号位 ${edgeMember.name}【Anon Tokyo】: 复制 C 位 ${centerCopyScore}`;
      }
    }
  }

  const entries: MemberPerformEntry[] = ordered.map((member, idx) => {
    const factor = getEnemyPerformMemberFactor(state.enemy, state.turn, member.slotIndex);
    const finalScore = factor < 1 ? Math.floor(scores[idx]! * factor) : scores[idx]!;
    const finalNote = factor < 1 ? `${notes[idx]} (KPI减半→${finalScore})` : notes[idx]!;
    return { member, score: finalScore, note: finalNote };
  });

  // 3. 椎名立希 LV3：本回合打牌 >= 6 张，演奏时左侧角色额外结算 1 次
  let extraTrigger: MemberPerformSnapshot['extraTrigger'];
  const takiIdx = ordered.findIndex((m) => m.defId === 'member_taki' && !m.absent && m.level >= 3);
  if (takiIdx > 0 && state.turnCounters.cardsPlayed >= 6) {
    const leftMember = ordered[takiIdx - 1];
    if (leftMember && !leftMember.absent) {
      const extraScore = scores[takiIdx - 1]!;
      extraTrigger = {
        sourceMember: ordered[takiIdx]!,
        targetMember: leftMember,
        score: extraScore,
        note: `【曲子是我写的】${leftMember.name} 额外结算 +${extraScore}`,
      };
    }
  }

  // 4. 长崎素世 LV1/LV3：本回合后台每离场 1 牌，基础倍率 +0.3 / 独立倍率 ×1.3
  let soyoBaseMult: MemberPerformSnapshot['soyoBaseMult'];
  let soyoIndepMult: MemberPerformSnapshot['soyoIndepMult'];
  const leftCount = state.turnCounters.backstageLeftCount;
  const soyo = ordered.find((m) => m.defId === 'member_soyo' && !m.absent && m.level >= 1);
  if (soyo && leftCount > 0) {
    if (soyo.level >= 3) {
      soyoIndepMult = {
        member: soyo,
        mult: Number(Math.pow(1.3, leftCount).toFixed(4)),
        leftCount,
      };
    } else {
      soyoBaseMult = {
        member: soyo,
        amount: Number((0.3 * leftCount).toFixed(4)),
        leftCount,
      };
    }
  }

  return {
    dualCenter,
    anonTokyoActive,
    entries,
    extraTrigger,
    soyoBaseMult,
    soyoIndepMult,
  };
}
