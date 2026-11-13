import type { CardDef, CharacterDef, Color, FixedCardEntry } from '../data/types';

const ATTR_BASIC: Record<Color, string> = {
  red: 'card-basic-play',
  yellow: 'card-basic-boost',
  blue: 'card-basic-schedule',
};

/** 按三维取最高的两种颜色；同值时红 > 黄 > 蓝。 */
function topColors(character: CharacterDef): Color[] {
  return (['red', 'yellow', 'blue'] as Color[])
    .slice()
    .sort((a, b) => character.attrs[b] - character.attrs[a])
    .slice(0, 2);
}

/**
 * 生成初始卡组（卡牌 id 列表）。
 *
 * 顺序固定：固定卡 → 每名角色按三维最高的两种颜色各 1 张基础卡，
 * 保证选人界面预览与最终卡组完全一致（纯组合，不使用 RNG）。
 */
export function buildStartingDeck(
  characters: readonly CharacterDef[],
  fixedCards: readonly FixedCardEntry[],
): string[] {
  const deck: string[] = [];

  for (const entry of fixedCards) {
    for (let i = 0; i < entry.count; i++) deck.push(entry.cardId);
  }

  for (const character of characters) {
    for (const color of topColors(character)) deck.push(ATTR_BASIC[color]);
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
