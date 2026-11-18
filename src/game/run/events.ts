/**
 * 第一章事件：纯逻辑，不依赖 DOM。
 *
 * 事件数据在 `src/content/events.json`；本文件只负责校验条件、扣费、
 * 生成候选与把结果写回单局状态。事件结束后回到路线图。
 */
import { createRng, streamSeed } from '../../core/rng';
import { content } from '../../content';
import type { EventDef, EventOptionDef } from '../data/types';
import { levelForExp } from './run';
import type { MapNode } from './map';
import type { RunEvent, RunState } from './types';

const MAX_LEVEL_EXP = 6;

export function eventDef(id: string): EventDef | undefined {
  return content.events.find((event) => event.id === id);
}

export function currentEvent(run: RunState): RunEvent | null {
  return run.event;
}

export function startEvent(run: RunState, node: MapNode): { ok: boolean; error?: string } {
  const def = node.eventId ? eventDef(node.eventId) : undefined;
  if (!def) return { ok: false, error: '未知事件' };
  run.event = {
    defId: def.id,
    stage: 'choice',
    optionId: null,
    cardChoices: [],
    pendingEffects: [],
    message: '',
    goldDelta: 0,
  };
  run.phase = 'event';
  return { ok: true };
}

/** 事件选项是否可选（金币足够）。 */
export function optionAvailable(run: RunState, option: EventOptionDef): boolean {
  return (option.cost ?? 0) <= run.gold;
}

export function chooseEventOption(
  run: RunState,
  optionId: string,
): { ok: boolean; error?: string } {
  if (run.phase !== 'event' || !run.event) return { ok: false, error: '当前不在事件中' };
  if (run.event.stage !== 'choice') return { ok: false, error: '当前不能选择选项' };
  const def = eventDef(run.event.defId);
  const option = def?.options.find((item) => item.id === optionId);
  if (!def || !option) return { ok: false, error: '未知选项' };
  if (!optionAvailable(run, option)) return { ok: false, error: '金币不足' };

  run.event.optionId = option.id;
  const cost = option.cost ?? 0;
  if (cost > 0) {
    run.gold -= cost;
    run.event.goldDelta = -cost;
  }

  let message = '';
  for (let index = 0; index < option.effects.length; index += 1) {
    const effect = option.effects[index];
    if (!effect) break;
    switch (effect.kind) {
      case 'gold': {
        const before = run.gold;
        run.gold = Math.max(0, run.gold + effect.amount);
        run.event.goldDelta += run.gold - before;
        message = effect.amount >= 0 ? `获得 ${effect.amount} 金币。` : `失去 ${-effect.amount} 金币。`;
        break;
      }
      case 'grantExp': {
        run.expPool += effect.amount;
        run.event.stage = 'allocate';
        run.event.message = `获得 ${effect.amount} 点经验，请分配给队员。`;
        return { ok: true };
      }
      case 'addCard': {
        const rng = eventRng(run);
        const pool = content.cards.filter((card) => card.rewardPool === effect.pool);
        run.event.cardChoices = rng
          .shuffle([...pool])
          .slice(0, effect.choices)
          .map((card) => card.id);
        run.event.stage = 'pickCard';
        return { ok: true };
      }
      case 'addCardById': {
        for (let i = 0; i < effect.count; i += 1) {
          run.deckCardIds.push(effect.cardId);
          run.deck.push({ uid: `e${run.uidSeq++}`, cardId: effect.cardId });
        }
        message = `卡组加入 ${effect.count} 张「${cardName(effect.cardId)}」。`;
        break;
      }
      case 'removeCard': {
        if (run.deck.length <= 1) return { ok: false, error: '卡组至少要保留 1 张牌' };
        const candidates = run.deck.filter((ref) => matchesFilter(ref.cardId, effect.filter));
        if (candidates.length === 0) return { ok: false, error: '没有符合条件的卡牌' };
        run.event.cardChoices = candidates.map((ref) => ref.uid);
        run.event.pendingEffects = option.effects.slice(index + 1);
        run.event.stage = 'pickRemove';
        run.event.message = '请选择要移除的卡牌。';
        return { ok: true };
      }
      case 'grantRelic': {
        const relicId = randomRelic(run, effect.rarity);
        if (relicId) {
          grantRelic(run, relicId);
          message = `获得遗物「${relicName(relicId)}」。`;
        }
        break;
      }
      case 'grantRelicById': {
        grantRelic(run, effect.relicId);
        message = `获得遗物「${relicName(effect.relicId)}」。`;
        break;
      }
      case 'grantRelicChance': {
        const rng = eventRng(run);
        if (rng.next() < effect.chance) {
          const relicId = randomRelic(run, effect.rarity);
          if (relicId) {
            grantRelic(run, relicId);
            message = `获得遗物「${relicName(relicId)}」。`;
          }
        } else {
          run.gold += effect.elseGold;
          run.event.goldDelta += effect.elseGold;
          message = `获得 ${effect.elseGold} 金币。`;
        }
        break;
      }
      case 'adjustBase': {
        if (effect.target === 'chosen' || effect.target === 'chosenAdjacent') {
          run.event.characterEffect = effect.target === 'chosen' ? 'base' : 'adjacent';
          run.event.characterAmount = effect.amount;
          run.event.characterAdjacentAmount = effect.adjacentAmount ?? -2;
          run.event.pendingEffects = option.effects.slice(index + 1);
          run.event.stage = 'pickCharacter';
          run.event.message = '请选择一名角色。';
          return { ok: true };
        }
        applyBaseAdjust(run, effect.target, effect.amount);
        message = effect.amount >= 0 ? `角色基础分 +${effect.amount}。` : `角色基础分 ${effect.amount}。`;
        break;
      }
      case 'grantCharacterExp': {
        run.event.characterEffect = 'exp';
        run.event.characterAmount = effect.amount;
        run.event.pendingEffects = option.effects.slice(index + 1);
        run.event.stage = 'pickCharacter';
        run.event.message = '请选择一名角色。';
        return { ok: true };
      }
      default:
        return { ok: false, error: '未知事件效果' };
    }
  }

  finish(run, message);
  return { ok: true };
}

