import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, ENEMY_BY_ID, PHASE1_MEMBERS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { pushToBackstage } from '../src/game/backstage';
import { getBackstageTriggerPreview, getCardDisplayInfo } from '../src/game/card-preview';
import { buildCardTooltipData } from '../src/ui/glossary';

function makeSession(seed = 'p3-10b-seed') {
  const enemy = { ...ENEMY_BY_ID.get('enemy_act1_bolange')!, targetScore: 9999 };
  const filler = CARD_BY_ID.get('starter_full_play')!;
  return new BattleSession({
    enemy,
    members: PHASE1_MEMBERS,
    memberStars: [1, 1, 1, 1, 1],
    deck: Array.from({ length: 12 }, () => filler),
    rng: new MultiStreamRng(seed),
  });
}

describe('P3-10b 26 张 [Exp] 拓展通用卡池与倒计时/酝酿/任务联动', () => {
  it('1. 情绪失控 / 越吵越嗨 / 燃尽安可 / 破音失真潮 / 彩虹灯阵 / 黑胶典藏版 全部正常结算', () => {
    const session = makeSession('exp-batch-1');
    const outburst = createCardInstance(CARD_BY_ID.get('red_emotional_outburst')!);
    const louder = createCardInstance(CARD_BY_ID.get('red_louder_fight')!);
    const wave = createCardInstance(CARD_BY_ID.get('yellow_distortion_wave')!);
    const rainbow = createCardInstance(CARD_BY_ID.get('yellow_rainbow_lights')!);
    const vinyl = createCardInstance(CARD_BY_ID.get('yellow_vinyl_collector')!);
    const encore = createCardInstance(CARD_BY_ID.get('red_burnout_encore')!);
    const improv = createCardInstance(CARD_BY_ID.get('prism_improv_mod')!);
    session.state.hand = [outburst, louder, wave, rainbow, vinyl, encore, improv];

    // 情绪失控：生 1 紧张 + 1 人 +16
    const s0 = session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus;
    expect(session.playCard(outburst.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus).toBe(s0 + 16);
    expect(session.state.backstage.some((c) => c.defId === 'status_nervous')).toBe(true);

    // 破音失真潮：生 2 破音 + 本牌入后台（×1.25）
    expect(session.playCard(wave.uid).ok).toBe(true);
    expect(session.state.backstage.some((c) => c.defId === 'status_off_pitch' && c.stacks === 2)).toBe(true);

    // 越吵越嗨：V6.5 后台 3 层紫牌（1 层紧张 + 2 层破音）-> 全队 +6
    const s1 = session.state.members[1]!.baseScore + session.state.members[1]!.tempBonus;
    expect(session.playCard(louder.uid).ok).toBe(true);
    expect(session.state.members[1]!.baseScore + session.state.members[1]!.tempBonus).toBe(s1 + 6);

    // 即兴变调（彩）生 1 和声入后台，随后燃尽安可消耗后台绿牌（和声 ×1）使全队角色实时 ×1.15
    expect(session.playCard(improv.uid).ok).toBe(true);
    expect(session.state.backstage.some((c) => c.defId === 'status_harmony')).toBe(true);
    const m0BeforeEncore = session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus;
    expect(session.playCard(encore.uid).ok).toBe(true);
    expect(session.state.members[0]!.baseScore + session.state.members[0]!.tempBonus).toBe(Math.floor(m0BeforeEncore * 1.15));
    expect(session.state.backstage.some((c) => c.defId === 'status_harmony')).toBe(false);

    // 黑胶典藏版（消耗后台 2 入驻）+ 彩虹灯阵（后台放 2 张带工艺卡验证 ×1.15^2）
    const crafted1 = createCardInstance(CARD_BY_ID.get('token_stardust')!);
    crafted1.craft = 'foil';
    const crafted2 = createCardInstance(CARD_BY_ID.get('token_pebble')!);
    crafted2.craft = 'full_art';
    pushToBackstage(session.state.backstage, crafted1, 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, crafted2, 'top', session.state.discardPile, 6);
    expect(session.playCard(vinyl.uid).ok).toBe(true);
    expect(session.playCard(rainbow.uid).ok).toBe(true);
    const res = session.perform();
    // 破音失真潮 ×1.25、黑胶典藏版 2 张工艺牌 ×1.2^2
    expect(res.teamIndepMultProduct).toBeGreaterThan(1.4);
  });

  it('2. 地下试音带 / 压箱底Solo / 绝版母带【酝酿】动态预览、Tooltip 与出牌兑现', () => {
    const session = makeSession('exp-brew');
    const demo = createCardInstance(CARD_BY_ID.get('red_underground_demo')!);
    const solo = createCardInstance(CARD_BY_ID.get('red_trump_solo')!);
    const master = createCardInstance(CARD_BY_ID.get('yellow_rare_master_tape')!);
    pushToBackstage(session.state.backstage, demo, 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, solo, 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, master, 'top', session.state.discardPile, 6);

    // V6.5：条件即刻触发酝酿（无事件不成长），取回后按触发次累加
    session.perform();
    expect(demo.brewBonus ?? 0).toBe(0);
    expect(solo.brewBonus ?? 0).toBe(0);
    expect(master.brewBonus ?? 0).toBe(0);

    // 主动触发弃置/消耗/黄牌验证即刻成长
    const strike = createCardInstance(CARD_BY_ID.get('starter_full_strike')!);
    const f1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.hand.push(strike, f1);
    expect(session.playCard(strike.uid, { memberSlot: 0, discardHandUid: f1.uid }).ok).toBe(true);
    expect(demo.brewBonus).toBe(3);

    expect(getBackstageTriggerPreview(session.state, demo).badge).toBe('酝酿 +3');
    expect(buildCardTooltipData(session.state, demo, demo.text, {}).entries.some((e) => e.term.includes('已酝酿'))).toBe(true);

    // 取回手牌后，动态文案预览并正确结算
    session.state.backstage = [];
    session.state.hand.push(demo, solo, master);
    const demoInfo = getCardDisplayInfo(session.state, demo);
    expect(demoInfo.dynamicText).toContain('+9');
    const soloInfo = getCardDisplayInfo(session.state, solo);
    expect(soloInfo.dynamicText).toContain('×1.6');
    const masterInfo = getCardDisplayInfo(session.state, master);
    expect(masterInfo.dynamicText).toContain('+0.35');

    // 绝版母带释放 1 入后台并加本回合倍率 +0.35
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', session.state.discardPile, 6);
    expect(session.playCard(master.uid).ok).toBe(true);
    expect(session.state.teamBaseMult).toBeCloseTo(1.35, 2);
  });

  it('3. 延时效果器 / 压轴倒数 / 武道馆之梦【倒计时】与暗度陈仓/全员失控/强行切歌', () => {
    const session = makeSession('exp-cd-blue');
    const delay = createCardInstance(CARD_BY_ID.get('blue_delay_pedal')!);
    const chaos = createCardInstance(CARD_BY_ID.get('prism_total_chaos')!);
    const smuggle = createCardInstance(CARD_BY_ID.get('blue_smuggle_stage')!);
    const light = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    const forceCut = createCardInstance(CARD_BY_ID.get('blue_force_cut')!);
    session.state.hand.push(delay, chaos, smuggle, light, forceCut);

    // 暗度陈仓：弃 2，生 1 紧张，投入 1 手牌（后台打光 +0.2）并立刻触发一次演出效果
    const discards = session.state.hand.filter((c) => c.defId === 'starter_full_play').slice(0, 2).map((c) => c.uid);
    expect(
      session.playCard(smuggle.uid, {
        preCostDiscardUids: discards,
        putBackstageHandUid: light.uid,
      }).ok,
    ).toBe(true);
    expect(session.state.teamBaseMult).toBeCloseTo(1.2, 2);
    expect(session.state.backstage[0]?.uid).toBe(light.uid);

    // 延时效果器爆发倒计时 3 预览与 Tooltip
    expect(session.playCard(delay.uid).ok).toBe(true);
    expect(getBackstageTriggerPreview(session.state, delay).badge).toBe('倒计时 3 回合');
    expect(buildCardTooltipData(session.state, delay, delay.text, {}).entries.some((e) => e.term.includes('倒计时 3'))).toBe(true);

    // 强行切歌交互指定取回后台打光并抽 1 牌
    const cutDiscard = session.state.hand.find((c) => c.uid !== forceCut.uid && c.uid !== chaos.uid)!.uid;
    expect(
      session.playCard(forceCut.uid, {
        discardHandUid: cutDiscard,
        retrieveBackstageUids: [light.uid],
      }).ok,
    ).toBe(true);
    expect(session.state.hand.some((c) => c.uid === light.uid)).toBe(true);
  });

  it('4. 四张【任务】卡非驻场占格，严格仅在后台区时计进度，离场不推进，返场达成后自动消耗并产生待播动画', () => {
    const session = makeSession('exp-quests');
    const qIds = [
      'quest_card_guitar_hero',
      'quest_card_speed_beat',
      'quest_card_colorful_live',
      'quest_card_middle_finger',
    ];
    // 先铺 1 张白牌垫色，再打 4 张任务卡(红/蓝/黄/紫)凑齐 5 色 -> 五彩斑斓的Live 在后台达成并自动消耗！
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('token_stardust')!), 'top', session.state.discardPile, 6);
    for (const id of qIds) {
      const card = createCardInstance(CARD_BY_ID.get(id)!);
      expect(card.backstageSupport).toBeFalsy();
      session.state.hand.push(card);
      expect(session.playCard(card.uid).ok).toBe(true);
    }
    expect(session.state.quests).toHaveLength(4);
    expect(session.state.quests.map((q) => q.id)).toEqual([
      'quest_guitar_hero',
      'quest_speed_beat',
      'quest_colorful_live',
      'quest_middle_finger',
    ]);
    // 5 张牌颜色为 白/红/蓝/黄/紫，第 4 张任务卡打入后台瞬间正好集齐 5 色 -> 五彩斑斓的Live 在后台达成并自动消耗！
    const colorfulQuest = session.state.quests.find((q) => q.id === 'quest_colorful_live')!;
    expect(colorfulQuest.completed).toBe(true);
    expect(session.state.exhaustPile.some((c) => c.defId === 'quest_card_colorful_live')).toBe(true);
    expect(session.state.backstage.some((c) => c.defId === 'quest_card_colorful_live')).toBe(false);
    expect(session.state.pendingQuestCompletions?.some((e) => e.questId === 'quest_colorful_live')).toBe(true);

    // 其余 3 张任务卡在后台区追踪各自进度
    expect(session.state.backstage.some((c) => c.defId === 'quest_card_guitar_hero')).toBe(true);
    expect(session.state.backstage.some((c) => c.defId === 'quest_card_speed_beat')).toBe(true);
    expect(session.state.backstage.some((c) => c.defId === 'quest_card_middle_finger')).toBe(true);

    // 将栈顶【向世界竖起中指】解放进弃牌堆 -> 离场期间生成紫牌不再累计到该任务卡上
    const light = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    session.state.hand.push(light);
    expect(session.playCard(light.uid).ok).toBe(true);
    expect(session.state.backstage.some((c) => c.defId === 'quest_card_middle_finger')).toBe(false);
    expect(session.state.discardPile.some((c) => c.defId === 'quest_card_middle_finger')).toBe(true);

    const outburst = createCardInstance(CARD_BY_ID.get('red_emotional_outburst')!);
    session.state.hand.push(outburst);
    expect(session.playCard(outburst.uid, { memberSlot: 0 }).ok).toBe(true);
    const mfQuest = session.state.quests.find((q) => q.id === 'quest_middle_finger')!;
    expect(mfQuest.progress).toBe(0);
    expect(mfQuest.completed).toBe(false);

    // 将任务卡重新打入后台后再生成/消耗 6 张紫牌 -> 仅在后台期间累计至 6/6 并完成消耗！
    const idx = session.state.discardPile.findIndex((c) => c.defId === 'quest_card_middle_finger');
    const [returnedMf] = session.state.discardPile.splice(idx, 1);
    session.state.hand.push(returnedMf!);
    expect(session.playCard(returnedMf!.uid).ok).toBe(true);
    for (let i = 0; i < 6; i += 1) {
      const ob = createCardInstance(CARD_BY_ID.get('red_emotional_outburst')!);
      session.state.hand.push(ob);
      expect(session.playCard(ob.uid, { memberSlot: 0 }).ok).toBe(true);
    }
    expect(mfQuest.completed).toBe(true);
    expect(session.state.backstage.some((c) => c.uid === returnedMf!.uid)).toBe(false);
    expect(session.state.exhaustPile.some((c) => c.uid === returnedMf!.uid)).toBe(true);
    expect(session.state.pendingQuestCompletions?.some((e) => e.questId === 'quest_middle_finger')).toBe(true);
  });
});
