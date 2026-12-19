import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, ENEMY_BY_ID, PHASE1_MEMBERS } from '../src/content/catalog';
import type { CardDef } from '../src/content/types';
import { MultiStreamRng } from '../src/core/rng';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { pushToBackstage } from '../src/game/backstage';
import {
  AFTERGLOW_STATUS_ID,
  countBackstageDistinctColors,
  HARMONY_STATUS_ID,
  INSPIRATION_STATUS_ID,
  STARDUST_CARD_ID,
  STRAWBERRY_CAKE_CARD_ID,
} from '../src/game/card-keywords';
import { getProjectedPerformSummary } from '../src/game/perform-preview';
import { activateBattleQuest, isPurpleInverted } from '../src/game/quest-engine';

function makeBattle(deck: CardDef[] = [], onGoldDelta?: (delta: number) => void, enemyId = 'enemy_act1_bolange') {
  const enemy = { ...ENEMY_BY_ID.get(enemyId)!, targetScore: 9999 };
  const filler = CARD_BY_ID.get('starter_full_play')!;
  const fullDeck = deck.length >= 10 ? deck : [...deck, ...Array.from({ length: 12 - deck.length }, () => filler)];
  return new BattleSession({
    enemy,
    members: PHASE1_MEMBERS,
    memberStars: [1, 1, 1, 1, 1],
    deck: fullDeck,
    onGoldDelta,
    rng: new MultiStreamRng('p3-10a-test-seed'),
  });
}

