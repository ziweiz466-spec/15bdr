/**
 * V5.0 成员星级成长、降星与绑定招牌卡/工具牌同步（从 char-pack.ts 拆分，严守 350 行红线）
 * 纯逻辑模块，严禁依赖 DOM / 浏览器 API。
 */
import {
  CARD_BY_ID,
  getMemberAllBoundCardIds,
  getMemberBoundCardId,
  MEMBER_BY_ID,
} from '../content/catalog';
import type { MemberRarity, MemberStar } from '../content/types';
import { getRelicMemberLv2PlusTeamPermBonus } from './relics';
import { recordHistoryMemberUpgrade, recordHistoryNote } from './run-history';
import type { RunController } from './run-state';

export const RARITY_ORDER: readonly MemberRarity[] = ['N', 'R', 'SR', 'SSR', 'UR'];
export const RARITY_RANK: Readonly<Record<MemberRarity, number>> = {
  N: 0,
  R: 1,
  SR: 2,
  SSR: 3,
  UR: 4,
};

/** 五档角色离队 / 弃包回收价（V5.1 D-032 零回收金铁律） */
export const MEMBER_RECYCLE_GOLD: Readonly<Record<MemberRarity, number>> = {
  N: 0,
  R: 0,
  SR: 0,
  SSR: 0,
  UR: 0,
};

/** 商店声乐排练台定向升星每 1 点单价（N 卡不可升星，V5.1 D-033 定稿） */
export const MEMBER_STAR_UP_POINT_COST: Readonly<Partial<Record<MemberRarity, number>>> = {
  R: 45,
  SR: 65,
  SSR: 95,
  UR: 140,
};

/** 升至下一星级所需升星点数：1★→2★ 需 2 点，2★→3★ 需额外 3 点（累计 5 点） */
export const STAR_UP_REQUIRED_POINTS: Readonly<Record<1 | 2, number>> = {
  1: 2,
  2: 3,
};

export function getMemberMaxStars(rarity: MemberRarity): 1 | 3 {
  return rarity === 'N' ? 1 : 3;
}

export function getMemberRecycleGold(rarity: MemberRarity): number {
  return MEMBER_RECYCLE_GOLD[rarity];
}

export function getMemberStarUpCost(rarity: MemberRarity): number | null {
  return MEMBER_STAR_UP_POINT_COST[rarity] ?? null;
}

export function getRequiredPointsForNextStar(star: MemberStar): number {
  if (star === 1) return STAR_UP_REQUIRED_POINTS[1];
  if (star === 2) return STAR_UP_REQUIRED_POINTS[2];
  return 0;
}

/** 将某成员的绑定招牌卡原地同步进化至目标星级（3★ 自动附带 defaultCraft/holo 炫彩工艺） */
export function syncMemberBoundCardOnStarChange(
  run: RunController,
  memberDefId: string,
  newStar: MemberStar,
): void {
  const def = MEMBER_BY_ID.get(memberDefId);
  if (!def || def.rarity === 'N') return;
  const targetCardId = getMemberBoundCardId(def, newStar);
  const targetCardDef = CARD_BY_ID.get(targetCardId);
  if (!targetCardDef) return;
  const allBoundIds = new Set(getMemberAllBoundCardIds(def));
  const existing = run.state.deck.find((c) => allBoundIds.has(c.defId));
  if (existing) {
    existing.defId = targetCardId;
    if (newStar === 3) {
      existing.craft = targetCardDef.defaultCraft ?? 'holo';
    } else if (existing.craft === 'holo' && targetCardDef.signatureStar !== 3) {
      delete existing.craft;
    }
  } else {
    run.addCardToDeck(targetCardId, {
      origin: 'member_signature',
      acquiredFloor: run.state.floor,
      craft: newStar === 3 ? (targetCardDef.defaultCraft ?? 'holo') : undefined,
    });
  }
}

export interface AddStarPointsResult {
  ok: boolean;
  reason?: string;
  prevStar?: MemberStar;
  newStar?: MemberStar;
  starPoints?: number;
  promoted?: boolean;
  cashoutGold?: number;
}

/** 为队内非 N 成员增加升星点数（自动升星、同步招牌卡进化、3★ 炫彩与满星折现） */
export function addMemberStarPoints(
  run: RunController,
  memberDefId: string,
  points = 1,
  noteLabel?: string,
): AddStarPointsResult {
  const member = run.state.members.find((m) => m.defId === memberDefId);
  const def = MEMBER_BY_ID.get(memberDefId);
  if (!member || !def) return { ok: false, reason: '未找到该成员' };
  const maxStars = def.maxStars ?? getMemberMaxStars(def.rarity);
  if (def.rarity === 'N' || maxStars <= 1) return { ok: false, reason: 'N 卡路人锁死 1★，无法升星' };

  const prevStar = member.star;
  if (member.star >= maxStars) {
    return {
      ok: false,
      reason: `${def.name} 已满 ${maxStars}★，无法继续升星`,
      prevStar,
      newStar: maxStars,
      starPoints: 0,
      promoted: false,
      cashoutGold: 0,
    };
  }

  let remaining = Math.max(1, Math.floor(points));
  let promoted = false;
  while (remaining > 0 && member.star < 3) {
    member.starPoints += 1;
    remaining -= 1;
    const needed = getRequiredPointsForNextStar(member.star);
    if (member.starPoints >= needed) {
      member.starPoints = 0;
      member.star = (member.star + 1) as MemberStar;
      member.level = member.star;
      promoted = true;
      syncMemberBoundCardOnStarChange(run, memberDefId, member.star);
      const teamBonus = getRelicMemberLv2PlusTeamPermBonus(run.state.relicIds);
      if (teamBonus > 0) {
        for (const m of run.state.members) {
          m.permBaseScoreBonus = (m.permBaseScoreBonus ?? 0) + teamBonus;
        }
      }
    }
  }

  if (promoted && run.state.floor > 0) {
    recordHistoryMemberUpgrade(run.state, {
      memberDefId,
      fromLevel: (prevStar - 1) as 0 | 1 | 2,
      toLevel: member.star,
      cost: points,
    });
  }
  const suffix = promoted
    ? `升至 ${member.star}★${member.star === 3 ? '（炫彩招牌卡解锁）' : ''}`
    : `升星进度 ${member.starPoints}/${getRequiredPointsForNextStar(member.star)}`;
  recordHistoryNote(run.state, `${noteLabel ?? '成员升星'}：${def.name} ${suffix}`);
  return { ok: true, prevStar, newStar: member.star, starPoints: member.starPoints, promoted, cashoutGold: 0 };
}

/** 降低 1 名非 N 成员 1 星（供 V5.0 高风险事件《走音的复古电子管》使用） */
export function demoteMemberStar(
  run: RunController,
  memberDefId: string,
): { ok: boolean; prevStar?: MemberStar; newStar?: MemberStar } {
  const member = run.state.members.find((m) => m.defId === memberDefId);
  const def = MEMBER_BY_ID.get(memberDefId);
  if (!member || !def || def.rarity === 'N' || member.star <= 1) return { ok: false };
  const prevStar = member.star;
  member.star = (member.star - 1) as MemberStar;
  member.level = member.star;
  member.starPoints = 0;
  syncMemberBoundCardOnStarChange(run, memberDefId, member.star);
  recordHistoryNote(run.state, `负面代价：${def.name} 由 ${prevStar}★ 降至 ${member.star}★`);
  return { ok: true, prevStar, newStar: member.star };
}
