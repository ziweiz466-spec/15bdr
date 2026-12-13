/**
 * V5.1 拓展乐队被动与翻面状态机：哭泣少女/GBC（5人）+ Ave Mujica（5人表/里双面人偶）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API，严守 350 行红线。
 */
import { cardMatchesColor, pushToBackstage } from './backstage';
import type { BackstageLeaveReason, BattleState, CardInstance, MemberSlot } from './battle-types';
import { isTeamLockImmuneBySupport, STARDUST_CARD_ID } from './card-keywords';
import { getWhiteTokenAmpBonuses } from './card-auras-v61';
import type { BackstageLeaveEffectHooks, MemberPassiveHooks } from './member-passives';
import { applyGbcAndAvePerformSnapshot } from './perform-ability-steps';
import { getRelicBackstagePushOptions } from './relics';
import { onBlessingHandDiscarded } from './starter-blessings';

export { applyGbcAndAvePerformSnapshot };

export const FLIP_TARGETS: Readonly<Record<string, number>> = {
  member_sakiko: 3, // 累计消耗 3 后台牌
  member_mutsumi: 2, // 累计锁位 2 回合
  member_uika: 2, // 单回合末保留 >= 2 牌
  member_umiri: 3, // 后台集齐红/黄/蓝 3 色
  member_nyamu: 3, // 单回合弃置 >= 3 牌
};

function findActive(state: BattleState, defId: string): MemberSlot | undefined {
  return state.members.find((m) => m.defId === defId && !m.absent);
}

/** 将指定 Ave Mujica 成员翻面至里·假面形态（若为若叶睦 Mortis，立即解除自身锁位并锁位其余全员） */
export function flipMemberToMask(state: BattleState, memberDefId: string): boolean {
  const member = findActive(state, memberDefId);
  if (!member || member.flipped) return false;
  member.flipped = true;
  if (member.flipTarget !== undefined) member.flipProgress = member.flipTarget;
  if (member.defId === 'member_mutsumi') {
    applyMortisLockAura(state, member);
  }
  return true;
}

/** 若叶睦 [Mortis] 光环：解除自身锁位，并锁位其余在场全员（受免疫锁位驻场约束） */
export function applyMortisLockAura(state: BattleState, mutsumi: MemberSlot): void {
  mutsumi.locked = false;
  if (isTeamLockImmuneBySupport(state)) return;
  for (const m of state.members) {
    if (!m.absent && m.defId !== mutsumi.defId) {
      m.locked = true;
    }
  }
}

/** 统计后台已集齐的红/黄/蓝三原色数量（普通彩牌按 N+1 通配尚缺原色；海铃 3★【全能雇佣兵】视作三色） */
export function countBackstagePrimaryColors(backstage: readonly Pick<CardInstance, 'color' | 'defId'>[]): number {
  const primaries = new Set<'red' | 'yellow' | 'blue'>();
  let prismCount = 0;
  for (const c of backstage) {
    if (c.defId === 'sig_umiri_3') return 3;
    if (c.color === 'prism') prismCount += 1;
    else if (c.color === 'red' || c.color === 'yellow' || c.color === 'blue') primaries.add(c.color);
  }
  return Math.min(3, primaries.size + prismCount);
}

/** 初始化 Ave Mujica 成员的翻面阈值（战斗开始时） */
export function initFlipProgressState(state: BattleState): void {
  for (const m of state.members) {
    const target = FLIP_TARGETS[m.defId];
    if (target !== undefined) {
      m.flipTarget = target;
      m.flipProgress = m.flipped ? target : 0;
    }
  }
}

/** 井芹仁菜被动：每次生成紫牌时，全队能力值 +3 / +5 / +8 */
export function onGbcPurpleGenerated(state: BattleState): void {
  const nina = findActive(state, 'member_nina');
  if (!nina || nina.level < 1) return;
  const gain = nina.level >= 3 ? 8 : nina.level === 2 ? 5 : 3;
  for (const m of state.members) {
    if (!m.absent) m.tempBonus += gain;
  }
}

function getMemberScoreForDrain(m: MemberSlot): number {
  if (m.absent) return 0;
  const edge = m.defId === 'npc_c_chord_newbie' && (m.slotIndex === 0 || m.slotIndex === 4) ? 2 : 0;
  return Math.max(0, m.baseScore + m.permBonus + m.tempBonus + edge);
}

