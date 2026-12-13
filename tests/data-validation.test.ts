import { describe, expect, it } from 'vitest';
import {
  ACT1_EVENTS,
  ACT2_EVENTS,
  ACT3_EVENTS,
  ALL_EVENTS,
  ACT1_RELICS,
  ALL_MEMBERS,
  buildDeckWithMemberSignatures,
  buildStarterDeck,
  CARD_BY_ID,
  ENEMY_BY_ID,
  getMemberBaseScore,
  getMemberBoundCardId,
  getMemberPassive,
  MYGO_MEMBERS,
  NPC_MEMBERS,
  PHASE1_CARDS,
  PHASE1_ENEMIES,
  PHASE1_MEMBERS,
  RELIC_BY_ID,
  STARTER_DECK_IDS,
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

describe('V5.0 Data Validation (11 Members / 63 Cards / 21 Relics / 8 Enemies / 11 Events)', () => {
  it('all cards pass schema validation and enforce backstagePerform / signature / npc_tool constraints', () => {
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
    const badSig = validateCards([
      { id: 'bad_sig', name: '缺星招牌', color: 'red', rarity: 'signature', text: '测试' },
    ]);
    expect(badSig.length).toBeGreaterThanOrEqual(2);
    const badTool = validateCards([
      { id: 'bad_tool', name: '无主路人牌', color: 'blue', rarity: 'npc_tool', text: '测试' },
    ]);
    expect(badTool.length).toBeGreaterThan(0);
  });

  it('validates all 11 V5.0 members (6 N NPCs + MyGO 5), star scores, passives, and bound cards', () => {
    expect(ALL_MEMBERS).toHaveLength(31);
    expect(NPC_MEMBERS).toHaveLength(6);
    expect(MYGO_MEMBERS).toHaveLength(5);
    expect(ALL_MEMBERS.filter((m) => m.bandId === 'kessoku')).toHaveLength(5);
    expect(ALL_MEMBERS.filter((m) => m.bandId === 'htt')).toHaveLength(5);
    expect(ALL_MEMBERS.filter((m) => m.bandId === 'gbc')).toHaveLength(5);
    expect(ALL_MEMBERS.filter((m) => m.bandId === 'avemujica')).toHaveLength(5);
    expect(PHASE1_MEMBERS).toEqual(MYGO_MEMBERS);

    expect(validateMembers(ALL_MEMBERS)).toEqual([]);
    expect(validateEnemies(PHASE1_ENEMIES)).toEqual([]);
    expect(validateStarterDeck(STARTER_DECK_IDS, PHASE1_CARDS)).toEqual([]);
    expect(validateMemberStarters(ALL_MEMBERS, PHASE1_CARDS)).toEqual([]);

    // V5.2 升星与基础分彻底解耦：MyGO 5 人 1★/2★/3★ 基础分统一取 1★（5+9+7+7+9 = 37）
    expect(MYGO_MEMBERS.reduce((s, m) => s + getMemberBaseScore(m, 1), 0)).toBe(37);
    expect(MYGO_MEMBERS.reduce((s, m) => s + getMemberBaseScore(m, 2), 0)).toBe(37);
    expect(MYGO_MEMBERS.reduce((s, m) => s + getMemberBaseScore(m, 3), 0)).toBe(37);
    expect(MYGO_MEMBERS.map((m) => [m.id, m.rarity])).toEqual([
      ['member_anon', 'R'],
      ['member_tomori', 'SSR'],
      ['member_soyo', 'SR'],
      ['member_taki', 'SR'],
      ['member_rana', 'SSR'],
    ]);

    // 6 名 N 卡路人不可升星且每人绑定 1 张 npc_tool
    for (const npc of NPC_MEMBERS) {
      expect(npc.rarity).toBe('N');
      expect(getMemberBaseScore(npc, 1)).toBe(getMemberBaseScore(npc, 3));
      const toolId = getMemberBoundCardId(npc, 1);
      expect(CARD_BY_ID.get(toolId)?.rarity).toBe('npc_tool');
      expect(getMemberPassive(npc, 1).title).toBe(npc.passiveTitle);
    }

    // 每名 MyGO 成员 3 档招牌卡完备且 3★ 默认带炫彩工艺
    for (const m of MYGO_MEMBERS) {
      for (const star of [1, 2, 3] as const) {
        const sig = CARD_BY_ID.get(getMemberBoundCardId(m, star));
        expect(sig?.rarity).toBe('signature');
        expect(sig?.ownerMemberId).toBe(m.id);
        expect(sig?.signatureStar).toBe(star);
        if (star === 3) expect(sig?.defaultCraft).toBe('full_art');
      }
    }

    // V5.0 队伍绑定卡构筑助手：12 初始 + 5 人各 1 张对应星级绑定卡 = 17 张
    const v5Deck = buildDeckWithMemberSignatures([
      { def: MYGO_MEMBERS[0]!, star: 3 },
      { def: NPC_MEMBERS[0]!, star: 1 },
      { def: NPC_MEMBERS[1]!, star: 1 },
      { def: NPC_MEMBERS[2]!, star: 1 },
      { def: NPC_MEMBERS[3]!, star: 1 },
    ]);
    expect(v5Deck).toHaveLength(17);
    expect(v5Deck.some((c) => c.id === 'sig_anon_3')).toBe(true);
    expect(v5Deck.some((c) => c.id === 'npc_tool_borrow_pick')).toBe(true);

    // 204 张全量卡组成校验：5 starter + 24 token + 85 general + 6 npc_tool + 75 signature(25人×3) + 9 status
    expect(PHASE1_CARDS).toHaveLength(204);
    expect(PHASE1_CARDS.filter((c) => c.rarity === 'signature')).toHaveLength(75);
    expect(PHASE1_CARDS.filter((c) => c.rarity === 'npc_tool')).toHaveLength(6);
    for (const c of PHASE1_CARDS) {
      expect(c.text.length, `Card ${c.id} text too long: ${c.text}`).toBeLessThanOrEqual(40);
    }
  });

  it('D-044 12-card starter deck matches 5x全力弹奏 + 3x后台筹备 + 2x后台打光 + 1x后台整理 + 1x全力一击', () => {
    expect(STARTER_DECK_IDS).toHaveLength(12);
    expect(buildStarterDeck()).toHaveLength(12);
    expect(STARTER_DECK_IDS.filter((id) => id === 'starter_full_play')).toHaveLength(5);
    expect(STARTER_DECK_IDS.filter((id) => id === 'starter_backstage_prep')).toHaveLength(3);
    expect(STARTER_DECK_IDS.filter((id) => id === 'starter_backstage_light')).toHaveLength(2);
    expect(STARTER_DECK_IDS.filter((id) => id === 'starter_backstage_organize')).toHaveLength(1);
    expect(STARTER_DECK_IDS.filter((id) => id === 'starter_full_strike')).toHaveLength(1);
  });

  it('V6.0 full general pool has 71 cards (28 Act1 + 26 Exp + 17 V6-2a: 19普/33进/19稀) and excludes tokens/signatures/npc tools', () => {
    const generalCards = getGeneralRewardPool(PHASE1_CARDS);
    expect(generalCards).toHaveLength(85);
    expect(generalCards.filter((c) => c.color === 'red')).toHaveLength(22);
    expect(generalCards.filter((c) => c.color === 'blue')).toHaveLength(29);
    expect(generalCards.filter((c) => c.color === 'yellow')).toHaveLength(26);
    expect(generalCards.filter((c) => c.color === 'prism')).toHaveLength(7);
    expect(generalCards.filter((c) => c.color === 'purple')).toHaveLength(1);
    expect(generalCards.filter((c) => c.rarity === 'common')).toHaveLength(25);
    expect(generalCards.filter((c) => c.rarity === 'uncommon')).toHaveLength(38);
    expect(generalCards.filter((c) => c.rarity === 'rare')).toHaveLength(22);

    // 确认 8 张原 MyGO 专属并入通用池的新 ID 全部就位
    const promotedIds = [
      'red_duo_spotlight',
      'blue_lyrics_sticky',
      'blue_tape_swap',
      'blue_quick_eject',
      'prism_chorus_cue',
      'red_eject_energy',
      'yellow_dense_arrange',
      'red_twin_wings_light',
    ];
    for (const id of promotedIds) {
      expect(generalCards.some((c) => c.id === id)).toBe(true);
    }

    const tokens = PHASE1_CARDS.filter((c) => c.rarity === 'token');
    expect(tokens.map((t) => t.id).sort()).toEqual([
      'curse_anti_fan',
      'curse_contract_limit',
      'curse_debt_flyer',
      'curse_high_pitch',
      'curse_joint_default',
      'curse_lyric_freeze',
      'event_faded_lyrics',
      'event_late_bento',
      'event_tattered_score',
      'gray_scratched_disc',
      'token_audio_feedback',
      'token_beat_mine',
      'token_blank_prep',
      'token_flash_inspiration',
      'token_matcha_parfait',
      'token_mimic_chest',
      'token_pebble',
      'token_rickroll_tape',
      'token_signal_crosstalk',
      'token_stage_fright',
      'token_stardust',
      'token_strawberry_cake',
      'token_strawberry_cake_plus',
      'token_yui_snack',
    ]);
    // 校验新诅咒【催债传单】及全部黑牌（含高音啸叫）均标明不可打出标记
    const debtFlyer = CARD_BY_ID.get('curse_debt_flyer');
    expect(debtFlyer?.color).toBe('black');
    expect(debtFlyer?.unplayable).toBe(true);
    expect(debtFlyer?.text).toContain('-15');
    for (const blackCard of PHASE1_CARDS.filter((c) => c.color === 'black')) {
      expect(blackCard.unplayable, `${blackCard.id} must declare unplayable=true`).toBe(true);
    }
    expect(CARD_BY_ID.get('curse_high_pitch')?.unplayable).toBe(true);

    // 衍生、招牌、路人工具牌永不进入常规奖励/商店通用池
    for (const nonReward of PHASE1_CARDS.filter((c) => c.rarity === 'token' || c.rarity === 'signature' || c.rarity === 'npc_tool')) {
      expect(generalCards.some((c) => c.id === nonReward.id)).toBe(false);
    }

    expect(CARD_BY_ID.get('status_momentum')?.color).toBe('green');
    expect(CARD_BY_ID.get('status_nervous')?.color).toBe('purple');
  });

  it('D-024/V5.0/D-7/V6.0 relics have 53 items across 4 pools and align 2★/3★ wording', () => {
    expect(ACT1_RELICS).toHaveLength(53);
    expect(ACT1_RELICS.filter((r) => r.relicPool === 'common')).toHaveLength(17);
    expect(ACT1_RELICS.filter((r) => r.relicPool === 'elite')).toHaveLength(15);
    expect(ACT1_RELICS.filter((r) => r.relicPool === 'boss')).toHaveLength(10);
    expect(ACT1_RELICS.filter((r) => r.relicPool === 'event')).toHaveLength(11);
    expect(validateRelics(ACT1_RELICS)).toEqual([]);
    // V5.0 遗物文案不再残留旧 LV2/LV3，统一对齐 2★/3★
    for (const r of ACT1_RELICS) {
      expect(r.text).not.toMatch(/LV[23]/);
    }
    expect(RELIC_BY_ID.get('relic_fan_basket')?.text).toContain('2★/3★');
  });

  it('Three-act enemy pool has 45 entries (15 per act: 9 normal / 3 elite / 3 boss)', () => {
    expect(PHASE1_ENEMIES).toHaveLength(45);
    for (const act of [1, 2, 3] as const) {
      const list = PHASE1_ENEMIES.filter((e) => e.act === act);
      expect(list).toHaveLength(15);
      expect(list.filter((e) => e.tier === 'normal')).toHaveLength(9);
      expect(list.filter((e) => e.tier === 'elite')).toHaveLength(3);
      expect(list.filter((e) => e.tier === 'boss')).toHaveLength(3);
    }
    expect(ENEMY_BY_ID.get('enemy_act1_nyanpasu')?.targetScore).toBe(240);
    expect(ENEMY_BY_ID.get('enemy_act1_phrolova')?.targetScore).toBe(520);
    expect(ENEMY_BY_ID.get('enemy_act2_furina')?.targetScore).toBe(920);
    expect(ENEMY_BY_ID.get('enemy_act3_flandre')?.targetScore).toBe(2800);
    for (const e of PHASE1_ENEMIES) {
      expect(e.maxTurns).toBe(e.traitId === 'act3_coffin' ? 3 : 6);
    }
  });

  it('Layer 1 + Layer 2 three-act formal event pool (9+9+8 = 26 events) passes schema validation', () => {
    expect(ACT1_EVENTS).toHaveLength(9);
    expect(ACT2_EVENTS).toHaveLength(9);
    expect(ACT3_EVENTS).toHaveLength(8);
    expect(ALL_EVENTS).toHaveLength(26);
    expect(validateEvents(ALL_EVENTS)).toEqual([]);
  });
});
