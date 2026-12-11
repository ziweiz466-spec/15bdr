/**
 * V5.1 拓展乐队被动引擎：孤独摇滚/结束乐队（5人）+ 轻音少女/HTT（5人）
 * 从 member-passives.ts 拆分，严守单文件 350 行红线，严禁依赖 DOM 或浏览器 API。
 */
import { cardMatchesColor, countBackstageColorStacks, popBackstageByColor, pushToBackstage } from './backstage';
import type { BackstageLeaveReason, BattleState, CardInstance, MemberAbilityStep, MemberSlot } from './battle-types';
import {
  AFTERGLOW_STATUS_ID,
  countBackstageDistinctColors,
  STRAWBERRY_CAKE_CARD_ID,
} from './card-keywords';
import { CENTER_SLOT_INDEX } from './enemy-traits';
import type { BackstageLeaveEffectHooks, MemberPassiveHooks } from './member-passives';
import { applyGbcAndAvePerformSnapshot, recordMemberScoreDiff } from './perform-ability-steps';

export const STRAWBERRY_CAKE_PLUS_CARD_ID = 'token_strawberry_cake_plus';

function findActive(state: BattleState, defId: string): MemberSlot | undefined {
  return state.members.find((m) => m.defId === defId && !m.absent);
}

/** 回合开始触发拓展角色被动（琴吹紬生成草莓蛋糕 / 兑现秋山澪等下回合暂存能力值） */
export function onExpPassivesTurnStart(state: BattleState, hooks: MemberPassiveHooks): void {
  // 兑现跨回合暂存临时加成（如秋山澪 2★/3★ 回合末保留加成）
  const pendingBonuses = state.battleCounters.nextTurnMemberTempBonuses;
  for (const [defId, amount] of Object.entries(pendingBonuses)) {
    if (amount > 0) {
      const m = findActive(state, defId);
      if (m) m.tempBonus += amount;
    }
  }
  state.battleCounters.nextTurnMemberTempBonuses = {};

  // 琴吹紬 1★/2★/3★：回合初生成 1 张草莓蛋糕 / 1 张特制草莓蛋糕 / 2 张特制草莓蛋糕
  const mugi = findActive(state, 'member_mugi');
  if (mugi && mugi.level >= 1) {
    const cakeId = mugi.level >= 2 ? STRAWBERRY_CAKE_PLUS_CARD_ID : STRAWBERRY_CAKE_CARD_ID;
    const count = mugi.level >= 3 ? 2 : 1;
    for (let i = 0; i < count; i += 1) {
      if (state.hand.length >= state.handLimit) break;
      const cake = hooks.createCardById(cakeId);
      if (cake) state.hand.push(cake);
    }
  }
}

/** 打牌后触发拓展角色被动（平泽唯打灰牌加分 / 田井中律第 3、6 张红蓝牌抽 1） */
export function onExpPassivesCardPlayed(
  state: BattleState,
  card: CardInstance,
  hooks: MemberPassiveHooks,
): void {
  // 平泽唯 1★/2★/3★：每打出 1 张灰牌，自身 +5 / +8 / +12
  if (card.color === 'gray') {
    onExpPassivesGrayTriggered(state, 1);
  }

  // 田井中律 1★/2★/3★：每回合第 3 张红/蓝牌抽 1（2★全队+2；3★第 3、6 张各抽 1）
  const ritsu = findActive(state, 'member_ritsu');
  if (ritsu && ritsu.level >= 1 && (cardMatchesColor(card.color, 'red') || cardMatchesColor(card.color, 'blue'))) {
    state.turnCounters.ritsuRedBlueCount += 1;
    const count = state.turnCounters.ritsuRedBlueCount;
    const hit = count === 3 || (ritsu.level >= 3 && count === 6);
    if (hit) {
      hooks.drawCards(1);
      if (ritsu.level >= 2) {
        for (const m of state.members) {
          if (!m.absent) m.tempBonus += 2;
        }
      }
    }
  }
}

/** 平泽唯被动：打出或消耗灰牌时触发（每张 +5 / +8 / +12） */
export function onExpPassivesGrayTriggered(state: BattleState, count: number): void {
  if (count <= 0) return;
  const yui = findActive(state, 'member_yui');
  if (!yui || yui.level < 1) return;
  const per = yui.level >= 3 ? 12 : yui.level === 2 ? 8 : 5;
  yui.tempBonus += per * count;
}

