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
  it('simulates multi-turn battle against 冷场观众 (280) with new 9-card starter deck', () => {
    const enemy = ENEMY_BY_ID.get('enemy_cold_crowd')!;
    const session = new BattleSession({
      enemy,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('COLD-CROWD-V45'),
      replay: new ReplayRecorder('COLD-CROWD-V45'),
      handSize: 5,
    });

    // Turn 1: 后台筹备 + 后台打光 + 全力弹奏(slot 4: 12+5=17) + 全力一击(×1.5 -> floor(17*1.5)=25)
    const fodder = createCardInstance(card('starter_full_play'));
    session.state.hand = [
      createCardInstance(card('starter_backstage_prep')),
      createCardInstance(card('starter_backstage_light')),
      createCardInstance(card('starter_full_play')),
      createCardInstance(card('starter_full_strike')),
      fodder,
    ];
    expect(session.playCard(session.state.hand[0]!.uid).ok).toBe(true);
    expect(session.playCard(session.state.hand.find((c) => c.defId === 'starter_backstage_light')!.uid).ok).toBe(true);
    expect(session.playCard(session.state.hand.find((c) => c.defId === 'starter_full_play')!.uid, { memberSlot: 4 }).ok).toBe(true);
    expect(
      session.playCard(session.state.hand.find((c) => c.defId === 'starter_full_strike')!.uid, {
        memberSlot: 4,
        discardHandUid: fodder.uid,
      }).ok,
    ).toBe(true);
    // V5.1 乐奈 base 9 -> +5 = 14 -> ×1.5 = 21
    expect(getMemberCurrentScore(session.state.members[4]!)).toBe(21);

    // 慢热前两回合锁定倍率 ×1.0；基础 37 - 9 + 21 = 49
    const t1 = session.perform();
    expect(t1.teamBaseMult).toBe(1.0);
    expect(t1.turnScore).toBe(49);
    expect(session.state.backstage).toHaveLength(0);

    // Turn 2: 依然锁定 ×1.0
    const t2 = session.perform();
    expect(t2.teamBaseMult).toBe(1.0);

    // Turn 3: 慢热结束；后台筹备 + 后台打光(+0.4) + 全力弹奏(slot 4) + 全力一击(×1.5 -> 21) => 49 * 1.4 = 68
    const fodder3 = createCardInstance(card('starter_full_play'));
    session.state.hand = [
      createCardInstance(card('starter_backstage_prep')),
      createCardInstance(card('starter_backstage_light')),
      createCardInstance(card('starter_full_play')),
      createCardInstance(card('starter_full_strike')),
      fodder3,
    ];
    expect(session.playCard(session.state.hand[0]!.uid).ok).toBe(true);
    expect(session.playCard(session.state.hand.find((c) => c.defId === 'starter_backstage_light')!.uid).ok).toBe(true);
    expect(session.playCard(session.state.hand.find((c) => c.defId === 'starter_full_play')!.uid, { memberSlot: 4 }).ok).toBe(true);
    expect(
      session.playCard(session.state.hand.find((c) => c.defId === 'starter_full_strike')!.uid, {
        memberSlot: 4,
        discardHandUid: fodder3.uid,
      }).ok,
    ).toBe(true);
    const t3 = session.perform();
    expect(t3.teamBaseMult).toBeCloseTo(1.4, 4);
    expect(t3.turnScore).toBe(Math.floor(49 * 1.4));

    // Turn 4: 灯光拉满 (×1.25) + 全场打Call (+38) + 后台打光 (+0.4) + 全力弹奏 (+5) + 王炸破音 (×2.0) 收尾击破 280
    const d1 = createCardInstance(card('starter_full_play'));
    const d2 = createCardInstance(card('starter_full_play'));
    const p1 = createCardInstance(card('starter_backstage_prep'));
    const p2 = createCardInstance(card('starter_backstage_prep'));
    const p3 = createCardInstance(card('starter_backstage_prep'));
    const light4 = createCardInstance(card('starter_backstage_light'));
    const maxLights4 = createCardInstance(card('yellow_max_lights'));
    const crowdCall4 = createCardInstance(card('yellow_crowd_call'));
    const buff4 = createCardInstance(card('starter_full_play'));
    const scream4 = createCardInstance(card('red_overdrive_scream'));
    session.state.hand = [p1, light4, p2, maxLights4, p3, crowdCall4, buff4, scream4, d1, d2];
    expect(session.playCard(p1.uid).ok).toBe(true);
    expect(session.playCard(light4.uid).ok).toBe(true);
    expect(session.playCard(p2.uid).ok).toBe(true);
    expect(session.playCard(maxLights4.uid).ok).toBe(true);
    expect(session.playCard(p3.uid).ok).toBe(true);
    expect(session.playCard(crowdCall4.uid).ok).toBe(true);
    expect(session.playCard(buff4.uid, { memberSlot: 4 }).ok).toBe(true);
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

    // 3. 硬扛压力生成 2 层紫牌「紧张」→「走后门」置入非驻场手牌（大功率音响，V5.1 防逃课①不触发入场）→「深呼吸别慌」精准解放紫牌 +1.2 倍率
    const tank = createCardInstance(card('blue_tank_pressure'));
    const backdoor = createCardInstance(card('blue_backdoor'));
    const bigAmp = createCardInstance(card('yellow_big_amp'));
    const deepBreath = createCardInstance(card('yellow_deep_breath'));
    session.state.hand = [tank, backdoor, bigAmp, deepBreath];
    expect(session.playCard(tank.uid).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe(NERVOUS_STATUS_ID);
    expect(session.state.backstage[0]?.stacks).toBe(2);
    // 走后门将「大功率音响」置入后台顶部（标记 placedWithoutEntry，且紧张变成第 2 张）
    expect(session.playCard(backdoor.uid, { putBackstageHandUid: bigAmp.uid }).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe('yellow_big_amp');
    expect(session.state.backstage[0]?.placedWithoutEntry).toBe(true);
    expect(session.state.backstage[1]?.defId).toBe(NERVOUS_STATUS_ID);
    // 深呼吸别慌跳过顶部的大功率音响，精准解放「紧张」（紫牌）
    expect(session.playCard(deepBreath.uid).ok).toBe(true);
    expect(session.state.backstage.some((c) => c.defId === NERVOUS_STATUS_ID)).toBe(false);
    expect(session.state.backstage.some((c) => c.defId === 'yellow_big_amp')).toBe(true);

    // 4. 全场打Call (+38 演奏固定分) & 加钱居士 (V5.1 抽至 6 张手牌并消耗)
    const crowdCall = createCardInstance(card('yellow_crowd_call'));
    const payWin = createCardInstance(card('blue_pay_to_win'));
    session.state.hand = [crowdCall, payWin];
    session.state.drawPile = Array.from({ length: 10 }, () => createCardInstance(card('starter_full_play')));
    expect(session.playCard(crowdCall.uid).ok).toBe(true);
    expect(session.playCard(payWin.uid).ok).toBe(true);
    expect(session.state.hand).toHaveLength(6);
    expect(session.state.exhaustPile.some((c) => c.defId === 'blue_pay_to_win')).toBe(true);

    // 5. 演奏结算：包含全场打Call +38 固定分；被置入的「大功率音响」不触发入场(+0.6被拦截！)且留驻后台当垫脚
    const perf = session.perform();
    expect(perf.performFlatBonus).toBe(38);
    expect(perf.teamBaseMult).toBeCloseTo(1.0, 4);
    expect(session.state.backstage.some((c) => c.defId === 'yellow_big_amp')).toBe(true);
  });

  it('enforces enemy traits (星探 biased_spotlight / 暗箱评审团 compressed_backstage) and 10-card hand cap', () => {
    const elite = ENEMY_BY_ID.get('enemy_strict_scout')!;
    const eliteSession = new BattleSession({
      enemy: elite,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ELITE-V45'),
    });
    const fullPlay = createCardInstance(card('starter_full_play'));
    const micGrab = createCardInstance(card('red_mic_grab'));
    eliteSession.state.hand = [fullPlay, micGrab];
    // 星探禁止红牌指定 3 号位，但非指定的「抢麦独唱」仍可作用于 3 号位
    expect(eliteSession.canPlayCard(fullPlay.uid, { memberSlot: 2 }).ok).toBe(false);
    expect(eliteSession.playCard(fullPlay.uid, { memberSlot: 4 }).ok).toBe(true);
    expect(eliteSession.playCard(micGrab.uid).ok).toBe(true);
    expect(eliteSession.state.members[2]?.tempBonus).toBe(10);

    // Boss 暗箱评审团：后台上限 4 格，解放/消耗后台需求 +1
    const boss = ENEMY_BY_ID.get('enemy_rigged_jury')!;
    const bossSession = new BattleSession({
      enemy: boss,
      members: PHASE1_MEMBERS,
      deck: buildDeckWithMemberStarters(PHASE1_MEMBERS.map((def) => ({ def, level: 1 as const }))),
      rng: new MultiStreamRng('BOSS-V45'),
    });
    expect(bossSession.state.backstageCapacity).toBe(4);
    pushToBackstage(bossSession.state.backstage, createCardInstance(card('starter_backstage_prep')), 'top', bossSession.state.discardPile, 4);
    const light = createCardInstance(card('starter_backstage_light'));
    bossSession.state.hand = [light];
    // 正常需解放 1 张，Boss 使需求 +1 = 2 张，仅 1 张后台时不可打出
    expect(bossSession.canPlayCard(light.uid).ok).toBe(false);

    // 10 张手牌上限校验
    bossSession.drawCards(20);
    expect(bossSession.state.hand.length).toBeLessThanOrEqual(MAX_HAND_SIZE);
  });

  it('covers remaining Act 1 general cards: 大力出奇迹, 边路偷家, 气势拉满, 先画大饼, 拔掉电源, 一键清场, 安可返场', () => {
    const enemy = ENEMY_BY_ID.get('enemy_cold_crowd')!;
    const session = new BattleSession({
      enemy: { ...enemy, traitId: undefined, targetScore: 9999 },
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V45-GENERAL-REMAINING'),
    });
    session.state.drawPile = Array.from({ length: 12 }, () => createCardInstance(card('starter_full_play')));

    // 1. 气势拉满：生成 2 层气势投入后台
    const fullMomentum = createCardInstance(card('red_full_momentum'));
    const bruteForce = createCardInstance(card('red_brute_force'));
    const sideSneak = createCardInstance(card('red_side_sneak'));
    const emptyPromise = createCardInstance(card('blue_empty_promise'));
    const f1 = createCardInstance(card('starter_full_play'));
    const f2 = createCardInstance(card('starter_full_play'));
    const f3 = createCardInstance(card('starter_full_play'));
    session.state.hand = [fullMomentum, bruteForce, sideSneak, emptyPromise, f1, f2, f3];

    expect(session.playCard(fullMomentum.uid).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe('status_momentum');
    expect(session.state.backstage[0]?.stacks).toBe(2);

    // 2. 大力出奇迹：V5.1 弃 2 牌，目标角色 +16（气势 2 层额外 +4 = +20 -> slot 1: 9+20=29）
    expect(session.playCard(bruteForce.uid, { memberSlot: 1, preCostDiscardUids: [f1.uid, f2.uid] }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[1]!)).toBe(29);

    // 3. 边路偷家：V5.1 弃 1 牌，1/5 号位各 +9（气势 2 层各额外 +4 = +13 -> slot 0: 5+13=18, slot 4: 9+13=22）
    expect(session.playCard(sideSneak.uid, { discardHandUid: f3.uid }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[0]!)).toBe(18);
    expect(getMemberCurrentScore(session.state.members[4]!)).toBe(22);

    // 4. 先画大饼：带保留属性，打出抽 1 张并投入后台
    expect(emptyPromise.retain).toBe(true);
    const handBeforePromise = session.state.hand.length;
    expect(session.playCard(emptyPromise.uid).ok).toBe(true);
    expect(session.state.hand.length).toBe(handBeforePromise); // -1 +1
    expect(session.state.backstage[0]?.defId).toBe('blue_empty_promise');

    // 5. 拔掉电源：解放后台 1 张牌（先画大饼），抽 2 张
    const unplug = createCardInstance(card('blue_unplug'));
    session.state.hand = [unplug];
    expect(session.playCard(unplug.uid).ok).toBe(true);
    expect(session.state.hand).toHaveLength(2);
    expect(session.state.discardPile.some((c) => c.defId === 'blue_empty_promise')).toBe(true);

    // 6. 一键清场：消耗后台顶 2 张牌，抽 2 张
    pushToBackstage(session.state.backstage, createCardInstance(card('starter_backstage_prep')), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(card('starter_backstage_prep')), 'top', session.state.discardPile, 6);
    const clearField = createCardInstance(card('blue_clear_field'));
    session.state.hand = [clearField];
    expect(session.playCard(clearField.uid).ok).toBe(true);
    expect(session.state.hand).toHaveLength(2);
    expect(session.state.exhaustPile.filter((c) => c.defId === 'starter_backstage_prep')).toHaveLength(2);

    // 7. 安可返场：V5.1 改为入场（消耗后台 2 张，独立倍率 ×1.45，演奏后进弃牌堆）
    pushToBackstage(session.state.backstage, createCardInstance(card('token_blank_prep')), 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(card('token_blank_prep')), 'top', session.state.discardPile, 6);
    const encore = createCardInstance(card('yellow_encore_return'));
    session.state.hand = [encore];
    expect(session.playCard(encore.uid).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe('yellow_encore_return');

    const res = session.perform();
    expect(res.teamIndepMultProduct).toBeCloseTo(1.45, 4);
    expect(session.state.backstage.some((c) => c.defId === 'yellow_encore_return')).toBe(false);
  });
});
