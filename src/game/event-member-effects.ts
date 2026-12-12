/**
 * 正式版事件系统（Layer 1）遗物互斥、成员入队/排练、选牌/选遗物/复制/贴膜原语
 * 严守单文件 ≤ 350 行红线，严禁依赖 DOM / Math.random。
 */
import {
  ALL_MEMBERS,
  CARD_BY_ID,
  getMemberAllBoundCardIds,
  getMemberBoundCardId,
  MEMBER_BY_ID,
  PHASE1_CARDS,
  RELIC_BY_ID,
} from '../content/catalog';
import type { CardCraftKind } from '../content/types';
import { allocateRehearsalPoint } from './member-roster';
import { getGeneralRewardPool } from './reward-pool';
import { recordHistoryNote } from './run-history';
import type { RunController } from './run-state';
import type { EventPayload } from './run-types';

export const EVENT_RELIC_MUTEX_GOLD = 55;

export function grantEventRelicWithMutex(
  run: RunController,
  relicId: string,
  payload: EventPayload,
  opts?: { fallbackRelicId?: string; fallbackGold?: number; fallbackRemoveCount?: number },
): void {
  const target = RELIC_BY_ID.get(relicId);
  if (target && !run.state.relicIds.includes(target.id)) {
    run.addRelic(target.id);
    payload.addedRelicIds.push(target.id);
    payload.resultLines.push(`获得遗物【${target.name}】`);
    return;
  }
  if (opts?.fallbackRelicId) {
    const fb = RELIC_BY_ID.get(opts.fallbackRelicId);
    if (fb && !run.state.relicIds.includes(fb.id)) {
      run.addRelic(fb.id);
      payload.addedRelicIds.push(fb.id);
      payload.resultLines.push(`已持有【${target?.name ?? relicId}】，改为获得【${fb.name}】`);
      return;
    }
  }
  if ((opts?.fallbackRemoveCount ?? 0) > 0 && run.state.deck.length > 1) {
    const rm = Math.min(opts!.fallbackRemoveCount!, run.state.deck.length - 1);
    payload.pendingRemoveCount += rm;
    payload.pendingRemoveFilter = 'non_locked';
    payload.resultLines.push(`已持有【${target?.name ?? relicId}】，改为免费删除 ${rm} 张卡牌`);
    return;
  }
  const goldAmt = opts?.fallbackGold ?? EVENT_RELIC_MUTEX_GOLD;
  run.addGold(goldAmt);
  payload.goldDelta += goldAmt;
  payload.resultLines.push(`已持有【${target?.name ?? relicId}】，自动替代为 +${goldAmt} 金币`);
}

