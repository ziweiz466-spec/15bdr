import { describe, expect, it } from 'vitest';
import {
  buildStarterDeck,
  CARD_BY_ID,
  ENEMY_BY_ID,
  MEMBER_BY_ID,
  MYGO_MEMBERS,
  NPC_MEMBERS,
} from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { getCardDisplayInfo } from '../src/game/card-preview';
import { getProjectedPerformSummary } from '../src/game/perform-preview';
import { getMemberCurrentScore } from '../src/game/scoring';

const card = (id: string) => {
  const def = CARD_BY_ID.get(id);
  if (!def) throw new Error(`Missing card: ${id}`);
  return def;
};

const member = (id: string) => {
  const def = MEMBER_BY_ID.get(id);
  if (!def) throw new Error(`Missing member: ${id}`);
  return def;
};

function makeCleanEnemy(targetScore = 99999) {
  const base = ENEMY_BY_ID.get('enemy_cold_crowd')!;
  return { ...base, traitId: undefined, targetScore };
}

describe('P3-2 V5.0 Battle Core: MyGO 1★–3★ Passives, Evolution Signatures, 6 NPCs, Debt Flyer & Special Affixes', () => {
  it('applies MyGO 1★/2★/3★ starScores & Anon/Soyo/Taki/Tomori/Rana tiered passives accurately', () => {
    // 1) Anon 1★ (not below self) vs 2★ (120% max neighbor) vs 3★ (sum of neighbors)
    const lineupAnon = [
      member('member_soyo'),
      member('member_tomori'),
      member('member_anon'),
      member('member_taki'),
      member('member_rana'),
    ];
    const s1 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: lineupAnon,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ANON-1STAR'),
    });
    // Anon 1★ V5.1 base 5; buff Anon to 29 while neighbors are tomori(9) & taki(7) -> keeps 29 (不低于自身)
    s1.state.members[2]!.tempBonus = 24;
    const p1 = getProjectedPerformSummary(s1.state);
    expect(p1.sumMembers).toBe(7 + 9 + 29 + 7 + 9);

    const s2 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: lineupAnon,
      memberStars: [2, 2, 2, 2, 2],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ANON-2STAR'),
    });
    // V5.2 升星不加基础分：soyo 7, tomori 9, anon 5, taki 7, rana 9
    const anon2 = s2.state.members.find((m) => m.defId === 'member_anon')!;
    expect(anon2.baseScore).toBe(5);
    // Unlock rana and force slot order [soyo(7), tomori(9), anon(5), taki(7), rana(9)]
    for (const m of s2.state.members) m.locked = false;
    s2.state.members = [
      { ...s2.state.members.find((m) => m.defId === 'member_soyo')!, slotIndex: 0 },
      { ...s2.state.members.find((m) => m.defId === 'member_tomori')!, slotIndex: 1 },
      { ...s2.state.members.find((m) => m.defId === 'member_anon')!, slotIndex: 2 },
      { ...s2.state.members.find((m) => m.defId === 'member_taki')!, slotIndex: 3 },
      { ...s2.state.members.find((m) => m.defId === 'member_rana')!, slotIndex: 4 },
    ];
    // V5.2 Anon 2★ in center: floor((9 + 7) * 0.6) = floor(9.6) = 9
    const p2 = getProjectedPerformSummary(s2.state);
    expect(p2.sumMembers).toBe(7 + 9 + 9 + 7 + 9);

    // 2) V5.1 Taki 2★: every 5th card played -> draw 1 AND Taki +4; Rana 2★: playing parfait -> teamBaseMult +0.1
    s2.state.drawPile = Array.from({ length: 10 }, () => createCardInstance(card('starter_full_play')));
    const parfait = createCardInstance(card('token_matcha_parfait'));
    const prep1 = createCardInstance(card('starter_backstage_prep'));
    const prep2 = createCardInstance(card('starter_backstage_prep'));
    const play3 = createCardInstance(card('starter_full_play'));
    const play4 = createCardInstance(card('starter_full_play'));
    s2.state.hand = [parfait, prep1, prep2, play3, play4];
    const takiBefore = getMemberCurrentScore(s2.state.members[3]!);
    expect(s2.playCard(parfait.uid).ok).toBe(true);
    expect(s2.state.teamBaseMult).toBeCloseTo(1.1, 4); // Rana 2★ +0.1
    expect(s2.playCard(prep1.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s2.playCard(prep2.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s2.playCard(play3.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s2.playCard(play4.uid, { memberSlot: 0 }).ok).toBe(true); // 5th card -> Taki 2★ draw 1 & +4
    expect(getMemberCurrentScore(s2.state.members[3]!)).toBe(takiBefore + 4);

    // 3) V5.1 Soyo 2★: every 2 backstage leaves -> +0.5 baseMult & random member +3
    const sumBeforeLeave = s2.state.members.reduce((sum, m) => sum + getMemberCurrentScore(m), 0);
    const quickEject = createCardInstance(card('blue_quick_eject'));
    s2.state.hand.push(quickEject);
    expect(s2.playCard(quickEject.uid).ok).toBe(true); // liberates 2 cards!
    const sumAfterLeave = s2.state.members.reduce((sum, m) => sum + getMemberCurrentScore(m), 0);
    expect(sumAfterLeave).toBe(sumBeforeLeave + 3);
    const perf2 = s2.perform();
    // 1.1 (Rana 2★) + 0.5 (Soyo 2★ × 1 pair of leaves) = 1.6
    expect(perf2.teamBaseMult).toBeCloseTo(1.6, 4);

    // 4) V5.1 Soyo 1★ (every 2 leaves +0.4) vs Soyo 3★ (every 2 leaves ×1.25)
    const sSoyo1 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('SOYO-1STAR'),
    });
    sSoyo1.state.backstage = [createCardInstance(card('token_blank_prep')), createCardInstance(card('token_blank_prep'))];
    const qe1 = createCardInstance(card('blue_quick_eject'));
    sSoyo1.state.hand = [qe1];
    expect(sSoyo1.playCard(qe1.uid).ok).toBe(true);
    expect(sSoyo1.perform().teamBaseMult).toBeCloseTo(1.4, 4); // 1.0 + 1 * 0.4

    const sSoyo3 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      memberStars: [3, 3, 3, 3, 3],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('SOYO-3STAR'),
    });
    sSoyo3.state.backstage = [createCardInstance(card('token_blank_prep')), createCardInstance(card('token_blank_prep'))];
    const qe3 = createCardInstance(card('blue_quick_eject'));
    sSoyo3.state.hand = [qe3];
    expect(sSoyo3.playCard(qe3.uid).ok).toBe(true);
    expect(sSoyo3.perform().teamIndepMultProduct).toBeCloseTo(1.25, 4); // 1.25^1
  });

  it('verifies Tomori 1★ cap(3) & 2★/3★ pebble permBonus, plus all 2★/3★ MyGO signature cards', () => {
    // 1) V5.1 Tomori 1★: 4 retain cards in hand -> capped at 2 pebbles
    const sTom1 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: [member('member_tomori'), ...NPC_MEMBERS.slice(0, 4)],
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('TOMORI-1-CAP'),
    });
    sTom1.state.backstage = [];
    sTom1.state.hand = Array.from({ length: 4 }, () => createCardInstance(card('red_headbang')));
    sTom1.perform();
    expect(sTom1.state.backstage.filter((c) => c.defId === 'token_pebble')).toHaveLength(2);

    // 2) V6.5 Tomori 2★: pebble consumed -> team permBonus +1; sig_tomori_2 -> team +2, tomori +9 per pebble
    const sTom2 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: [member('member_tomori'), ...NPC_MEMBERS.slice(0, 4)],
      memberStars: [2, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('TOMORI-2-SIG'),
    });
    sTom2.state.backstage = [createCardInstance(card('token_pebble')), createCardInstance(card('token_pebble'))];
    const sigTom2 = createCardInstance(card('sig_tomori_2'));
    sTom2.state.hand = [sigTom2];
    const tom2Before = getMemberCurrentScore(sTom2.state.members[0]!);
    const ally2Before = getMemberCurrentScore(sTom2.state.members[2]!);
    expect(sTom2.playCard(sigTom2.uid).ok).toBe(true);
    // 2 pebbles consumed: permBonus +2 for all; sig_tomori_2: tomori +18, ally +4
    expect(sTom2.state.members[0]!.permBonus).toBe(2);
    expect(getMemberCurrentScore(sTom2.state.members[0]!)).toBe(tom2Before + 2 + 18);
    expect(getMemberCurrentScore(sTom2.state.members[2]!)).toBe(ally2Before + 2 + 4);

    // 3) V6.5 Tomori 3★ + sig_tomori_3 (诗超绊): 2 pebbles -> permBonus +4 all, temp +6 all, Tomori ×1.35^2
    const sTom3 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: [member('member_tomori'), ...NPC_MEMBERS.slice(0, 4)],
      memberStars: [3, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('TOMORI-3-SIG'),
    });
    sTom3.state.backstage = [createCardInstance(card('token_pebble')), createCardInstance(card('token_pebble'))];
    const sigTom3 = createCardInstance(card('sig_tomori_3'));
    sTom3.state.hand = [sigTom3];
    // V6.5 Tomori 3★ base=9; +4 perm + 6 temp = 19; 灯实时倍率 ×1.35^2 = 1.8225 -> floor(19*1.8225) = 34
    expect(sTom3.playCard(sigTom3.uid).ok).toBe(true);
    expect(sTom3.state.members[0]!.permBonus).toBe(4);
    expect(getMemberCurrentScore(sTom3.state.members[0]!)).toBe(34);

    // 4) V5.2 Anon 3★ + sig_anon_3 (Anon Tokyo): 升星不加基础分，2/3/4号位拉齐至最高(9)，倍率 +0.8
    const sAnon3 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: [
        member('member_soyo'),
        member('member_tomori'),
        member('member_anon'),
        member('member_taki'),
        member('member_rana'),
      ],
      memberStars: [3, 3, 3, 3, 3],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ANON-3-TOKYO'),
    });
    for (const m of sAnon3.state.members) m.locked = false;
    sAnon3.state.members = [
      { ...sAnon3.state.members.find((m) => m.defId === 'member_soyo')!, slotIndex: 0 }, // 7
      { ...sAnon3.state.members.find((m) => m.defId === 'member_tomori')!, slotIndex: 1 }, // 9
      { ...sAnon3.state.members.find((m) => m.defId === 'member_anon')!, slotIndex: 2 }, // 5
      { ...sAnon3.state.members.find((m) => m.defId === 'member_taki')!, slotIndex: 3 }, // 7
      { ...sAnon3.state.members.find((m) => m.defId === 'member_rana')!, slotIndex: 4 }, // 9
    ];
    sAnon3.state.backstage = [];
    const sigAnon3 = createCardInstance(card('sig_anon_3'));
    sAnon3.state.hand = [sigAnon3];
    expect(sAnon3.playCard(sigAnon3.uid).ok).toBe(true);
    // 2/3/4号位全部拉齐至 9 -> 演奏时 Anon 3★ 复制 9+9 = 18 -> [7, 9, 18, 9, 9] = 52
    const perfAnon = sAnon3.perform();
    expect(perfAnon.sumMemberSegments).toBe(52);
    expect(perfAnon.teamBaseMult).toBeCloseTo(1.8, 4);

    // 5) V5.1 Taki 3★ + sig_taki_3 (曲速拉满): 计 2 牌、左侧 ×1.6；打牌 ≥8 时左侧额外结算
    const sTaki3 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: [
        member('member_soyo'),
        member('member_tomori'),
        member('member_taki'),
        member('member_anon'),
        member('member_rana'),
      ],
      memberStars: [1, 1, 3, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('TAKI-3-SIG'),
    });
    for (const m of sTaki3.state.members) m.locked = false;
    sTaki3.state.members = [
      { ...sTaki3.state.members.find((m) => m.defId === 'member_soyo')!, slotIndex: 0 },
      { ...sTaki3.state.members.find((m) => m.defId === 'member_tomori')!, slotIndex: 1 }, // left of Taki (base 9)
      { ...sTaki3.state.members.find((m) => m.defId === 'member_taki')!, slotIndex: 2 },
      { ...sTaki3.state.members.find((m) => m.defId === 'member_anon')!, slotIndex: 3 },
      { ...sTaki3.state.members.find((m) => m.defId === 'member_rana')!, slotIndex: 4 },
    ];
    sTaki3.state.turnCounters.cardsPlayed = 6;
    const sigTaki3 = createCardInstance(card('sig_taki_3'));
    sTaki3.state.hand = [sigTaki3];
    expect(sTaki3.playCard(sigTaki3.uid).ok).toBe(true);
    expect(sTaki3.state.turnCounters.cardsPlayed).toBe(8);
    expect(getMemberCurrentScore(sTaki3.state.members[1]!)).toBe(Math.floor(9 * 2.2)); // 19
    const perfTaki = sTaki3.perform();
    expect(perfTaki.steps.some((st) => st.note.includes('额外结算 +19'))).toBe(true);

    // 6) Soyo 2★ sig_soyo_2 (even on 6/6 full backstage & interactive) + V5.1 Soyo 3★ sig_soyo_3 (惊世一跪：解放全后台每张抽1)
    const sSoyoSig = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      memberStars: [1, 1, 3, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('SOYO-SIGS'),
    });
    sSoyoSig.state.drawPile = Array.from({ length: 10 }, () => createCardInstance(card('starter_full_play')));
    sSoyoSig.state.backstage = Array.from({ length: 6 }, () => createCardInstance(card('starter_full_play')));
    const sigSoyo2 = createCardInstance(card('sig_soyo_2'));
    sSoyoSig.state.hand = [sigSoyo2];
    expect(sSoyoSig.canPlayCard(sigSoyo2.uid).ok).toBe(true);
    expect(sSoyoSig.playCard(sigSoyo2.uid, undefined, true).ok).toBe(true);
    expect(sSoyoSig.state.pendingChoice?.kind).toBe('retrieve_backstage_up_to');
    expect(
      sSoyoSig.resolvePendingChoice({
        kind: 'retrieve_backstage_up_to',
        retrieveUids: [sSoyoSig.state.backstage[0]!.uid, sSoyoSig.state.backstage[1]!.uid],
      }).ok,
    ).toBe(true);
    expect(sSoyoSig.state.pendingChoice?.kind).toBe('put_hand_backstage');
    expect(sSoyoSig.state.hand).toHaveLength(2); // retrieved 2 chosen from full 6/6 backstage
    expect(
      sSoyoSig.resolvePendingChoice({ kind: 'put_hand_backstage', putBackstageHandUid: sSoyoSig.state.hand[0]!.uid })
        .ok,
    ).toBe(true);
    expect(sSoyoSig.state.backstage).toHaveLength(5);

    const sigSoyo3 = createCardInstance(card('sig_soyo_3'));
    sSoyoSig.state.hand = [sigSoyo3];
    expect(sSoyoSig.playCard(sigSoyo3.uid).ok).toBe(true);
    expect(sSoyoSig.state.backstage).toHaveLength(0);
    expect(sSoyoSig.state.hand).toHaveLength(5); // drew 5 for 5 liberated
    expect(sSoyoSig.state.teamIndepMults).toEqual([]);

    // 7) V5.1 Rana 3★ sig_rana_3 (吉他怪物): 8 exhausted parfaits -> capped at 2 free top-deck plays per turn
    const sRana3 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      memberStars: [1, 1, 1, 1, 3],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('RANA-3-SIG'),
    });
    sRana3.state.exhaustPile = Array.from({ length: 8 }, () => createCardInstance(card('token_matcha_parfait')));
    sRana3.state.drawPile = Array.from({ length: 6 }, () => createCardInstance(card('starter_full_play')));
    const sigRana3 = createCardInstance(card('sig_rana_3'));
    sRana3.state.hand = [sigRana3];
    expect(sRana3.playCard(sigRana3.uid).ok).toBe(true);
    expect(sRana3.state.turnCounters.freeTopDeckPlaysUsed).toBe(2);
    expect(sRana3.state.turnCounters.actualCardsPlayed).toBe(3); // sig_rana_3 + 2 free plays (capped at 2)
    expect(sRana3.state.drawPile).toHaveLength(4); // 6 - 2 free plays (Taki 1★ triggers at 5th card)
  });

  it('activates all 6 N-rank NPC passives and interactive freeze_shot draw', () => {
    // Lineup 1: no_pick_bass (slot 0), c_chord_newbie (slot 1 -> swap to 0/4), parttime_lighting (slot 2),
    //           thermos_drummer (slot 3), ac_roadie (slot 4)
    const s1 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: [
        member('npc_no_pick_bass'),
        member('npc_c_chord_newbie'),
        member('npc_parttime_lighting'),
        member('npc_thermos_drummer'),
        member('npc_ac_roadie'),
      ],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('NPC-PASSIVES-1'),
    });
    // ac_roadie battle start -> 1 token_blank_prep in backstage
    expect(s1.state.backstage.some((c) => c.defId === 'token_blank_prep')).toBe(true);
    // no_pick_bass Turn 1 -> 6 + 2 = 8
    expect(getMemberCurrentScore(s1.state.members[0]!)).toBe(8);
    // c_chord_newbie at slot 1 -> 5; swap to slot 0 -> 5 + 2 = 7!
    expect(getMemberCurrentScore(s1.state.members[1]!)).toBe(5);
    expect(s1.swapMembers(0, 1).ok).toBe(true);
    expect(getMemberCurrentScore(s1.state.members[0]!)).toBe(7);
    // thermos_drummer Turn 1 -> 7 (not yet Turn 3)
    expect(getMemberCurrentScore(s1.state.members[3]!)).toBe(7);
    // parttime_lighting: first yellow in battle +0.1 (only once per battle!)
    const y1 = createCardInstance(card('yellow_full_mic'));
    const y2 = createCardInstance(card('yellow_full_mic'));
    s1.state.hand = [y1, y2];
    expect(s1.playCard(y1.uid).ok).toBe(true);
    expect(s1.state.teamBaseMult).toBeCloseTo(1.1, 4);
    expect(s1.playCard(y2.uid).ok).toBe(true);
    expect(s1.state.teamBaseMult).toBeCloseTo(1.1, 4);

    // Advance to Turn 2 & Turn 3: no_pick_bass back to 6, thermos_drummer gains +2 at Turn 3 -> 9
    s1.perform(); // end T1 -> T2
    expect(getMemberCurrentScore(s1.state.members[1]!)).toBe(6); // no_pick_bass
    expect(getMemberCurrentScore(s1.state.members[3]!)).toBe(7); // thermos_drummer
    s1.perform(); // end T2 -> T3
    expect(getMemberCurrentScore(s1.state.members[3]!)).toBe(9); // thermos_drummer T3+

    // Lineup 2: gear_photographer (first card entering backstage each turn -> turnFlatBonus +3) + interactive freeze_shot
    const s2 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: [member('npc_gear_photographer'), ...NPC_MEMBERS.slice(0, 4)],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('NPC-PASSIVES-2'),
    });
    s2.state.drawPile = Array.from({ length: 6 }, () => createCardInstance(card('starter_full_play')));
    const freeze = createCardInstance(card('npc_tool_freeze_shot'));
    const f1 = createCardInstance(card('starter_full_play'));
    s2.state.hand = [freeze, f1];
    expect(s2.playCard(freeze.uid, undefined, true).ok).toBe(true);
    expect(s2.state.pendingChoice?.kind).toBe('put_hand_backstage');
    expect(
      s2.resolvePendingChoice({ kind: 'put_hand_backstage', putBackstageHandUid: f1.uid }).ok,
    ).toBe(true);
    expect(s2.state.hand).toHaveLength(0); // 定格抓拍去掉抽牌能力，仅投入后台
    expect(s2.state.members[0]?.tempBonus).toBe(5); // gear_photographer triggered once -> +5 self score
    // Second card entering backstage same turn does NOT trigger again
    pushToBackstage(s2.state.backstage, createCardInstance(card('token_blank_prep')), 'top', s2.state.discardPile, 6);
    expect(s2.state.members[0]?.tempBonus).toBe(5);
  });

  it('enforces curse_debt_flyer (-15 this turn when in hand, unplayable, avoidable by discard)', () => {
    const s = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('DEBT-FLYER'),
    });
    const flyer = createCardInstance(card('curse_debt_flyer'));
    s.state.hand = [flyer];
    expect(s.canPlayCard(flyer.uid).ok).toBe(false);
    // Team V5.1 1★ total = 37; flyer in hand -> -15 => 22
    const proj = getProjectedPerformSummary(s.state);
    expect(proj.enemyPenalty).toBe(15);
    expect(proj.projectedTurnScore).toBe(22);
    const res = s.perform();
    expect(res.enemyPenalty).toBe(15);
    expect(res.turnScore).toBe(22);

    // Turn 2: discard flyer via 全力一击 -> 0 debt penalty!
    const flyer2 = createCardInstance(card('curse_debt_flyer'));
    const strike = createCardInstance(card('starter_full_strike'));
    s.state.hand = [flyer2, strike];
    expect(s.playCard(strike.uid, { memberSlot: 0, discardHandUid: flyer2.uid }).ok).toBe(true);
    const res2 = s.perform();
    expect(res2.enemyPenalty).toBe(0);
  });

  it('applies all 3 V5.0 special battle event affixes accurately', () => {
    const baseEnemy = makeCleanEnemy(500);

    // 1) record_shop_duel: T1-T2 handLimit -2 (8), T3 restores (10); first red card +6 each turn
    const sRecord = new BattleSession({
      enemy: baseEnemy,
      specialAffix: 'record_shop_duel',
      members: MYGO_MEMBERS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('AFFIX-RECORD'),
    });
    expect(sRecord.state.handLimit).toBe(8);
    const red1 = createCardInstance(card('starter_full_play'));
    const red2 = createCardInstance(card('starter_full_play'));
    sRecord.state.hand = [red1, red2];
    const previewRed1 = getCardDisplayInfo(sRecord.state, red1);
    expect(previewRed1.dynamicText).toContain('+10'); // 4 + 6
    const m0Before = getMemberCurrentScore(sRecord.state.members[0]!);
    expect(sRecord.playCard(red1.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(getMemberCurrentScore(sRecord.state.members[0]!)).toBe(m0Before + 10);
    // Second red card only adds +4
    expect(sRecord.playCard(red2.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(getMemberCurrentScore(sRecord.state.members[0]!)).toBe(m0Before + 14);
    sRecord.perform(); // T1 -> T2
    expect(sRecord.state.handLimit).toBe(8);
    sRecord.perform(); // T2 -> T3
    expect(sRecord.state.handLimit).toBe(10);

    // 2) black_fest_encore: targetScore +20% (500 -> 600)
    const sFest = new BattleSession({
      enemy: baseEnemy,
      specialAffix: 'black_fest_encore',
      members: MYGO_MEMBERS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('AFFIX-FEST'),
    });
    expect(sFest.state.targetScore).toBe(600);

    // 3) street_speedrun: maxTurns = 3, V5.1 targetScore = 400, timeout -> phase 'retreat' (not 'defeat')
    const sSpeed = new BattleSession({
      enemy: baseEnemy,
      specialAffix: 'street_speedrun',
      members: MYGO_MEMBERS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('AFFIX-SPEEDRUN'),
    });
    expect(sSpeed.state.maxTurns).toBe(3);
    expect(sSpeed.state.targetScore).toBe(400);
    sSpeed.perform(); // T1
    sSpeed.perform(); // T2
    const t3 = sSpeed.perform(); // T3 timeout
    expect(t3.victory).toBe(false);
    expect(sSpeed.state.phase).toBe('retreat');
  });
});
