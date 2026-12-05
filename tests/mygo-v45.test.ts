import { describe, expect, it } from 'vitest';
import {
  buildDeckWithMemberStarters,
  buildStarterDeck,
  CARD_BY_ID,
  ENEMY_BY_ID,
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

describe('P2-2b-2 MyGO!!!!! V4.5 Final Roster, Passives & 30 Exclusive Cards', () => {
  it('validates MyGO 5-member totals (cost 15, baseScore 43), LV1 x2 starters, and 30 exclusive cards', () => {
    expect(PHASE1_MEMBERS).toHaveLength(5);
    const totalCost = PHASE1_MEMBERS.reduce((sum, m) => sum + m.cost, 0);
    const totalBase = PHASE1_MEMBERS.reduce((sum, m) => sum + m.baseScore, 0);
    expect(totalCost).toBe(15);
    expect(totalBase).toBe(43);

    // 每名成员严格拥有 2 普通 LV2 + 2 进阶 LV2 + 2 稀有 LV3 = 6 张专属卡（共 30 张）
    const allExclusives = PHASE1_CARDS.filter((c) => Boolean(c.ownerMemberId));
    expect(allExclusives).toHaveLength(30);
    for (const m of PHASE1_MEMBERS) {
      const mine = allExclusives.filter((c) => c.ownerMemberId === m.id);
      expect(mine).toHaveLength(6);
      expect(mine.filter((c) => c.unlockLevel === 2 && c.rarity === 'common')).toHaveLength(2);
      expect(mine.filter((c) => c.unlockLevel === 2 && c.rarity === 'uncommon')).toHaveLength(2);
      expect(mine.filter((c) => c.unlockLevel === 3 && c.rarity === 'rare')).toHaveLength(2);
    }

    // LV1 初始卡按 ×2 加入卡组（12 基础 + 2 专属 = 14）
    const deck = buildDeckWithMemberStarters(
      PHASE1_MEMBERS.map((def, idx) => ({ def, level: idx === 0 ? (1 as const) : (0 as const) })),
    );
    expect(deck).toHaveLength(14);
    expect(deck.filter((c) => c.id === 'mygo_anon_vanity')).toHaveLength(2);
  });

  it('Anon: LV1/LV3 C-slot copy + 双C位宣言 + 爱慕虚荣 + 粉红电吉他 + 聚光灯劫持 + Anon Tokyo', () => {
    // 成员顺序：[anon(0), tomori(1), soyo(2), taki(3), rana(4)]
    // 1. 爱音 LV1 换到 3 号位（slot 2），相邻为 tomori(10) 与 taki(9) -> 复制较高 10
    const s1 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: PHASE1_MEMBERS,
      memberLevels: [1, 0, 0, 0, 0],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ANON-LV1'),
    });
    expect(s1.swapMembers(0, 2).ok).toBe(true); // 站位变为 [soyo(8), tomori(10), anon(4), taki(9), rana(12)]
    const p1 = s1.perform();
    // 8 + 10 + 10(爱音复制) + 9 + 12 = 49
    expect(p1.sumMemberSegments).toBe(49);

    // 2. 爱音 LV3 + 双C位宣言（在 2 号位视为 3 号位）+ 买把好看的琴 + 聚光灯劫持 + 爱慕虚荣 + Anon Tokyo + 粉红电吉他
    const s3 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: PHASE1_MEMBERS,
      memberLevels: [3, 0, 0, 0, 0],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ANON-LV3'),
    });
    // 把爱音换到 3 号位（index 2）：[soyo(8), tomori(10), anon(4), taki(9), rana(12)]
    expect(s3.swapMembers(0, 2).ok).toBe(true);
    for (let i = 0; i < 4; i += 1) {
      pushToBackstage(s3.state.backstage, createCardInstance(card('token_blank_prep')), 'top', s3.state.discardPile, 6);
    }
    const pinkGuitar = createCardInstance(card('mygo_anon_pink_guitar'));
    const prettyGuitar = createCardInstance(card('mygo_anon_pretty_guitar'));
    const hijack = createCardInstance(card('mygo_anon_spotlight_hijack'));
    const fodder = createCardInstance(card('starter_full_play'));
    const vanity = createCardInstance(card('mygo_anon_vanity'));
    const anontokyo = createCardInstance(card('mygo_anon_tokyo'));
    const smug = createCardInstance(card('mygo_anon_smug'));
    s3.state.hand = [pinkGuitar, prettyGuitar, hijack, fodder, vanity, anontokyo, smug];
    s3.state.drawPile = Array.from({ length: 6 }, () => createCardInstance(card('starter_full_play')));

    // 粉红电吉他入后台后，首张红牌（买把好看的琴：2/4号位各+8）额外抽 1 张
    expect(s3.playCard(pinkGuitar.uid).ok).toBe(true);
    const handBeforeRed = s3.state.hand.length;
    expect(s3.playCard(prettyGuitar.uid).ok).toBe(true);
    expect(s3.state.hand.length).toBe(handBeforeRed); // -1打出 +1抽牌 = 不变
    expect(getMemberCurrentScore(s3.state.members[1]!)).toBe(18); // tomori 10+8
    expect(getMemberCurrentScore(s3.state.members[3]!)).toBe(17); // taki 9+8

    // 聚光灯劫持：2/4 号位各 ×1.5 -> tomori 27, taki 25
    expect(s3.playCard(hijack.uid, { discardHandUid: fodder.uid }).ok).toBe(true);
    expect(getMemberCurrentScore(s3.state.members[1]!)).toBe(27);
    expect(getMemberCurrentScore(s3.state.members[3]!)).toBe(25);

    // 唐笑抢镜锁住爱音并抽 2
    expect(s3.playCard(smug.uid).ok).toBe(true);
    expect(s3.state.members[2]?.locked).toBe(true);
    expect(s3.swapMembers(2, 0).ok).toBe(false);

    // 先拍 Anon Tokyo（解放 2 张空白筹备），再垫 1 张空白筹备后拍爱慕虚荣（解放空白筹备保留 Anon Tokyo）
    expect(s3.playCard(anontokyo.uid).ok).toBe(true);
    pushToBackstage(s3.state.backstage, createCardInstance(card('token_blank_prep')), 'top', s3.state.discardPile, 6);
    expect(s3.playCard(vanity.uid).ok).toBe(true);

    // 演奏快照：
    // 爱音 LV3 在 3 号位 = 27 + 25 = 52
    // Anon Tokyo 让 1/5 号位复制 3 号位 52 -> [52, 27, 52, 25, 52] => sum = 208
    // 爱慕虚荣触发 +0.8 => baseMult = 1.8
    const proj = getProjectedPerformSummary(s3.state);
    expect(proj.sumMembers).toBe(208);
    expect(proj.baseMult).toBe(1.8);
    const res = s3.perform();
    expect(res.sumMemberSegments).toBe(208);
    expect(res.teamBaseMult).toBeCloseTo(1.8, 4);
    expect(res.turnScore).toBe(Math.floor(208 * 1.8));

    // 3. 验证「双C位宣言」：爱音换到 2 号位（slot 1）后打出双C位宣言，仍视为 3 号位并触发 LV1 复制 + 爱慕虚荣
    const sDual = new BattleSession({
      enemy: makeCleanEnemy(),
      members: PHASE1_MEMBERS,
      memberLevels: [1, 0, 0, 0, 0],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ANON-DUAL-CENTER'),
    });
    expect(sDual.swapMembers(0, 1).ok).toBe(true); // [tomori(10), anon(4), soyo(8), taki(9), rana(12)]
    pushToBackstage(sDual.state.backstage, createCardInstance(card('token_blank_prep')), 'top', sDual.state.discardPile, 6);
    const dualCenter = createCardInstance(card('mygo_anon_dual_center'));
    const vanity2 = createCardInstance(card('mygo_anon_vanity'));
    sDual.state.hand = [dualCenter, vanity2];
    expect(sDual.playCard(dualCenter.uid).ok).toBe(true);
    pushToBackstage(sDual.state.backstage, createCardInstance(card('token_blank_prep')), 'top', sDual.state.discardPile, 6);
    expect(sDual.playCard(vanity2.uid).ok).toBe(true);
    const dualRes = sDual.perform();
    // 爱音在 2 号位复制相邻较高(tomori=10, soyo=8 => 10)：10 + 10 + 8 + 9 + 12 = 49，爱慕虚荣 +0.8 => 1.8
    expect(dualRes.sumMemberSegments).toBe(49);
    expect(dualRes.teamBaseMult).toBeCloseTo(1.8, 4);
  });

  it('Taki: LV1/LV3 draw per 3 plays, 双踩加速/曲速拉满 double weight, 敲错拍了/别来打扰她, and 6-play left extra trigger', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: PHASE1_MEMBERS,
      memberLevels: [0, 0, 0, 3, 0], // taki LV3 at slot 3, left neighbor is soyo(8) at slot 2
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('TAKI-LV3'),
    });
    pushToBackstage(session.state.backstage, createCardInstance(card('token_blank_prep')), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(card('token_blank_prep')), 'top', session.state.discardPile, 6);
    session.state.drawPile = Array.from({ length: 12 }, () => createCardInstance(card('starter_full_play')));

    const maxBpm = createCardInstance(card('mygo_taki_max_bpm'));
    const allNighter = createCardInstance(card('mygo_taki_all_nighter'));
    const offbeat = createCardInstance(card('mygo_taki_offbeat'));
    const leaveAlone = createCardInstance(card('mygo_taki_leave_her_alone'));
    const fodder = createCardInstance(card('starter_full_play'));
    session.state.hand = [maxBpm, allNighter, offbeat, leaveAlone, fodder];

    // 1. 曲速拉满 -> 本回合每张牌计 2 张（本牌计 2）
    expect(session.playCard(maxBpm.uid).ok).toBe(true);
    expect(session.state.turnCounters.cardsPlayed).toBe(2);

    // 2. 熬夜编曲 -> cardsPlayed 2 -> 4，跨过第 3 张，立希被动抽 1 张！
    const handBefore2 = session.state.hand.length;
    expect(session.playCard(allNighter.uid).ok).toBe(true);
    expect(session.state.turnCounters.cardsPlayed).toBe(4);
    expect(session.state.hand.length).toBe(handBefore2); // -1 +1

    // 3. 敲错拍了 -> 打牌已 >=3，立希左侧（素世 8）+12 -> 20；cardsPlayed 4 -> 6，跨过第 6 张再抽 1！
    expect(session.playCard(offbeat.uid).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[2]!)).toBe(20);
    expect(session.state.turnCounters.cardsPlayed).toBe(6);

    // 4. 别来打扰她 -> 打牌 >=6，立希左侧（素世 20）×2 -> 40；cardsPlayed 6 -> 8
    expect(session.playCard(leaveAlone.uid, { discardHandUid: fodder.uid }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[2]!)).toBe(40);
    expect(session.state.turnCounters.cardsPlayed).toBe(8);

    // 5. 演奏结算：
    // 成员分 4+10+40+9+12 = 75，立希 LV3 让左侧素世(40)额外结算 1 次 => 115
    // 熬夜编曲：floor(8/3)=2 => baseMult = 1.0 + 0.8 = 1.8
    const res = session.perform();
    expect(res.sumMemberSegments).toBe(115);
    expect(res.teamBaseMult).toBeCloseTo(1.8, 4);
  });

  it('Soyo: LV3 indep ×1.3^N on backstage leaves, 红茶蓄力 counter & draw on leave, 温柔提醒, 微笑裂痕, 惊世一跪', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: PHASE1_MEMBERS,
      memberLevels: [0, 0, 3, 0, 0], // soyo LV3
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('SOYO-LV3'),
    });
    for (let i = 0; i < 3; i += 1) {
      pushToBackstage(session.state.backstage, createCardInstance(card('token_blank_prep')), 'top', session.state.discardPile, 6);
    }
    session.state.drawPile = Array.from({ length: 12 }, () => createCardInstance(card('starter_full_play')));

    const teaCharge = createCardInstance(card('mygo_soyo_tea_charge'));
    const crackedSmile = createCardInstance(card('mygo_soyo_cracked_smile'));
    const kneel = createCardInstance(card('mygo_soyo_legendary_kneel'));
    session.state.hand = [teaCharge, crackedSmile, kneel];

    // 1. 红茶蓄力：解放 1 牌入后台，此时 leftCount = 1，红茶蓄力初始 counter = 0
    expect(session.playCard(teaCharge.uid).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe('mygo_soyo_tea_charge');
    expect(session.state.backstage[0]?.counter).toBe(0);

    // 2. 放一张牌在红茶蓄力上面，再打微笑裂痕解放它 -> 红茶蓄力 counter +1 -> 1；leftCount = 2 -> 目标 +12
    pushToBackstage(session.state.backstage, createCardInstance(card('token_blank_prep')), 'top', session.state.discardPile, 6);
    expect(session.playCard(crackedSmile.uid, { memberSlot: 2 }).ok).toBe(true);
    expect(session.state.backstage[0]?.counter).toBe(1);
    expect(getMemberCurrentScore(session.state.members[2]!)).toBe(8 + 12);

    // 3. 惊世一跪：解放后台所有牌（红茶蓄力 + 2 空白筹备 = 3 张）
    // 红茶蓄力离场抽 1（counter=1）+ 惊世一跪解放 3 张抽 3 => 共抽 4 张
    expect(session.playCard(kneel.uid).ok).toBe(true);
    expect(session.state.backstage).toHaveLength(0);
    expect(session.state.hand).toHaveLength(4);
    expect(session.state.turnCounters.backstageLeftCount).toBe(5);

    // 4. 演奏结算：素世 LV3 -> 独立倍率 1.3^5
    const res = session.perform();
    expect(res.teamIndepMultProduct).toBeCloseTo(Math.pow(1.3, 5), 3);
  });

  it('Tomori: LV3 end-of-turn 2 pebbles per retain, pebble leave +3 perm to all, 诗超绊 & 一辈子的宝物 draw', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: PHASE1_MEMBERS,
      memberLevels: [0, 3, 0, 0, 0], // tomori LV3
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('TOMORI-LV3'),
    });
    // 手里保留 1 张保留牌（撕碎的歌词）结束回合 -> LV3 生成 2 颗小石头投入后台
    const torn = createCardInstance(card('mygo_tomori_torn_lyrics'));
    session.state.hand = [torn];
    session.perform();
    expect(session.state.backstage.filter((c) => c.defId === 'token_pebble')).toHaveLength(2);

    // 拍「一辈子的宝物」（需解放 2 牌 -> 先垫 2 张空白筹备在顶部）
    pushToBackstage(session.state.backstage, createCardInstance(card('token_blank_prep')), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(card('token_blank_prep')), 'top', session.state.discardPile, 6);
    session.state.drawPile = Array.from({ length: 10 }, () => createCardInstance(card('starter_full_play')));

    const treasure = createCardInstance(card('mygo_tomori_lifetime_treasure'));
    const utakotoba = createCardInstance(card('mygo_tomori_utakotoba'));
    session.state.hand = [treasure, utakotoba];
    expect(session.playCard(treasure.uid).ok).toBe(true);
    expect(session.state.backstage.filter((c) => c.defId === 'token_pebble')).toHaveLength(2);

    // 诗超绊：消耗全部 2 颗小石头 ->
    // 1) 每颗离场触发高松灯 LV3 全队永久 +3（2 颗 = +6，灯 10 -> 16）
    // 2) 每颗消耗触发一辈子的宝物抽 1 牌（共抽 2 牌）
    // 3) 随后线性倍率 ×(1 + 0.4 * 2) = ×1.8：floor(16 * 1.8) = 28
    expect(session.playCard(utakotoba.uid).ok).toBe(true);
    expect(session.state.backstage.filter((c) => c.defId === 'token_pebble')).toHaveLength(0);
    expect(session.state.hand).toHaveLength(2);
    expect(session.state.members[0]?.permBonus).toBe(6);
    expect(getMemberCurrentScore(session.state.members[1]!)).toBe(28);
  });

  it('Rana: LV3 turn-start lock + 2 parfaits, exhaust counting (舔干净碗底/吉他怪物), free top-deck play & buffet transform', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: PHASE1_MEMBERS,
      memberLevels: [0, 0, 0, 0, 3], // rana LV3
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('RANA-LV3'),
    });
    // 开局要乐奈 LV3 自动随机锁位并生成 2 张抹茶芭菲
    const ranaSlot = session.state.members.find((m) => m.defId === 'member_rana')!;
    expect(ranaSlot.locked).toBe(true);
    const parfaits = session.state.hand.filter((c) => c.defId === 'token_matcha_parfait');
    expect(parfaits).toHaveLength(2);

    // 打出 2 张抹茶芭菲进入消耗堆（D-024 线性 +7 两次：12 -> 19 -> 26）
    expect(session.playCard(parfaits[0]!.uid).ok).toBe(true);
    expect(session.playCard(parfaits[1]!.uid).ok).toBe(true);
    expect(session.state.exhaustPile.filter((c) => c.defId === 'token_matcha_parfait')).toHaveLength(2);
    const scoreAfterParfaits = getMemberCurrentScore(ranaSlot);
    expect(scoreAfterParfaits).toBe(26); // 12 -> 19 -> 26

    // 舔干净碗底：消耗堆 2 张芭菲 -> 乐奈 +10
    const lick = createCardInstance(card('mygo_rana_lick_bowl'));
    const guitarMonster = createCardInstance(card('mygo_rana_guitar_monster'));
    const buffet = createCardInstance(card('mygo_rana_parfait_buffet'));
    const filler = createCardInstance(card('starter_full_play'));
    session.state.hand = [lick, guitarMonster, buffet, filler];
    // 牌库顶放置一张需弃 2 牌的高费卡「王炸破音」——吉他怪物免费打出应跳过前置代价直接生效！
    session.state.drawPile = [createCardInstance(card('red_overdrive_scream'))];

    expect(session.playCard(lick.uid).ok).toBe(true);
    expect(getMemberCurrentScore(ranaSlot)).toBe(36);

    // 吉他怪物：每消耗 2 张抹茶芭菲免费打牌库顶 1 张（跳过弃 2 牌前置代价，将王炸破音消耗并触发 ×3）
    expect(session.playCard(guitarMonster.uid).ok).toBe(true);
    expect(session.state.exhaustPile.some((c) => c.defId === 'red_overdrive_scream')).toBe(true);

    // 抹茶芭菲自助：消耗自身，将手牌其余全部转化为抹茶芭菲
    expect(session.playCard(buffet.uid).ok).toBe(true);
    expect(session.state.hand).toHaveLength(1);
    expect(session.state.hand[0]?.defId).toBe('token_matcha_parfait');
    expect(session.state.exhaustPile.some((c) => c.defId === 'mygo_rana_parfait_buffet')).toBe(true);
  });

  it('covers remaining MyGO starters, LV1 passives, and LV2/LV3 exclusives across all 5 members', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: PHASE1_MEMBERS,
      memberLevels: [1, 1, 1, 1, 1], // 全员 LV1
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('MYGO-LV1-REMAINING'),
    });
    session.state.drawPile = Array.from({ length: 16 }, () => createCardInstance(card('starter_full_play')));

    // 要乐奈 LV1 回合初随机锁位并生成 1 张抹茶芭菲
    expect(session.state.members.find((m) => m.defId === 'member_rana')?.locked).toBe(true);
    expect(session.state.hand.filter((c) => c.defId === 'token_matcha_parfait')).toHaveLength(1);

    // 1. 立希：哈？（弃 1 抽 2）、别偷懒！（抽 2 + 1 紧张）、双踩加速（弃 1 抽 2 且计为 2 张牌）
    const huh = createCardInstance(card('mygo_taki_huh'));
    const noSlack = createCardInstance(card('mygo_taki_no_slacking'));
    const doubleKick = createCardInstance(card('mygo_taki_double_kick'));
    const f1 = createCardInstance(card('starter_full_play'));
    const f2 = createCardInstance(card('starter_full_play'));
    session.state.hand = [huh, noSlack, doubleKick, f1, f2];
    expect(session.playCard(huh.uid, { discardHandUid: f1.uid }).ok).toBe(true);
    expect(session.state.turnCounters.cardsPlayed).toBe(1);
    expect(session.playCard(noSlack.uid).ok).toBe(true);
    expect(session.state.backstage.some((c) => c.defId === 'status_nervous')).toBe(true);
    expect(session.playCard(doubleKick.uid, { discardHandUid: f2.uid }).ok).toBe(true);
    // cardsPlayed: 1 + 1 + 2 = 4（跨越 3 时触发立希 LV1 抽 1）
    expect(session.state.turnCounters.cardsPlayed).toBe(4);

    // 2. 素世：红茶招待（取回后台顶）、温柔提醒（取回 1 再投入 1）、暗中操盘（解放 2 抽 2）、一辈子？才不要（解放 2 -> 独立倍率 ×1.8）
    session.state.backstage = [
      createCardInstance(card('starter_backstage_prep')),
      createCardInstance(card('token_blank_prep')),
      createCardInstance(card('token_blank_prep')),
      createCardInstance(card('token_blank_prep')),
      createCardInstance(card('token_blank_prep')),
    ];
    const teaInvite = createCardInstance(card('mygo_soyo_tea_invite'));
    const reminder = createCardInstance(card('mygo_soyo_gentle_reminder'));
    const puppet = createCardInstance(card('mygo_soyo_puppet_master'));
    const neverLife = createCardInstance(card('mygo_soyo_never_lifetime'));
    const putTarget = createCardInstance(card('starter_full_play'));
    session.state.hand = [teaInvite, reminder, puppet, neverLife, putTarget];

    expect(session.playCard(teaInvite.uid).ok).toBe(true);
    expect(session.state.hand.some((c) => c.defId === 'starter_backstage_prep')).toBe(true);
    expect(session.playCard(reminder.uid, { putBackstageHandUid: putTarget.uid }).ok).toBe(true);
    expect(session.state.backstage[0]?.uid).toBe(putTarget.uid);
    expect(session.playCard(puppet.uid).ok).toBe(true);
    expect(session.playCard(neverLife.uid).ok).toBe(true);

    // 3. 高松灯：捡到小石头（生成 2 小石头）、歌词笔记本（后台每张小石头倍率 +0.5）、撕碎的歌词（消耗全部小石头每张灯 +12）、羽丘的怪人（消耗全部小石头全队 +6）
    const findPebble = createCardInstance(card('mygo_tomori_find_pebble'));
    const notebook = createCardInstance(card('mygo_tomori_lyrics_notebook'));
    const torn = createCardInstance(card('mygo_tomori_torn_lyrics'));
    const weirdo = createCardInstance(card('mygo_tomori_haneoka_weirdo'));
    session.state.hand = [findPebble, notebook, torn, weirdo];
    expect(session.playCard(findPebble.uid).ok).toBe(true);
    expect(session.state.backstage.filter((c) => c.defId === 'token_pebble')).toHaveLength(2);
    // 垫 1 张空白筹备再拍歌词笔记本（免得解放掉小石头）
    pushToBackstage(session.state.backstage, createCardInstance(card('token_blank_prep')), 'top', session.state.discardPile, 6);
    expect(session.playCard(notebook.uid).ok).toBe(true);

    const tomoriBefore = getMemberCurrentScore(session.state.members.find((m) => m.defId === 'member_tomori')!);
    expect(session.playCard(torn.uid).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members.find((m) => m.defId === 'member_tomori')!)).toBe(tomoriBefore + 24);
    expect(session.state.backstage.filter((c) => c.defId === 'token_pebble')).toHaveLength(0);

    // 再塞 2 颗小石头测羽丘的怪人（全队各 +12）
    pushToBackstage(session.state.backstage, createCardInstance(card('token_pebble')), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(card('token_pebble')), 'top', session.state.discardPile, 6);
    const teamSumBefore = session.state.members.reduce((s, m) => s + getMemberCurrentScore(m), 0);
    expect(session.playCard(weirdo.uid).ok).toBe(true);
    const teamSumAfter = session.state.members.reduce((s, m) => s + getMemberCurrentScore(m), 0);
    expect(teamSumAfter).toBe(teamSumBefore + 5 * 12);

    // 4. 要乐奈：猫猫点单（随机弃 1 生成 2 芭菲）、再来一杯！（生成 1 芭菲抽 1）、有趣的女人（抽 2 若含红牌生成 1 芭菲）、猫猫突袭（随机弃 1 免费打牌库顶）
    const order = createCardInstance(card('mygo_rana_order'));
    const anotherCup = createCardInstance(card('mygo_rana_another_cup'));
    const interesting = createCardInstance(card('mygo_rana_interesting_woman'));
    const ambush = createCardInstance(card('mygo_rana_cat_ambush'));
    const discardFodder = createCardInstance(card('starter_full_play'));
    session.state.hand = [order, discardFodder];
    expect(session.playCard(order.uid).ok).toBe(true);
    expect(session.state.hand.filter((c) => c.defId === 'token_matcha_parfait')).toHaveLength(2);

    session.state.hand = [anotherCup, interesting];
    session.state.drawPile = [
      createCardInstance(card('starter_full_play')),
      createCardInstance(card('starter_full_play')),
      createCardInstance(card('starter_full_play')),
    ];
    expect(session.playCard(anotherCup.uid).ok).toBe(true);
    expect(session.state.hand.filter((c) => c.defId === 'token_matcha_parfait')).toHaveLength(1);
    expect(session.playCard(interesting.uid).ok).toBe(true);
    // 抽到 2 张红牌「全力弹奏」，触发生成 1 张抹茶芭菲
    expect(session.state.hand.filter((c) => c.defId === 'token_matcha_parfait')).toHaveLength(2);

    session.state.hand = [ambush, createCardInstance(card('starter_full_play'))];
    session.state.drawPile = [createCardInstance(card('red_full_momentum'))];
    expect(session.playCard(ambush.uid).ok).toBe(true);
    expect(session.state.backstage.some((c) => c.defId === 'status_momentum')).toBe(true);

    // 5. 演奏结算：验证素世 LV1（本回合离场次数 × 0.3）与一辈子？才不要（×1.8）同时生效，且灯 LV1 回合结束按保留牌生 1 颗小石头
    const retainHold = createCardInstance(card('mygo_tomori_torn_lyrics'));
    session.state.hand = [retainHold];
    const leftBeforePerform = session.state.turnCounters.backstageLeftCount;
    expect(leftBeforePerform).toBeGreaterThanOrEqual(8);
    const res = session.perform();
    expect(res.teamIndepMultProduct).toBeCloseTo(1.8, 4);
    expect(res.teamBaseMult).toBeCloseTo(1.0 + leftBeforePerform * 0.3, 3);
    // 回合结束灯 LV1 按手里 1 张保留牌生成 1 颗小石头投入后台
    expect(session.state.backstage.filter((c) => c.defId === 'token_pebble')).toHaveLength(1);
  });
});
