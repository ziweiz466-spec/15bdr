/**
 * V5.1 第一幕（Act 1）AI 模拟房间决策模块（免费 3 选 1 排练室 / 2×2 乐器行 / 11 事件）
 * 评分与卡包策略拆至 ./act1-sim-scoring.ts，严守 350 行红线。
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import { handleSimEvent } from './act1-sim-event-policy';
import {
  chooseNextMapNode,
  decideSimPackCards,
  evaluateCardForDeck,
  findWeakestDeckIndex,
  pickBestRehearsalTarget,
  resolveSimCharPack,
  resolveSimMixedPack,
  type SimPlayerProfile,
} from './act1-sim-scoring';
import { allocateRehearsalPointInRun } from './member-roster';
import {
  chooseRehearsalGainPoint,
  chooseRehearsalRestStamina,
  ensureRehearsalRoom,
  leaveRehearsalRoom,
} from './rehearsal';
import type { RunController } from './run-state';
import {
  buyShopPack,
  buyShopRelic,
  confirmShopMixedPack,
  ensureShopRoom,
  getShopRemovePrice,
  isCardLockedForShopRemove,
  leaveShopRoom,
  recycleShopMixedPackSlot,
  removeCardAtShop,
} from './shop';

export interface SimRunTracker {
  rehearsalRestCount: number;
  rehearsalPointCount: number;
  rehearsalPointsAllocated: number;
  recycleGoldTotal: number;
  shopPacksBought: number;
  shopRelicsBought: number;
  shopRelicGoldSpent: number;
  shopRemovesUsed: number;
  shopRemoveGoldSpent: number;
}

export {
  chooseNextMapNode,
  decideSimPackCards,
  evaluateCardForDeck,
  findWeakestDeckIndex,
  handleSimEvent,
  resolveSimCharPack,
  resolveSimMixedPack,
  type SimPlayerProfile,
};

const RELIC_BUY_PRIORITY: Readonly<Record<string, number>> = {
  relic_overclock_amp: 98,
  relic_condenser_mic: 95,
  relic_glowstick: 92,
  relic_spare_pick: 90,
  relic_folding_stand: 88,
  relic_metronome: 86,
  relic_earplugs: 84,
  relic_tuner_used: 82,
  relic_ticket_stub: 78,
  relic_pack_radar: 76,
  relic_handmade_sleeve: 74,
};

export function handleSimRehearsal(
  run: RunController,
  _runIndex: number,
  profile: SimPlayerProfile,
  tracker?: SimRunTracker,
): void {
  const room = ensureRehearsalRoom(run);
  if (!room) { leaveRehearsalRoom(run); return; }
  const s = run.state;
  const targetId = pickBestRehearsalTarget(s);

  // V5.2 排练室二选一：低体力（≤1，或 Boss 前 F9 体力≤2）选休息回体，否则拿排练点智能分配
  const needBossStamina = s.floor >= 9 && s.stamina <= 2;
  const shouldRest =
    s.stamina < s.maxStamina &&
    (profile === 'casual' || s.stamina <= 1 || needBossStamina || !targetId);
  if (shouldRest) {
    if (chooseRehearsalRestStamina(run).ok && tracker) tracker.rehearsalRestCount += 1;
  } else {
    if (chooseRehearsalGainPoint(run).ok && tracker) tracker.rehearsalPointCount += 1;
    while (run.state.rehearsalPoints > 0) {
      const nextTarget = pickBestRehearsalTarget(run.state);
      if (!nextTarget) break;
      const res = allocateRehearsalPointInRun(run, nextTarget);
      if (!res.ok) break;
      if (tracker) tracker.rehearsalPointsAllocated += 1;
    }
  }
  leaveRehearsalRoom(run);
}

export function handleSimShop(
  run: RunController,
  profile: SimPlayerProfile,
  tracker?: SimRunTracker,
): void {
  const shop = ensureShopRoom(run);
  if (!shop) { leaveShopRoom(run); return; }
  const s = run.state;

  if (profile === 'casual') {
    const commonOffer = shop.packs?.find((p) => p.tier === 'common');
    if (commonOffer && s.gold >= commonOffer.price + 20) {
      if (buyShopPack(run, commonOffer.offerId).ok && shop.activeMixedPack) {
        if (tracker) tracker.shopPacksBought += 1;
        resolveSimMixedPack(
          run,
          shop.activeMixedPack,
          profile,
          (slotIdx) => { recycleShopMixedPackSlot(run, slotIdx); },
          (rep) => {
            const res = confirmShopMixedPack(run, typeof rep === 'number' ? { replaceSlotIndex: rep } : undefined);
            if (tracker && res.ok) tracker.recycleGoldTotal += res.totalGoldGained;
          },
        );
      }
    }
    leaveShopRoom(run);
    return;
  }

  // 1. 优先购买核心遗物（≥ 84），随后使用降价删卡槽清除黑牌与初始白板
  const sortedRelics = [...shop.relics]
    .filter((r) => !r.sold)
    .sort((a, b) => (RELIC_BUY_PRIORITY[b.relicId] ?? 70) - (RELIC_BUY_PRIORITY[a.relicId] ?? 70));
  for (const rel of sortedRelics) {
    if ((RELIC_BUY_PRIORITY[rel.relicId] ?? 70) < 84) continue;
    if (rel.price <= s.gold) {
      const res = buyShopRelic(run, rel.offerId);
      if (res.ok && tracker) {
        tracker.shopRelicsBought += 1;
        tracker.shopRelicGoldSpent += res.price ?? rel.price;
      }
    }
  }

  // 2. 第 3 栏删卡区（25 + 10n + 10×幕：Act 1 留余量防缺钱买核心，Act 2-3 积极精简初始白板）
  const rmPrice = getShopRemovePrice(s.shopRemoveCount, s.shopPriceMultiplier, s.act, s.relicIds);
  const removableIdx = findWeakestDeckIndex(run.getDeckCardIds(), s);
  const canRemoveTarget =
    removableIdx >= 0 && removableIdx < s.deck.length && !isCardLockedForShopRemove(s.deck[removableIdx]!);
  const hasTrash = s.deck.some((c) => CARD_BY_ID.get(c.defId)?.color === 'black' || c.defId === 'gray_scratched_disc');
  const hasStarter = s.deck.some((c) => CARD_BY_ID.get(c.defId)?.rarity === 'starter');
  const keepGoldReserve = s.act === 1 && !hasTrash ? 45 : 0;
  if (!shop.removeUsed && canRemoveTarget && s.gold >= rmPrice + keepGoldReserve && (hasTrash || (hasStarter && s.deck.length >= 10))) {
    const res = removeCardAtShop(run, removableIdx);
    if (res.ok && tracker) {
      tracker.shopRemovesUsed += 1;
      tracker.shopRemoveGoldSpent += res.price ?? rmPrice;
    }
  }

  // 3. 购买剩余可负担遗物
  for (const rel of sortedRelics) {
    if (rel.sold) continue;
    if (rel.price <= s.gold) {
      const res = buyShopRelic(run, rel.offerId);
      if (res.ok && tracker) {
        tracker.shopRelicsBought += 1;
        tracker.shopRelicGoldSpent += res.price ?? rel.price;
      }
    }
  }

  // 3. 第 1 栏卡包区（白银/黄金/角色卡包，买后补货涨价；至多买 2 包控涨价成本）
  const hasNpc = s.members.some((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N');
  const nearStarUp = s.members.some((m) => m.starPoints > 0 && m.star < 3);
  const packOrder: readonly ('character' | 'select' | 'common')[] =
    hasNpc || nearStarUp ? ['character', 'select', 'common'] : ['select', 'character', 'common'];

  let boughtPacks = 0;
  for (const tier of packOrder) {
    if (boughtPacks >= 2) break;
    const offer = shop.packs?.find((p) => p.tier === tier);
    const maxPay = tier === 'select' ? 110 : 75;
    if (offer && s.gold >= offer.price && offer.price <= maxPay) {
      if (buyShopPack(run, offer.offerId).ok && shop.activeMixedPack) {
        boughtPacks += 1;
        if (tracker) tracker.shopPacksBought += 1;
        resolveSimMixedPack(
          run,
          shop.activeMixedPack,
          profile,
          (slotIdx) => { recycleShopMixedPackSlot(run, slotIdx); },
          (rep) => {
            const res = confirmShopMixedPack(run, typeof rep === 'number' ? { replaceSlotIndex: rep } : undefined);
            if (tracker && res.ok) tracker.recycleGoldTotal += res.totalGoldGained;
          },
        );
      }
    }
  }
  leaveShopRoom(run);
}
