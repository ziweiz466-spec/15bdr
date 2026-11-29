import type { CardDef, CharacterDef, FixedCardEntry } from '../data/types';

/**
 * 生成初始卡组：新规则固定 10 张（3 演奏 + 3 强化 + 2 调度 + 2 铺垫），
 * 不再按角色价位追加卡牌；角色只在 LV1 时加入 2 张专属入队卡。
 */
export function buildStartingDeck(
  _characters: readonly CharacterDef[],
  fixedCards: readonly FixedCardEntry[],
): string[] {
  const deck: string[] = [];

  for (const entry of fixedCards) {
    for (let i = 0; i < entry.count; i++) deck.push(entry.cardId);
  }

  return deck;
}

export type DeckSummary = {
  total: number;
  byColor: { red: number; yellow: number; blue: number; colorless: number };
  byRarity: { common: number; uncommon: number; rare: number; legendary: number };
};

/** 按颜色/罕贵度统计卡组。统计一律逐卡计算，不信任手写汇总。 */
export function summarizeDeck(
  deck: readonly string[],
  cards: readonly CardDef[],
): DeckSummary {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const summary: DeckSummary = {
    total: 0,
    byColor: { red: 0, yellow: 0, blue: 0, colorless: 0 },
    byRarity: { common: 0, uncommon: 0, rare: 0, legendary: 0 },
  };

  for (const cardId of deck) {
    const card = byId.get(cardId);
    if (!card) {
      throw new Error(`卡组引用了不存在的卡牌：${cardId}`);
    }
    summary.total += 1;
    summary.byColor[card.color] += 1;
    summary.byRarity[card.rarity] += 1;
  }

  return summary;
}
