/**
 * 休整点：二选一，不消耗金币，选择后不可撤销。
 * - 成员特训：一名角色 +1 经验。
 * - 卡牌强化：一张牌获得强化（红 +3 分 / 蓝 +1 抽牌 / 黄 +0.1 基础倍率）。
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

export function upgradableCards(run: RunState): CardRef[] {
  return run.deck.filter((ref) => !ref.upgraded);
}

export function chooseRestAction(
  run: RunState,
  action: 'train' | 'upgrade',
): { ok: boolean; error?: string } {
  if (run.phase !== 'rest' || !run.rest) return { ok: false, error: '当前不在休整点' };
  if (run.rest.stage !== 'choice') return { ok: false, error: '当前不能选择行动' };
  if (action === 'upgrade' && upgradableCards(run).length === 0) {
    return { ok: false, error: '没有可强化的卡牌' };
  }
  run.rest.action = action;
  run.rest.stage = action === 'train' ? 'pickCharacter' : 'pickCard';
  return { ok: true };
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
    return { ok: false, error: '当前不能强化卡牌' };
  }
  const ref = run.deck.find((entry) => entry.uid === uid);
  if (!ref) return { ok: false, error: '卡组中没有这张牌' };
  if (ref.upgraded) return { ok: false, error: '这张牌已经强化过' };
  ref.upgraded = true;
  const name = content.cards.find((card) => card.id === ref.cardId)?.name ?? ref.cardId;
  finishRest(run, `「${name}」已强化。`);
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
