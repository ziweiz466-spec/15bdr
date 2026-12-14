import { describe, expect, it } from 'vitest';
import { buildStarterDeck, CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID } from '../src/content/catalog';
import type { EnemyDef } from '../src/content/types';
import { MultiStreamRng } from '../src/core/rng';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { applyPendingChoice, tryBeginInteractiveEffect } from '../src/game/battle-interactive';
import { createInteractiveHooks } from '../src/game/battle-play';
import { pushToBackstage } from '../src/game/backstage';
import { getCardDisplayInfo } from '../src/game/card-preview';
import { getMemberCurrentScore } from '../src/game/scoring';

const CLEAN_ENEMY: EnemyDef = {
  ...ENEMY_BY_ID.get('enemy_act1_nyanpasu')!,
  targetScore: 99999,
  traitId: 'act1_nyanpasu',
};

const TEAM_NPCS = [
  MEMBER_BY_ID.get('npc_no_pick_bass')!,
  MEMBER_BY_ID.get('npc_c_chord_newbie')!,
  MEMBER_BY_ID.get('npc_parttime_lighting')!,
  MEMBER_BY_ID.get('npc_thermos_drummer')!,
  MEMBER_BY_ID.get('npc_gear_photographer')!,
];

describe('V6.1 酝酿纠偏、12 张流派协作卡、4 新诅咒与 2 黑牌交互卡', () => {
  it('① 【酝酿】永久保留 + 《双卡转录》额外成长 & 取回抽 1 + 《母带重制》过滤取回抽 2', () => {
    const s = new BattleSession({
      enemy: CLEAN_ENEMY,
      members: TEAM_NPCS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V61-BREW-SYNERGY'),
    });
    s.state.drawPile = Array.from({ length: 20 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));

    const dub = createCardInstance(CARD_BY_ID.get('yellow_dual_deck_dub')!);
    const demo = createCardInstance(CARD_BY_ID.get('red_underground_demo')!);
    const remaster = createCardInstance(CARD_BY_ID.get('blue_master_remaster')!);
    s.state.hand = [dub, demo];

    expect(s.playCard(dub.uid).ok).toBe(true);
    expect(s.playCard(demo.uid, { memberSlot: 0 }).ok).toBe(true);
    s.perform(); // T1->T2：双卡转录使酝酿成长 2 次（+10）
    expect(demo.brewBonus).toBe(10);
    expect(demo.brewTurns).toBe(2);

    // 交互打出母带重制（仅 1 张可取回目标，直接取回并因已成长抽 2 牌；双卡转录再因取回酝酿抽 1 牌）
    s.state.hand = [remaster];
    const handBefore = s.state.hand.length;
    expect(s.playCard(remaster.uid, undefined, true).ok).toBe(true);
    expect(s.state.pendingChoice).toBeUndefined();
    expect(s.state.hand.some((c) => c.uid === demo.uid)).toBe(true);
    expect(s.state.hand.length).toBe(handBefore + 3); // demo回手(+1) + 母带重制(+2) + 双卡转录(+1) - remaster(-1)

    // 打出已酝酿的 demo（+5+10=+15），且 brewBonus 本战永久保留不重置
    const m0Before = getMemberCurrentScore(s.state.members[0]!);
    expect(s.playCard(demo.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(getMemberCurrentScore(s.state.members[0]!)).toBe(m0Before + 15);
    expect(demo.brewBonus).toBe(10);
  });

  it('② 《周边加印线》白牌/衍生物 +4 & 生成数量 +1 + 《全员荧光海》本回合衍生物计数独立乘算', () => {
    const s = new BattleSession({
      enemy: CLEAN_ENEMY,
      members: TEAM_NPCS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V61-WHITE-TOKEN'),
    });
    const reprint = createCardInstance(CARD_BY_ID.get('yellow_merch_reprint')!);
    const cake = createCardInstance(CARD_BY_ID.get('token_strawberry_cake')!);
    const ranaCard = createCardInstance(CARD_BY_ID.get('sig_rana_1')!);
    const filler = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const sea = createCardInstance(CARD_BY_ID.get('yellow_lightstick_sea')!);
    s.state.hand = [reprint, cake, ranaCard, filler, sea];

    expect(s.playCard(reprint.uid).ok).toBe(true);
    // 打出草莓蛋糕（白牌+衍生物：原 +5 能力值被周边加印线提升至 +9）
    const m0Pre = getMemberCurrentScore(s.state.members[0]!);
    expect(s.playCard(cake.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(getMemberCurrentScore(s.state.members[0]!)).toBe(m0Pre + 9);
    // 打出乐奈招牌弃 filler：原生成 2 抹茶芭菲 + 加印线额外 +1 = 3 张
    expect(s.playCard(ranaCard.uid, { discardHandUid: filler.uid }).ok).toBe(true);
    const parfaits = s.state.hand.filter((c) => c.defId === 'token_matcha_parfait');
    expect(parfaits).toHaveLength(3);

    // 打出 1 张抹茶芭菲，连同草莓蛋糕共触发 2 次衍生物；再打 2 张达 4 次 -> ×1.12^2
    expect(s.playCard(parfaits[0]!.uid).ok).toBe(true);
    expect(s.state.turnCounters.derivativesTriggeredThisTurn).toBe(2);
    expect(s.playCard(parfaits[1]!.uid).ok).toBe(true);
    expect(s.playCard(parfaits[2]!.uid).ok).toBe(true);
    expect(s.state.turnCounters.derivativesTriggeredThisTurn).toBe(4);

    // 打出全员荧光海进入后台；再打老旧歌词纸(共 5 次衍生物) -> 演奏时每 2 次 ×1.12 -> ×(1.12^2)
    expect(s.playCard(sea.uid).ok).toBe(true);
    expect(s.state.backstage.some((c) => c.uid === sea.uid)).toBe(true);
    const lyrics = createCardInstance(CARD_BY_ID.get('event_faded_lyrics')!);
    s.state.hand.push(lyrics);
    expect(s.playCard(lyrics.uid).ok).toBe(true);
    expect(s.state.turnCounters.derivativesTriggeredThisTurn).toBe(5);
    const perf = s.perform();
    // 老旧歌词纸（白牌衍生物）后台演奏固定分 +18 被周边加印线提升至 +22；荧光海给予 1.12^2 独立倍率
    expect(perf.performFlatBonus).toBe(22);
    expect(perf.steps.some((st) => st.sourceId === sea.uid && st.indepMult === 1.2544)).toBe(true);
  });

  it('③ 《混响放大器》+50%绿状态收益/生成+1层 + 《声场滤波》耗1层绿状态抽1清底1紫', () => {
    const s = new BattleSession({
      enemy: CLEAN_ENEMY,
      members: TEAM_NPCS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V61-GREEN-AMP'),
    });
    s.state.drawPile = Array.from({ length: 15 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    const amp = createCardInstance(CARD_BY_ID.get('yellow_reverb_amp')!);
    const momentumCard = createCardInstance(CARD_BY_ID.get('red_full_momentum')!);
    const redPlay = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const filter = createCardInstance(CARD_BY_ID.get('blue_soundfield_filter')!);
    s.state.hand = [amp, momentumCard, redPlay, filter];

    expect(s.playCard(amp.uid).ok).toBe(true);
    expect(s.playCard(momentumCard.uid).ok).toBe(true);
    const momStatus = s.state.backstage.find((c) => c.defId === 'status_momentum');
    expect(momStatus?.stacks).toBe(2); // 原 1 层 + 混响放大器 1 层

    // 打红牌：2 层气势 = +4，经混响放大器 +50% = +6；全力弹奏 +4
    const beforeScore = getMemberCurrentScore(s.state.members[0]!);
    expect(s.playCard(redPlay.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(getMemberCurrentScore(s.state.members[0]!)).toBe(beforeScore + 4 + 6);

    // 塞入 2 层「紧张」入底，然后用声场滤波消耗 1 层绿状态：气势 2->1、抽 1 张、紧张 2->1
    pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('status_nervous')!, 2), 'bottom', s.state.discardPile, 6);
    const handPre = s.state.hand.length;
    expect(s.playCard(filter.uid).ok).toBe(true);
    expect(momStatus?.stacks).toBe(1);
    expect(s.state.backstage.find((c) => c.defId === 'status_nervous')?.stacks).toBe(1);
    expect(s.state.hand.length).toBe(handPre); // 打出(-1) + 抽1(+1)
  });

  it('④ 《延音踏板》倒计时爆发安可 + 《抢拍切入》推进倒计时 + 《固定机位》《台上跑位》《曲谱折页》《呼吸留白》', () => {
    const s = new BattleSession({
      enemy: CLEAN_ENEMY,
      members: TEAM_NPCS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V61-COUNTDOWN-LOCK-RETAIN'),
    });
    s.state.drawPile = Array.from({ length: 20 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));

    const pedal = createCardInstance(CARD_BY_ID.get('blue_sustain_pedal')!);
    const delayFx = createCardInstance(CARD_BY_ID.get('blue_delay_pedal')!); // countdown 2: draw 2
    const cutin = createCardInstance(CARD_BY_ID.get('red_pickup_cutin')!);
    const camera = createCardInstance(CARD_BY_ID.get('yellow_fixed_camera')!);
    const bookmark = createCardInstance(CARD_BY_ID.get('blue_score_bookmark')!);
    const retained = createCardInstance(CARD_BY_ID.get('event_late_bento')!); // retain: true
    retained.retain = true;
    const breath = createCardInstance(CARD_BY_ID.get('prism_breath_rest')!);
    s.state.hand = [pedal, delayFx, cutin, camera, bookmark];

    expect(s.playCard(pedal.uid).ok).toBe(true);
    expect(s.playCard(delayFx.uid).ok).toBe(true);
    expect(s.playCard(camera.uid).ok).toBe(true);
    expect(s.playCard(bookmark.uid).ok).toBe(true);
    expect(delayFx.countdown).toBe(2);

    // 抢拍切入推进 1 回合（2->1），并给 1 号位 +10
    expect(s.playCard(cutin.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(delayFx.countdown).toBe(1);

    // 塞入 2 张保留牌过回合：曲谱折页下回合额外 +2 抽（5+2=7）；延时效果器在回合末 1->0，下回合初爆发安可 1 = 抽 4 张
    s.state.hand = [retained, breath];
    const extraRetain = createCardInstance(CARD_BY_ID.get('curse_lyric_freeze')!);
    s.state.hand.push(extraRetain);
    s.state.members[0]!.locked = true;
    s.perform(); // 回合末锁位清除；曲谱折页记 +2 抽；延时效果器爆发准备
    // T2 回合初：原2张保留 + 5抽 + 2折页 + 4延时 = 13 张，先允许溢出再通过 hand_overflow_discard 自选弃至 10 张
    expect(s.state.hand.length).toBe(13);
    expect(s.state.pendingChoice?.kind).toBe('hand_overflow_discard');
    if (s.state.pendingChoice?.kind === 'hand_overflow_discard') {
      expect(s.state.pendingChoice.count).toBe(3);
      s.resolvePendingChoice({
        kind: 'hand_overflow_discard',
        discardHandUids: s.state.hand.slice(0, 3).map((c) => c.uid),
      });
    }
    expect(s.state.hand.length).toBe(10);

    // 测试呼吸留白：必须弃置保留牌，抽 2 张并清 1 层紫牌
    pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('status_nervous')!, 1), 'bottom', s.state.discardPile, 6);
    const nonRetain = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s.state.hand = [breath, nonRetain, extraRetain];
    expect(s.canPlayCard(breath.uid, { discardHandUid: nonRetain.uid }).ok).toBe(false);
    expect(s.playCard(breath.uid, { discardHandUid: extraRetain.uid }).ok).toBe(true);
    expect(s.state.backstage.some((c) => c.defId === 'status_nervous')).toBe(false);

    // 测试台上跑位：解锁 2 人抽 2 牌并触发换位
    s.state.members[1]!.locked = true;
    s.state.members[3]!.locked = true;
    const sprint = createCardInstance(CARD_BY_ID.get('blue_stage_sprint')!);
    s.state.hand = [sprint];
    expect(s.playCard(sprint.uid).ok).toBe(true);
    expect(s.state.members[1]!.locked).toBe(false);
    expect(s.state.members[3]!.locked).toBe(false);
    expect(s.state.hand).toHaveLength(2);
  });

  it('⑤ 《固定机位》回合初锁位全队 +3/人（如僵直）', () => {
    const s = new BattleSession({
      enemy: CLEAN_ENEMY,
      members: TEAM_NPCS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V61-FIXED-CAM'),
    });
    const camera = createCardInstance(CARD_BY_ID.get('yellow_fixed_camera')!);
    s.state.hand = [camera];
    expect(s.playCard(camera.uid).ok).toBe(true);
    pushToBackstage(s.state.backstage, createCardInstance(CARD_BY_ID.get('status_stiff')!, 2), 'bottom', s.state.discardPile, 6);
    s.perform(); // T2 初僵直锁 2 人 -> 固定机位全队各 +6
    expect(s.state.members.filter((m) => m.locked)).toHaveLength(2);
    expect(s.state.members[0]!.tempBonus).toBe(6);
    expect(s.state.members[4]!.tempBonus).toBe(6);
  });

  it('⑥ 4 新诅咒（忘词卡壳/合同限制/连带违约/黑粉应援固有）+ 《黑料变流量》《公关删帖》', () => {
    const antiFan = createCardInstance(CARD_BY_ID.get('curse_anti_fan')!);
    const normalCards = Array.from({ length: 12 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    const s = new BattleSession({
      enemy: CLEAN_ENEMY,
      members: TEAM_NPCS,
      memberStars: [1, 1, 1, 1, 1],
      deck: [...normalCards.map((c) => CARD_BY_ID.get(c.defId)!), CARD_BY_ID.get('curse_anti_fan')!],
      rng: new MultiStreamRng('V61-CURSES-BLACK'),
    });
    // 【固有】：第 1 回合必定抓入手牌
    expect(s.state.hand.some((c) => c.defId === 'curse_anti_fan')).toBe(true);
    // 回合末仍在手牌时生成 1 层紧张入底并消耗黑粉应援
    s.perform();
    expect(s.state.exhaustPile.some((c) => c.defId === 'curse_anti_fan')).toBe(true);
    expect(s.state.backstage.find((c) => c.defId === 'status_nervous')?.stacks).toBe(1);

    // 测试合同限制（至多再打4牌）& 连带违约（每打1牌基本分-4）& 忘词卡壳（保留堵手）
    s.state.backstage = [];
    const contract = createCardInstance(CARD_BY_ID.get('curse_contract_limit')!);
    const joint = createCardInstance(CARD_BY_ID.get('curse_joint_default')!);
    const freeze = createCardInstance(CARD_BY_ID.get('curse_lyric_freeze')!);
    const p1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const p2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const p3 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const p4 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const p5 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s.state.hand = [contract, joint, freeze, p1, p2, p3, p4, p5];
    expect(s.playCard(p1.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s.playCard(p2.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s.playCard(p3.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s.playCard(p4.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(s.canPlayCard(p5.uid, { memberSlot: 0 }).ok).toBe(false);
    expect(s.state.turnCounters.jointDefaultPenalty).toBe(16);

    // 测试黑料变流量：新回合重置合同计数后打出，手牌/牌库每有 1 黑牌独立 ×1.15，且手牌黑牌可打出并消耗
    s.perform();
    const scandal = createCardInstance(CARD_BY_ID.get('yellow_scandal_traffic')!);
    s.state.drawPile = [createCardInstance(CARD_BY_ID.get('curse_high_pitch')!)];
    s.state.hand = [scandal, contract, freeze];
    expect(s.playCard(scandal.uid).ok).toBe(true);
    expect(getCardDisplayInfo(s.state, contract).playable).toBe(true);
    // 先演 1 次验证 3 张黑牌（contract, freeze, drawPile高音啸叫）=> ×(1.15^3)
    const pRes = s.perform();
    expect(pRes.teamIndepMultProduct).toBeCloseTo(Math.pow(1.15, 3), 3);
    // 下一回合手牌中留有 freeze（保留）和 contract，黑料变流量使其可直接打出并消耗
    s.state.hand = [freeze, contract];
    expect(s.playCard(freeze.uid).ok).toBe(true);
    expect(s.state.exhaustPile.some((c) => c.uid === freeze.uid)).toBe(true);

    // 测试公关删帖：预知 3 可直接销毁检视到的黑牌与紫牌
    const pr = createCardInstance(CARD_BY_ID.get('blue_pr_delete_post')!);
    const topBlack = createCardInstance(CARD_BY_ID.get('curse_high_pitch')!);
    const topPurple = createCardInstance(CARD_BY_ID.get('status_nervous')!);
    const topKeep = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    s.state.drawPile = [topBlack, topPurple, topKeep];
    s.state.hand = [pr];
    expect(s.playCard(pr.uid, undefined, true).ok).toBe(true);
    expect(s.state.pendingChoice?.kind).toBe('scry_deck');
    expect(
      s.resolvePendingChoice({
        kind: 'scry_deck',
        actions: {
          [topBlack.uid]: 'destroy',
          [topPurple.uid]: 'destroy',
          [topKeep.uid]: 'top',
        },
      }).ok,
    ).toBe(true);
    expect(s.state.hand.some((c) => c.uid === topKeep.uid)).toBe(true);
    expect(s.state.drawPile).toHaveLength(0);
    expect(s.state.discardPile.some((c) => c.uid === topBlack.uid || c.uid === topPurple.uid)).toBe(false);
    expect(s.state.exhaustPile.some((c) => c.uid === topBlack.uid || c.uid === topPurple.uid)).toBe(false);
    void antiFan;
  });

  it('⑦ 常规出牌态硬拦截：unplayable/black 诅咒牌在 battle 与 battle-interactive 入口直接拒绝，绝不进弃牌堆', () => {
    const s = new BattleSession({
      enemy: CLEAN_ENEMY,
      members: TEAM_NPCS,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('BLACK-HARD-GUARD'),
    });
    const curseDef = CARD_BY_ID.get('curse_high_pitch')!;
    expect(curseDef.color).toBe('black');
    expect(curseDef.unplayable).toBe(true);

    const curse = createCardInstance(curseDef);
    const nonBlackUnplayable = createCardInstance({
      id: 'test_unplayable_white',
      name: '测试不可打白牌',
      color: 'white',
      rarity: 'token',
      text: '无法打出',
      unplayable: true,
    });
    s.state.hand = [curse, nonBlackUnplayable];
    s.state.discardPile = [];

    expect(s.canPlayCard(curse.uid).ok).toBe(false);
    expect(s.playCard(curse.uid).ok).toBe(false);
    expect(s.playCard(curse.uid, undefined, true).ok).toBe(false);
    expect(s.playCard(nonBlackUnplayable.uid).ok).toBe(false);
    expect(s.state.hand.map((c) => c.uid)).toEqual([curse.uid, nonBlackUnplayable.uid]);
    expect(s.state.discardPile).toHaveLength(0);

    // 即使在 battle-interactive 入口层遭遇伪造状态残影，也必须直接拒绝
    const ih = createInteractiveHooks(s.state, new MultiStreamRng('IH-GUARD'), () => []);
    expect(tryBeginInteractiveEffect(s.state, curse, undefined, ih)).toBeNull();
    s.state.pendingChoice = { kind: 'copy_hand_card', card: curse, count: 1, grantExhaust: true };
    expect(s.resolvePendingChoice({ kind: 'copy_hand_card', copyHandUid: nonBlackUnplayable.uid }).ok).toBe(false);
    expect(applyPendingChoice(s.state, s.state.pendingChoice, { kind: 'copy_hand_card', copyHandUid: nonBlackUnplayable.uid }, ih).ok).toBe(false);
    expect(s.state.discardPile).toHaveLength(0);
  });
});
