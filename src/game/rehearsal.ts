/**
 * V5.1 排练室纯逻辑（D-033：0 金币、纯免费互斥 3 选 1）
 * - 选项 A【一对一特训】：选定队内 1 名 R+ 未满星成员免费 +1 排练点
 * - 选项 B【曲目精简】：免费永久移除牌库 1 张卡牌
 * - 选项 C【工艺精雕】：指定牌库 1 张卡牌，从预生成 3 选 1 高阶演出工艺中免费附魔
 * 严禁依赖 DOM 或浏览器 API；全部操作幂等并自动写入房间级存档。
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import type { CardCraftKind, CardDef } from '../content/types';
import { CARD_CRAFT_META } from './crafts';
import {
  addMemberStarPoints,
  getMemberMaxStars,
  type AddStarPointsResult,
} from './member-roster';
import { recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type { RehearsalLv2Choice, RehearsalPayload, RunState } from './run-types';

export const REHEARSAL_GAIN_POINTS = 0;
export const MIN_DECK_SIZE_FOR_REMOVE = 1;
const ALL_CRAFT_KINDS: readonly CardCraftKind[] = ['foil', 'emboss', 'holo', 'full_art'];

export interface RehearsalUpgradeResult extends AddStarPointsResult {
  newLevel?: 1 | 2 | 3;
  costSpent?: number;
  lv2Choice?: RehearsalLv2Choice | null;
}

export function getActiveRehearsal(state: RunState): RehearsalPayload | null {
  if (state.phase !== 'rehearsal') return null;
  return state.currentRoom?.rehearsal ?? null;
}

export function ensureRehearsalRoom(run: RunController): RehearsalPayload | null {
  if (run.state.phase !== 'rehearsal') return null;
  const existing = run.state.currentRoom?.rehearsal;
  if (existing) {
    if (!existing.craftOptions || existing.craftOptions.length === 0) {
      existing.craftOptions = run.rng.stream('band').shuffle(ALL_CRAFT_KINDS).slice(0, 3);
    }
    return existing;
  }

  const craftOptions = run.rng.stream('band').shuffle(ALL_CRAFT_KINDS).slice(0, 3);
  const rehearsal: RehearsalPayload = {
    nodeKind: run.state.currentRoom?.nodeKind ?? 'rehearsal',
    primaryAction: null,
    craftOptions,
    craftedCardId: null,
    craftedKind: null,
    activeCharPack: null,
    starUpCount: 0,
    pointsGained: 0,
    removedCardId: null,
    buffedMemberId: null,
    pendingExclusiveChoice: null,
    pendingLv2Choice: null,
  };
  run.state.currentRoom = { ...(run.state.currentRoom ?? { nodeKind: 'rehearsal' }), rehearsal };
  run.saveCheckpoint('INIT_REHEARSAL');
  return rehearsal;
}

/** 选项 A【一对一特训】：0 金币，选定 1 名队内 R+ 成员免费 +1 排练点 */
export function chooseRehearsalFreeStarPoint(
  run: RunController,
  memberDefId: string,
): RehearsalUpgradeResult {
  const room = ensureRehearsalRoom(run);
  if (!room) return { ok: false, reason: '当前不在排练室' };
  if (room.primaryAction !== null) return { ok: false, reason: '本排练室已完成免费项目，不可重复选择' };

  const member = run.state.members.find((m) => m.defId === memberDefId);
  const def = MEMBER_BY_ID.get(memberDefId);
  if (!member || !def) return { ok: false, reason: '未找到该成员' };
  if (def.rarity === 'N') return { ok: false, reason: 'N 卡路人锁死 1★，无法特训升星' };
  if (member.star >= getMemberMaxStars(def.rarity)) return { ok: false, reason: `${def.name} 已达满星 3★` };

  const res = addMemberStarPoints(run, memberDefId, 1, '排练室·一对一特训（免费）');
  if (!res.ok) return { ok: false, reason: res.reason };

  room.primaryAction = 'free_star_up';
  room.starUpCount = 1;
  room.buffedMemberId = memberDefId;
  run.saveCheckpoint('REHEARSAL_FREE_STAR_UP');
  return { ...res, newLevel: res.newStar, costSpent: 0, lv2Choice: null };
}

/** 选项 B【曲目精简】：0 金币，永久移除牌库中 1 张卡牌 */
export function chooseRehearsalFreeRemoveCard(
  run: RunController,
  deckIndex: number,
): { ok: boolean; reason?: string; removedCardId?: string } {
  const room = ensureRehearsalRoom(run);
  if (!room) return { ok: false, reason: '当前不在排练室' };
  if (room.primaryAction !== null) return { ok: false, reason: '本排练室已完成免费项目，不可重复选择' };
  if (run.state.deck.length <= MIN_DECK_SIZE_FOR_REMOVE) {
    return { ok: false, reason: `主牌组至少需保留 ${MIN_DECK_SIZE_FOR_REMOVE} 张卡牌` };
  }
  const removed = run.removeCardFromDeck(deckIndex);
  if (!removed) return { ok: false, reason: '无效的卡牌位置' };

  room.primaryAction = 'free_remove_card';
  room.removedCardId = removed.defId;
  const cardName = CARD_BY_ID.get(removed.defId)?.name ?? removed.defId;
  recordHistoryNote(run.state, `排练室·曲目精简（免费）：永久移除【${cardName}】`, room.nodeKind);
  run.saveCheckpoint('REHEARSAL_FREE_REMOVE');
  return { ok: true, removedCardId: removed.defId };
}

/** 选项 C【工艺精雕】：0 金币，为指定卡牌从 3 选 1 高阶演出工艺中附魔 1 项 */
export function chooseRehearsalFreeCraftCard(
  run: RunController,
  deckIndex: number,
  craft: CardCraftKind,
): { ok: boolean; reason?: string; cardId?: string; craft?: CardCraftKind } {
  const room = ensureRehearsalRoom(run);
  if (!room) return { ok: false, reason: '当前不在排练室' };
  if (room.primaryAction !== null) return { ok: false, reason: '本排练室已完成免费项目，不可重复选择' };
  if (!room.craftOptions?.includes(craft)) {
    return { ok: false, reason: '所选工艺不在本排练室随机 3 选 1 池内' };
  }
  const card = run.state.deck[deckIndex];
  if (!card) return { ok: false, reason: '无效的卡牌位置' };
  const def = CARD_BY_ID.get(card.defId);

  card.craft = craft;
  if (craft === 'emboss' && !def?.retain) {
    card.permRetain = true;
  }
  room.primaryAction = 'free_craft_card';
  room.craftedCardId = card.defId;
  room.craftedKind = craft;
  const meta = CARD_CRAFT_META[craft];
  recordHistoryNote(
    run.state,
    `排练室·工艺精雕（免费）：【${def?.name ?? card.defId}】获得「${meta.name}」`,
    room.nodeKind,
  );
  run.saveCheckpoint('REHEARSAL_FREE_CRAFT');
  return { ok: true, cardId: card.defId, craft };
}

/** 兼容包装：指向 V5.1 免费一对一特训 */
export function allocateRehearsalUpgrade(
  run: RunController,
  memberDefId: string,
  _cardPool?: readonly CardDef[],
): RehearsalUpgradeResult {
  return chooseRehearsalFreeStarPoint(run, memberDefId);
}

export function leaveRehearsalRoom(run: RunController): void {
  const room = ensureRehearsalRoom(run);
  if (room) {
    room.pendingLv2Choice = null;
    room.pendingExclusiveChoice = null;
  }
  run.transitionTo('map', { room: null, mutate: (state) => syncHistorySnapshot(state) });
}
