import type { Color } from '../data/types';

export interface AutoDraftCandidate {
  id: string;
  price: number;
  dimension: Color;
}

const COLORS: Color[] = ['red', 'yellow', 'blue'];

/**
 * 纯函数：在已选基础上补齐 5 人。
 * 硬约束：总费用 <= 预算、5 人唯一、红黄蓝三维均有覆盖。
 * 优先级：三维覆盖 > 至少 1 名 4-5 费 > 总费用接近预算。
 */
export function planAutoDraft(
  selectedIds: readonly string[],
  all: readonly AutoDraftCandidate[],
  budget = 15,
  size = 5,
): string[] | null {
  if (selectedIds.length > size) return null;
  const byId = new Map(all.map((item) => [item.id, item]));
  const selected = selectedIds.map((id) => byId.get(id)).filter((item): item is AutoDraftCandidate => Boolean(item));
  if (selected.length !== selectedIds.length) return null;

  const selectedCost = selected.reduce((sum, item) => sum + item.price, 0);
  if (selectedCost > budget) return null;

  const selectedSet = new Set(selected.map((item) => item.id));
  const remaining = all.filter((item) => !selectedSet.has(item.id));
  const need = size - selected.length;
  if (need === 0) {
    return coversAll(selected) ? [...selectedIds] : null;
  }

  let best: { ids: string[]; score: number } | null = null;
  const chosen: AutoDraftCandidate[] = [];

  const visit = (start: number, cost: number): void => {
    if (chosen.length === need) {
      const team = [...selected, ...chosen];
      if (!coversAll(team)) return;
      const core = team.filter((item) => item.price >= 4).length;
      const total = cost;
      const nearBudget = total >= 13 ? 600 : total * 30;
      const score = 3_000_000 + Math.min(core, 1) * 50_000 + nearBudget + total;
      if (!best || score > best.score) {
        best = { ids: [...selectedIds, ...chosen.map((item) => item.id)], score };
      }
      return;
    }
    for (let i = start; i < remaining.length; i += 1) {
      const item = remaining[i]!;
      const nextCost = cost + item.price;
      if (nextCost > budget) continue;
      chosen.push(item);
      visit(i + 1, nextCost);
      chosen.pop();
    }
  };

  visit(0, selectedCost);
  return best ? (best as { ids: string[] }).ids : null;
}

export function coversAll(team: readonly AutoDraftCandidate[]): boolean {
  return COLORS.every((color) => team.some((item) => item.dimension === color));
}
