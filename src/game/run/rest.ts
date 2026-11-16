/**
 * 休整点：二选一，不消耗金币，选择后不可撤销。
 * - 成员特训：一名角色 +1 经验。
 * - 卡牌精简：从卡组移除一张牌。
 */
import { content } from '../../content';
import { levelForExp } from './level';
import type { MapNode } from './map';
import type { RunState } from './types';
import type { CardRef } from '../data/types';

export const MAX_LEVEL_EXP = 6;

export function startRest(run: RunState, _node: MapNode): { ok: boolean; error?: string } {
  run.rest = { stage: 'choice', action: null, message: '' };
  run.phase = 'rest';
  return { ok: true };
}

export function removableCards(run: RunState): CardRef[] {
  return run.deck;
}

export function chooseRestAction(
  run: RunState,
  action: 'train' | 'remove',
): { ok: boolean; error?: string } {
  if (run.phase !== 'rest' || !run.rest) return { ok: false, error: '当前不在休整点' };
  if (run.rest.stage !== 'choice') return { ok: false, error: '当前不能选择行动' };
  if (action === 'remove' && removableCards(run).length === 0) {
    return { ok: false, error: '没有可移除的卡牌' };
  }
  run.rest.action = action;
  run.rest.stage = action === 'train' ? 'pickCharacter' : 'pickCard';
  return { ok: true };
}

export function cancelRestPick(run: RunState): void {
  if (run.phase !== 'rest' || !run.rest) return;
  if (run.rest.stage !== 'pickCharacter' && run.rest.stage !== 'pickCard') return;
  run.rest.stage = 'choice';
  run.rest.action = null;
}

export function resolveRestCharacter(
  run: RunState,
  charId: string,
): { ok: boolean; error?: string } {
  if (run.phase !== 'rest' || !run.rest || run.rest.stage !== 'pickCharacter') {
    return { ok: false, error: '当前不能选择角色' };
  }
  if (!run.characterIds.includes(charId)) return { ok: false, error: '角色不在当前乐队' };
  const current = run.charExp[charId] ?? 0;
  if (current >= MAX_LEVEL_EXP) return { ok: false, error: '该角色已满级' };
  const next = Math.min(MAX_LEVEL_EXP, current + 1);
  run.charExp[charId] = next;
  run.levels[charId] = levelForExp(next);
  const name = content.characters.find((char) => char.id === charId)?.displayName ?? charId;
  finishRest(run, `${name} 获得 1 点经验。`);
  return { ok: true };
}

export function resolveRestCard(
  run: RunState,
  uid: string,
): { ok: boolean; error?: string } {
  if (run.phase !== 'rest' || !run.rest || run.rest.stage !== 'pickCard') {
    return { ok: false, error: '当前不能精简卡牌' };
  }
  const index = run.deck.findIndex((entry) => entry.uid === uid);
  if (index < 0) return { ok: false, error: '卡组中没有这张牌' };
  const ref = run.deck[index];
  if (!ref) return { ok: false, error: '卡组中没有这张牌' };
  const name = content.cards.find((card) => card.id === ref.cardId)?.name ?? ref.cardId;
  run.deck.splice(index, 1);
  finishRest(run, `「${name}」已移出卡组。`);
  return { ok: true };
}

export function closeRest(run: RunState): void {
  if (run.phase !== 'rest') return;
  run.phase = 'map';
  run.rest = null;
  run.combat = null;
}

function finishRest(run: RunState, message: string): void {
  if (!run.rest) return;
  run.rest.stage = 'result';
  run.rest.message = message;
}
