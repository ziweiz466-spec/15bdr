import { describe, expect, it } from 'vitest';
import { ACT1_EVENTS, ACT1_RELICS, CARD_BY_ID, PHASE1_CARDS, PHASE1_ENEMIES, PHASE1_MEMBERS, STARTER_DECK_IDS, buildStarterDeck } from '../src/content/catalog';
import { validateCards, validateEnemies, validateEvents, validateMembers, validateMemberStarters, validateRelics, validateStarterDeck } from '../src/content/validate';

describe('Phase 1 Data Validation', () => {
  it('all cards pass schema validation and enforce backstagePerform constraints', () => {
    expect(validateCards(PHASE1_CARDS)).toEqual([]);
    const invalidPerform = validateCards([
      { id: 'bad_perf', name: '空演出', color: 'yellow', rarity: 'common', text: '无效果', backstagePerform: true },
    ]);
    expect(invalidPerform.length).toBeGreaterThan(0);
    const conflictCard = validateCards([
      {
        id: 'bad_both',
        name: '冲突',
        color: 'yellow',
        rarity: 'common',
        text: '冲突',
        backstagePerform: true,
        backstageSupport: true,
        performEffects: [{ type: 'perform_team_base_mult', amount: 0.4 }],
      },
    ]);
    expect(conflictCard.length).toBeGreaterThan(0);
  });

  it('all members pass schema validation', () => {
    expect(validateMembers(PHASE1_MEMBERS)).toEqual([]);
  });

  it('all enemies pass schema validation', () => {
    expect(validateEnemies(PHASE1_ENEMIES)).toEqual([]);
  });

  it('starter deck references valid card IDs', () => {
    expect(validateStarterDeck(STARTER_DECK_IDS, PHASE1_CARDS)).toEqual([]);
  });

  it('member starter cards reference valid card IDs', () => {
    expect(validateMemberStarters(PHASE1_MEMBERS, PHASE1_CARDS)).toEqual([]);
  });

  it('MyGO 5 人总费用 14 块 ≤ 15，总基础能力值 40', () => {
    const totalCost = PHASE1_MEMBERS.reduce((sum, m) => sum + m.cost, 0);
    const totalBase = PHASE1_MEMBERS.reduce((sum, m) => sum + m.baseScore, 0);
    expect(totalCost).toBe(14);
    expect(totalCost).toBeLessThanOrEqual(15);
    expect(totalBase).toBe(40);
  });

  it('starter deck has exactly 9 cards', () => {
    expect(STARTER_DECK_IDS).toHaveLength(9);
    expect(buildStarterDeck()).toHaveLength(9);
  });

  it('enemies include 1 normal, 1 elite, 1 boss, all 6 turns', () => {
    expect(PHASE1_ENEMIES.find((e) => e.tier === 'normal')).toBeDefined();
    expect(PHASE1_ENEMIES.find((e) => e.tier === 'elite')).toBeDefined();
    expect(PHASE1_ENEMIES.find((e) => e.tier === 'boss')).toBeDefined();
    for (const e of PHASE1_ENEMIES) {
      expect(e.maxTurns).toBe(6);
    }
  });

  it('通用卡 21 张（红 7 / 蓝 7 / 黄 7）+ 状态 2（绿气势/紫紧张）+ 角色初始卡 5 + 通用初始卡 7 种', () => {
    const generalCards = PHASE1_CARDS.filter((c) => !c.id.startsWith('mygo_') && !c.id.startsWith('starter_') && c.rarity !== 'status');
    const reds = generalCards.filter((c) => c.color === 'red');
    const blues = generalCards.filter((c) => c.color === 'blue');
    const yellows = generalCards.filter((c) => c.color === 'yellow');
    expect(reds).toHaveLength(7);
    expect(blues).toHaveLength(7);
    expect(yellows).toHaveLength(7);
    expect(CARD_BY_ID.get('status_momentum')?.color).toBe('green');
    expect(CARD_BY_ID.get('status_nervous')?.color).toBe('purple');
  });

  it('Act 1 relics (~10) pass schema validation', () => {
    expect(ACT1_RELICS.length).toBeGreaterThanOrEqual(10);
    expect(validateRelics(ACT1_RELICS)).toEqual([]);
  });

  it('Act 1 events (6-8) pass schema validation', () => {
    expect(ACT1_EVENTS.length).toBeGreaterThanOrEqual(6);
    expect(ACT1_EVENTS.length).toBeLessThanOrEqual(8);
    expect(validateEvents(ACT1_EVENTS)).toEqual([]);
  });
});
