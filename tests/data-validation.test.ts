import { describe, expect, it } from 'vitest';
import {
  ACT1_EVENTS,
  ACT1_RELICS,
  CARD_BY_ID,
  ENEMY_BY_ID,
  PHASE1_CARDS,
  PHASE1_ENEMIES,
  PHASE1_MEMBERS,
  STARTER_DECK_IDS,
  buildStarterDeck,
} from '../src/content/catalog';
import {
  validateCards,
  validateEnemies,
  validateEvents,
  validateMembers,
  validateMemberStarters,
  validateRelics,
  validateStarterDeck,
} from '../src/content/validate';
import { getGeneralRewardPool } from '../src/game/reward';

describe('V4.5 Data Validation (Full 64-Card / 10-Relic / 5-Member / 7-Event Suite)', () => {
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

  it('all members, enemies, starter deck, member starters, and 30 exclusive cards pass validation', () => {
    expect(validateMembers(PHASE1_MEMBERS)).toEqual([]);
    expect(validateEnemies(PHASE1_ENEMIES)).toEqual([]);
    expect(validateStarterDeck(STARTER_DECK_IDS, PHASE1_CARDS)).toEqual([]);
    expect(validateMemberStarters(PHASE1_MEMBERS, PHASE1_CARDS)).toEqual([]);

    // 68 张全量卡组成校验：9 starter + 3 token + 4 event/curse + 20 general + 30 exclusive + 2 status
    expect(PHASE1_CARDS).toHaveLength(68);
    const memberIds = new Set(PHASE1_MEMBERS.map((m) => m.id));
    expect(PHASE1_MEMBERS.reduce((s, m) => s + m.cost, 0)).toBe(15);
    expect(PHASE1_MEMBERS.reduce((s, m) => s + m.baseScore, 0)).toBe(43);

    const exclusives = PHASE1_CARDS.filter((c) => Boolean(c.ownerMemberId));
    expect(exclusives).toHaveLength(30);
    for (const c of exclusives) {
      expect(memberIds.has(c.ownerMemberId!)).toBe(true);
    }
    // 机制文本严守精简宪法（无小作文，单卡正文 ≤ 40 字）
    for (const c of PHASE1_CARDS) {
      expect(c.text.length, `Card ${c.id} text too long: ${c.text}`).toBeLessThanOrEqual(40);
    }
  });

  it('D-024 12-card starter deck matches 5x全力弹奏 + 3x后台筹备 + 3x后台打光 + 1x全力一击', () => {
    expect(STARTER_DECK_IDS).toHaveLength(12);
    expect(buildStarterDeck()).toHaveLength(12);
    expect(STARTER_DECK_IDS.filter((id) => id === 'starter_full_play')).toHaveLength(5);
    expect(STARTER_DECK_IDS.filter((id) => id === 'starter_backstage_prep')).toHaveLength(3);
    expect(STARTER_DECK_IDS.filter((id) => id === 'starter_backstage_light')).toHaveLength(3);
    expect(STARTER_DECK_IDS.filter((id) => id === 'starter_full_strike')).toHaveLength(1);
  });

  it('V4.5 Act 1 general pool has 20 cards (7红/7蓝/6黄, 10普/7进/3稀) + 3 tokens excluded from rewards', () => {
    const generalCards = getGeneralRewardPool(PHASE1_CARDS);
    expect(generalCards).toHaveLength(20);
    expect(generalCards.filter((c) => c.color === 'red')).toHaveLength(7);
    expect(generalCards.filter((c) => c.color === 'blue')).toHaveLength(7);
    expect(generalCards.filter((c) => c.color === 'yellow')).toHaveLength(6);
    expect(generalCards.filter((c) => c.rarity === 'common')).toHaveLength(10);
    expect(generalCards.filter((c) => c.rarity === 'uncommon')).toHaveLength(7);
    expect(generalCards.filter((c) => c.rarity === 'rare')).toHaveLength(3);

    const tokens = PHASE1_CARDS.filter((c) => c.rarity === 'token');
    expect(tokens.map((t) => t.id).sort()).toEqual([
      'curse_high_pitch',
      'event_faded_lyrics',
      'event_late_bento',
      'gray_scratched_disc',
      'token_blank_prep',
      'token_matcha_parfait',
      'token_pebble',
    ]);
    // 衍生卡永不进入常规奖励/商店通用池
    for (const token of tokens) {
      expect(generalCards.some((c) => c.id === token.id)).toBe(false);
    }

    expect(CARD_BY_ID.get('status_momentum')?.color).toBe('green');
    expect(CARD_BY_ID.get('status_nervous')?.color).toBe('purple');
  });

  it('D-024 Act 1 relics have 21 items across 4 pools (8 common / 5 elite / 4 boss / 4 event) and pass validation', () => {
    expect(ACT1_RELICS).toHaveLength(21);
    expect(ACT1_RELICS.filter((r) => r.relicPool === 'common')).toHaveLength(8);
    expect(ACT1_RELICS.filter((r) => r.relicPool === 'elite')).toHaveLength(5);
    expect(ACT1_RELICS.filter((r) => r.relicPool === 'boss')).toHaveLength(4);
    expect(ACT1_RELICS.filter((r) => r.relicPool === 'event')).toHaveLength(4);
    expect(validateRelics(ACT1_RELICS)).toEqual([]);
  });

  it('D-025 Act 1 enemies have 8 entries (4 normal / 2 elite / 2 boss) with 6 turns', () => {
    expect(PHASE1_ENEMIES).toHaveLength(8);
    expect(PHASE1_ENEMIES.filter((e) => e.tier === 'normal')).toHaveLength(4);
    expect(PHASE1_ENEMIES.filter((e) => e.tier === 'elite')).toHaveLength(2);
    expect(PHASE1_ENEMIES.filter((e) => e.tier === 'boss')).toHaveLength(2);
    expect(ENEMY_BY_ID.get('enemy_cold_crowd')?.targetScore).toBe(280);
    expect(ENEMY_BY_ID.get('enemy_strict_scout')?.targetScore).toBe(750);
    expect(ENEMY_BY_ID.get('enemy_rigged_jury')?.targetScore).toBe(1350);
    expect(ENEMY_BY_ID.get('enemy_capital_producer')?.targetScore).toBe(1350);
    for (const e of PHASE1_ENEMIES) {
      expect(e.maxTurns).toBe(6);
    }
  });

  it('D-025 Act 1 events (11 non-template events) pass schema validation', () => {
    expect(ACT1_EVENTS).toHaveLength(11);
    expect(validateEvents(ACT1_EVENTS)).toEqual([]);
  });
});
