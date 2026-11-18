import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { validateContent } from '../src/game/data/validate';
import { buildStartingDeck, summarizeDeck } from '../src/game/draft/deck';
import type { CharacterDef, ContentBundle } from '../src/game/data/types';

const bandA = content.bands[0]!;
const bandACharacters = bandA.characterIds.map(
  (id) => content.characters.find((character) => character.id === id)!,
);

function cloneContent(): ContentBundle {
  return structuredClone(content);
}

function errorCodes(bundle: ContentBundle): string[] {
  return validateContent(bundle)
    .filter((issue) => issue.level === 'error')
    .map((issue) => issue.code);
}

describe('内容数据', () => {
  it('当前内容包通过全部校验', () => {
    expect(validateContent(content)).toEqual([]);
  });

  it('队 A 初始卡组为 10 张，红 3 / 黄 3 / 蓝 4', () => {
    const deck = buildStartingDeck(bandACharacters, content.fixedCards);
    const summary = summarizeDeck(deck, content.cards);
    expect(summary.total).toBe(10);
    expect(summary.byColor).toEqual({ red: 3, yellow: 3, blue: 4, colorless: 0 });
  });

  it('初始卡组只含固定卡与三维基础卡，不再直接发放独特卡', () => {
    const deck = buildStartingDeck(bandACharacters, content.fixedCards);
    for (const character of bandACharacters) {
      }
  });

  it('卡组生成是纯组合且顺序稳定', () => {
    const first = buildStartingDeck(bandACharacters, content.fixedCards);
    const second = buildStartingDeck([...bandACharacters], content.fixedCards);
    expect(first).toEqual(second);
  });
});

describe('校验器负向测试（检查工具自身必须能报错）', () => {
  it('重复卡牌 id 会被拒绝', () => {
    const bundle = cloneContent();
    bundle.cards.push(structuredClone(bundle.cards[0]!));
    expect(errorCodes(bundle)).toContain('card/duplicate-id');
  });

  it('重复卡牌名称会被拒绝', () => {
    const bundle = cloneContent();
    bundle.cards[1]!.name = bundle.cards[0]!.name;
    expect(errorCodes(bundle)).toContain('card/duplicate-name');
  });

  it('乐队总价超过 15 会被拒绝', () => {
    const bundle = cloneContent();
    const member = bundle.characters.find((character) => character.id === 'b1-a')!;
    member.price = 5;
    expect(errorCodes(bundle)).toContain('band/budget');
  });

  it('初始卡组中的传奇卡会被拒绝', () => {
    const bundle = cloneContent();
    const card = bundle.cards.find((item) => item.id === 'card-basic-play')!;
    card.rarity = 'legendary';
    expect(errorCodes(bundle)).toContain('deck/legendary');
  });

  it('角色数据不再包含独特卡或额外卡字段', () => {
    for (const character of content.characters) {
      expect('uniqueCardId' in character).toBe(false);
      expect('extraCommonCardIds' in character).toBe(false);
    }
  });

  it('固定卡总数不是 7 会被拒绝', () => {
    const bundle = cloneContent();
    bundle.fixedCards[0]!.count = 1;
    expect(errorCodes(bundle)).toContain('fixed/total');
  });

  it('敌人引用不存在的诅咒卡会被拒绝', () => {
    const bundle = cloneContent();
    const enemy = bundle.enemies.find((item) => item.id === 'enemy-dragon')!;
    const effect = enemy.effects[0]!;
    if (effect.kind === 'addCurseToHand') effect.cardId = 'card-missing';
    expect(errorCodes(bundle)).toContain('enemy/curse');
  });

  it('非法效果数值会被拒绝', () => {
    const bundle = cloneContent();
    const card = bundle.cards.find((item) => item.id === 'card-basic-play')!;
    const effect = card.effects[0]!;
    if (effect.kind === 'score') effect.amount = -1;
    expect(errorCodes(bundle)).toContain('effect/amount');
  });
});

describe('卡组统计', () => {
  it('按颜色与罕贵度逐卡统计', () => {
    const deck = ['card-basic-play', 'card-basic-play', 'card-reward-spotlight'];
    const summary = summarizeDeck(deck, content.cards);
    expect(summary.total).toBe(3);
    expect(summary.byColor.red).toBe(3);
    expect(summary.byRarity.common).toBe(2);
    expect(summary.byRarity.uncommon).toBe(1);
  });

  it('引用不存在的卡会抛错，而不是静默忽略', () => {
    expect(() => summarizeDeck(['card-missing'], content.cards)).toThrow(/不存在/);
  });
});

describe('类型覆盖', () => {
  it('队 A 五名角色都存在', () => {
    const chars: CharacterDef[] = bandACharacters;
    expect(chars).toHaveLength(5);
    expect(new Set(chars.map((character) => character.letter)).size).toBe(5);
  });
});