describe('P3-10a 八色新状态/衍生与进阶关键词引擎（纯逻辑）', () => {
  it('1. 绿状态「余韵」「和声」「灵感」结算与叠层上限', () => {
    const session = makeBattle();
    const afterglow = createCardInstance(CARD_BY_ID.get(AFTERGLOW_STATUS_ID)!, 2);
    const harmony = createCardInstance(CARD_BY_ID.get(HARMONY_STATUS_ID)!, 2);
    const insp1 = createCardInstance(CARD_BY_ID.get(INSPIRATION_STATUS_ID)!, 2);
    const insp2 = createCardInstance(CARD_BY_ID.get(INSPIRATION_STATUS_ID)!, 2);
    pushToBackstage(session.state.backstage, afterglow, 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, harmony, 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, insp1, 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, insp2, 'top', session.state.discardPile, 6);

    // 灵感合并叠层严格封顶 2 层
    const inspSlot = session.state.backstage.find((c) => c.defId === INSPIRATION_STATUS_ID);
    expect(inspSlot?.stacks).toBe(2);

    // 预览与实际演奏一致：余韵 2 层 +0.3 倍率，和声 2 层全队 5 人 × 2 × 2 = +20 基础分
    const preview = getProjectedPerformSummary(session.state);
    expect(preview.baseMult).toBeCloseTo(1.3, 2);
    expect(preview.performFlatBonus).toBe(20);

    const res = session.perform();
    expect(res.teamBaseMult).toBeCloseTo(1.3, 2);
    expect(res.performFlatBonus).toBe(20);

    // 演奏后：余韵消去 1 层（剩 1 层），和声保留 2 层；进入第 2 回合初灵感触发多抽 2 牌（基础 5 + 乐奈芭菲 1 + 灵感 2 = 8 张）并消去
    expect(session.state.backstage.find((c) => c.defId === AFTERGLOW_STATUS_ID)?.stacks).toBe(1);
    expect(session.state.backstage.find((c) => c.defId === HARMONY_STATUS_ID)?.stacks).toBe(2);
    expect(session.state.backstage.find((c) => c.defId === INSPIRATION_STATUS_ID)).toBeUndefined();
    expect(session.state.hand).toHaveLength(8);
  });

  it('2. 灰衍生「星屑」（离场销毁）与「草莓蛋糕」（消耗/+5/战后+3金）', () => {
    let goldEarned = 0;
    const session = makeBattle([], (delta) => {
      goldEarned += delta;
    });
    session.state.targetScore = 10;

    const stardust = createCardInstance(CARD_BY_ID.get(STARDUST_CARD_ID)!);
    const cake = createCardInstance(CARD_BY_ID.get(STRAWBERRY_CAKE_CARD_ID)!);
    session.state.hand.push(stardust, cake);

    expect(session.playCard(stardust.uid).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe(STARDUST_CARD_ID);
    const beforeScore = session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus;
    expect(session.playCard(cake.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus).toBe(beforeScore + 5);
    expect(session.state.exhaustPile.some((c) => c.defId === STRAWBERRY_CAKE_CARD_ID)).toBe(true);
    expect(session.state.battleCounters.postBattleBonusGold).toBe(3);

    const res = session.perform();
    expect(res.victory).toBe(true);
    expect(goldEarned).toBe(3);
  });

  it('3. 【酝酿】在后台每回合末成长，取回后打出兑现（加分/乘算/倍率）', () => {
    const session = makeBattle();
    const brewScoreCard: CardDef = {
      id: 'test_brew_score',
      name: '试音测试',
      color: 'red',
      rarity: 'common',
      text: '1人+5；酝酿+5',
      requiresTarget: true,
      brewSpec: { kind: 'temp_score', perTurn: 5 },
      playEffects: [{ type: 'add_member_temp_score', amount: 5, target: 'selected' }],
    };
    const brewInst = createCardInstance(brewScoreCard);
    pushToBackstage(session.state.backstage, brewInst, 'top', session.state.discardPile, 6);

    session.perform(); // 回合 1 末酝酿 +5
    session.perform(); // 回合 2 末酝酿 +10
    expect(brewInst.brewTurns).toBe(2);
    expect(brewInst.brewBonus).toBe(10);

    // 取回手牌打出应为 5 + 10 = +15
    const idx = session.state.backstage.indexOf(brewInst);
    session.state.backstage.splice(idx, 1);
    session.state.hand.push(brewInst);
    const before = session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus;
    expect(session.playCard(brewInst.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus).toBe(before + 15);
  });

  it('4. 【倒计时 N】每回合末 -1，归 0 后下回合初爆发并离场', () => {
    const session = makeBattle();
    const cdCard: CardDef = {
      id: 'test_countdown_card',
      name: '测试倒计时',
      color: 'blue',
      rarity: 'uncommon',
      text: '倒计时2：抽3，手牌上限+2，独立倍率×1.5',
      initialCountdown: 2,
      cdType: 'burst',
      playEffects: [{ type: 'put_self_backstage', position: 'top' }],
      performEffects: [{ type: 'perform_rule_note', note: '0T 结算后离场' }],
      countdownEffects: [
        { type: 'add_turn_hand_limit', amount: 2 },
        { type: 'draw_cards', count: 3 },
        { type: 'add_turn_indep_mult', amount: 1.5 },
      ],
    };
    const inst = createCardInstance(cdCard);
    session.state.hand.push(inst);
    expect(session.playCard(inst.uid).ok).toBe(true);
    expect(inst.countdown).toBe(2);

    session.perform(); // 回合 1 末 -> countdown = 1
    expect(inst.countdown).toBe(1);
    expect(session.state.backstage.includes(inst)).toBe(true);

    session.perform(); // 回合 2 末 -> countdown = 0 -> 回合 3 初进入 0T 激活态（执行抽3/上限+2/倍率准备），留场至回合 3 演奏结束离场
    expect(inst.countdown).toBe(0);
    expect(session.state.backstage.includes(inst)).toBe(true);
    expect(session.state.handLimit).toBe(12);
    expect(session.state.hand.length).toBe(9); // 基础 5 + 乐奈芭菲 1 + 倒计时抽 3
    expect(session.state.teamIndepMults).toContain(1.5);
    session.perform();
    expect(session.state.backstage.includes(inst)).toBe(false);
    expect(session.state.discardPile.includes(inst)).toBe(true);
  });

  it('5. 【驻场】光环：首红加分、首次取回抽 1、免疫锁位、回合初/末周期效果', () => {
    const session = makeBattle();
    const firstRedSupport: CardDef = {
      id: 'test_support_red',
      name: '失真测',
      color: 'red',
      rarity: 'uncommon',
      text: '驻场：首红+8',
      backstageSupport: true,
      supportAura: { type: 'first_red_bonus_score', amount: 8 },
    };
    const immuneSupport: CardDef = {
      id: 'test_support_immune',
      name: '免锁测',
      color: 'blue',
      rarity: 'signature',
      ownerMemberId: 'member_anon',
      signatureStar: 3,
      text: '驻场：全队+4且免疫锁位',
      backstageSupport: true,
      supportAura: { type: 'turn_start_team_score_and_immune_lock', amount: 4 },
    };
    pushToBackstage(session.state.backstage, createCardInstance(firstRedSupport), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(immuneSupport), 'top', session.state.discardPile, 6);

    // 免疫锁位生效
    session.lockMemberSlot(0);
    expect(session.state.members[0]!.locked).toBe(false);

    // 首红 +8 仅对第一张红牌生效 (全力弹奏 +4)
    const red1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const red2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.hand.push(red1, red2);
    const s0 = session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus;
    session.playCard(red1.uid, { memberSlot: 0 });
    const s1 = session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus;
    expect(s1 - s0).toBe(12); // 4 + 8
    session.playCard(red2.uid, { memberSlot: 0 });
    const s2 = session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus;
    expect(s2 - s1).toBe(4);
  });

  it('6. 【任务】四大终局任务后台驻场追踪、解放不重置、后台达成自动消耗与永久光环', () => {
    const session = makeBattle();

    // A. 五彩斑斓的Live：V6.5 普通彩牌不视作红黄蓝，此处用海铃3★（或紫/白+红/蓝/绿+黄任务）凑 5 色 -> 自动消耗并激活每色 ×1.15
    const red = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const blue = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    const prism = createCardInstance(CARD_BY_ID.get('prism_chord_variation')!);
    const green = createCardInstance(CARD_BY_ID.get(AFTERGLOW_STATUS_ID)!, 1);
    pushToBackstage(session.state.backstage, red, 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, blue, 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, prism, 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, green, 'top', session.state.discardPile, 6);
    expect(countBackstageDistinctColors(session.state.backstage)).toBe(4);
    const colorQuestCard = createCardInstance(CARD_BY_ID.get('quest_card_colorful_live')!);
    session.state.hand.push(colorQuestCard);
    expect(session.playCard(colorQuestCard.uid).ok).toBe(true);
    expect(session.state.quests.find((q) => q.id === 'quest_colorful_live')?.completed).toBe(true);
    expect(session.state.backstage.some((c) => c.uid === colorQuestCard.uid)).toBe(false);
    expect(session.state.exhaustPile.some((c) => c.uid === colorQuestCard.uid)).toBe(true);
    // 移出 blue 垫牌以预留后台 6 格空间容纳后续 3 张不同紫状态
    const blueIdx = session.state.backstage.findIndex((c) => c.uid === blue.uid);
    if (blueIdx >= 0) session.state.backstage.splice(blueIdx, 1);

    // B. 吉他英雄之路：打出入后台 -> 单人叠加至 35 分 -> 后台达成自动消耗，演奏时 >30 分角色额外 ×1.5
    const heroCard = createCardInstance(CARD_BY_ID.get('quest_card_guitar_hero')!);
    session.state.hand.push(heroCard);
    expect(session.playCard(heroCard.uid).ok).toBe(true);
    expect(session.state.backstage.some((c) => c.uid === heroCard.uid)).toBe(true);
    expect(session.state.quests.find((q) => q.id === 'quest_guitar_hero')?.completed).toBe(false);
    session.state.members[0]!.tempBonus = 31; // 5 + 31 = 36 >= 35
    const qHeroAfter = activateBattleQuest(session.state, 'quest_guitar_hero');
    expect(qHeroAfter.completed).toBe(true);
    expect(session.state.exhaustPile.some((c) => c.uid === heroCard.uid)).toBe(true);

    // C. 向世界竖起中指：打出入后台 -> 累计 6 紫牌 -> 自动消耗，紧张/破音/走神全部翻转为等额增益
    const purpleCard = createCardInstance(CARD_BY_ID.get('quest_card_middle_finger')!);
    session.state.hand.push(purpleCard);
    expect(session.playCard(purpleCard.uid).ok).toBe(true);
    expect(session.state.backstage.some((c) => c.uid === purpleCard.uid)).toBe(true);
    expect(session.state.quests.find((q) => q.id === 'quest_middle_finger')?.completed).toBe(false);
    const pressure: CardDef = {
      id: 'test_add_purple',
      name: '生成紫牌',
      color: 'blue',
      rarity: 'common',
      text: '生2紧张',
      playEffects: [{ type: 'add_status_backstage', statusId: 'status_nervous', statusName: '紧张', stacks: 2 }],
    };
    for (let i = 0; i < 3; i += 1) {
      const c = createCardInstance(pressure);
      session.state.hand.push(c);
      session.playCard(c.uid);
    }
    expect(isPurpleInverted(session.state)).toBe(true);
    expect(session.state.exhaustPile.some((c) => c.uid === purpleCard.uid)).toBe(true);

    // 塞入破音与走神，验证全部反转成正增益
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('status_off_pitch')!, 1), 'bottom', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('status_distracted')!, 1), 'bottom', session.state.discardPile, 6);
    const p1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.hand.push(p1);
    session.playCard(p1.uid, { memberSlot: 1 });
    expect(session.state.handLimit).toBe(10); // 走神不再改写手牌上限

    const res = session.perform();
    // 6 层紧张反转 = +48 基础分 (6×8)，1 层破音反转 = +0.15 倍率，1 层余韵 = +0.15 倍率，任务五彩(当前后台4色) = ×1.15^4
    expect(res.enemyPenalty).toBe(0);
    expect(res.performFlatBonus).toBeGreaterThanOrEqual(48);
    expect(res.teamBaseMult).toBeCloseTo(1.3, 2);
    expect(res.teamIndepMultProduct).toBeCloseTo(Math.pow(1.15, 4), 2);
    // 进入第 2 回合后，极速节拍(+1) + 1 层走神反转(+1) = 共抽 7 张，且不随机弃牌
    expect(session.state.hand).toHaveLength(7);
    // 1 号位 36 分触发吉他英雄 ×1.5 -> 54 分
    expect(res.steps.find((s) => s.sourceId === session.state.members[0]!.defId)?.deltaScore).toBe(54);
  });
});
