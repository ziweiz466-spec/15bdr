/**
 * 战后奖励卡池筛选与按稀有度加权抽取辅助（从 reward.ts 拆分以严守 350 行红线）
 */
import { PHASE1_CARDS } from '../content/catalog';
import type { CardDef, CardRarity } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import type { RunMemberState } from './run-types';

export type RewardRarity = 'common' | 'uncommon' | 'rare';

export function isRewardRarity(rarity: CardRarity): rarity is RewardRarity {
  return rarity === 'common' || rarity === 'uncommon' || rarity === 'rare';
}

/** 通用战后掉落池（永不被角色专属卡污染） */
export function getGeneralRewardPool(cards: readonly CardDef[] = PHASE1_CARDS): CardDef[] {
  return cards.filter((card) => !card.ownerMemberId && isRewardRarity(card.rarity));
}

/** 根据队伍当前 LV2+ 成员筛选已解锁的角色专属掉落池 */
export function getUnlockedExclusivePool(
  members: readonly RunMemberState[],
  cards: readonly CardDef[] = PHASE1_CARDS,
): { hasLv2Member: boolean; pool: CardDef[] } {
  const levelByMember = new Map<string, number>();
  let hasLv2Member = false;
  for (const member of members) {
    if (member.level >= 2) {
      hasLv2Member = true;
      levelByMember.set(member.defId, member.level);
    }
  }
  if (!hasLv2Member) {
    return { hasLv2Member: false, pool: [] };
  }

  const pool = cards.filter((card) => {
    if (!card.ownerMemberId || !isRewardRarity(card.rarity)) return false;
    const memberLevel = levelByMember.get(card.ownerMemberId);
    if (!memberLevel) return false;
    const requiredLevel = card.unlockLevel ?? (card.rarity === 'rare' ? 3 : 2);
    return memberLevel >= requiredLevel;
  });

  return { hasLv2Member: true, pool };
}

export function pickWeightedUniqueCard(
  pool: readonly CardDef[],
  usedIds: ReadonlySet<string>,
  weights: Readonly<Record<RewardRarity, number>>,
  rng: SeededRngStream,
): CardDef | null {
  const available = pool.filter((card) => !usedIds.has(card.id));
  if (available.length === 0) return null;

  const buckets: Record<RewardRarity, CardDef[]> = {
    common: [],
    uncommon: [],
    rare: [],
  };
  for (const card of available) {
    if (isRewardRarity(card.rarity)) {
      buckets[card.rarity].push(card);
    }
  }

  const activeRarities = (['common', 'uncommon', 'rare'] as const).filter(
    (rarity) => buckets[rarity].length > 0 && weights[rarity] > 0,
  );
  if (activeRarities.length === 0) {
    return rng.pick(available);
  }

  const totalWeight = activeRarities.reduce((sum, r) => sum + weights[r], 0);
  let roll = rng.next() * totalWeight;
  let chosenRarity: RewardRarity = activeRarities[activeRarities.length - 1]!;
  for (const rarity of activeRarities) {
    roll -= weights[rarity];
    if (roll <= 0) {
      chosenRarity = rarity;
      break;
    }
  }

  return rng.pick(buckets[chosenRarity]);
}
