import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID, MYGO_MEMBERS, NPC_MEMBERS, buildStarterDeck } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { pushToBackstage } from '../src/game/backstage';
import { ACT1_TARGET_SCORE_BASELINE, getAct1TargetScore } from '../src/game/battle-scaling';
import { getBackstageTriggerPreview, getCardDisplayInfo, getProjectedPerformSummary } from '../src/game/card-preview';
import { NERVOUS_STATUS_ID, getMemberCurrentScore } from '../src/game/scoring';

function card(id: string) {
  return CARD_BY_ID.get(id)!;
}

function makeCleanEnemy(targetScore = 9999) {
  return { ...ENEMY_BY_ID.get('enemy_cold_crowd')!, traitId: undefined, targetScore };
}

describe('P3-9d V5.1 防逃课两大铁律、紧张常驻扣分、MyGO 5 人与目标分基线', () => {
  it('防逃课铁律①：经【置入】进后台的【入场】卡绝不触发入场效果，且预览与实算完全一致', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V51-ANTICHEESE-1'),
    });

    const backdoor = createCardInstance(card('blue_backdoor'));
    const bigAmp = createCardInstance(card('yellow_big_amp')); // 入场：倍率 +0.6
    const fullMic = createCardInstance(card('yellow_full_mic')); // 正常入场：倍率 +0.3
    session.state.hand = [backdoor, bigAmp, fullMic];

    // 用走后门把【大功率音响】直接置入后台 -> 应标记 placedWithoutEntry = true
    expect(session.playCard(backdoor.uid, { putBackstageHandUid: bigAmp.uid }).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe('yellow_big_amp');
    expect(session.state.backstage[0]?.placedWithoutEntry).toBe(true);
    expect(getBackstageTriggerPreview(session.state, session.state.backstage[0]!).willTrigger).toBe(false);

    // 正常打出【全开麦】入场 -> placedWithoutEntry = false，触发 +0.3
    expect(session.playCard(fullMic.uid).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe('yellow_full_mic');
    expect(session.state.backstage[0]?.placedWithoutEntry).toBe(false);

    // 演奏预览与实际结算都只计全开麦 +0.3，不计被置入的大功率音响 +0.6
    const proj = getProjectedPerformSummary(session.state);
    expect(proj.baseMult).toBeCloseTo(1.3, 4);
    const res = session.perform();
    expect(res.teamBaseMult).toBeCloseTo(1.3, 4);

    // 全开麦演后回弃，大功率音响未触发入场保留在后台当垫脚牌
    expect(session.state.backstage.map((c) => c.defId)).toEqual(['yellow_big_amp']);
  });

  it('防逃课铁律②：普通【置入】调度卡禁止指定【驻场】装备卡（预览/校验/实打全链路封死）', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V51-ANTICHEESE-2'),
    });

    const backdoor = createCardInstance(card('blue_backdoor'));
    const chorusCue = createCardInstance(card('prism_chorus_cue')); // backstageSupport: true
    session.state.hand = [backdoor, chorusCue];

    // 手牌只剩驻场卡时，走后门不可打出
    expect(session.canPlayCard(backdoor.uid).ok).toBe(false);
    expect(getCardDisplayInfo(session.state, backdoor).playable).toBe(false);

    // 即使同时存在其他合法手牌，强行指定驻场卡为目标也必须被拦截
    const normalCard = createCardInstance(card('starter_full_play'));
    session.state.hand.push(normalCard);
    expect(session.canPlayCard(backdoor.uid, { putBackstageHandUid: chorusCue.uid }).ok).toBe(false);
    expect(session.playCard(backdoor.uid, { putBackstageHandUid: chorusCue.uid }).ok).toBe(false);
    expect(session.playCard(backdoor.uid, { putBackstageHandUid: normalCard.uid }).ok).toBe(true);
  });

  it('紧张常驻占格：每层 -15 且演奏后不自动衰减，除非被主动解放/消耗/遗物清除', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V51-NERVOUS-CONST'),
    });

    pushToBackstage(session.state.backstage, createCardInstance(card(NERVOUS_STATUS_ID), 2), 'top', session.state.discardPile);
    const t1 = session.perform();
    expect(t1.enemyPenalty).toBe(30);
    expect(session.state.backstage[0]?.stacks).toBe(2); // 常驻不衰减！

    const t2 = session.perform();
    expect(t2.enemyPenalty).toBe(30);
    expect(session.state.backstage[0]?.stacks).toBe(2);
  });

  it('V5.1 爱音 1★ 复制邻位较低者 100% + 招牌卡 1/2/3★ 与第一幕目标分基线对齐', () => {
    const anonCenterLineup = [
      MEMBER_BY_ID.get('member_soyo')!,
      MEMBER_BY_ID.get('member_tomori')!, // 9
      MEMBER_BY_ID.get('member_anon')!, // 5
      MEMBER_BY_ID.get('member_taki')!, // 7
      MEMBER_BY_ID.get('member_rana')!,
    ];
    const s = new BattleSession({
      enemy: makeCleanEnemy(),
      members: anonCenterLineup,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V51-ANON-1STAR'),
    });
    for (const m of s.state.members) m.locked = false;
    // 1★ 爱音在 3 号位，左右为 9 和 7 -> 复制较低者 min(9, 7) = 7（高于自身 5）
    const proj = getProjectedPerformSummary(s.state);
    expect(proj.sumMembers).toBe(7 + 9 + 7 + 7 + 9);

    // N 卡路人全员锁死 maxStars = 1
    for (const npc of NPC_MEMBERS) {
      expect(npc.maxStars).toBe(1);
    }

    // V5.1 第一幕目标分阶梯校验
    expect(ACT1_TARGET_SCORE_BASELINE.boss).toBe(1250);
    expect(getAct1TargetScore('battle_easy', 1)).toBe(280);
    expect(getAct1TargetScore('battle_easy', 2)).toBe(350);
    expect(getAct1TargetScore('battle_easy', 3)).toBe(400);
    expect(getAct1TargetScore('battle_hard', 4)).toBe(540);
    expect(getAct1TargetScore('battle_hard', 5)).toBe(600);
    expect(getAct1TargetScore('battle_hard', 7)).toBe(680);
    expect(getAct1TargetScore('battle_hard', 8)).toBe(780);
    expect(getAct1TargetScore('elite', 5)).toBe(600);
    expect(getAct1TargetScore('elite', 7)).toBe(680);
    expect(getAct1TargetScore('boss', 10)).toBe(1250);
    expect(getMemberCurrentScore(s.state.members[2]!)).toBe(5);
  });
});