/** 祐天寺若麦 [Amoris]：每弃 1 牌从固定左侧相邻队友（1号位取5号位）吸取 25%/30%/35%（下取整至少1、目标至少留1）并实时 ×1.15/1.2/1.25 */
function applyAmorisDiscardDrainAndMult(state: BattleState, nyamu: MemberSlot): void {
  const leftSlot = (nyamu.slotIndex + 4) % 5;
  const left = state.members.find((m) => m.slotIndex === leftSlot && !m.absent);
  if (left && left.defId !== nyamu.defId) {
    const leftScore = getMemberScoreForDrain(left);
    if (leftScore > 1) {
      const ratio = nyamu.level >= 3 ? 0.35 : nyamu.level === 2 ? 0.3 : 0.25;
      const rawTake = Math.max(1, Math.floor(leftScore * ratio));
      const take = Math.min(rawTake, leftScore - 1);
      if (take > 0) {
        left.tempBonus -= take;
        nyamu.tempBonus += take;
      }
    }
  }
  const mult = nyamu.level >= 3 ? 1.25 : nyamu.level === 2 ? 1.2 : 1.15;
  const cur = getMemberScoreForDrain(nyamu);
  const next = Math.max(0, Math.floor(cur * mult));
  nyamu.tempBonus += next - cur;
  state.pendingMemberMultPops ??= [];
  state.pendingMemberMultPops.push({ memberDefId: nyamu.defId, factor: mult });
}

/** 弃牌触发：河原木桃香（每弃 1 自身 +6/+10/+15；3★单回合每弃 3 牌全队 ×1.15）& 祐天寺若麦 & 废稿回收箱 */
export function onGbcAndAveDiscard(
  state: BattleState,
  discardedCount: number,
  pickRandomIndex?: (length: number) => number,
): void {
  if (discardedCount <= 0) return;
  onBlessingHandDiscarded(state, pickRandomIndex);

  const momoka = findActive(state, 'member_momoka');
  if (momoka && momoka.level >= 1) {
    const per = momoka.level >= 3 ? 15 : momoka.level === 2 ? 10 : 6;
    momoka.tempBonus += per * discardedCount;
  }

  const nyamu = findActive(state, 'member_nyamu');
  for (let i = 0; i < discardedCount; i += 1) {
    state.turnCounters.discardedCountThisTurn += 1;
    if (momoka && momoka.level >= 3 && state.turnCounters.discardedCountThisTurn % 3 === 0) {
      state.teamIndepMults.push(1.15);
    }
    if (!nyamu || nyamu.level < 1) continue;
    if (!nyamu.flipped) {
      const per = nyamu.level >= 3 ? 9 : nyamu.level === 2 ? 6 : 4;
      nyamu.tempBonus += per;
      nyamu.flipTarget = FLIP_TARGETS.member_nyamu;
      nyamu.flipProgress = Math.min(3, state.turnCounters.discardedCountThisTurn);
      if (state.turnCounters.discardedCountThisTurn >= 3) {
        flipMemberToMask(state, 'member_nyamu');
      }
    } else {
      applyAmorisDiscardDrainAndMult(state, nyamu);
    }
  }
}

/** 回合初：安和昴站位位移对比（1★全队+4；2★抽1全队+5；3★抽2全队+6）& 若叶睦 Mortis 锁位光环 */
export function onGbcAndAveTurnStart(state: BattleState, hooks: MemberPassiveHooks): void {
  const subaru = findActive(state, 'member_subaru');
  if (subaru && subaru.level >= 1 && state.turn >= 2) {
    const prevSlot = state.battleCounters.prevTurnMemberSlots[subaru.defId];
    if (prevSlot !== undefined && prevSlot !== subaru.slotIndex) {
      const drawCount = subaru.level >= 3 ? 2 : subaru.level === 2 ? 1 : 0;
      const teamGain = subaru.level >= 3 ? 6 : subaru.level === 2 ? 5 : 4;
      if (drawCount > 0) hooks.drawCards(drawCount);
      for (const m of state.members) {
        if (!m.absent) m.tempBonus += teamGain;
      }
    }
  }
  // 记录本回合初的各成员站位，供下一回合初比对是否发生位移
  const snapshotSlots: Record<string, number> = {};
  for (const m of state.members) snapshotSlots[m.defId] = m.slotIndex;
  state.battleCounters.prevTurnMemberSlots = snapshotSlots;

  const mutsumi = findActive(state, 'member_mutsumi');
  if (mutsumi && mutsumi.flipped) {
    applyMortisLockAura(state, mutsumi);
  }
}

/** 打牌后：八幡海铃表形态（同回合打出红黄蓝三色触发抽牌/加分） */
export function onGbcAndAveCardPlayed(state: BattleState, card: CardInstance, hooks: MemberPassiveHooks): void {
  const umiri = findActive(state, 'member_umiri');
  if (!umiri || umiri.level < 1 || umiri.flipped || state.turnCounters.umiriTriColorTriggered) return;
  const hasRed = state.turnCounters.redPlayedThisTurn || cardMatchesColor(card.color, 'red');
  const hasYellow = state.turnCounters.yellowPlayedThisTurn || cardMatchesColor(card.color, 'yellow');
  const hasBlue = state.turnCounters.bluePlayedThisTurn || cardMatchesColor(card.color, 'blue');
  if (hasRed && hasYellow && hasBlue) {
    state.turnCounters.umiriTriColorTriggered = true;
    hooks.drawCards(umiri.level >= 3 ? 2 : 1);
    if (umiri.level >= 2) {
      const gain = umiri.level >= 3 ? 5 : 3;
      for (const m of state.members) {
        if (!m.absent) m.tempBonus += gain;
      }
    }
  }
}

