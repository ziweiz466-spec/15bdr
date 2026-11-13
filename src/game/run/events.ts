/**
 * 第一章事件：纯逻辑，不依赖 DOM。
 *
 * 事件数据在 `src/content/events.json`；本文件只负责校验条件、扣费、
 * 生成候选与把结果写回单局状态。事件结束后回到路线图。
 */
import { createRng } from '../../core/rng';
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
  for (const effect of option.effects) {
    switch (effect.kind) {
      case 'gold': {
        run.gold += effect.amount;
        run.event.goldDelta += effect.amount;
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
        const rng = createRng(
          (run.seed + (run.layer + 1) * 6151 + def.id.length * 97) >>> 0,
        );
        const pool = content.cards.filter((card) => card.rewardPool === effect.pool);
        run.event.cardChoices = rng
          .shuffle([...pool])
          .slice(0, effect.choices)
          .map((card) => card.id);
        run.event.stage = 'pickCard';
        return { ok: true };
      }
      case 'removeCard': {
        if (run.deckCardIds.length <= 1) return { ok: false, error: '卡组至少要保留 1 张牌' };
        run.event.stage = 'pickRemove';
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
  const current = run.charExp[charId] ?? 0;
  if (current >= MAX_LEVEL_EXP) return { ok: false, error: '该角色已满级' };
  const next = Math.min(MAX_LEVEL_EXP, current + 1);
  run.charExp[charId] = next;
  run.levels[charId] = levelForExp(next);
  const name = content.characters.find((char) => char.id === charId)?.displayName ?? charId;
  finish(run, `${name} 获得 1 点经验。`);
  return { ok: true };
}

/** 旧乐谱：移除一张指定卡（只移除一张同名卡）。 */
export function resolveEventRemove(
  run: RunState,
  cardId: string,
): { ok: boolean; error?: string } {
  if (run.phase !== 'event' || !run.event) return { ok: false, error: '当前不在事件中' };
  if (run.event.stage !== 'pickRemove') return { ok: false, error: '当前不能移除卡牌' };
  const deckIndex = run.deck.findIndex((entry) => entry.uid === cardId);
  const mirrorIndex = run.deckCardIds.indexOf(cardId);
  const index = deckIndex >= 0 ? deckIndex : mirrorIndex;
  if (index < 0) return { ok: false, error: '卡组中没有这张牌' };
  if (run.deck.length <= 1) return { ok: false, error: '卡组至少要保留 1 张牌' };
  const removed = deckIndex >= 0 ? run.deck[deckIndex] : undefined;
  run.deck.splice(index, 1);
  if (mirrorIndex >= 0) run.deckCardIds.splice(mirrorIndex, 1);
  else run.deckCardIds.splice(index, 1);
  const name = content.cards.find((card) => card.id === (removed?.cardId ?? cardId))?.name ?? cardId;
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
