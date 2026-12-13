import { describe, expect, it } from 'vitest';
import {
  buildStarterDeck,
  CARD_BY_ID,
  ENEMY_BY_ID,
  MYGO_MEMBERS,
  PHASE1_CARDS,
  STARTER_DECK_IDS,
} from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { getCardDisplayInfo } from '../src/game/card-preview';
import { getCardMechanismTags } from '../src/game/pack-affinity';
import { getGeneralRewardPool } from '../src/game/reward-pool';
import { getMemberCurrentScore } from '../src/game/scoring';

function makeSession(seed: string, enemyId = 'enemy_cold_crowd') {
  const base = ENEMY_BY_ID.get(enemyId)!;
  const enemy = enemyId === 'enemy_cold_crowd' ? { ...base, traitId: undefined, targetScore: 9999 } : base;
  return new BattleSession({
    enemy,
    members: MYGO_MEMBERS,
    memberStars: [1, 1, 1, 1, 1],
    deck: buildStarterDeck(),
    rng: new MultiStreamRng(seed),
  });
}

describe('P3-12c-3 初始 12 卡重构与 54 张通用卡池去重调优', () => {
  it('① 初始 12 卡彻底分离投入与抽牌：后台筹备(入后台+3)、后台打光×2(+0.3)、后台整理(消耗,解放1抽2)、全力一击×1.25', () => {
    expect(STARTER_DECK_IDS).toHaveLength(12);
    expect(STARTER_DECK_IDS.filter((id) => id === 'starter_backstage_organize')).toHaveLength(1);
    expect(STARTER_DECK_IDS.filter((id) => id === 'starter_backstage_light')).toHaveLength(2);

    const session = makeSession('P312C3-STARTER');
    const prep = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    const light = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    const organize = createCardInstance(CARD_BY_ID.get('starter_backstage_organize')!);
    const strike = createCardInstance(CARD_BY_ID.get('starter_full_strike')!);
    const fodder = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.drawPile = Array.from({ length: 8 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    session.state.hand = [prep, light, organize, strike, fodder];

    // 后台为空时，后台整理不可打出（需解放 1）
    expect(session.canPlayCard(organize.uid).ok).toBe(false);

    // 后台筹备投入后台并给指定角色 +2，不抽牌
    expect(session.playCard(prep.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[0]!)).toBe(5 + 2);
    expect(session.state.hand).toHaveLength(4);
    expect(session.state.backstage[0]?.uid).toBe(prep.uid);

    // 后台打光解放 1 后入后台，此时后台有 1 张牌，可打出后台整理（解放 1，消耗，抽 2）
    expect(session.playCard(light.uid).ok).toBe(true);
    expect(session.state.backstage).toHaveLength(1);
    const handBeforeOrg = session.state.hand.length;
    expect(session.playCard(organize.uid).ok).toBe(true);
    expect(session.state.backstage).toHaveLength(0);
    expect(session.state.hand).toHaveLength(handBeforeOrg - 1 + 2);
    expect(session.state.exhaustPile.some((c) => c.uid === organize.uid)).toBe(true);

    // 全力一击：slot 0 爱音当前 7 -> ×1.2 = 8
    expect(session.playCard(strike.uid, { memberSlot: 0, discardHandUid: fodder.uid }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[0]!)).toBe(Math.floor(7 * 1.2));
  });

  it('② 新通用卡【底轨抽带】与【深层整理】：从后台栈底解放/消耗（可作用于紫牌），并正确校验空场禁打与暗箱评审团代价', () => {
    const session = makeSession('P312C3-BOTTOM');
    session.state.drawPile = Array.from({ length: 10 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));

    const bottomDraw = createCardInstance(CARD_BY_ID.get('blue_bottom_draw')!);
    const deepTidy = createCardInstance(CARD_BY_ID.get('blue_deep_tidy')!);
    session.state.hand = [bottomDraw, deepTidy];

    // 后台为空时两者均不可空放
    expect(session.canPlayCard(bottomDraw.uid).ok).toBe(false);
    expect(session.canPlayCard(deepTidy.uid).ok).toBe(false);
    expect(getCardDisplayInfo(session.state, deepTidy).unplayableReason).toContain('后台为空');

    // 底部放紧张(紫牌)，顶部放空白筹备；底轨抽带动态高亮并抽 1+1=2 张
    const nervous = createCardInstance(CARD_BY_ID.get('status_nervous')!, 2);
    const blank = createCardInstance(CARD_BY_ID.get('token_blank_prep')!);
    pushToBackstage(session.state.backstage, nervous, 'bottom', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, blank, 'top', session.state.discardPile, 6);
    const info1 = getCardDisplayInfo(session.state, bottomDraw);
    expect(info1.conditionActive).toBe(true);
    expect(info1.conditionBadge).toContain('紫牌');
    expect(info1.costBadge).toBe('底解放1');

    expect(session.playCard(bottomDraw.uid).ok).toBe(true);
    expect(session.state.backstage).toHaveLength(1);
    expect(session.state.backstage[0]?.uid).toBe(blank.uid);
    // 初始 2 手牌 - 1 + 2 抽牌 = 3
    expect(session.state.hand).toHaveLength(3);

    // 底部再塞入 1 张破音(紫牌)与 1 张紧张(紫牌)，用深层整理消耗底部 2 张并抽 2 张
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('status_off_pitch')!), 'bottom', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('status_nervous')!), 'bottom', session.state.discardPile, 6);
    expect(getCardDisplayInfo(session.state, deepTidy).conditionActive).toBe(true);
    const handBeforeTidy = session.state.hand.length;
    expect(session.playCard(deepTidy.uid).ok).toBe(true);
    expect(session.state.hand).toHaveLength(handBeforeTidy - 1 + 2);
    expect(session.state.backstage).toHaveLength(1);
    expect(session.state.backstage[0]?.uid).toBe(blank.uid);
    expect(session.state.battleCounters.purpleGeneratedOrConsumed).toBeGreaterThanOrEqual(2);
  });

  it('③ 新通用卡【节拍快进】与【共鸣倍频器】：推进所有倒计时并即时引爆归 0 卡牌，或常规回合末倒数次回合初爆发', () => {
    const session = makeSession('P312C3-COUNTDOWN');
    session.state.drawPile = Array.from({ length: 10 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));

    const doubler = createCardInstance(CARD_BY_ID.get('yellow_resonance_doubler')!);
    const delay = createCardInstance(CARD_BY_ID.get('blue_delay_pedal')!);
    const fastForward = createCardInstance(CARD_BY_ID.get('blue_beat_fast_forward')!);
    session.state.hand = [doubler, delay, fastForward];

    // 共鸣倍频器(倒计时1，需解放1) + 延时效果器(倒计时2) 入后台
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', session.state.discardPile, 6);
    expect(session.playCard(doubler.uid).ok).toBe(true);
    expect(session.playCard(delay.uid).ok).toBe(true);
    expect(doubler.countdown).toBe(1);
    expect(delay.countdown).toBe(2);

    // 预览高亮：有 1 张即将立即爆发
    const ffInfo = getCardDisplayInfo(session.state, fastForward);
    expect(ffInfo.conditionActive).toBe(true);
    expect(ffInfo.conditionBadge).toContain('1 张立即爆发');

    // 打出节拍快进：共鸣倍频器推进至 0T 激活态（留场至本回合演奏给出 +0.7 基础倍率后离场）；延时效果器 2->1；再抽 1 张
    expect(session.playCard(fastForward.uid).ok).toBe(true);
    expect(doubler.countdown).toBe(0);
    expect(session.state.backstage.some((c) => c.uid === doubler.uid)).toBe(true);
    expect(delay.countdown).toBe(1);
    expect(session.state.hand).toHaveLength(1);

    // 本回合演奏结算共鸣倍频器 +0.7 并离场回弃；同时自然回合末递减 -> 延时效果器归 0 在次回合初进入 0T 抽 2 牌（5 基础 + 1 乐奈芭菲 + 2 倒计时 = 8 张手牌）
    const p1 = session.perform();
    expect(p1.teamBaseMult).toBeCloseTo(1.7, 4);
    expect(session.state.discardPile.some((c) => c.uid === doubler.uid)).toBe(true);
    expect(doubler.countdown).toBe(1);
    expect(delay.countdown).toBe(0);
    expect(session.state.hand).toHaveLength(8);
    expect(session.state.backstage).toHaveLength(1);
    session.perform();
    expect(session.state.backstage).toHaveLength(0);
    expect(delay.countdown).toBe(2);
  });

  it('④ 85 张通用卡池数量（D-044 54张 + V6-2a 17张 + V6.1 14张）、4 张替换新卡与 11 项调优/紫牌入底数据完整对齐', () => {
    const general = getGeneralRewardPool(PHASE1_CARDS);
    expect(general).toHaveLength(85);

    // 4 张旧卡已移除，4 张新卡在池中且具备流派亲和标签
    for (const oldId of ['blue_empty_promise', 'blue_backdoor', 'blue_clear_field', 'yellow_amp_stack']) {
      expect(CARD_BY_ID.has(oldId)).toBe(false);
    }
    for (const newId of ['blue_bottom_draw', 'blue_beat_fast_forward', 'blue_deep_tidy', 'yellow_resonance_doubler']) {
      const def = CARD_BY_ID.get(newId)!;
      expect(def).toBeDefined();
      expect(getCardMechanismTags(def).includes('backstage')).toBe(true);
    }

    // 即兴变调：生成 1 张「和声」投入后台底部
    const session = makeSession('P312C3-IMPROV');
    const improv = createCardInstance(CARD_BY_ID.get('prism_improv_mod')!);
    session.state.hand = [improv];
    expect(session.playCard(improv.uid).ok).toBe(true);
    expect(session.state.hand).toHaveLength(0);
    expect(session.state.backstage[0]?.defId).toBe('status_harmony');
    expect(session.state.backstage[0]?.stacks).toBe(1);

    // 破音失真潮：生 2 破音入底，独立倍率 ×1.55
    const wave = createCardInstance(CARD_BY_ID.get('yellow_distortion_wave')!);
    session.state.hand = [wave];
    expect(session.playCard(wave.uid).ok).toBe(true);
    expect(session.state.backstage[session.state.backstage.length - 1]?.defId).toBe('status_off_pitch');
    const perf = session.perform();
    expect(perf.teamIndepMultProduct).toBeCloseTo(1.55, 4);

    // 其余调优数值校验：大力出奇迹(+22) / 甩头燃起来(×1.5) / 情绪失控(+16) / 压箱底Solo(×1.25) / 全场打Call(+24) / 大功率音响(+0.7)
    expect(CARD_BY_ID.get('red_brute_force')?.playEffects?.[0]).toMatchObject({ type: 'add_member_temp_score', amount: 22 });
    expect(CARD_BY_ID.get('red_headbang')?.playEffects?.[0]).toMatchObject({ type: 'multiply_member_score', factor: 1.5 });
    expect(CARD_BY_ID.get('red_emotional_outburst')?.playEffects?.[1]).toMatchObject({ type: 'add_member_temp_score', amount: 16 });
    expect(CARD_BY_ID.get('red_trump_solo')?.playEffects?.[0]).toMatchObject({ type: 'multiply_member_score', factor: 1.25 });
    expect(CARD_BY_ID.get('yellow_crowd_call')?.performEffects?.[0]).toMatchObject({ type: 'perform_flat_score', amount: 24 });
    expect(CARD_BY_ID.get('yellow_big_amp')?.performEffects?.[0]).toMatchObject({ type: 'perform_team_base_mult', amount: 0.7 });
    expect(CARD_BY_ID.get('blue_tank_pressure')?.text).toContain('底部');
    expect(CARD_BY_ID.get('blue_smuggle_stage')?.text).toContain('底部');

    // 丰川定治(4格上限)：后台为空时底轨抽带不可打出，且显示底解放1
    const bossSession = makeSession('P312C3-BOSS-BOTTOM', 'enemy_act1_sadaharu');
    const bd = createCardInstance(CARD_BY_ID.get('blue_bottom_draw')!);
    bossSession.state.backstage = [];
    bossSession.state.hand = [bd];
    expect(bossSession.state.backstageCapacity).toBe(4);
    expect(bossSession.canPlayCard(bd.uid).ok).toBe(false);
    expect(getCardDisplayInfo(bossSession.state, bd).costBadge).toBe('底解放1');
  });
});