export function recruitRandomReplaceNOrPoints(
  run: RunController,
  payload: EventPayload,
  ssrChance = 0.12,
  fallbackPoints = 2,
): void {
  const npcMembers = run.state.members.filter((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N');
  if (npcMembers.length === 0) {
    run.addRehearsalPoints(fallbackPoints);
    payload.rehearsalPointsDelta += fallbackPoints;
    payload.resultLines.push(`队伍已无 N 级路人，改为获得 +${fallbackPoints} 点排练点`);
    return;
  }
  const rng = run.rng.stream('event');
  const ownedIds = new Set(run.state.members.map((m) => m.defId));
  const poolSSR = ALL_MEMBERS.filter((m) => m.rarity === 'SSR' && !ownedIds.has(m.id));
  const poolRSR = ALL_MEMBERS.filter((m) => (m.rarity === 'R' || m.rarity === 'SR') && !ownedIds.has(m.id));
  const pickNew =
    (rng.next() < ssrChance && poolSSR.length > 0 ? rng.pick(poolSSR) : undefined) ??
    (poolRSR.length > 0 ? rng.pick(poolRSR) : poolSSR.length > 0 ? rng.pick(poolSSR) : undefined);

  if (!pickNew) {
    run.addRehearsalPoints(fallbackPoints);
    payload.rehearsalPointsDelta += fallbackPoints;
    payload.resultLines.push(`核心池已满员，改为获得 +${fallbackPoints} 点排练点`);
    return;
  }

  const victim = rng.pick(npcMembers);
  const victimDef = MEMBER_BY_ID.get(victim.defId);
  if (victimDef) run.removeCardsByDefIds(getMemberAllBoundCardIds(victimDef));

  const slotIdx = run.state.members.indexOf(victim);
  run.state.members[slotIdx] = {
    defId: pickNew.id,
    level: 1,
    star: 1,
    starPoints: 0,
    slotIndex: victim.slotIndex,
  };
  const sigId = getMemberBoundCardId(pickNew, 1);
  run.addCardToDeck(sigId, { origin: 'member_signature', acquiredFloor: run.state.floor });
  payload.addedCardIds.push(sigId);
  const line = `【${victimDef?.name ?? victim.defId}】离队，野生大佬【${pickNew.name}】（${pickNew.rarity} 1★）入伙！`;
  payload.resultLines.push(line);
  recordHistoryNote(run.state, line, 'event');
}

export function applyDirectRehearsalPointToMember(run: RunController, memberDefId: string, payload: EventPayload): void {
  run.addRehearsalPoints(1);
  const res = allocateRehearsalPoint(run.state, memberDefId);
  if (!res.ok) {
    payload.rehearsalPointsDelta += 1;
    payload.resultLines.push('获得 +1 点排练点');
    return;
  }
  const mName = MEMBER_BY_ID.get(memberDefId)?.name ?? memberDefId;
  payload.resultLines.push(`【${mName}】获得 +1 排练点（能力值 +${res.gain ?? 2}）`);
}

export function pickCardChoiceAtEvent(run: RunController, cardId: string): { ok: boolean; reason?: string } {
  const payload = run.state.currentRoom?.event;
  if (!payload?.pendingCardChoice || !payload.pendingCardChoice.includes(cardId)) {
    return { ok: false, reason: '无效的候选卡牌' };
  }
  const card = CARD_BY_ID.get(cardId);
  if (!card) return { ok: false, reason: '卡牌不存在' };
  run.addCardToDeck(cardId, { origin: 'event', acquiredFloor: run.state.floor });
  payload.addedCardIds.push(cardId);
  const line = `从稀有 3 选 1 中收入【${card.name}】`;
  payload.resultLines.push(line);
  recordHistoryNote(run.state, line, 'event');
  payload.pendingCardChoice = undefined;
  return { ok: true };
}

export function chooseRelicAtEvent(run: RunController, relicId: string): { ok: boolean; reason?: string } {
  const payload = run.state.currentRoom?.event;
  if (!payload?.pendingRelicChoice || !payload.pendingRelicChoice.includes(relicId)) {
    return { ok: false, reason: '无效的候选遗物' };
  }
  grantEventRelicWithMutex(run, relicId, payload, { fallbackGold: EVENT_RELIC_MUTEX_GOLD });
  payload.pendingRelicChoice = undefined;
  return { ok: true };
}

export function copyCardAtEvent(run: RunController, deckIndex: number): { ok: boolean; reason?: string; cardId?: string } {
  const payload = run.state.currentRoom?.event;
  if (!payload || (payload.pendingCopyCount ?? 0) <= 0) {
    return { ok: false, reason: '当前没有待执行的复制卡牌操作' };
  }
  const source = run.state.deck[deckIndex];
  if (!source) return { ok: false, reason: '无效的卡牌位置' };
  const def = CARD_BY_ID.get(source.defId);
  run.addCardToDeck(source.defId, {
    origin: 'event',
    acquiredFloor: run.state.floor,
    craft: source.craft,
    permRetain: source.permRetain,
    permBonusScore: source.permBonusScore,
  });
  payload.addedCardIds.push(source.defId);
  payload.pendingCopyCount = (payload.pendingCopyCount ?? 1) - 1;
  const line = `复制卡牌【${def?.name ?? source.defId}】进入牌组`;
  payload.resultLines.push(line);
  recordHistoryNote(run.state, line, 'event');
  return { ok: true, cardId: source.defId };
}

export function applyCraftAndCopyAtEvent(
  run: RunController,
  deckIndex: number,
): { ok: boolean; reason?: string; cardId?: string } {
  const payload = run.state.currentRoom?.event;
  if (!payload?.pendingCraftAndCopyPool || payload.pendingCraftAndCopyPool.length === 0) {
    return { ok: false, reason: '当前没有待执行的贴膜并复制操作' };
  }
  const source = run.state.deck[deckIndex];
  if (!source) return { ok: false, reason: '无效的卡牌位置' };
  const craft: CardCraftKind = payload.pendingCraftAndCopyPool[0]!;
  source.craft = craft;
  const def = CARD_BY_ID.get(source.defId);
  run.addCardToDeck(source.defId, {
    origin: 'event',
    acquiredFloor: run.state.floor,
    craft,
    permRetain: source.permRetain,
    permBonusScore: source.permBonusScore,
  });
  payload.addedCardIds.push(source.defId);
  payload.pendingCraftAndCopyPool = undefined;
  const line = `为【${def?.name ?? source.defId}】贴上「出框」工艺并复制 1 张进牌库`;
  payload.resultLines.push(line);
  recordHistoryNote(run.state, line, 'event');
  return { ok: true, cardId: source.defId };
}

export function pickRareThreeFromPool(run: RunController, count: number): string[] {
  const rng = run.rng.stream('event');
  const pool = getGeneralRewardPool(PHASE1_CARDS).filter((c) => c.rarity === 'rare');
  return rng.shuffle(pool).slice(0, Math.max(1, count)).map((c) => c.id);
}
