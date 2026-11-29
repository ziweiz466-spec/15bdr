import { content } from '../../content';
import type { CharacterDef } from '../data/types';
import { buildStartingDeck } from './deck';

export const DRAFT_BUDGET = 15;
export const DRAFT_SIZE = 5;

export interface DraftResult {
  ok: boolean;
  error?: string;
  selected: string[];
}

export function draftCost(selected: readonly string[]): number {
  return selected.reduce((sum, id) => {
    const char = content.characters.find((item) => item.id === id);
    return sum + (char?.price ?? 0);
  }, 0);
}

export function draftCharacters(selected: readonly string[]): CharacterDef[] {
  return selected.map((id) => {
    const char = content.characters.find((item) => item.id === id);
    if (!char) throw new Error(`未知角色：${id}`);
    return char;
  });
}

export function draftDeck(selected: readonly string[]): string[] {
  return buildStartingDeck(draftCharacters(selected), content.fixedCards);
}

/** 选择/取消一名角色；取消永远不会失败。 */
export function toggleDraftCharacter(selected: readonly string[], charId: string): DraftResult {
  if (selected.includes(charId)) {
    return { ok: true, selected: selected.filter((id) => id !== charId) };
  }
  const char = content.characters.find((item) => item.id === charId);
  if (!char) return { ok: false, error: '角色不存在', selected: [...selected] };
  if (selected.length >= DRAFT_SIZE) {
    return { ok: false, error: '乐队已满 5 人', selected: [...selected] };
  }
  const cost = draftCost(selected) + char.price;
  if (cost > DRAFT_BUDGET) {
    return { ok: false, error: `超出预算：${cost} / ${DRAFT_BUDGET}`, selected: [...selected] };
  }
  return { ok: true, selected: [...selected, charId] };
}

/** 一键选满某支默认乐队（用于快速开局与测试）。 */
export function fillDraftWithBand(bandId: string): string[] {
  const band = content.bands.find((item) => item.id === bandId);
  if (!band) return [];
  const selected = [...band.characterIds];
  let cost = draftCost(selected);
  const pool = content.characters
    .filter((character) => !selected.includes(character.id))
    .sort((a, b) => a.price - b.price || b.baseScore - a.baseScore || a.id.localeCompare(b.id));
  for (const character of pool) {
    if (selected.length >= DRAFT_SIZE) break;
    if (cost + character.price > DRAFT_BUDGET) continue;
    selected.push(character.id);
    cost += character.price;
  }
  return selected;
}
