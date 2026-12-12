import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, MEMBER_BY_ID, PHASE1_ENEMIES } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { runAutoBattle } from '../src/game/ai-battle-bot';
import { BattleSession } from '../src/game/battle';
import { createCardInstance } from '../src/game/battle-interactive';
import type { ScryAction } from '../src/game/battle-scry';
import { QUEST_CATALOG } from '../src/game/quest-engine';
import { buildInPlaceChoiceView, stepConfirmInPlace } from '../src/ui/in-place-choice';

function makeSession(
  seed: string,
  memberIds = ['member_tomori', 'member_anon', 'member_rana'],
  relicIds: string[] = [],
) {
  const enemy = {
    ...PHASE1_ENEMIES[0]!,
    id: 'test_clean_enemy',
    name: '测试靶子',
    targetScore: 100000,
    maxTurns: 10,
    traitId: undefined,
  };
  return new BattleSession({
    enemy,
    members: memberIds.map((id) => MEMBER_BY_ID.get(id)!),
    relicIds,
    deck: Array.from({ length: 12 }, () => CARD_BY_ID.get('starter_full_play')!),
    rng: new MultiStreamRng(seed),
  });
}

describe('V6-2a · 预知 / 连击 / 节拍地雷 / 14 通用新卡 / 3 新任务', () => {
  it('1. 【预知 3】(精准排练) 留顶/置底/弃置有序且仅触发弃牌卡自身 onDiscarded，不触发手牌弃牌被动', () => {
    // 场上携带 山田凉 (onHandCardDiscarded -> +1 后台共鸣等) 与 河原木桃香 (每回合首次手牌弃牌抽 1)
    const session = makeSession('V62A-SCRY-1', ['member_ryo', 'member_momoka', 'member_tomori']);
    const rehearsal = createCardInstance(CARD_BY_ID.get('blue_precise_rehearsal')!);
    const topUnplugged = createCardInstance(CARD_BY_ID.get('red_unplugged_reprise')!);
    const midKeep = createCardInstance(CARD_BY_ID.get('yellow_full_mic')!);
    const botVariation = createCardInstance(CARD_BY_ID.get('prism_chord_variation')!);
    const fourthCard = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const afterDrawCard = createCardInstance(CARD_BY_ID.get('starter_full_strike')!);

    session.state.hand = [rehearsal];
    // 牌库顶从索引 0 开始：[topUnplugged, midKeep, botVariation, fourthCard, afterDrawCard]
    session.state.drawPile = [topUnplugged, midKeep, botVariation, fourthCard, afterDrawCard];
    session.state.discardPile = [];
    session.state.backstage = [];

    const playRes = session.playCard(rehearsal.uid, undefined, true);
    expect(playRes.ok).toBe(true);
    expect(session.state.pendingChoice?.kind).toBe('scry_deck');
    if (session.state.pendingChoice?.kind !== 'scry_deck') throw new Error('expected scry_deck');
    expect(session.state.pendingChoice.lookedCards.map((c) => c.uid)).toEqual([
      topUnplugged.uid,
      midKeep.uid,
      botVariation.uid,
    ]);

    // 原地选牌 UI 视图与确认动作验证
    const scryActions: Record<string, ScryAction> = {
      [topUnplugged.uid]: 'discard',
      [midKeep.uid]: 'top',
      [botVariation.uid]: 'bottom',
    };
    const uiView = buildInPlaceChoiceView(session.state, null, [], scryActions);
    expect(uiView.showBackdrop).toBe(true);
    expect(uiView.scryChoice?.cards).toHaveLength(3);
    const confirmOutcome = stepConfirmInPlace(null, session.state.pendingChoice, [], scryActions);
    expect(confirmOutcome.action).toBe('resolve_pending');
    if (confirmOutcome.action !== 'resolve_pending') throw new Error('expected resolve_pending');

    const resolveRes = session.resolvePendingChoice(confirmOutcome.input);
    expect(resolveRes.ok).toBe(true);
    expect(session.state.pendingChoice).toBeUndefined();

    // 不插手排面：midKeep 在顶且被精准排练的「抽 1 张牌」抽入手牌！
    expect(session.state.hand.map((c) => c.uid)).toContain(midKeep.uid);
    // 原第四张 fourthCard 成为新牌库顶，botVariation 位于牌库底
    expect(session.state.drawPile[0]?.uid).toBe(fourthCard.uid);
    expect(session.state.drawPile[session.state.drawPile.length - 1]?.uid).toBe(botVariation.uid);
    // topUnplugged 进入弃牌堆并触发自身 onDiscarded (随机 1 人 +12 分)；没有触发手牌弃牌被动 (discardedCountThisTurn 仍为 0，没有多抽 1 张，山吹/凉也没加额外分/共鸣)
    expect(session.state.discardPile.some((c) => c.uid === topUnplugged.uid)).toBe(true);
    expect(session.state.backstage).toHaveLength(0);
    expect(session.state.turnCounters.discardedCountThisTurn).toBe(0);
    expect(session.state.hand).toHaveLength(1);
    const totalBonus = session.state.members.reduce((sum, m) => sum + m.tempBonus, 0);
    expect(totalBonus).toBe(12);
  });

  it('2. 【顺色连击】与【连击 4】(后台共鸣 / 和弦变奏 / 盲盒抽卡)', () => {
    // 2a. 后台共鸣 (需解放后台 1)：上一张不是蓝只加 1 共鸣；上一张是蓝顺色加 2 共鸣
    const s1 = makeSession('V62A-COMBO-1');
    const redCard = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const bluePrev = createCardInstance(CARD_BY_ID.get('blue_precise_rehearsal')!);
    const res1 = createCardInstance(CARD_BY_ID.get('blue_backstage_resonance')!);
    const res2 = createCardInstance(CARD_BY_ID.get('blue_backstage_resonance')!);
    s1.state.hand = [redCard, res1, bluePrev, res2];
    s1.state.backstage = [
      createCardInstance(CARD_BY_ID.get('status_harmony')!),
      createCardInstance(CARD_BY_ID.get('status_harmony')!),
    ];

    const countResonanceStacks = () =>
      s1.state.backstage
        .filter((c) => c.defId === 'status_resonance')
        .reduce((sum, c) => sum + (c.stacks || 1), 0);

    expect(s1.playCard(redCard.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s1.playCard(res1.uid).ok).toBe(true);
    expect(countResonanceStacks()).toBe(1);

    // 打出 bluePrev 时会先消耗掉刚才那 1 层「共振」触发安可，随后 res2 顺色连击再一次性追加 2 层「共振」
    expect(s1.playCard(bluePrev.uid, undefined, false).ok).toBe(true);
    expect(countResonanceStacks()).toBe(0);
    expect(s1.playCard(res2.uid).ok).toBe(true);
    expect(countResonanceStacks()).toBe(2);

    // 2b. 和弦变奏 (prism): 自身顺色连击匹配任何前牌并抽 1 牌；通过手牌弃置代价触发自身 onDiscarded 加 1 共鸣
    const s2 = makeSession('V62A-COMBO-2');
    const fullPlay = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const variation = createCardInstance(CARD_BY_ID.get('prism_chord_variation')!);
    const variationDiscard = createCardInstance(CARD_BY_ID.get('prism_chord_variation')!);
    const strikeDiscardCost = createCardInstance(CARD_BY_ID.get('starter_full_strike')!);
    const drawTarget = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s2.state.hand = [fullPlay, variation, strikeDiscardCost, variationDiscard];
    s2.state.drawPile = [drawTarget];
    s2.state.backstage = [];

    expect(s2.playCard(fullPlay.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s2.playCard(variation.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s2.state.members[0]?.tempBonus).toBe(5);
    expect(s2.state.hand.some((c) => c.uid === drawTarget.uid)).toBe(true);

    s2.state.pendingMemberMultPops = [];
    expect(s2.playCard(strikeDiscardCost.uid, { memberSlot: 0, discardHandUid: variationDiscard.uid }).ok).toBe(true);
    // variationDiscard 被弃置生成 1 层「共振」，随即被《全力一击》消耗触发【安可 1】，连续触发 2 次 ×1.25
    expect(s2.state.pendingMemberMultPops.filter((p) => p.factor === 1.25)).toHaveLength(2);

    // 2c. 盲盒抽卡：连击 >= 4 时先预知 3 再免费打出新牌库顶（包括直接入后台的卡）
    const s3 = makeSession('V62A-COMBO-3');
    for (let i = 0; i < 4; i++) {
      const dummy = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
      s3.state.hand = [dummy];
      expect(s3.playCard(dummy.uid, { memberSlot: 0 }).ok).toBe(true);
    }
    const blindbox = createCardInstance(CARD_BY_ID.get('prism_blindbox_draw')!);
    const topMine = createCardInstance(CARD_BY_ID.get('token_beat_mine')!);
    const secondRes = createCardInstance(CARD_BY_ID.get('blue_backstage_resonance')!);
    const thirdCard = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s3.state.hand = [blindbox];
    s3.state.drawPile = [topMine, secondRes, thirdCard];
    s3.state.backstage = [createCardInstance(CARD_BY_ID.get('status_harmony')!)];

    expect(s3.playCard(blindbox.uid, undefined, true).ok).toBe(true);
    expect(s3.state.pendingChoice?.kind).toBe('scry_deck');
    // 把 topMine 置底，让 secondRes (后台共鸣) 成为牌库顶并被免费打出
    expect(
      s3.resolvePendingChoice({
        kind: 'scry_deck',
        actions: {
          [topMine.uid]: 'bottom',
          [secondRes.uid]: 'top',
          [thirdCard.uid]: 'top',
        },
      }).ok,
    ).toBe(true);
    expect(s3.state.pendingChoice).toBeUndefined();
    expect(s3.state.backstage.some((c) => c.defId === 'status_resonance')).toBe(true);
  });

  it('3. 节拍地雷、埋雷、失真狂躁、灰烬赋格、精简歌单、镜像音轨与黄系 4 张新卡验证', () => {
    // 3a. 埋雷 + 抽到节拍地雷自动触发并消耗 + 灰烬赋格 + 失真狂躁自复制洗入牌库
    const s = makeSession('V62A-CARDS-1');
    const plant = createCardInstance(CARD_BY_ID.get('blue_plant_mines')!);
    const fury = createCardInstance(CARD_BY_ID.get('red_distortion_fury')!);
    const ash = createCardInstance(CARD_BY_ID.get('red_ash_fugue')!);
    s.state.drawPile = [];
    s.state.discardPile = [];
    s.state.exhaustPile = [];
    s.state.hand = [plant, fury];

    expect(s.playCard(plant.uid).ok).toBe(true);
    expect(s.state.drawPile.filter((c) => c.defId === 'token_beat_mine')).toHaveLength(3);

    // 抽到 3 张节拍地雷：各自随机角色 +12 分并自动消耗
    s.drawCards(3, true);
    const totalBonusAfterMines = s.state.members.reduce((sum, m) => sum + m.tempBonus, 0);
    expect(totalBonusAfterMines).toBe(36);
    expect(s.state.exhaustPile.filter((c) => c.defId === 'token_beat_mine')).toHaveLength(3);

    // 失真狂躁：不消耗自身，而是复制 1 张同名牌洗入牌库
    expect(s.playCard(fury.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s.state.discardPile.some((c) => c.uid === fury.uid)).toBe(true);
    expect(s.state.drawPile.some((c) => c.defId === 'red_distortion_fury' && c.uid !== fury.uid)).toBe(true);

    // 精简歌单：消耗至多 2 张手牌 + 抽 1 张；灰烬赋格按 ceil(exhausted/3) * 1.12 乘算独立乘区
    const trim = createCardInstance(CARD_BY_ID.get('blue_trim_setlist')!);
    const fodder1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const fodder2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const mirror = createCardInstance(CARD_BY_ID.get('blue_mirror_track')!);
    const drawAfterTrim = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s.state.drawPile = [drawAfterTrim];
    s.state.hand = [trim, fodder1, fodder2, mirror, ash];

    expect(s.playCard(trim.uid, undefined, true).ok).toBe(true);
    expect(s.state.pendingChoice?.kind).toBe('exhaust_hand_up_to');
    expect(s.resolvePendingChoice({ kind: 'exhaust_hand_up_to', exhaustHandUids: [fodder1.uid, fodder2.uid] }).ok).toBe(true);
    expect(s.state.hand.some((c) => c.uid === drawAfterTrim.uid)).toBe(true);
    // 本战消耗总数 = 3 (节拍地雷) + 2 (fodder) = 5 -> ceil(5/3) = 2 层
    const multProdBeforeAsh = s.state.teamIndepMults.reduce((p, x) => p * x, 1);
    expect(s.playCard(ash.uid).ok).toBe(true);
    const multProdAfterAsh = s.state.teamIndepMults.reduce((p, x) => p * x, 1);
    expect(multProdAfterAsh).toBeCloseTo(multProdBeforeAsh * Math.pow(1.12, 2), 6);

    // 镜像音轨：复制 1 张带消耗的复制体加入手牌
    expect(s.playCard(mirror.uid, { copyHandUid: drawAfterTrim.uid }, false).ok).toBe(true);
    const copied = s.state.hand.find((c) => c.defId === 'starter_full_play' && c.uid !== drawAfterTrim.uid);
    expect(copied).toBeDefined();
    expect(copied?.exhaust).toBe(true);

    // 3b. 黄系 4 张新卡验证：旧梦重温、人海战术、定格音符、返场重奏 (+ 高敏电容麦翻倍)
    const sY = makeSession('V62A-YELLOW-1', ['member_tomori', 'member_anon', 'member_rana'], ['relic_condenser_mic']);
    sY.state.backstage = [
      createCardInstance(CARD_BY_ID.get('status_harmony')!),
      createCardInstance(CARD_BY_ID.get('status_harmony')!),
      createCardInstance(CARD_BY_ID.get('status_harmony')!),
    ];
    sY.state.members[0]!.tempBonus = 10;
    sY.state.members[1]!.tempBonus = 10;
    sY.state.members[2]!.tempBonus = 10;

    const oldDreams = createCardInstance(CARD_BY_ID.get('yellow_old_dreams')!);
    const humanWave = createCardInstance(CARD_BY_ID.get('yellow_human_wave')!);
    const freezeNote = createCardInstance(CARD_BY_ID.get('yellow_freeze_note')!);
    const encoreReprise = createCardInstance(CARD_BY_ID.get('yellow_encore_reprise')!);
    const anchorRetain = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    anchorRetain.retain = true;
    sY.state.drawPile = Array.from({ length: 12 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    sY.state.discardPile = Array.from({ length: 5 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    sY.state.hand = [oldDreams, humanWave, freezeNote, encoreReprise, anchorRetain];

    // 人海战术：牌库 12 张 -> floor(12 / 4) * 4 = 全队 +12
    expect(sY.playCard(humanWave.uid).ok).toBe(true);
    expect(sY.state.members[0]!.tempBonus).toBe(10 + 12);

    // 定格音符：手牌中除自身外有 1 张保留牌 (anchorRetain) -> 全队 +5
    expect(sY.playCard(freezeNote.uid).ok).toBe(true);
    expect(sY.state.members[1]!.tempBonus).toBe(10 + 12 + 5);

    // 先打返场重奏，再打旧梦重温（此时旧梦重温位于后台更顶层作为首张黄【后台演出】吃满高敏电容麦翻倍 +0.5，返场重奏触发 1 次额外安可 -> 3+1=4 条角色步）
    expect(sY.playCard(encoreReprise.uid).ok).toBe(true);
    expect(sY.playCard(oldDreams.uid).ok).toBe(true);

    const perf = sY.perform();
    // 5 张弃牌堆 -> 旧梦重温 floor(5/4)=1 次 * 电容麦2倍 = +0.5 全队基础倍率；3 号位额外返场结算 1 次
    expect(perf.turnScore).toBeGreaterThan(0);
    expect(perf.teamBaseMult).toBeCloseTo(1.5, 4);
    expect(perf.steps.filter((st) => st.block === 'members')).toHaveLength(4);

    // 单独验证【返场重奏】自身作为首张黄后台演出时吃满【高敏电容麦】翻倍触发【安可 2】（3+2=5 条角色步）
    const sEncoreMic = makeSession('V62A-YELLOW-MIC', ['member_tomori', 'member_anon', 'member_rana'], ['relic_condenser_mic']);
    sEncoreMic.state.backstage = [
      createCardInstance(CARD_BY_ID.get('status_harmony')!),
      createCardInstance(CARD_BY_ID.get('status_harmony')!),
    ];
    const soloEncore = createCardInstance(CARD_BY_ID.get('yellow_encore_reprise')!);
    sEncoreMic.state.hand = [soloEncore];
    expect(sEncoreMic.playCard(soloEncore.uid).ok).toBe(true);
    const perfMic = sEncoreMic.perform();
    expect(perfMic.steps.filter((st) => st.block === 'members')).toHaveLength(5);
  });

  it('4. 3 张新【任务】卡：极简主义 / 完美连奏 / 静谧守望（仅后台推进、达成耗尽、光环可叠加）', () => {
    expect(QUEST_CATALOG.quest_minimalism.target).toBe(8);
    expect(QUEST_CATALOG.quest_perfect_combo.target).toBe(4);
    expect(QUEST_CATALOG.quest_quiet_watch.target).toBe(6);

    // 4a. 【任务】极简主义：仅在后台期间消耗 8 张牌才推进，达成瞬间手牌上限永久 +2
    const sMin = makeSession('V62A-QUEST-MIN');
    const handLimitBefore = sMin.state.handLimit;
    const qMin = createCardInstance(CARD_BY_ID.get('quest_card_minimalism')!);
    const exOutside = createCardInstance(CARD_BY_ID.get('red_duo_spotlight')!);
    exOutside.exhaust = true;
    sMin.state.hand = [exOutside];
    sMin.state.backstage = [];
    // 未入后台时消耗不推进任务
    expect(sMin.playCard(exOutside.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(sMin.state.quests.find((q) => q.id === 'quest_minimalism')).toBeUndefined();

    // 打入后台后开始计消耗
    sMin.state.hand = [qMin];
    expect(sMin.playCard(qMin.uid).ok).toBe(true);
    expect(sMin.state.backstage.some((c) => c.uid === qMin.uid)).toBe(true);

    sMin.state.drawPile = Array.from({ length: 12 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    for (let round = 0; round < 4; round++) {
      const a = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
      const b = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
      const t = createCardInstance(CARD_BY_ID.get('blue_trim_setlist')!);
      sMin.state.hand = [t, a, b];
      expect(sMin.playCard(t.uid, { exhaustHandUids: [a.uid, b.uid] }, false).ok).toBe(true);
    }
    const qMinState = sMin.state.quests.find((q) => q.id === 'quest_minimalism');
    expect(qMinState?.completed).toBe(true);
    expect(sMin.state.backstage.some((c) => c.uid === qMin.uid)).toBe(false);
    expect(sMin.state.exhaustPile.some((c) => c.uid === qMin.uid)).toBe(true);
    expect(sMin.state.handLimit).toBe(handLimitBefore + 1);

    // 4b. 【任务】完美连奏：仅在后台期间单回合累计打出 4 张同色牌达成，后续每次【顺色连击】额外 +0.2 基础倍率
    const sCombo = makeSession('V62A-QUEST-COMBO');
    const qCombo = createCardInstance(CARD_BY_ID.get('quest_card_perfect_combo')!);
    sCombo.state.hand = [qCombo];
    sCombo.state.backstage = [];
    expect(sCombo.playCard(qCombo.uid).ok).toBe(true);

    const r1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const r2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const r3 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const r4 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    sCombo.state.hand = [r1, r2, r3, r4];
    for (const r of [r1, r2, r3, r4]) {
      expect(sCombo.playCard(r.uid, { memberSlot: 0 }).ok).toBe(true);
    }
    expect(sCombo.state.quests.find((q) => q.id === 'quest_perfect_combo')?.completed).toBe(true);

    sCombo.state.backstage.push(createCardInstance(CARD_BY_ID.get('status_harmony')!));
    sCombo.state.backstage.push(createCardInstance(CARD_BY_ID.get('status_harmony')!));
    const cBlueChain = createCardInstance(CARD_BY_ID.get('blue_backstage_resonance')!);
    const cBlueChain2 = createCardInstance(CARD_BY_ID.get('blue_backstage_resonance')!);
    sCombo.state.hand = [cBlueChain, cBlueChain2];
    expect(sCombo.playCard(cBlueChain.uid).ok).toBe(true);
    const baseMultBeforeChain = sCombo.state.teamBaseMult;
    expect(sCombo.playCard(cBlueChain2.uid).ok).toBe(true);
    expect(sCombo.state.teamBaseMult).toBeCloseTo(baseMultBeforeChain + 0.2, 6);

    // 4c. 【任务】静谧守望：仅在后台期间累计回合末保留 6 张手牌达成，达成后每在回合末保留 1 张牌下回合 ×1.1
    const sWatch = makeSession('V62A-QUEST-WATCH');
    const qWatch = createCardInstance(CARD_BY_ID.get('quest_card_quiet_watch')!);
    sWatch.state.hand = [qWatch];
    sWatch.state.backstage = [];
    expect(sWatch.playCard(qWatch.uid).ok).toBe(true);

    const retainHand = (n: number) =>
      Array.from({ length: n }, () => {
        const c = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
        c.retain = true;
        return c;
      });
    sWatch.state.drawPile = Array.from({ length: 12 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    sWatch.state.hand = retainHand(6);
    sWatch.perform();
    expect(sWatch.state.quests.find((q) => q.id === 'quest_quiet_watch')?.completed).toBe(true);

    // 下一回合再保留 2 张手牌（先清空原手牌留存以单独验证 2 张的倍率 1.1^2） -> 再下回合初独立乘区应获得 1.1^2 = 1.21 倍乘算
    sWatch.state.hand = retainHand(2);
    sWatch.perform();
    const watchIndep = sWatch.state.teamIndepMults.reduce((p, x) => p * x, 1);
    expect(watchIndep).toBeCloseTo(Math.pow(1.1, 2), 6);
  });

  it('5. AI Battle Bot 携带全部 17 张 V6-2a 新卡自动对战无异常跑通', () => {
    const newCardIds = [
      'red_unplugged_reprise',
      'red_distortion_fury',
      'red_ash_fugue',
      'blue_precise_rehearsal',
      'blue_plant_mines',
      'blue_trim_setlist',
      'blue_backstage_resonance',
      'blue_mirror_track',
      'yellow_old_dreams',
      'yellow_human_wave',
      'yellow_freeze_note',
      'yellow_encore_reprise',
      'prism_chord_variation',
      'prism_blindbox_draw',
      'quest_card_minimalism',
      'quest_card_perfect_combo',
      'quest_card_quiet_watch',
    ];
    const deck = newCardIds.map((id) => CARD_BY_ID.get(id)!);
    const enemy = {
      ...PHASE1_ENEMIES[0]!,
      id: 'test_ai_v62a_enemy',
      name: 'AI 沙盒测试敌',
      targetScore: 400,
      maxTurns: 8,
    };
    const session = new BattleSession({
      enemy,
      members: ['member_tomori', 'member_anon', 'member_rana'].map((id) => MEMBER_BY_ID.get(id)!),
      deck,
      rng: new MultiStreamRng('V62A-AI-SMOKE'),
    });
    const res = runAutoBattle(session, 'smart');
    expect(['victory', 'defeat', 'retreat']).toContain(res.outcome);
    expect(res.turnsUsed).toBeGreaterThanOrEqual(1);
    expect(res.totalScore).toBeGreaterThan(0);
  });
});