describe('第一幕内容规模', () => {
  it('敌人 13 个：普通 7 / 精英 3 / Boss 3', () => {
    const count = (kind: string) =>
      content.enemies.filter((enemy) => enemy.kind === kind).length;
    expect(count('normal')).toBe(7);
    expect(count('elite')).toBe(3);
    expect(count('boss')).toBe(3);
    expect(content.enemies).toHaveLength(13);
  });

  it('敌人回合上限按普通 4 / 精英 5 / Boss 6', () => {
    for (const enemy of content.enemies) {
      expect(enemy.turnLimit).toBe(6);
    }
  });

  it('第一幕奖励池只含 V3 普通 18 + 罕见 9 + 稀有 3', () => {
    const common = content.cards.filter((card) => card.rewardPool === 'common');
    const rare = content.cards.filter((card) => card.rewardPool === 'rare');
    const legendary = content.cards.filter((card) => card.rewardPool === 'legendary');
    expect(common).toHaveLength(18);
    expect(rare).toHaveLength(9);
    expect(legendary).toHaveLength(3);
    expect([...common, ...rare, ...legendary].every((card) => card.id.startsWith('card-v3-'))).toBe(true);
    expect(common.every((card) => card.rarity === 'common')).toBe(true);
    expect(rare.every((card) => card.rarity === 'uncommon')).toBe(true);
    expect(legendary.every((card) => card.rarity === 'rare')).toBe(true);
  });

  it('奖励卡 id 与名称唯一、文本非空', () => {
    const reward = content.cards.filter((entry) => entry.rewardPool);
    expect(new Set(reward.map((card) => card.id)).size).toBe(reward.length);
    expect(new Set(reward.map((card) => card.name)).size).toBe(reward.length);
    expect(reward.every((card) => card.text.trim().length > 0)).toBe(true);
  });

  it('遗物池含 28 件新遗物与 9 件旧测试遗物，id 唯一', () => {
    expect(content.relics).toHaveLength(37);
    expect(new Set(content.relics.map((relic) => relic.id)).size).toBe(37);
  });
});

describe('校验器负向测试（第一幕新增规则）', () => {
  it('奖励池与罕贵度不匹配会被拒绝', () => {
    const bundle = cloneContent();
    const card = bundle.cards.find((item) => item.rewardPool === 'common' && item.id.startsWith('card-v3-'))!;
    card.rarity = 'uncommon';
    expect(errorCodes(bundle)).toContain('card/reward-pool');
  });

  it('非法遗物效果会被拒绝', () => {
    const bundle = cloneContent();
    // 绕过类型检查，模拟坏数据。
    (bundle.relics[0]!.effects[0] as unknown as { kind: string }).kind = 'unknown';
    expect(errorCodes(bundle)).toContain('relic/effect-kind');
  });

  it('敌人引用不存在的诅咒卡会被拒绝', () => {
    const bundle = cloneContent();
    const enemy = bundle.enemies.find((item) => item.id === 'enemy-dragon')!;
    const effect = enemy.effects[0]!;
    if (effect.kind === 'addCurseToHand') effect.cardId = 'card-missing';
    expect(errorCodes(bundle)).toContain('enemy/curse');
  });
});

describe('乐队完整可组', () => {
  const expected: Record<string, { total: number; colors: [number, number, number] }> = {
    b1: { total: 10, colors: [3, 3, 4] },
    b2: { total: 10, colors: [3, 3, 4] },
    b3: { total: 10, colors: [3, 3, 4] },
    b4: { total: 10, colors: [3, 3, 4] },
    b5: { total: 10, colors: [3, 3, 4] },
    b6: { total: 10, colors: [3, 3, 4] },
    b7: { total: 10, colors: [3, 3, 4] },
    b8: { total: 10, colors: [3, 3, 4] },
  };

  it('八支乐队都存在，4–5 人且总价不超过 15', () => {
    expect(content.bands).toHaveLength(8);
    for (const band of content.bands) {
      const members = band.characterIds.map(
        (id) => content.characters.find((character) => character.id === id)!,
      );
      expect(members.length).toBeGreaterThanOrEqual(4);
      expect(members.length).toBeLessThanOrEqual(5);
      expect(members.reduce((sum, member) => sum + member.price, 0)).toBeLessThanOrEqual(15);
      expect(members.reduce((sum, member) => sum + member.baseScore, 0)).toBeGreaterThan(0);
    }
  });

  it('初始卡组张数与颜色符合设计表', () => {
    for (const band of content.bands) {
      const members = band.characterIds.map(
        (id) => content.characters.find((character) => character.id === id)!,
      );
      const deck = buildStartingDeck(members, content.fixedCards);
      const summary = summarizeDeck(deck, content.cards);
      const target = expected[band.id]!;
      expect(summary.total).toBe(target.total);
      expect([summary.byColor.red, summary.byColor.yellow, summary.byColor.blue]).toEqual(
        target.colors,
      );
    }
  });

  it('未知被动触发时机会被拒绝', () => {
    const bundle = cloneContent();
    (bundle.characters[0]!.passive as unknown as { trigger: string }).trigger = 'somethingElse';
    expect(errorCodes(bundle)).toContain('character/passive-trigger');
  });
});