/** 山田凉被动：每次弃置手牌或战中花金币时，自身 +4 / +6 / +9 */
export function onExpPassivesDiscardOrSpendGold(state: BattleState, times: number): void {
  if (times <= 0) return;
  const ryo = findActive(state, 'member_ryo');
  if (!ryo || ryo.level < 1) return;
  const per = ryo.level >= 3 ? 9 : ryo.level === 2 ? 6 : 4;
  ryo.tempBonus += per * times;
}

/** 中野梓被动：处于 2/4 号位时，同步获得 3 号位单次红牌增益的 50% / 75% / 100% */
export function onExpPassivesRedBuffApplied(
  state: BattleState,
  targetMember: MemberSlot,
  gainedAmount: number,
): void {
  if (gainedAmount <= 0 || targetMember.slotIndex !== CENTER_SLOT_INDEX) return;
  const azusa = findActive(state, 'member_azusa');
  if (!azusa || azusa.level < 1 || azusa.defId === targetMember.defId) return;
  if (azusa.slotIndex !== 1 && azusa.slotIndex !== 3) return;
  const ratio = azusa.level >= 3 ? 1.0 : azusa.level === 2 ? 0.75 : 0.5;
  const synced = Math.floor(gainedAmount * ratio);
  if (synced > 0) {
    azusa.tempBonus += synced;
  }
}

/** 回合末（弃牌前）触发拓展角色被动（秋山澪：每保留 1 牌生余韵，2★ 下回合自身 +4） */
export function onExpPassivesTurnEnd(state: BattleState, hooks: MemberPassiveHooks): void {
  const mio = findActive(state, 'member_mio');
  if (!mio || mio.level < 1) return;
  const retainCount = state.hand.filter((c) => Boolean(c.retain)).length;
  if (retainCount <= 0) return;

  const limit = mio.level >= 3 ? 3 : 2;
  const capped = Math.min(limit, retainCount);
  const perCardStacks = mio.level >= 3 ? 2 : 1;
  const totalAfterglow = capped * perCardStacks;
  const allowOverflow = hooks.hasOverflowRelic();

  if (totalAfterglow > 0) {
    const status = hooks.createCardById(AFTERGLOW_STATUS_ID);
    if (status) {
      status.stacks = totalAfterglow;
      const res = pushToBackstage(
        state.backstage,
        status,
        'bottom',
        state.discardPile,
        state.backstageCapacity,
        { allowOverflow },
      );
      if (res.evicted) hooks.onBackstageEvicted(res.evicted);
      if (res.pushed) hooks.recordEnterBackstage();
    }
  }
  if (mio.level >= 2) {
    state.battleCounters.nextTurnMemberTempBonuses[mio.defId] =
      (state.battleCounters.nextTurnMemberTempBonuses[mio.defId] ?? 0) + capped * 4;
  }
}

/** 后台离场触发拓展角色被动（伊地知虹夏解放抽 1/清紫牌，平泽唯消耗灰牌，秋山澪 3★ 招牌卡被取回） */
export function onExpPassivesBackstageLeft(
  state: BattleState,
  leftCard: CardInstance,
  reason: BackstageLeaveReason,
  hooks?: BackstageLeaveEffectHooks,
): void {
  // 平泽唯：后台灰牌被消耗时触发加分
  if (reason === 'consume' && leftCard.color === 'gray') {
    onExpPassivesGrayTriggered(state, 1);
  }

  // 秋山澪 3★ 招牌卡被取回时：抽 1 且自身 ×1.5
  if (reason === 'retrieve' && leftCard.defId === 'sig_mio_3') {
    hooks?.drawCards?.(1);
    const mio = findActive(state, 'member_mio');
    if (mio) {
      const cur = Math.max(0, mio.baseScore + mio.permBonus + mio.tempBonus);
      mio.tempBonus += Math.floor(cur * 1.5) - cur;
      state.pendingMemberMultPops ??= [];
      state.pendingMemberMultPops.push({ memberDefId: mio.defId, factor: 1.5 });
    }
  }

  // 伊地知虹夏 1★/2★/3★：每回合首次解放抽 1（2★且清 1 紫牌；3★限 2 次）
  if (reason === 'liberate') {
    const nijika = findActive(state, 'member_nijika');
    if (nijika && nijika.level >= 1) {
      const maxPerTurn = nijika.level >= 3 ? 2 : 1;
      if (state.turnCounters.nijikaLiberateTriggers < maxPerTurn) {
        state.turnCounters.nijikaLiberateTriggers += 1;
        hooks?.drawCards?.(1);
        if (nijika.level >= 2) {
          const cleared = popBackstageByColor(state.backstage, 'purple', state.discardPile);
          if (cleared) hooks?.onAutoLeave?.(cleared, 'evict');
        }
      }
    }
  }
}

