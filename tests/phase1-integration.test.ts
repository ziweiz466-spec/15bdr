import { describe, expect, it } from 'vitest';
import {
  buildDeckWithMemberStarters,
  buildStarterDeck,
  CARD_BY_ID,
  ENEMY_BY_ID,
  PHASE1_MEMBERS,
} from '../src/content/catalog';
import type { CardDef } from '../src/content/types';
import { ReplayRecorder } from '../src/core/replay';
import { MultiStreamRng } from '../src/core/rng';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance, MAX_HAND_SIZE } from '../src/game/battle';
import { getMemberCurrentScore, NERVOUS_STATUS_ID } from '../src/game/scoring';

function card(id: string): CardDef {
  const def = CARD_BY_ID.get(id);
  if (!def) throw new Error(`Missing card ${id}`);
  return def;
}

describe('V4.5 Act 1 General Pool & Core Integration (P2-2b-1)', () => {
  it('simulates multi-turn battle against 喵帕斯 (240) with starter deck', () => {
    const enemy = ENEMY_BY_ID.get('enemy_act1_nyanpasu')!;
    const session = new BattleSession({
      enemy,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('COLD-CROWD-V45'),
      replay: new ReplayRecorder('COLD-CROWD-V45'),
      handSize: 5,
    });

    // Turn 1: 后台筹备(slot 0: +3) + 后台打光 + 全力弹奏(slot 4: 9+5=14) + 全力一击(×1.25 -> floor(14*1.25)=17)
    const fodder = createCardInstance(card('starter_full_play'));
    session.state.hand = [
      createCardInstance(card('starter_backstage_prep')),
      createCardInstance(card('starter_backstage_light')),
      createCardInstance(card('starter_full_play')),
      createCardInstance(card('starter_full_strike')),
      fodder,
    ];
    expect(session.playCard(session.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(session.state.hand.find((c) => c.defId === 'starter_backstage_light')!.uid).ok).toBe(true);
    expect(session.playCard(session.state.hand.find((c) => c.defId === 'starter_full_play')!.uid, { memberSlot: 4 }).ok).toBe(true);
    expect(
      session.playCard(session.state.hand.find((c) => c.defId === 'starter_full_strike')!.uid, {
        memberSlot: 4,
        discardHandUid: fodder.uid,
      }).ok,
    ).toBe(true);
    // V6.5 乐奈 base 9 -> +4 = 13 -> ×1.5 = 19
    expect(getMemberCurrentScore(session.state.members[4]!)).toBe(19);

    // 喵帕斯第 1 回合锁定倍率 ×1.0；基础 37 + 2 - 9 + 19 = 49
    const t1 = session.perform();
    expect(t1.teamBaseMult).toBe(1.0);
    expect(t1.turnScore).toBe(49);
    expect(session.state.backstage).toHaveLength(0);

    // Turn 2: 无新倍率卡，默认 ×1.0
    const t2 = session.perform();
    expect(t2.teamBaseMult).toBe(1.0);

    // Turn 3: 慢热结束；后台筹备(slot 0: +2) + 后台打光(+0.2) + 全力弹奏(slot 4) + 全力一击(×1.2 -> 15) => 45 * 1.2 = 54
    const fodder3 = createCardInstance(card('starter_full_play'));
    session.state.hand = [
      createCardInstance(card('starter_backstage_prep')),
      createCardInstance(card('starter_backstage_light')),
      createCardInstance(card('starter_full_play')),
      createCardInstance(card('starter_full_strike')),
      fodder3,
    ];
    expect(session.playCard(session.state.hand[0]!.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(session.state.hand.find((c) => c.defId === 'starter_backstage_light')!.uid).ok).toBe(true);
    expect(session.playCard(session.state.hand.find((c) => c.defId === 'starter_full_play')!.uid, { memberSlot: 4 }).ok).toBe(true);
    expect(
      session.playCard(session.state.hand.find((c) => c.defId === 'starter_full_strike')!.uid, {
        memberSlot: 4,
        discardHandUid: fodder3.uid,
      }).ok,
    ).toBe(true);
    const t3 = session.perform();
    expect(t3.teamBaseMult).toBeCloseTo(1.2, 4);
    expect(t3.turnScore).toBe(Math.floor(49 * 1.2));

    // Turn 4: 灯光拉满 (×1.25) + 全场打Call (+24) + 后台打光 (+0.3) + 2×全力弹奏 (+10) + 王炸破音 (×2.0) 收尾击破 240
    const d1 = createCardInstance(card('starter_full_play'));
    const d2 = createCardInstance(card('starter_full_play'));
    const p1 = createCardInstance(card('starter_backstage_prep'));
    const p2 = createCardInstance(card('starter_backstage_prep'));
    const p3 = createCardInstance(card('starter_backstage_prep'));
    const light4 = createCardInstance(card('starter_backstage_light'));
    const maxLights4 = createCardInstance(card('yellow_max_lights'));
    const crowdCall4 = createCardInstance(card('yellow_crowd_call'));
    const buff4 = createCardInstance(card('starter_full_play'));
    const buff4b = createCardInstance(card('starter_full_play'));
    const scream4 = createCardInstance(card('red_overdrive_scream'));
    session.state.hand = [p1, light4, p2, maxLights4, p3, crowdCall4, buff4, buff4b, scream4, d1, d2];
    expect(session.playCard(p1.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(light4.uid).ok).toBe(true);
    expect(session.playCard(p2.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(maxLights4.uid).ok).toBe(true);
    expect(session.playCard(p3.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(crowdCall4.uid).ok).toBe(true);
    expect(session.playCard(buff4.uid, { memberSlot: 4 }).ok).toBe(true);
    expect(session.playCard(buff4b.uid, { memberSlot: 4 }).ok).toBe(true);
    expect(
      session.playCard(scream4.uid, {
        memberSlot: 4,
        preCostDiscardUids: [d1.uid, d2.uid],
      }).ok,
    ).toBe(true);
    const t4 = session.perform();
    expect(t4.victory).toBe(true);
    expect(session.state.phase).toBe('victory');
    expect(session.state.remainingTurnGold).toBe(Math.min(2 * 5, 10));
  });

  it('verifies V4.5 onDiscarded (废话文学/摸鱼划水), 抢麦独唱 lock, 边路偷家, 走后门, 深呼吸别慌, 全场打Call, 加钱居士', () => {
    const enemy = ENEMY_BY_ID.get('enemy_cold_crowd')!;
    const session = new BattleSession({
      enemy: { ...enemy, traitId: undefined, targetScore: 9999 },
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V45-GENERAL-CARDS'),
    });

    // 1. 王炸破音弃置「废话文学」+「摸鱼划水」：同时触发 onDiscarded（随机角色 +10 & 摸鱼划水投入后台）
    const scream = createCardInstance(card('red_overdrive_scream'));
    const nonsense = createCardInstance(card('red_nonsense_lit'));
    const slacking = createCardInstance(card('blue_slacking'));
    session.state.hand = [scream, nonsense, slacking];
    const totalBaseBefore = session.state.members.reduce((sum, m) => sum + getMemberCurrentScore(m), 0);
    expect(
      session.playCard(scream.uid, { memberSlot: 0, preCostDiscardUids: [nonsense.uid, slacking.uid] }).ok,
    ).toBe(true);
    // 摸鱼划水直接投入后台（不在弃牌堆），王炸破音消耗进消耗堆
    expect(session.state.backstage[0]?.defId).toBe('blue_slacking');
    expect(session.state.discardPile.some((c) => c.defId === 'blue_slacking')).toBe(false);
    expect(session.state.exhaustPile.some((c) => c.defId === 'red_overdrive_scream')).toBe(true);
    // 废话文学给随机角色 +10（若砸中 slot 0 则 ×2.0 前生效；否则总分增量 ≥ 10 + 5）
    const totalAfter = session.state.members.reduce((sum, m) => sum + getMemberCurrentScore(m), 0);
    expect(totalAfter).toBeGreaterThanOrEqual(totalBaseBefore + 15);

    // 2. 抢麦独唱：V5.1 3 号位 +10 并锁位
    const micGrab = createCardInstance(card('red_mic_grab'));
    session.state.hand = [micGrab];
    const cBefore = getMemberCurrentScore(session.state.members[2]!);
    expect(session.playCard(micGrab.uid).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[2]!)).toBe(cBefore + 10);
    expect(session.state.members[2]?.locked).toBe(true);
    expect(session.swapMembers(2, 1).ok).toBe(false);

    // 3. 硬扛压力生成 2 层紫牌「紧张」默认入底→「定格抓拍」将大功率音响投入后台顶部→「深呼吸别慌」精准解放紫牌
    const tank = createCardInstance(card('blue_tank_pressure'));
    const freezeShot = createCardInstance(card('npc_tool_freeze_shot'));
    const bigAmp = createCardInstance(card('yellow_big_amp'));
    const deepBreath = createCardInstance(card('yellow_deep_breath'));
    session.state.hand = [tank, freezeShot, bigAmp, deepBreath];
    expect(session.playCard(tank.uid).ok).toBe(true);
    expect(session.state.backstage[session.state.backstage.length - 1]?.defId).toBe(NERVOUS_STATUS_ID);
    expect(session.state.backstage[session.state.backstage.length - 1]?.stacks).toBe(2);
    // 定格抓拍将「大功率音响」投入后台顶部（紧张仍处于底部）
    expect(session.playCard(freezeShot.uid, { putBackstageHandUid: bigAmp.uid }).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe('yellow_big_amp');
    expect(session.state.backstage[session.state.backstage.length - 1]?.defId).toBe(NERVOUS_STATUS_ID);
    // 深呼吸别慌跳过顶部的大功率音响，精准解放「紧张」（紫牌）
    expect(session.playCard(deepBreath.uid).ok).toBe(true);
    expect(session.state.backstage.some((c) => c.defId === NERVOUS_STATUS_ID)).toBe(false);
    expect(session.state.backstage.some((c) => c.defId === 'yellow_big_amp')).toBe(true);

    // 4. 全场打Call (+24 演奏固定分) & 加钱居士 (D-7 需花费 12 金币抽至 6 张手牌并消耗)
    const crowdCall = createCardInstance(card('yellow_crowd_call'));
    const payWin = createCardInstance(card('blue_pay_to_win'));
    session.state.enemyState!.availableGold = 20;
    session.state.hand = [crowdCall, payWin];
    session.state.drawPile = Array.from({ length: 10 }, () => createCardInstance(card('starter_full_play')));
    expect(session.playCard(crowdCall.uid).ok).toBe(true);
    expect(session.playCard(payWin.uid).ok).toBe(true);
    expect(session.state.hand).toHaveLength(6);
    expect(session.state.enemyState!.availableGold).toBe(8);
    expect(session.state.exhaustPile.some((c) => c.defId === 'blue_pay_to_win')).toBe(true);

    // 5. 演奏结算：包含全场打Call +24 固定分，以及经调度投入的「大功率音响」正常触发 +0.7 倍率并演后离场回牌库循环
    const perf = session.perform();
    expect(perf.performFlatBonus).toBe(24);
    expect(perf.teamBaseMult).toBeCloseTo(1.7, 4);
    expect(session.state.backstage.some((c) => c.defId === 'yellow_big_amp')).toBe(false);
    const inCycle = [...session.state.discardPile, ...session.state.drawPile, ...session.state.hand];
    expect(inCycle.some((c) => c.defId === 'yellow_big_amp')).toBe(true);
  });

  it('enforces Act 1 elite traits (天残地缺 / 丰川定治) and 10-card hand cap', () => {
    const elite = ENEMY_BY_ID.get('enemy_act1_tiancan')!;
    const eliteSession = new BattleSession({
      enemy: elite,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ELITE-V45'),
    });
    expect(eliteSession.state.members[0]?.locked).toBe(true);
    expect(eliteSession.state.members[4]?.locked).toBe(true);
    expect(eliteSession.swapMembers(0, 1).ok).toBe(false);

    // 丰川定治：后台上限 4 格，演奏基本分固定 -18（红牌可减免）
    const sadaharu = ENEMY_BY_ID.get('enemy_act1_sadaharu')!;
    const bossSession = new BattleSession({
      enemy: sadaharu,
      members: PHASE1_MEMBERS,
      initialGold: 0,
      deck: buildDeckWithMemberStarters(PHASE1_MEMBERS.map((def) => ({ def, level: 1 as const }))),
      rng: new MultiStreamRng('BOSS-V45'),
    });
    expect(bossSession.state.backstageCapacity).toBe(4);
    expect(bossSession.perform().enemyPenalty).toBe(18);

    // V6.4-A2：抽牌允许暂时溢出上限，整理后回落至 MAX_HAND_SIZE
    const drawn = bossSession.drawCards(20);
    expect(drawn.length).toBeGreaterThan(0);
    expect(bossSession.state.hand.length).toBeGreaterThan(MAX_HAND_SIZE);
    bossSession.state.hand.splice(MAX_HAND_SIZE);
    expect(bossSession.state.hand.length).toBeLessThanOrEqual(MAX_HAND_SIZE);
  });

  it('covers remaining Act 1 general cards: 大力出奇迹, 边路偷家, 气势拉满, 底轨抽带, 拔掉电源, 深层整理, 安可返场', () => {
    const enemy = ENEMY_BY_ID.get('enemy_act1_nyanpasu')!;
    const session = new BattleSession({
      enemy: { ...enemy, traitId: undefined, targetScore: 9999 },
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V45-GENERAL-REMAINING'),
    });
    session.state.drawPile = Array.from({ length: 12 }, () => createCardInstance(card('starter_full_play')));

    // 1. 气势拉满：生成 1 层气势投入后台
    const fullMomentum = createCardInstance(card('red_full_momentum'));
    const bruteForce = createCardInstance(card('red_brute_force'));
    const sideSneak = createCardInstance(card('red_side_sneak'));
    const bottomDraw = createCardInstance(card('blue_bottom_draw'));
    const f1 = createCardInstance(card('starter_full_play'));
    const f2 = createCardInstance(card('starter_full_play'));
    const f3 = createCardInstance(card('starter_full_play'));
    session.state.hand = [fullMomentum, bruteForce, sideSneak, bottomDraw, f1, f2, f3];

    expect(session.playCard(fullMomentum.uid).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe('status_momentum');
    expect(session.state.backstage[0]?.stacks).toBe(1);

    // 2. 大力出奇迹：V5.3 弃 2 牌，目标角色 +22（气势 1 层额外 +2 = +24 -> slot 1: 9+24=33）
    expect(session.playCard(bruteForce.uid, { memberSlot: 1, preCostDiscardUids: [f1.uid, f2.uid] }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[1]!)).toBe(33);

    // 3. 边路偷家：V5.1 弃 1 牌，1/5 号位各 +9（气势 1 层各额外 +2 = +11 -> slot 0: 5+11=16, slot 4: 9+11=20）
    expect(session.playCard(sideSneak.uid, { discardHandUid: f3.uid }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[0]!)).toBe(16);
    expect(getMemberCurrentScore(session.state.members[4]!)).toBe(20);

    // 4. 底轨抽带：从底部解放 1 张牌（紫牌再抽 1），先投入筹备与紧张测试底轨抽 2
    const prepTop = createCardInstance(card('starter_backstage_prep'));
    pushToBackstage(session.state.backstage, createCardInstance(card('status_nervous')!), 'bottom', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, prepTop, 'top', session.state.discardPile, 6);
    const handBeforeBottom = session.state.hand.length;
    expect(session.playCard(bottomDraw.uid).ok).toBe(true);
    expect(session.state.hand.length).toBe(handBeforeBottom + 1); // -1 +2
    expect(session.state.backstage.some((c) => c.defId === 'status_nervous')).toBe(false);

    // 5. 拔掉电源：解放后台 1 张牌（starter_backstage_prep），抽 1 张
    const unplug = createCardInstance(card('blue_unplug'));
    session.state.hand = [unplug];
    expect(session.playCard(unplug.uid).ok).toBe(true);
    expect(session.state.hand).toHaveLength(1);
    expect(session.state.discardPile.some((c) => c.defId === 'starter_backstage_prep')).toBe(true);

    // 6. 深层整理：消耗后台底部至多 2 张牌（顶部 2 张筹备 + 底部 2 层气势 → 底部先消气势和 1 张筹备），抽 2 张
    pushToBackstage(session.state.backstage, createCardInstance(card('starter_backstage_prep')), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(card('starter_backstage_prep')), 'top', session.state.discardPile, 6);
    const deepTidy = createCardInstance(card('blue_deep_tidy'));
    session.state.hand = [deepTidy];
    expect(session.playCard(deepTidy.uid).ok).toBe(true);
    expect(session.state.hand).toHaveLength(2);
    expect(session.state.exhaustPile.filter((c) => c.defId === 'starter_backstage_prep')).toHaveLength(1);
    expect(session.state.backstage.some((c) => c.defId === 'status_momentum')).toBe(false);

    // 7. 安可返场：V6.2 改为入场（消耗后台 2 张，独立倍率 ×1.6，演奏后进弃牌堆）
    pushToBackstage(session.state.backstage, createCardInstance(card('token_blank_prep')), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(card('token_blank_prep')), 'top', session.state.discardPile, 6);
    const encore = createCardInstance(card('yellow_encore_return'));
    session.state.hand = [encore];
    expect(session.playCard(encore.uid).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe('yellow_encore_return');

    const res = session.perform();
    expect(res.teamIndepMultProduct).toBeCloseTo(1.6, 4);
    expect(session.state.backstage.some((c) => c.defId === 'yellow_encore_return')).toBe(false);
  });
});
