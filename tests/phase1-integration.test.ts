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
import { NERVOUS_STATUS_ID } from '../src/game/scoring';

function card(id: string): CardDef {
  const def = CARD_BY_ID.get(id);
  if (!def) throw new Error(`Missing card ${id}`);
  return def;
}

describe('Phase 1 Full Integration & Mechanics', () => {
  it('simulates a full multi-turn battle against 冷场观众 with starter deck and slow_start lock', () => {
    const enemy = ENEMY_BY_ID.get('enemy_cold_crowd')!;
    const session = new BattleSession({
      enemy,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('COLD-CROWD-RUN'),
      replay: new ReplayRecorder('COLD-CROWD-RUN'),
      handSize: 5,
    });

    // Turn 1: put yellow backstagePerform in backstage, verify mult is locked at x1.0
    session.state.hand = [
      createCardInstance(card('starter_charge_beat')),
      createCardInstance(card('starter_light_chord')),
      createCardInstance(card('starter_pluck')),
    ];
    expect(session.playCard(session.state.hand[0]!.uid).ok).toBe(true);
    const chord = session.state.hand.find((c) => c.defId === 'starter_light_chord')!;
    expect(session.playCard(chord.uid).ok).toBe(true);
    const pluck = session.state.hand.find((c) => c.defId === 'starter_pluck')!;
    expect(session.playCard(pluck.uid, { memberSlot: 2 }).ok).toBe(true);

    const t1 = session.perform();
    // 慢热锁定前两回合演奏倍率为 1.0，但后台演出牌结算后依然离开后台进入弃牌堆循环
    expect(t1.teamBaseMult).toBe(1.0);
    expect(t1.teamIndepMultProduct).toBe(1.0);
    expect(t1.turnScore).toBe(46); // 40 base + 6 temp
    expect(session.state.backstage).toHaveLength(0);
    expect(session.state.exhaustPile.some((c) => c.defId === 'starter_light_chord')).toBe(false);
    expect(
      [...session.state.discardPile, ...session.state.drawPile, ...session.state.hand].some(
        (c) => c.defId === 'starter_light_chord',
      ),
    ).toBe(true);

    // Turn 2: mult still locked at 1.0
    const t2 = session.perform();
    expect(t2.teamBaseMult).toBe(1.0);
    expect(t2.victory).toBe(false);

    // Turn 3: slow_start wears off; play 2x 蓄能节拍 + 燃情副歌 + 聚光 C 位 + 拨弦 to win
    session.state.hand = [
      createCardInstance(card('starter_charge_beat')),
      createCardInstance(card('starter_charge_beat')),
      createCardInstance(card('starter_passionate_chorus')),
      createCardInstance(card('starter_pluck')),
      createCardInstance(card('starter_spotlight_center')),
    ];
    expect(session.playCard(session.state.hand[0]!.uid).ok).toBe(true);
    expect(session.playCard(session.state.hand[0]!.uid).ok).toBe(true);
    const chorus = session.state.hand.find((c) => c.defId === 'starter_passionate_chorus')!;
    expect(session.playCard(chorus.uid).ok).toBe(true);
    const t3Pluck = session.state.hand.find((c) => c.defId === 'starter_pluck')!;
    // 3号位是长崎素世(8)，先喂拨弦(+6 -> 14)，再打聚光C位(>=14 -> +0.4个人倍率)
    expect(session.playCard(t3Pluck.uid, { memberSlot: 2 }).ok).toBe(true);
    const spot = session.state.hand.find((c) => c.defId === 'starter_spotlight_center')!;
    expect(session.playCard(spot.uid).ok).toBe(true);

    const t3 = session.perform();
    expect(t3.teamIndepMultProduct).toBe(1.35);
    expect(t3.victory).toBe(false);

    // Turn 4: 再来一轮轻快和弦 + 聚光 C 位 + 拨弦 收尾击破 210 目标分
    session.state.hand = [
      createCardInstance(card('starter_charge_beat')),
      createCardInstance(card('starter_light_chord')),
      createCardInstance(card('starter_pluck')),
      createCardInstance(card('starter_spotlight_center')),
    ];
    expect(session.playCard(session.state.hand[0]!.uid).ok).toBe(true);
    expect(session.playCard(session.state.hand.find((c) => c.defId === 'starter_light_chord')!.uid).ok).toBe(true);
    expect(session.playCard(session.state.hand.find((c) => c.defId === 'starter_pluck')!.uid, { memberSlot: 2 }).ok).toBe(true);
    expect(session.playCard(session.state.hand.find((c) => c.defId === 'starter_spotlight_center')!.uid).ok).toBe(true);

    const t4 = session.perform();
    expect(t4.teamBaseMult).toBe(1.35);
    expect(t4.victory).toBe(true);
    expect(session.state.phase).toBe('victory');
    expect(session.state.remainingTurnGold).toBe(2 * 15);
  });

  it('enforces 严苛的唱片星探 biased_spotlight and 暗箱评审团 compressed_backstage + skip-cost combo', () => {
    const elite = ENEMY_BY_ID.get('enemy_strict_scout')!;
    const eliteSession = new BattleSession({
      enemy: elite,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('ELITE-TEST'),
    });
    eliteSession.state.hand = [
      createCardInstance(card('starter_pluck')),
      createCardInstance(card('red_duo_harmony')),
    ];
    const pluck = eliteSession.state.hand[0]!;
    expect(eliteSession.canPlayCard(pluck.uid, { memberSlot: 2 }).ok).toBe(false);
    expect(eliteSession.playCard(pluck.uid, { memberSlot: 4 }).ok).toBe(true);
    // 聚光 C 位不指定目标，应仍能正常作用于 3 号位
    eliteSession.state.hand.push(createCardInstance(card('starter_spotlight_center')));
    const spot = eliteSession.state.hand.find((c) => c.defId === 'starter_spotlight_center')!;
    expect(eliteSession.playCard(spot.uid).ok).toBe(true);
    expect(eliteSession.state.members[2]!.tempBonus).toBe(4);

    // Boss 暗箱评审团：后台上限 4 格，需求 +1；用 满载泄洪 逃课打出 安可狂潮
    const boss = ENEMY_BY_ID.get('enemy_rigged_jury')!;
    const bossSession = new BattleSession({
      enemy: boss,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('BOSS-TEST'),
    });
    expect(bossSession.state.backstageCapacity).toBe(4);
    bossSession.state.hand = [
      createCardInstance(card('yellow_resident_vocal')),
      createCardInstance(card('yellow_resident_vocal')),
      createCardInstance(card('yellow_resident_vocal')),
      createCardInstance(card('yellow_resident_vocal')),
      createCardInstance(card('yellow_encore_frenzy')),
      createCardInstance(card('blue_full_flood')),
    ];
    for (let i = 0; i < 4; i += 1) {
      expect(bossSession.playCard(bossSession.state.hand[0]!.uid).ok).toBe(true);
    }
    expect(bossSession.state.backstage).toHaveLength(4);
    // 安可狂潮需要解放 3+1=4 张，先直接打可成功，但若用满载泄洪则可清场+跳过下张黄牌需求
    const flood = bossSession.state.hand.find((c) => c.defId === 'blue_full_flood')!;
    expect(bossSession.playCard(flood.uid).ok).toBe(true);
    expect(bossSession.state.backstage).toHaveLength(0);
    const encore = bossSession.state.hand.find((c) => c.defId === 'yellow_encore_frenzy')!;
    expect(bossSession.playCard(encore.uid).ok).toBe(true);

    const res = bossSession.perform();
    // 后台仅有安可狂潮 1 张：×2.2 且额外 +0.5 -> baseMult 1.5, indep 2.2
    expect(res.teamBaseMult).toBe(1.5);
    expect(res.teamIndepMultProduct).toBe(2.2);
    expect(res.turnScore).toBe(Math.floor(40 * 1.5 * 2.2));
  });

  it('verifies hidden discoverable mechanics: 秘密调音 and 回响留白', () => {
    const enemy = ENEMY_BY_ID.get('enemy_cold_crowd')!;
    const session = new BattleSession({
      enemy,
      members: PHASE1_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('HIDDEN-MECH'),
    });

    // 1. 秘密调音：消耗红 / 蓝 / 黄 / 状态
    const redCard = createCardInstance(card('starter_pluck'));
    const blueCard = createCardInstance(card('starter_charge_beat'));
    const yellowCard = createCardInstance(card('yellow_resident_vocal'));
    const statusCard = createCardInstance(card('status_momentum'), 1);

    pushToBackstage(session.state.backstage, statusCard, 'top', session.state.discardPile);
    pushToBackstage(session.state.backstage, yellowCard, 'top', session.state.discardPile);
    pushToBackstage(session.state.backstage, blueCard, 'top', session.state.discardPile);
    pushToBackstage(session.state.backstage, redCard, 'top', session.state.discardPile);

    for (let i = 0; i < 4; i += 1) {
      const tuning = createCardInstance(card('blue_secret_tuning'));
      session.state.hand.push(tuning);
      expect(session.playCard(tuning.uid).ok).toBe(true);
    }
    expect(session.state.discoveredMechanics).toEqual([
      'secret_tuning:red',
      'secret_tuning:blue',
      'secret_tuning:yellow',
      'secret_tuning:status',
    ]);
    expect(session.state.members[2]!.tempBonus).toBe(6);

    // 2. 回响留白：被解放 / 被消耗 / 被挤出
    session.state.backstage = [];
    const echo1 = createCardInstance(card('yellow_echo_blank'));
    const lib = createCardInstance(card('yellow_steady_harmony'));
    session.state.hand.push(echo1, lib);
    expect(session.playCard(echo1.uid).ok).toBe(true);
    expect(session.playCard(lib.uid).ok).toBe(true);
    expect(session.state.members[2]!.tempBonus).toBe(14); // 6 + 8

    const echo2 = createCardInstance(card('yellow_echo_blank'));
    const burn = createCardInstance(card('red_burn_bridges'));
    session.state.hand.push(echo2, burn);
    expect(session.playCard(echo2.uid).ok).toBe(true);
    expect(session.playCard(burn.uid, { memberSlot: 0 }).ok).toBe(true);

    // 放到底部并从顶部挤出
    session.state.backstage = [];
    const echo3 = createCardInstance(card('yellow_echo_blank'));
    pushToBackstage(session.state.backstage, echo3, 'bottom', session.state.discardPile);
    for (let i = 0; i < 5; i += 1) {
      pushToBackstage(session.state.backstage, createCardInstance(card('starter_charge_beat')), 'top', session.state.discardPile);
    }
    const pushTop = createCardInstance(card('yellow_resident_vocal'));
    session.state.hand.push(pushTop);
    const handBefore = session.state.hand.length - 1;
    expect(session.playCard(pushTop.uid).ok).toBe(true);
    expect(session.state.hand.length).toBe(handBefore + 1); // 被挤出抽 1 张牌

    expect(session.state.discoveredMechanics).toContain('echo_blank:liberate');
    expect(session.state.discoveredMechanics).toContain('echo_blank:consume');
    expect(session.state.discoveredMechanics).toContain('echo_blank:evict');
  });

  it('verifies MyGO LV1/LV3 passives, member starter cards, 紧张 penalty, and 10-card hand cap', () => {
    const enemy = ENEMY_BY_ID.get('enemy_cold_crowd')!;
    const lv3Members = PHASE1_MEMBERS.map((m, idx) => ({ def: m, level: 3 as const, idx }));
    const deck = buildDeckWithMemberStarters(lv3Members);
    expect(deck).toHaveLength(14); // 9 通用 + 5 角色初始

    const session = new BattleSession({
      enemy,
      members: PHASE1_MEMBERS,
      memberLevels: [3, 3, 3, 3, 3],
      deck,
      rng: new MultiStreamRng('MYGO-LV3'),
      handSize: 5,
    });
    // 将千早爱音(slot 0) 换到 3号位(slot 2) 测试【圣爱音】
    expect(session.swapMembers(0, 2).ok).toBe(true);
    // 放入 2 层「紧张」并测试后台回收销毁顶部状态牌
    pushToBackstage(
      session.state.backstage,
      createCardInstance(card(NERVOUS_STATUS_ID), 2),
      'top',
      session.state.discardPile,
    );
    const recycle = createCardInstance(card('blue_backstage_recycle'));
    session.state.hand = [recycle];
    expect(session.playCard(recycle.uid, { memberSlot: 2 }).ok).toBe(true);
    // 紧张被销毁未进入手牌，但圣爱音在3号位打第1张牌且手牌<=2抽了2张（LV1+1, LV3+1）
    expect(session.state.hand.some((c) => c.defId === NERVOUS_STATUS_ID)).toBe(false);
    expect(session.state.hand.length).toBeLessThanOrEqual(MAX_HAND_SIZE);

    // 换高松灯(slot 1)到 3号位(slot 2)，打红牌应使高松灯获得 +3 临时能力值
    expect(session.swapMembers(1, 2).ok).toBe(true);
    const notebook = createCardInstance(card('mygo_tomori_notebook'));
    session.state.hand.push(notebook);
    expect(session.playCard(notebook.uid, { memberSlot: 2 }).ok).toBe(true);
    const tomori = session.state.members[2]!;
    expect(tomori.permBonus).toBe(3);
    expect(tomori.tempBonus).toBe(3);

    // 测试手牌上限 10 张
    session.drawCards(20);
    expect(session.state.hand.length).toBe(MAX_HAND_SIZE);

    // 测试 紧张 惩罚 + 要乐奈 抹茶芭菲 + LV3 狂想
    pushToBackstage(
      session.state.backstage,
      createCardInstance(card(NERVOUS_STATUS_ID), 2),
      'top',
      session.state.discardPile,
    );
    // 跳到第 3 回合避开冷场观众前两回合锁倍率
    session.perform();
    session.perform();
    const parfait = createCardInstance(card('mygo_rana_parfait'));
    session.state.hand = [parfait];
    expect(session.playCard(parfait.uid).ok).toBe(true);
    const ranaPerf = session.perform();
    // 要乐奈(12) > 3号位高松灯(7+3=10)，LV3 触发 ×1.25，抹茶芭菲触发 ×1.35
    expect(ranaPerf.teamIndepMultProduct).toBeCloseTo(1.25 * 1.35, 4);
  });

  it('exercises remaining Phase 1 cards: 暗度陈仓, 即兴编排, 温柔的微笑, “哈？”, 失控独奏, 蓄势待发', () => {
    const enemy = ENEMY_BY_ID.get('enemy_cold_crowd')!;
    const session = new BattleSession({
      enemy,
      members: PHASE1_MEMBERS,
      memberLevels: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('OTHER-CARDS'),
    });

    // 蓄能节拍 -> 后台1张；使用 温柔的微笑 弃1看3选1投入后台并抽1
    session.state.hand = [
      createCardInstance(card('mygo_soyo_smile')),
      createCardInstance(card('starter_pluck')),
    ];
    expect(session.playCard(session.state.hand[0]!.uid, {
      discardHandUid: session.state.hand[1]!.uid,
      scryPickIndex: 0,
    }).ok).toBe(true);
    expect(session.state.backstage).toHaveLength(1);

    // 即兴编排：抽 3 弃 2，若弃置红牌则生成「气势」
    const improv = createCardInstance(card('blue_improv_arrange'));
    const redDummy1 = createCardInstance(card('starter_pluck'));
    const redDummy2 = createCardInstance(card('red_heavy_echo'));
    session.state.hand = [improv, redDummy1, redDummy2];
    expect(session.playCard(improv.uid, {
      discardHandUids: [redDummy1.uid, redDummy2.uid],
    }).ok).toBe(true);
    expect(session.state.backstage.some((c) => c.defId === 'status_momentum' && c.stacks === 2)).toBe(true);

    // 暗度陈仓：解放1+弃1 -> 抽1，再将手牌中的 安可狂潮 埋入后台底部逃课！
    const sneak = createCardInstance(card('blue_sneak_in'));
    const fodder = createCardInstance(card('starter_pluck'));
    const encore = createCardInstance(card('yellow_encore_frenzy'));
    session.state.hand = [sneak, fodder, encore];
    expect(session.playCard(sneak.uid, {
      discardHandUid: fodder.uid,
      buryHandUid: encore.uid,
    }).ok).toBe(true);
    expect(session.state.backstage[session.state.backstage.length - 1]?.defId).toBe('yellow_encore_frenzy');

    // “哈？”：本回合已有牌离开后台，触发强化（+10 & +0.3倍率）
    const huh = createCardInstance(card('mygo_taki_huh'));
    session.state.hand.push(huh);
    expect(session.playCard(huh.uid, { memberSlot: 2 }).ok).toBe(true);

    // 失控独奏：3号位能力值翻倍，其余 -3
    const solo = createCardInstance(card('red_runaway_solo'));
    session.state.hand.push(solo);
    expect(session.playCard(solo.uid).ok).toBe(true);

    // 蓄势待发（保留手牌演出）
    const ready = createCardInstance(card('yellow_ready_to_go'));
    session.state.hand.push(ready);

    // 推进到第3回合看蓄势待发结算
    session.perform();
    session.perform();
    expect(session.state.hand.some((c) => c.defId === 'yellow_ready_to_go')).toBe(true);
    const t3 = session.perform();
    expect(t3.teamBaseMult).toBeGreaterThan(1.0);
  });
});