/** 后台进入时检查八幡海铃翻面（后台集齐红/黄/蓝 3 色） */
export function onAveBackstageEntered(state: BattleState): void {
  const umiri = findActive(state, 'member_umiri');
  if (!umiri || umiri.level < 1 || umiri.flipped) return;
  const primaries = countBackstagePrimaryColors(state.backstage);
  umiri.flipTarget = FLIP_TARGETS.member_umiri;
  umiri.flipProgress = Math.max(umiri.flipProgress ?? 0, primaries);
  if (primaries >= 3) {
    flipMemberToMask(state, 'member_umiri');
  }
}

/** 后台离场时检查井芹仁菜 3★（消耗紫牌全队 ×1.12/层）与丰川祥子表/里形态 */
export function onAveBackstageLeft(
  state: BattleState,
  leftCard: CardInstance,
  reason: BackstageLeaveReason,
): void {
  if (reason !== 'consume') return;
  if (leftCard.color === 'purple') {
    const nina = findActive(state, 'member_nina');
    if (nina && nina.level >= 3) {
      const stacks = Math.max(1, leftCard.stacks);
      state.teamIndepMults.push(Number(Math.pow(1.12, stacks).toFixed(4)));
    }
  }
  state.battleCounters.backstageConsumedTotal += 1;
  const sakiko = findActive(state, 'member_sakiko');
  if (!sakiko || sakiko.level < 1) return;

  if (sakiko.flipped) {
    const mult = sakiko.level >= 3 ? 1.3 : sakiko.level === 2 ? 1.2 : 1.15;
    state.teamIndepMults.push(mult);
    return;
  }

  if (!state.turnCounters.sakikoFirstConsumeUsed) {
    state.turnCounters.sakikoFirstConsumeUsed = true;
    const gain = sakiko.level >= 3 ? 8 : sakiko.level === 2 ? 5 : 3;
    for (const m of state.members) {
      if (!m.absent) m.tempBonus += gain;
    }
  }
  sakiko.flipTarget = FLIP_TARGETS.member_sakiko;
  sakiko.flipProgress = Math.min(3, state.battleCounters.backstageConsumedTotal);
  if (state.battleCounters.backstageConsumedTotal >= 3) {
    flipMemberToMask(state, 'member_sakiko');
  }
}

/** 回合末：三角初华保留生星屑与翻面（表/里态均生星屑）、若叶睦累计锁位回合与翻面 */
export function onGbcAndAveTurnEnd(
  state: BattleState,
  hooks: MemberPassiveHooks,
  retainedCount?: number,
): void {
  // 若叶睦表形态：本回合处于锁位则累计锁位回合 +1，达 2 回合翻面
  const mutsumi = findActive(state, 'member_mutsumi');
  if (mutsumi && mutsumi.level >= 1 && !mutsumi.flipped && mutsumi.locked) {
    state.battleCounters.mutsumiLockedTurns += 1;
    mutsumi.flipTarget = FLIP_TARGETS.member_mutsumi;
    mutsumi.flipProgress = Math.min(2, state.battleCounters.mutsumiLockedTurns);
    if (state.battleCounters.mutsumiLockedTurns >= 2) {
      flipMemberToMask(state, 'member_mutsumi');
    }
  }

  // 三角初华表/里形态：每保留 1 牌生 1「星屑」入后台（限 2/2/3），单回合保留 >= 2 翻面
  const uika = findActive(state, 'member_uika');
  if (uika && uika.level >= 1) {
    const retainCount = retainedCount ?? state.hand.filter((c) => Boolean(c.retain)).length;
    const limit = uika.level >= 3 ? 3 : 2;
    const count = Math.min(limit, retainCount) + (retainCount > 0 ? getWhiteTokenAmpBonuses(state).extraGenerate : 0);
    const allowOverflow = hooks.hasOverflowRelic();
    for (let i = 0; i < count; i += 1) {
      const stardust = hooks.createCardById(STARDUST_CARD_ID);
      if (!stardust) break;
      const res = pushToBackstage(state.backstage, stardust, 'top', state.discardPile, state.backstageCapacity, getRelicBackstagePushOptions(state.relicIds, allowOverflow));
      if (res.evicted) hooks.onBackstageEvicted(res.evicted);
      if (res.pushed) hooks.recordEnterBackstage();
      else break;
    }
    if (!uika.flipped) {
      uika.flipTarget = FLIP_TARGETS.member_uika;
      uika.flipProgress = Math.max(uika.flipProgress ?? 0, Math.min(2, retainCount));
      if (retainCount >= 2) {
        flipMemberToMask(state, 'member_uika');
      }
    }
  }

  const nyamu = findActive(state, 'member_nyamu');
  if (nyamu && !nyamu.flipped) {
    nyamu.flipProgress = 0;
  }
}
