import { describe, expect, it } from 'vitest';
import {
  AVEMUJICA_MEMBERS,
  buildStarterDeck,
  CARD_BY_ID,
  ENEMY_BY_ID,
  GBC_MEMBERS,
  MEMBER_BY_ID,
  MYGO_MEMBERS,
} from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { getCardDisplayInfo, getProjectedPerformSummary } from '../src/game/card-preview';
import { flipMemberToMask } from '../src/game/member-passives-flip';
import { getMemberCurrentScore } from '../src/game/scoring';
import { renderBackstagePanel } from '../src/ui/backstage-panel';
import { renderBattleRelicBar } from '../src/ui/battle-hud';
import { KEYWORD_GLOSSARY } from '../src/ui/glossary';

function makeCleanEnemy(targetScore = 99999) {
  return { ...ENEMY_BY_ID.get('enemy_act1_nyanpasu')!, traitId: undefined, targetScore };
}

describe('P3-12c-2 倒计时/任务边界修正 + 河原木桃香 & 祐天寺若麦重制', () => {
  it('① 4张【任务】卡删驻场、仅后台计进度，允许复数同名任务完成并叠加光环', () => {
    const questIds = [
      'quest_card_guitar_hero',
      'quest_card_speed_beat',
      'quest_card_colorful_live',
      'quest_card_middle_finger',
    ];
    for (const id of questIds) {
      const def = CARD_BY_ID.get(id)!;
      expect(def.backstageSupport).toBeFalsy();
      expect(def.text).not.toContain('驻场');
      expect(def.keywords ?? []).not.toContain('驻场');
    }
    expect(KEYWORD_GLOSSARY['任务']).toContain('仅在后台区');

    // A. 极速节拍挑战：入后台前先打出的牌不计入；同名两张同时在后台均达成后每回合 +2 抽牌（门槛 6 牌）
    const sSpeed = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312C2-QUEST-SPEED'),
    });
    sSpeed.state.drawPile = Array.from({ length: 20 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    const pre1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const pre2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const qSpeed1 = createCardInstance(CARD_BY_ID.get('quest_card_speed_beat')!);
    const qSpeed2 = createCardInstance(CARD_BY_ID.get('quest_card_speed_beat')!);
    sSpeed.state.hand = [pre1, pre2, qSpeed1, qSpeed2];
    expect(sSpeed.playCard(pre1.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(sSpeed.playCard(pre2.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(sSpeed.playCard(qSpeed1.uid).ok).toBe(true); // 第1张入后台（计数 1/6）
    expect(sSpeed.playCard(qSpeed2.uid).ok).toBe(true); // 第2张入后台（第1张=2/6, 第2张=1/6）
    expect(qSpeed1.counter).toBe(2);
    expect(qSpeed2.counter).toBe(1);

    for (let i = 0; i < 4; i += 1) {
      const f = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
      sSpeed.state.hand.push(f);
      expect(sSpeed.playCard(f.uid, { memberSlot: 0 }).ok).toBe(true);
    }
    // qSpeed1 达 6/6 自动消耗，qSpeed2 尚为 5/6 留在后台
    expect(sSpeed.state.backstage.some((c) => c.uid === qSpeed1.uid)).toBe(false);
    expect(sSpeed.state.exhaustPile.some((c) => c.uid === qSpeed1.uid)).toBe(true);
    expect(sSpeed.state.backstage.some((c) => c.uid === qSpeed2.uid)).toBe(true);
    expect(qSpeed2.counter).toBe(5);

    // 再打 1 张，qSpeed2 也达成 6/6 消耗！
    const last = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    sSpeed.state.hand.push(last);
    expect(sSpeed.playCard(last.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(sSpeed.state.exhaustPile.some((c) => c.uid === qSpeed2.uid)).toBe(true);
    expect(sSpeed.state.quests.find((q) => q.id === 'quest_speed_beat')?.completedCount).toBe(2);

    sSpeed.perform(); // 进入第 2 回合，基础 5 + 双极速节拍 2 = 7 张手牌（含乐奈芭菲则 8 张）
    expect(sSpeed.state.hand).toHaveLength(7);

    // B. 吉他英雄之路 & 五彩斑斓的Live：复数同名完成叠加（×1.5^2 = ×2.25，×1.35^2 = ×1.8225）
    const sStack = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312C2-QUEST-STACK'),
    });
    // 上回合未放吉他英雄时成员曾到 35，但回合结束清零后下回合放入不应直接完成
    sStack.state.members[0]!.tempBonus = 31;
    sStack.perform(); // Turn 1 -> Turn 2, tempBonus 清零
    const gh1 = createCardInstance(CARD_BY_ID.get('quest_card_guitar_hero')!);
    const gh2 = createCardInstance(CARD_BY_ID.get('quest_card_guitar_hero')!);
    sStack.state.hand.push(gh1, gh2);
    expect(sStack.playCard(gh1.uid).ok).toBe(true);
    expect(sStack.playCard(gh2.uid).ok).toBe(true);
    expect(sStack.state.quests.find((q) => q.id === 'quest_guitar_hero')?.completed).toBe(false);

    // 本回合使 1 号位爱音叠加到 35，两张同名吉他英雄同时完成！
    sStack.state.members[0]!.tempBonus = 30;
    const boost = createCardInstance(CARD_BY_ID.get('starter_full_play')!); // +4 -> 39 >= 35
    sStack.state.hand.push(boost);
    expect(sStack.playCard(boost.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(sStack.state.quests.find((q) => q.id === 'quest_guitar_hero')?.completedCount).toBe(2);

    // V6.5：prism_chorus_cue 已转为 red，此处改用真彩卡 prism_chord_variation 凑齐红/蓝/彩/白/黄 5 色
    pushToBackstage(sStack.state.backstage, createCardInstance(CARD_BY_ID.get('starter_full_play')!), 'top', sStack.state.discardPile, 6);
    pushToBackstage(sStack.state.backstage, createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!), 'top', sStack.state.discardPile, 6);
    pushToBackstage(sStack.state.backstage, createCardInstance(CARD_BY_ID.get('prism_chord_variation')!), 'top', sStack.state.discardPile, 6);
    pushToBackstage(sStack.state.backstage, createCardInstance(CARD_BY_ID.get('token_stardust')!), 'top', sStack.state.discardPile, 6);
    const cl1 = createCardInstance(CARD_BY_ID.get('quest_card_colorful_live')!);
    const cl2 = createCardInstance(CARD_BY_ID.get('quest_card_colorful_live')!);
    sStack.state.hand.push(cl1, cl2);
    expect(sStack.playCard(cl1.uid).ok).toBe(true);
    expect(sStack.playCard(cl2.uid).ok).toBe(true);
    expect(sStack.state.quests.find((q) => q.id === 'quest_colorful_live')?.completedCount).toBe(2);

    const perf = sStack.perform();
    expect(perf.teamIndepMultProduct).toBeCloseTo(Math.pow(1.15, 8), 2);
    const anonStep = perf.steps.find((st) => st.block === 'members' && st.sourceId === 'member_anon');
    expect(anonStep?.deltaScore).toBe(87);
  });

  it('② 地下试音带/压箱底Solo 补投入后台、压轴倒数/武道馆改倒计时2、海老冢智3★剥离倒计时', () => {
    const s = new BattleSession({
      enemy: makeCleanEnemy(),
      members: GBC_MEMBERS,
      memberStars: [3, 3, 3, 3, 3],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312C2-CARDS-FIX'),
    });
    s.state.drawPile = Array.from({ length: 20 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));

    // 地下试音带 & 压箱底Solo：打出后进入后台；后台满 6 格时禁止打出
    const demo = createCardInstance(CARD_BY_ID.get('red_underground_demo')!);
    const solo = createCardInstance(CARD_BY_ID.get('red_trump_solo')!);
    s.state.hand = [demo, solo];
    expect(s.playCard(demo.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s.playCard(solo.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s.state.backstage.some((c) => c.uid === demo.uid)).toBe(true);
    expect(s.state.backstage.some((c) => c.uid === solo.uid)).toBe(true);

    // V6.5 精简单条件：地下试音带(仅弃牌 +3) & 压箱底Solo(仅消耗 +0.15) — 栈顶垫 1 张空白筹备以免解放掉 solo
    s.state.backstage.unshift(createCardInstance(CARD_BY_ID.get('token_blank_prep')!));
    expect(demo.brewBonus ?? 0).toBe(0);
    const exCard = createCardInstance(CARD_BY_ID.get('starter_backstage_organize')!);
    const strike = createCardInstance(CARD_BY_ID.get('starter_full_strike')!);
    const fodder = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s.state.hand.push(exCard, strike, fodder);
    expect(s.playCard(exCard.uid).ok).toBe(true); // 解放不触发地下试音带；消耗触发 solo +0.15
    expect(solo.brewBonus).toBeCloseTo(0.15, 4);
    expect(demo.brewBonus ?? 0).toBe(0);
    expect(s.playCard(strike.uid, { memberSlot: 0, discardHandUid: fodder.uid }).ok).toBe(true); // 弃牌触发 demo +3
    expect(demo.brewBonus).toBe(3);
    s.state.backstage = s.state.backstage.filter((c) => c.uid !== demo.uid);
    s.state.hand.push(demo);
    const beforeDemo = getMemberCurrentScore(s.state.members[0]!);
    expect(s.playCard(demo.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(getMemberCurrentScore(s.state.members[0]!)).toBe(beforeDemo + 9); // base 6 + brew 3
    expect(demo.brewBonus).toBe(3);

    // 后台满 6 格时，地下试音带不能打出
    while (s.state.backstage.length < 6) {
      pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', s.state.discardPile, 6);
    }
    const demoFull = createCardInstance(CARD_BY_ID.get('red_underground_demo')!);
    s.state.hand = [demoFull];
    expect(s.canPlayCard(demoFull.uid, { memberSlot: 0 }).ok).toBe(false);

    // 压轴倒数 & 武道馆之梦：均改为倒计时 2（×1.65 / 全队+15 & ×1.5）
    s.state.backstage = [
      createCardInstance(CARD_BY_ID.get('token_blank_prep')!),
      createCardInstance(CARD_BY_ID.get('token_blank_prep')!),
      createCardInstance(CARD_BY_ID.get('token_blank_prep')!),
    ];
    const finale = createCardInstance(CARD_BY_ID.get('yellow_finale_countdown')!);
    const budokan = createCardInstance(CARD_BY_ID.get('prism_budokan_dream')!);
    expect(finale.initialCountdown).toBe(3);
    expect(budokan.initialCountdown).toBe(3);
    const prepMid = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    s.state.hand = [budokan, prepMid, finale];
    expect(s.playCard(budokan.uid).ok).toBe(true); // 消 2，余 1，剩 3T
    expect(s.playCard(prepMid.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s.playCard(finale.uid).ok).toBe(true); // 解放 1 -> 每回合每打3牌，budokan 3->2!
    expect(budokan.countdown).toBe(2);
    s.perform(); // T1->T2: finale 3->2, budokan 2->1
    expect(finale.countdown).toBe(2);
    expect(budokan.countdown).toBe(1);
    s.perform(); // T2->T3: finale 2->1, budokan 1->0 -> 0T 激活态
    expect(budokan.countdown).toBe(0);
    const budPerf = s.perform(); // T3 演奏：武道馆 0T 纯 ×1.5（无 +25 基本分）并离场；T3->T4 finale 1->0
    expect(budPerf.teamIndepMultProduct).toBeCloseTo(1.5, 4);
    expect(budPerf.performFlatBonus).toBe(0);
    expect(finale.countdown).toBe(0);
    expect(s.state.backstage.some((c) => c.uid === budokan.uid)).toBe(false);
    const cdPerf = s.perform(); // T4 演奏：压轴倒数 0T ×1.8 并离场
    expect(cdPerf.teamIndepMultProduct).toBeCloseTo(1.8, 4);
    expect(s.state.backstage.some((c) => c.uid === finale.uid)).toBe(false);

    // 海老冢智 3★【零冗余独奏】：剥离倒计时，弃1后手牌≤2抽1，手牌=3不抽
    const tomo = s.state.members.find((m) => m.defId === 'member_tomo')!;
    const sigTomo3 = createCardInstance(CARD_BY_ID.get('sig_tomo_3')!);
    expect(sigTomo3.initialCountdown).toBeUndefined();
    const f1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const f2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const f3 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s.state.hand = [sigTomo3, f1, f2, f3]; // 打出 sigTomo3 并弃 f1 -> 剩 2 张（<=2），距 7 少 5 -> +30 并抽 1 张 -> 手牌 3 张
    const tomoBefore = getMemberCurrentScore(tomo);
    expect(s.playCard(sigTomo3.uid, { discardHandUid: f1.uid }).ok).toBe(true);
    expect(getMemberCurrentScore(tomo)).toBe(tomoBefore + 30);
    expect(s.state.hand).toHaveLength(3);
    expect(s.state.backstage.some((c) => c.uid === sigTomo3.uid)).toBe(false);

    // 若弃后手牌为 3 张（>2），则不触发抽 1
    const sigTomo3b = createCardInstance(CARD_BY_ID.get('sig_tomo_3')!);
    s.state.hand.push(sigTomo3b, createCardInstance(CARD_BY_ID.get('starter_full_play')!)); // 共 5 张，打出并弃 1 -> 剩 3 张
    const discUid = s.state.hand[0]!.uid;
    expect(s.playCard(sigTomo3b.uid, { discardHandUid: discUid }).ok).toBe(true);
    expect(s.state.hand).toHaveLength(3);
  });

  it('③ 河原木桃香重制：1★/2★/3★ 纯自身弃牌加分(+6/+10/+15)，招牌卡弃全其他手牌加自身并抽1，3★再自身×1.35', () => {
    const makeMomoka = (star: 1 | 2 | 3) =>
      new BattleSession({
        enemy: makeCleanEnemy(),
        members: [
          MEMBER_BY_ID.get('member_momoka')!,
          MEMBER_BY_ID.get('member_nina')!,
          ...MYGO_MEMBERS.slice(0, 3),
        ],
        memberStars: [star, star, 1, 1, 1],
        deck: buildStarterDeck(),
        rng: new MultiStreamRng(`P312C2-MOMOKA-${star}`),
      });

    // 1★：被动 +6，招牌 +4 = +10/张（仅桃香自己，不加队友）
    const s1 = makeMomoka(1);
    s1.state.drawPile = Array.from({ length: 12 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    const m1 = s1.state.members[0]!;
    const n1 = s1.state.members[1]!;
    const sig1 = createCardInstance(CARD_BY_ID.get('sig_momoka_1')!);
    const a1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const a2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s1.state.hand = [sig1, a1, a2];
    expect(s1.playCard(sig1.uid).ok).toBe(true);
    expect(getMemberCurrentScore(m1)).toBe(9 + 2 * (6 + 4)); // 29
    expect(getMemberCurrentScore(n1)).toBe(9);
    expect(s1.state.hand).toHaveLength(2); // 抽回 2 张，且 sig1 最后进弃牌堆不被自己抽回
    expect(s1.state.discardPile.some((c) => c.uid === sig1.uid)).toBe(true);

    // 3★：被动 +15，招牌 +7 = +22/张，然后自身 ×1.35（纯个人乘算，全队独立倍率保持 1）
    const s3 = makeMomoka(3);
    s3.state.drawPile = Array.from({ length: 12 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    const m3 = s3.state.members[0]!;
    const n3 = s3.state.members[1]!;
    const sig3 = createCardInstance(CARD_BY_ID.get('sig_momoka_3')!);
    const b1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const b2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s3.state.hand = [sig3, b1, b2];
    expect(s3.playCard(sig3.uid).ok).toBe(true);
    // 3★：V6.5 桃香招牌卡自身实时 ×1.8 -> floor(53 * 1.8) = 95
    expect(getMemberCurrentScore(m3)).toBe(Math.floor((9 + 2 * (15 + 7)) * 1.8)); // floor(53 * 1.8) = 95
    expect(getMemberCurrentScore(n3)).toBe(9);
    expect(s3.state.teamIndepMults).toHaveLength(0);
    expect(s3.state.pendingMemberMultPops).toEqual([{ memberDefId: 'member_momoka', factor: 1.8 }]);
  });

  it('④ 祐天寺若麦重制：表态 +4/+6/+9 单回合弃3翻面，里Amoris每弃1固定吸左(含1号位吸5号位、至少留1)并实时连乘，招牌纯个人倍率', () => {
    const members = [
      MEMBER_BY_ID.get('member_nyamu')!, // slot 0 (1号位，左侧固定取 slot 4 = 5号位)
      MEMBER_BY_ID.get('member_anon')!,
      MEMBER_BY_ID.get('member_taki')!,
      MEMBER_BY_ID.get('member_soyo')!,
      MEMBER_BY_ID.get('member_tomori')!, // slot 4 (5号位，基础 9)
    ];

    // 1★ 验证：1号位若麦表态每弃 +4，第3弃翻面；里态吸取5号位 25% 并实时 ×1.15
    const s1 = new BattleSession({
      enemy: makeCleanEnemy(),
      members,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312C2-NYAMU-1'),
    });
    const nyamu1 = s1.state.members[0]!;
    const tomori5 = s1.state.members[4]!;
    const brute = createCardInstance(CARD_BY_ID.get('red_brute_force')!); // 弃2
    const sig1 = createCardInstance(CARD_BY_ID.get('sig_nyamu_1')!); // 弃1，自身 ×1.8
    const f1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const f2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const f3 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const f4 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s1.state.hand = [brute, sig1, f1, f2, f3, f4];

    // 打 brute 给 2 号位爱音：弃 2 -> 若麦表态 +4+4 = 15，翻面进度 2/3
    expect(s1.playCard(brute.uid, { memberSlot: 1, preCostDiscardUids: [f1.uid, f2.uid] }).ok).toBe(true);
    expect(nyamu1.flipped).toBeFalsy();
    expect(nyamu1.flipProgress).toBe(2);
    expect(getMemberCurrentScore(nyamu1)).toBe(7 + 8); // 15

    // V6.5 打【流量密码】1★（弃1，自身实时 ×2.0）：floor(19*2.0) = 38
    s1.state.pendingMemberMultPops = [];
    expect(s1.playCard(sig1.uid, { discardHandUid: f3.uid }).ok).toBe(true);
    expect(nyamu1.flipped).toBe(true);
    expect(getMemberCurrentScore(nyamu1)).toBe(38);
    expect(s1.state.pendingMemberMultPops).toEqual([
      { memberDefId: 'member_nyamu', factor: 2.0 },
    ]);

    // 再触发一次弃 1（Amoris 从 5 号位灯(9分) 吸取 2 -> 灯剩7，若麦 38+2=40 -> 实时 ×1.15 = 46）
    const strike1 = createCardInstance(CARD_BY_ID.get('starter_full_strike')!);
    s1.state.hand.push(strike1);
    s1.state.pendingMemberMultPops = [];
    expect(s1.playCard(strike1.uid, { memberSlot: 1, discardHandUid: f4.uid }).ok).toBe(true);
    expect(getMemberCurrentScore(tomori5)).toBe(7);
    expect(getMemberCurrentScore(nyamu1)).toBe(46);

    // 边界测试：目标仅剩 2 分（吸取下取整 0 → 至少吸 1、目标留 1），目标仅剩 1 分时不吸（保持 1 分）
    tomori5.tempBonus = 1 - tomori5.baseScore + 1; // 当前 2 分
    const extraStrike = createCardInstance(CARD_BY_ID.get('starter_full_strike')!);
    const fd1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const fd2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s1.state.hand = [extraStrike, fd1, fd2];
    expect(s1.playCard(extraStrike.uid, { memberSlot: 1, discardHandUid: fd1.uid }).ok).toBe(true);
    expect(getMemberCurrentScore(tomori5)).toBe(1); // 从 2 吸走至少 1，留 1
    expect(s1.playCard(sig1.uid, { discardHandUid: fd2.uid }).ok).toBe(false); // sig1 已打出不在手牌，验证非法

    // 再测试 3★ 表态 +9、里态吸 35% + 实时 ×1.25、招牌【撕毁假面】弃1 ×2.5，且 1 分目标不被吸破 1 分
    const s3 = new BattleSession({
      enemy: makeCleanEnemy(),
      members: AVEMUJICA_MEMBERS,
      memberStars: [3, 3, 3, 3, 3], // 若麦在 slot 4，左侧固定取 slot 3 海铃(base 6)
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312C2-NYAMU-3'),
    });
    const umiri = s3.state.members[3]!;
    const nyamu3 = s3.state.members[4]!;
    flipMemberToMask(s3.state, 'member_nyamu');
    umiri.tempBonus = 1 - umiri.baseScore; // 降至 1 分边界
    const sig3 = createCardInstance(CARD_BY_ID.get('sig_nyamu_3')!);
    const d1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s3.state.hand = [sig3, d1];
    s3.state.pendingMemberMultPops = [];
    expect(s3.playCard(sig3.uid, { discardHandUid: d1.uid }).ok).toBe(true);
    expect(getMemberCurrentScore(umiri)).toBe(1); // 目标至少留 1
    // V6.5 若麦基础7：第1弃 ×1.25 = floor(8.75)=8；招牌 ×3.2 = floor(25.6) = 25
    expect(getMemberCurrentScore(nyamu3)).toBe(25);
    expect(s3.state.pendingMemberMultPops).toEqual([
      { memberDefId: 'member_nyamu', factor: 1.25 },
      { memberDefId: 'member_nyamu', factor: 3.2 },
    ]);

    // 动态卡面预览检查：sig_nyamu_3 显示 ×3.2，sig_momoka_3 显示 +7 与 ×1.8
    expect(getCardDisplayInfo(s3.state, createCardInstance(CARD_BY_ID.get('sig_nyamu_3')!)).dynamicText).toContain('×3.2');
    expect(getCardDisplayInfo(s3.state, createCardInstance(CARD_BY_ID.get('sig_momoka_3')!)).dynamicText).toContain('×1.8');
    expect(getProjectedPerformSummary(s3.state).sumMembers).toBeGreaterThan(0);
  });

  it('⑤ UI 渲染同步：HUD 任务胶囊与后台挂袋分别展示同名叠加次数与各自进度', () => {
    const s = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312C2-UI-QUEST'),
    });
    const q1 = createCardInstance(CARD_BY_ID.get('quest_card_middle_finger')!);
    const q2 = createCardInstance(CARD_BY_ID.get('quest_card_middle_finger')!);
    s.state.hand = [q1, q2];
    expect(s.playCard(q1.uid).ok).toBe(true);
    pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('status_nervous')!, 3), 'bottom', s.state.discardPile, 6);
    // 生成 2 张紫牌 -> q1 为 2/6
    const ob = createCardInstance(CARD_BY_ID.get('red_emotional_outburst')!);
    const ob2 = createCardInstance(CARD_BY_ID.get('red_emotional_outburst')!);
    s.state.hand.push(ob, ob2);
    expect(s.playCard(ob.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s.playCard(ob2.uid, { memberSlot: 0 }).ok).toBe(true);
    // 再把第 2 张同名任务打入后台（此时 q1=2/6, q2=0/6）
    expect(s.playCard(q2.uid).ok).toBe(true);
    expect(q1.counter).toBe(2);
    expect(q2.counter).toBe(0);

    const hudBar = { innerHTML: '' } as unknown as HTMLElement;
    renderBattleRelicBar(hudBar, s.state);
    expect(hudBar.innerHTML).toContain('2/6');

    const bsEl = {
      innerHTML: '',
      classList: { toggle: () => {} },
      querySelectorAll: () => [],
    } as unknown as HTMLElement;
    renderBackstagePanel(bsEl, s.state, { evictionPreview: null }, { show() {}, hide() {} } as never);
    expect(bsEl.innerHTML).toContain('⚑ 2/6');
    expect(bsEl.innerHTML).toContain('⚑ 0/6');
  });

  it('⑥ 虹夏 2★ 与 RUPA 倒计时同时清空多张后台紫牌时安全不越界', () => {
    const s = new BattleSession({
      enemy: makeCleanEnemy(),
      members: [
        MEMBER_BY_ID.get('member_nijika')!,
        MEMBER_BY_ID.get('member_rupa')!,
        ...MYGO_MEMBERS.slice(0, 3),
      ],
      memberStars: [2, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312C2-CLEAR-PURPLE-SAFE'),
    });
    pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('status_nervous')!, 1), 'bottom', s.state.discardPile, 6);
    pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('status_off_pitch')!, 1), 'bottom', s.state.discardPile, 6);
    pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', s.state.discardPile, 6);
    const sigRupa = createCardInstance(CARD_BY_ID.get('sig_rupa_1')!);
    s.state.hand.push(sigRupa);
    expect(s.playCard(sigRupa.uid).ok).toBe(true);
    // 回合 1->2 倒计时 2->1，回合 2->3 倒计时 1->0，回合 3 初触发清紫（含 虹夏2★ 同步清紫回调）
    s.perform();
    expect(() => s.perform()).not.toThrow();
    expect(s.state.backstage.some((c) => c.color === 'purple')).toBe(false);
  });
});