export interface ExpMemberPerformExtra {
  extraBaseMults: { member: MemberSlot; amount: number; note: string }[];
  extraIndepMults: { member: MemberSlot; mult: number; note: string }[];
  memberMultFactors?: Map<string, number>;
}

/** 演奏阶段快照拓展被动：后藤一里（1/5号位按紫牌加分）、喜多郁代（按色加邻位）、广井菊里（按紫牌加倍率） */
export function applyExpPassivesToPerformSnapshot(
  state: BattleState,
  ordered: readonly MemberSlot[],
  scores: number[],
  notes: string[],
  abilitySteps?: MemberAbilityStep[],
): ExpMemberPerformExtra {
  const extraBaseMults: ExpMemberPerformExtra['extraBaseMults'] = [];
  const extraIndepMults: ExpMemberPerformExtra['extraIndepMults'] = [];
  const purpleCount = countBackstageColorStacks(state.backstage, ['purple']);
  const distinctColors = countBackstageDistinctColors(state.backstage);

  // 后藤一里：处于 1/5 号位时，后台每有 1 张紫牌自身 +6 / +9 / +13
  const bocchiIdx = ordered.findIndex((m) => m.defId === 'member_bocchi' && !m.absent && m.level >= 1);
  if (bocchiIdx >= 0 && (bocchiIdx === 0 || bocchiIdx === 4) && purpleCount > 0) {
    const before = [...scores];
    const bocchi = ordered[bocchiIdx]!;
    const per = bocchi.level >= 3 ? 13 : bocchi.level === 2 ? 9 : 6;
    const gain = per * purpleCount;
    scores[bocchiIdx] = scores[bocchiIdx]! + gain;
    notes[bocchiIdx] = `${notes[bocchiIdx]} [社恐结界 +${gain}]`;
    recordMemberScoreDiff(abilitySteps, ordered, before, scores, {
      sourceKind: 'member',
      sourceId: bocchi.defId,
      sourceName: bocchi.name,
      label: '社恐结界',
    });
  }

  // 喜多郁代：后台每有 1 种不同颜色，左右邻位各 +2 / +3 / +5
  const kitaIdx = ordered.findIndex((m) => m.defId === 'member_kita' && !m.absent && m.level >= 1);
  if (kitaIdx >= 0 && distinctColors > 0) {
    const before = [...scores];
    const kita = ordered[kitaIdx]!;
    const per = kita.level >= 3 ? 5 : kita.level === 2 ? 3 : 2;
    const gain = per * distinctColors;
    for (const adj of [kitaIdx - 1, kitaIdx + 1]) {
      const m = ordered[adj];
      if (m && !m.absent) {
        scores[adj] = scores[adj]! + gain;
        notes[adj] = `${notes[adj]} [喜多光环 +${gain}]`;
      }
    }
    recordMemberScoreDiff(abilitySteps, ordered, before, scores, {
      sourceKind: 'member',
      sourceId: kita.defId,
      sourceName: kita.name,
      label: '喜多光环',
    });
  }

  // 广井菊里：后台每有 1 张紫牌，演奏倍率 +0.25 / +0.35 / +0.5
  const kikuri = ordered.find((m) => m.defId === 'member_kikuri' && !m.absent && m.level >= 1);
  if (kikuri && purpleCount > 0) {
    const per = kikuri.level >= 3 ? 0.5 : kikuri.level === 2 ? 0.35 : 0.25;
    const amt = Number((per * purpleCount).toFixed(4));
    extraBaseMults.push({
      member: kikuri,
      amount: amt,
      note: `【鬼杀微醺】后台 ${purpleCount} 紫牌：基础倍率 +${amt}`,
    });
  }

  const out: ExpMemberPerformExtra = { extraBaseMults, extraIndepMults };
  applyGbcAndAvePerformSnapshot(state, ordered, scores, notes, out, abilitySteps);
  return out;
}