/** 乐器店：从三张候选里选一张加入卡组。 */
export function resolveEventCard(run: RunState, cardId: string): { ok: boolean; error?: string } {
  if (run.phase !== 'event' || !run.event) return { ok: false, error: '当前不在事件中' };
  if (run.event.stage !== 'pickCard') return { ok: false, error: '当前不能选牌' };
  if (!run.event.cardChoices.includes(cardId)) return { ok: false, error: '候选卡不存在' };
  run.deckCardIds.push(cardId);
  run.deck.push({ uid: `e${run.uidSeq++}`, cardId });
  run.event.cardChoices = [];
  finish(run, '新乐谱已加入卡组。');
  return { ok: true };
}

/** 特训：选择一名角色获得 1 点经验。 */
export function resolveEventCharacter(
  run: RunState,
  charId: string,
): { ok: boolean; error?: string } {
  if (run.phase !== 'event' || !run.event) return { ok: false, error: '当前不在事件中' };
  if (run.event.stage !== 'pickCharacter') return { ok: false, error: '当前不能选择角色' };
  if (!run.characterIds.includes(charId)) return { ok: false, error: '角色不在当前乐队' };
  const e = run.event;
  const name = content.characters.find((char) => char.id === charId)?.displayName ?? charId;
  if (e.characterEffect === 'exp') {
    const current = run.charExp[charId] ?? 0;
    if (current >= MAX_LEVEL_EXP) return { ok: false, error: '该角色已满级' };
    const amount = e.characterAmount ?? 1;
    const next = Math.min(MAX_LEVEL_EXP, current + amount);
    run.charExp[charId] = next;
    run.levels[charId] = levelForExp(next);
    applyPending(run);
    finish(run, `${name} 获得 ${amount} 点经验。`);
    return { ok: true };
  }
  const bonus = (run.characterBaseBonus ??= {});
  if (e.characterEffect === 'adjacent') {
    const amount = e.characterAmount ?? 0;
    bonus[charId] = (bonus[charId] ?? 0) + amount;
    const index = run.characterIds.indexOf(charId);
    for (const neighbor of [run.characterIds[index - 1], run.characterIds[index + 1]]) {
      if (neighbor) bonus[neighbor] = (bonus[neighbor] ?? 0) + (e.characterAdjacentAmount ?? -2);
    }
    applyPending(run);
    finish(run, `${name} 基础分 ${amount >= 0 ? '+' : ''}${amount}，相邻队员基础分调整。`);
    return { ok: true };
  }
  const amount = e.characterAmount ?? 0;
  bonus[charId] = (bonus[charId] ?? 0) + amount;
  applyPending(run);
  finish(run, `${name} 基础分 ${amount >= 0 ? '+' : ''}${amount}。`);
  return { ok: true };
}

