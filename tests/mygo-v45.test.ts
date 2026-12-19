import { describe, expect, it } from 'vitest';
import {
  ALL_MEMBERS,
  buildDeckWithMemberSignatures,
  buildDeckWithMemberStarters,
  buildStarterDeck,
  CARD_BY_ID,
  ENEMY_BY_ID,
  getMemberBaseScore,
  getMemberBoundCardId,
  NPC_MEMBERS,
  PHASE1_CARDS,
  PHASE1_MEMBERS,
} from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { getProjectedPerformSummary } from '../src/game/perform-preview';
import { getMemberCurrentScore } from '../src/game/scoring';

const card = (id: string) => {
  const def = CARD_BY_ID.get(id);
  if (!def) throw new Error(`Missing card: ${id}`);
  return def;
};

function makeCleanEnemy() {
  const base = ENEMY_BY_ID.get('enemy_cold_crowd')!;
  return { ...base, traitId: undefined, targetScore: 99999 };
}

describe('P3-1 MyGO!!!!! V5.0 Roster, 6 NPCs, 8 Promoted General Cards & Signature Cards', () => {
  it('validates V5.0 MyGO 5 + 6 NPC roster, 1★–3★ starScores, 15 signature cards, and 6 NPC tool cards', () => {
    expect(ALL_MEMBERS.length).toBeGreaterThanOrEqual(21);
    expect(PHASE1_MEMBERS).toHaveLength(5);
    expect(NPC_MEMBERS).toHaveLength(6);

    const totalCost = PHASE1_MEMBERS.reduce((sum, m) => sum + m.cost, 0);
    const totalBase1 = PHASE1_MEMBERS.reduce((sum, m) => sum + getMemberBaseScore(m, 1), 0);
    const totalBase2 = PHASE1_MEMBERS.reduce((sum, m) => sum + getMemberBaseScore(m, 2), 0);
    const totalBase3 = PHASE1_MEMBERS.reduce((sum, m) => sum + getMemberBaseScore(m, 3), 0);
    expect(totalCost).toBe(15);
    expect(totalBase1).toBe(37);
    expect(totalBase2).toBe(37);
    expect(totalBase3).toBe(37);

    // 每名 MyGO 成员严格拥有 3 档进化招牌卡（1★/2★/3★），共 15 张
    const allSignatures = PHASE1_CARDS.filter((c) => c.rarity === 'signature');
    expect(allSignatures.filter((c) => PHASE1_MEMBERS.some((m) => m.id === c.ownerMemberId))).toHaveLength(15);
    for (const m of PHASE1_MEMBERS) {
      const mine = allSignatures.filter((c) => c.ownerMemberId === m.id);
      expect(mine).toHaveLength(3);
      expect(mine.map((c) => c.signatureStar).sort()).toEqual([1, 2, 3]);
      expect(CARD_BY_ID.get(getMemberBoundCardId(m, 3))?.defaultCraft).toBe('full_art');
    }

    // 6 名 N 卡路人各有 1 张 npc_tool 工具牌
    expect(PHASE1_CARDS.filter((c) => c.rarity === 'npc_tool')).toHaveLength(6);

    // 兼容旧 LV1 ×2 构筑助手 & 新 V5.0 每人 1 张星级绑定卡构筑助手
    const legacyDeck = buildDeckWithMemberStarters(
      PHASE1_MEMBERS.map((def, idx) => ({ def, level: idx === 0 ? (1 as const) : (0 as const) })),
    );
    expect(legacyDeck).toHaveLength(14);
    expect(legacyDeck.filter((c) => c.id === 'sig_anon_1')).toHaveLength(2);

    const v5Deck = buildDeckWithMemberSignatures(
      PHASE1_MEMBERS.map((def) => ({ def, star: 2 as const })),
    );
    expect(v5Deck).toHaveLength(17);
    expect(v5Deck.some((c) => c.id === 'sig_anon_2')).toBe(true);
    expect(v5Deck.some((c) => c.id === 'sig_tomori_2')).toBe(true);
  });

  it('plays promoted V5.0 general cards: 双人聚光和弦 / 副歌切入轨 / 双翼高光灯 / 高密编排 / 后台换带 / 一键退带 / 退带能量', () => {
    const s = new BattleSession({
      enemy: makeCleanEnemy(),
      members: PHASE1_MEMBERS,
      memberLevels: [3, 0, 0, 0, 0],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V5-PROMOTED-GENERAL'),
    });
    // 换爱音到 3 号位（slot 2）：[soyo(8), tomori(11), anon(6), taki(9), rana(12)]
    expect(s.swapMembers(0, 2).ok).toBe(true);
    for (let i = 0; i < 4; i += 1) {
      pushToBackstage(s.state.backstage, createCardInstance(card('token_blank_prep')), 'top', s.state.discardPile, 6);
    }
    const chorusCue = createCardInstance(card('prism_chorus_cue'));
    const duoSpot = createCardInstance(card('red_duo_spotlight'));
    const twinWings = createCardInstance(card('red_twin_wings_light'));
    const fodder = createCardInstance(card('starter_full_play'));
    const denseArrange = createCardInstance(card('yellow_dense_arrange'));
    const sigAnon1 = createCardInstance(card('sig_anon_1'));
    s.state.hand = [chorusCue, duoSpot, twinWings, fodder, denseArrange, sigAnon1];
    s.state.drawPile = Array.from({ length: 8 }, () => createCardInstance(card('starter_full_play')));

    // 副歌切入轨入后台后，首张红牌（双人聚光和弦：2/4号位各+5）额外抽 1 张
    expect(s.playCard(chorusCue.uid).ok).toBe(true);
    const handBeforeRed = s.state.hand.length;
    expect(s.playCard(duoSpot.uid).ok).toBe(true);
    expect(s.state.hand.length).toBe(handBeforeRed); // -1 +1
    expect(getMemberCurrentScore(s.state.members[1]!)).toBe(14); // tomori 9+5
    expect(getMemberCurrentScore(s.state.members[3]!)).toBe(12); // taki 7+5

    // 双翼高光灯：V6.5 2/4 号位各 ×1.85 -> tomori floor(14*1.85)=25, taki floor(12*1.85)=22
    expect(s.playCard(twinWings.uid, { discardHandUid: fodder.uid }).ok).toBe(true);
    expect(getMemberCurrentScore(s.state.members[1]!)).toBe(25);
    expect(getMemberCurrentScore(s.state.members[3]!)).toBe(22);

    // 高密编排 + 爱音 1★ 招牌卡（V5.1 爱慕虚荣：2/3/4号位各+3 -> tomori 21, anon 12, taki 19）
    expect(s.playCard(denseArrange.uid).ok).toBe(true);
    pushToBackstage(s.state.backstage, createCardInstance(card('token_blank_prep')), 'top', s.state.discardPile, 6);
    expect(s.playCard(sigAnon1.uid).ok).toBe(true);

    // 演奏快照：已打 5 张牌 -> 高密编排 floor(5/3)=1 => +0.4（素世 LV0 无被动）=> baseMult = 1.4
    // V6.5 双翼高光灯 ×1.85：tomori 25+3=28, taki 22+3=25；爱音 3★ 在 3 号位复制左右 28+25=53 => [7, 28, 53, 25, 9] = 122
    const proj = getProjectedPerformSummary(s.state);
    expect(proj.sumMembers).toBe(122);
    expect(proj.baseMult).toBeCloseTo(1.4, 4);
    const res = s.perform();
    expect(res.sumMemberSegments).toBe(122);
    expect(res.teamBaseMult).toBeCloseTo(1.4, 4);
  });

  it('plays promoted tape general cards (后台换带 / 一键退带 / 退带能量) and 1★ signature cards (哈？ / 红茶招待 / 撕碎的歌词 / 猫猫点单)', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: PHASE1_MEMBERS,
      memberLevels: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V5-SIG1-TAPE'),
    });
    session.state.drawPile = Array.from({ length: 16 }, () => createCardInstance(card('starter_full_play')));
    session.state.backstage = [
      createCardInstance(card('starter_backstage_prep')),
      createCardInstance(card('token_blank_prep')),
      createCardInstance(card('token_blank_prep')),
      createCardInstance(card('token_blank_prep')),
      createCardInstance(card('token_blank_prep')),
    ];

    // 1. 立希 1★ 招牌卡【哈？】：V5.1 弃 1 抽 2，立希左侧（素世 7）+3 -> 10
    const takiSlotIdx = session.state.members.findIndex((m) => m.defId === 'member_taki');
    const leftOfTaki = session.state.members[takiSlotIdx - 1]!;
    const leftBefore = getMemberCurrentScore(leftOfTaki);
    const sigTaki1 = createCardInstance(card('sig_taki_1'));
    const f1 = createCardInstance(card('starter_full_play'));
    session.state.hand = [sigTaki1, f1];
    expect(session.playCard(sigTaki1.uid, { discardHandUid: f1.uid }).ok).toBe(true);
    expect(getMemberCurrentScore(leftOfTaki)).toBe(leftBefore + 3);

    // 2. 素世 1★ 招牌卡【红茶招待】（取回 1 + 抽 1）+ 通用【后台换带】【一键退带】【退带能量】
    const sigSoyo1 = createCardInstance(card('sig_soyo_1'));
    const tapeSwap = createCardInstance(card('blue_tape_swap'));
    const quickEject = createCardInstance(card('blue_quick_eject'));
    const ejectEnergy = createCardInstance(card('red_eject_energy'));
    const putTarget = createCardInstance(card('starter_full_play'));
    session.state.hand = [sigSoyo1, tapeSwap, quickEject, ejectEnergy, putTarget];

    expect(session.playCard(sigSoyo1.uid).ok).toBe(true);
    expect(session.state.hand.some((c) => c.defId === 'starter_backstage_prep')).toBe(true);
    expect(session.playCard(tapeSwap.uid, { putBackstageHandUid: putTarget.uid }).ok).toBe(true);
    expect(session.state.backstage[0]?.uid).toBe(putTarget.uid);
    expect(session.playCard(quickEject.uid).ok).toBe(true);
    // 退带能量解放 1 牌，V5.1 每离场 +5，leftCount = 1 + 1 + 2 + 1 = 5 -> 目标 +25
    const soyoSlot = session.state.members.findIndex((m) => m.defId === 'member_soyo');
    const soyoBefore = getMemberCurrentScore(session.state.members[soyoSlot]!);
    expect(session.playCard(ejectEnergy.uid, { memberSlot: soyoSlot }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[soyoSlot]!)).toBe(soyoBefore + 25);

    // 3. 高松灯 1★ 招牌卡【撕碎的歌词】：V5.1 消耗全部小石头每张灯 +7
    pushToBackstage(session.state.backstage, createCardInstance(card('token_pebble')), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(card('token_pebble')), 'top', session.state.discardPile, 6);
    const sigTomori1 = createCardInstance(card('sig_tomori_1'));
    session.state.hand = [sigTomori1];
    const tomoriSlot = session.state.members.find((m) => m.defId === 'member_tomori')!;
    const tomoriBefore = getMemberCurrentScore(tomoriSlot);
    expect(session.playCard(sigTomori1.uid).ok).toBe(true);
    expect(getMemberCurrentScore(tomoriSlot)).toBe(tomoriBefore + 14);
    expect(session.state.backstage.filter((c) => c.defId === 'token_pebble')).toHaveLength(0);

    // 4. 要乐奈 1★ 招牌卡【猫猫点单】：V5.1 弃 1 生成 2 张抹茶芭菲
    const sigRana1 = createCardInstance(card('sig_rana_1'));
    const ranaFodder = createCardInstance(card('starter_full_play'));
    session.state.hand = [sigRana1, ranaFodder];
    expect(session.playCard(sigRana1.uid, { discardHandUid: ranaFodder.uid }).ok).toBe(true);
    expect(session.state.hand.filter((c) => c.defId === 'token_matcha_parfait')).toHaveLength(2);
  });

  it('plays all 6 N-rank NPC tool cards cleanly in a mixed NPC + MyGO lineup', () => {
    const lineup = [
      NPC_MEMBERS[0]!,
      NPC_MEMBERS[1]!,
      NPC_MEMBERS[2]!,
      NPC_MEMBERS[3]!,
      NPC_MEMBERS[4]!,
    ];
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: lineup,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V5-NPC-TOOLS'),
    });
    session.state.drawPile = Array.from({ length: 10 }, () => createCardInstance(card('starter_full_play')));

    const borrowPick = createCardInstance(card('npc_tool_borrow_pick'));
    const strumC = createCardInstance(card('npc_tool_strum_c'));
    const flipSwitch = createCardInstance(card('npc_tool_flip_switch'));
    const steadyBeat = createCardInstance(card('npc_tool_steady_beat'));
    const freezeShot = createCardInstance(card('npc_tool_freeze_shot'));
    const propBox = createCardInstance(card('npc_tool_prop_box'));
    const fodder = createCardInstance(card('starter_full_play'));
    session.state.hand = [borrowPick, strumC, flipSwitch, steadyBeat, freezeShot, propBox, fodder];

    expect(session.playCard(borrowPick.uid).ok).toBe(true);
    expect(session.playCard(strumC.uid).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[1]!)).toBe(5 + 4);
    expect(session.playCard(propBox.uid).ok).toBe(true);
    expect(session.playCard(flipSwitch.uid).ok).toBe(true);
    expect(session.playCard(steadyBeat.uid, { memberSlot: 3 }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[3]!)).toBe(7 + 5);
    expect(session.playCard(freezeShot.uid, { putBackstageHandUid: fodder.uid }).ok).toBe(true);

    const res = session.perform();
    // 兼职灯光小哥被动（首黄 +0.1）+ 手动切开关（+0.3）= 1.4
    expect(res.teamBaseMult).toBeCloseTo(1.4, 4);
  });
});