/** 旧乐谱：移除一张指定卡（只移除一张同名卡）。 */
export function resolveEventRemove(
  run: RunState,
  uid: string,
): { ok: boolean; error?: string } {
  if (run.phase !== 'event' || !run.event) return { ok: false, error: '当前不在事件中' };
  if (run.event.stage !== 'pickRemove') return { ok: false, error: '当前不能移除卡牌' };
  const choices = run.event.cardChoices;
  if (choices.length > 0 && !choices.includes(uid)) return { ok: false, error: '该卡不在候选内' };
  const index = run.deck.findIndex((entry) => entry.uid === uid);
  if (index < 0) return { ok: false, error: '卡组中没有这张牌' };
  if (run.deck.length <= 1) return { ok: false, error: '卡组至少要保留 1 张牌' };
  const [removed] = run.deck.splice(index, 1);
  run.deckCardIds = run.deck.map((ref) => ref.cardId);
  const name = content.cards.find((card) => card.id === removed?.cardId)?.name ?? removed?.cardId ?? uid;
  applyPending(run);
  finish(run, `已从卡组移除「${name}」。`);
  return { ok: true };
}

/** 结束事件并回到路线图。 */
export function closeEvent(run: RunState): void {
  if (run.phase !== 'event') return;
  run.phase = 'map';
  run.event = null;
  run.combat = null;
}

function finish(run: RunState, message: string): void {
  if (!run.event) return;
  run.event.stage = 'result';
  run.event.message = message;
  run.event.cardChoices = [];
}

function eventRng(run: RunState) {
  return createRng(streamSeed(run.masterSeed, 'event', run.rngCounters.event++));
}

function cardName(cardId: string): string {
  return content.cards.find((card) => card.id === cardId)?.name ?? cardId;
}

function relicName(relicId: string): string {
  return content.relics.find((relic) => relic.id === relicId)?.name ?? relicId;
}

function matchesFilter(cardId: string, filter: 'basic' | 'nonBasic' | 'rare' | undefined): boolean {
  if (!filter) return true;
  const card = content.cards.find((item) => item.id === cardId);
  if (!card) return false;
  if (filter === 'basic') return card.id.startsWith('card-basic-');
  if (filter === 'nonBasic') return !card.id.startsWith('card-basic-');
  return card.rarity === 'rare';
}

function randomRelic(run: RunState, rarity?: 'common' | 'uncommon' | 'rare' | 'commonOrUncommon'): string | null {
  const owned = new Set(run.relics);
  const pool = content.relics.filter(
    (relic) =>
      relic.active !== false &&
      !owned.has(relic.id) &&
      (!rarity ||
        (rarity === 'commonOrUncommon'
          ? relic.rarity === 'common' || relic.rarity === 'uncommon'
          : relic.rarity === rarity)) &&
      relic.id !== 'relic-new-strings' &&
      relic.id !== 'relic-old-case',
  );
  if (pool.length === 0) return null;
  return eventRng(run).pick(pool).id;
}

function grantRelic(run: RunState, relicId: string): void {
  if (!run.relics.includes(relicId)) run.relics.push(relicId);
}

function applyBaseAdjust(
  run: RunState,
  target: 'random' | 'highest' | 'all',
  amount: number,
): void {
  const bonus = (run.characterBaseBonus ??= {});
  if (target === 'all') {
    for (const id of run.characterIds) bonus[id] = (bonus[id] ?? 0) + amount;
    return;
  }
  if (target === 'random') {
    const id = eventRng(run).pick([...run.characterIds]);
    bonus[id] = (bonus[id] ?? 0) + amount;
    return;
  }
  const base = (id: string) =>
    (content.characters.find((char) => char.id === id)?.baseScore ?? 0) + (bonus[id] ?? 0);
  const id = [...run.characterIds].sort((a, b) => base(b) - base(a))[0]!;
  bonus[id] = (bonus[id] ?? 0) + amount;
}

function applyPending(run: RunState): void {
  const pending = run.event?.pendingEffects ?? [];
  if (!run.event) return;
  run.event.pendingEffects = [];
  for (const effect of pending) {
    if (effect.kind === 'gold') {
      const before = run.gold;
      run.gold = Math.max(0, run.gold + effect.amount);
      run.event.goldDelta += run.gold - before;
    } else if (effect.kind === 'addCardById') {
      for (let i = 0; i < effect.count; i += 1) {
        run.deckCardIds.push(effect.cardId);
        run.deck.push({ uid: `e${run.uidSeq++}`, cardId: effect.cardId });
      }
    } else if (effect.kind === 'adjustBase' && (effect.target === 'all' || effect.target === 'random')) {
      applyBaseAdjust(run, effect.target, effect.amount);
    } else if (effect.kind === 'grantRelic') {
      const relicId = randomRelic(run, effect.rarity);
      if (relicId) grantRelic(run, relicId);
    } else if (effect.kind === 'grantRelicById') {
      grantRelic(run, effect.relicId);
    }
  }
}
