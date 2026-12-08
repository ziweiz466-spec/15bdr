import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID, MYGO_MEMBERS, NPC_MEMBERS, PHASE1_CARDS, buildStarterDeck } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { pushToBackstage } from '../src/game/backstage';
import { ACT1_TARGET_SCORE_BASELINE, getAct1TargetScore } from '../src/game/battle-scaling';
import { getBackstageTriggerPreview, getCardDisplayInfo, getProjectedPerformSummary } from '../src/game/card-preview';
import { NERVOUS_STATUS_ID, getMemberCurrentScore } from '../src/game/scoring';
import { KEYWORD_GLOSSARY } from '../src/ui/glossary';
import { buildInPlaceChoiceView, detectPreCommitPicker } from '../src/ui/in-place-choice';

function card(id: string) {
  return CARD_BY_ID.get(id)!;
}

function makeCleanEnemy(targetScore = 9999) {
  return { ...ENEMY_BY_ID.get('enemy_cold_crowd')!, traitId: undefined, targetScore };
}

describe('P3-9f V5.2 撤除防逃课限制、词典玩家化、紧张常驻扣分、MyGO 5 人与目标分基线', () => {
  it('撤除防逃课①：被调度投入后台的后台演出牌能正常结算效果，且预览与实算完全一致', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V52-FREE-BACKSTAGE-1'),
    });

    const backdoor = createCardInstance(card('blue_backdoor'));
    const bigAmp = createCardInstance(card('yellow_big_amp')); // 后台演出：倍率 +0.6
    const fullMic = createCardInstance(card('yellow_full_mic')); // 后台演出：倍率 +0.3
    session.state.hand = [backdoor, bigAmp, fullMic];

    // 用走后门把【大功率音响】投入后台 -> 正常可触发后台演出
    expect(session.playCard(backdoor.uid, { putBackstageHandUid: bigAmp.uid }).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe('yellow_big_amp');
    expect(getBackstageTriggerPreview(session.state, session.state.backstage[0]!).willTrigger).toBe(true);

    // 正常打出【全开麦】投入后台 -> 同样正常触发 +0.3
    expect(session.playCard(fullMic.uid).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe('yellow_full_mic');

    // 演奏预览与实际结算都同时计入全开麦 (+0.3) 与被调度投入的大功率音响 (+0.6) -> 1.9
    const proj = getProjectedPerformSummary(session.state);
    expect(proj.baseMult).toBeCloseTo(1.9, 4);
    const res = session.perform();
    expect(res.teamBaseMult).toBeCloseTo(1.9, 4);

    // 两张后台演出牌演后均正常回弃
    expect(session.state.backstage).toHaveLength(0);
    expect(session.state.discardPile.some((c) => c.defId === 'yellow_big_amp')).toBe(true);
    expect(session.state.discardPile.some((c) => c.defId === 'yellow_full_mic')).toBe(true);
  });

  it('撤除防逃课②：驻场牌可被调度卡自由投入后台（校验/预览/原地选牌/实打全链路放开）', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('V52-FREE-BACKSTAGE-2'),
    });

    const backdoor = createCardInstance(card('blue_backdoor'));
    const chorusCue = createCardInstance(card('prism_chorus_cue')); // backstageSupport: true
    session.state.hand = [backdoor, chorusCue];

    // 手牌只剩驻场卡时，走后门也可正常打出并高亮驻场卡作为候选
    expect(session.canPlayCard(backdoor.uid).ok).toBe(true);
    expect(getCardDisplayInfo(session.state, backdoor).playable).toBe(true);
    const picker = detectPreCommitPicker(session.state, backdoor);
    expect(picker?.mode).toBe('put_backstage');
    const choiceView = buildInPlaceChoiceView(session.state, picker, []);
    expect(choiceView.handChoice?.candidateUids.has(chorusCue.uid)).toBe(true);

    // 实际将驻场卡投入后台成功，且留驻后台正常生效
    expect(session.playCard(backdoor.uid, { putBackstageHandUid: chorusCue.uid }).ok).toBe(true);
    expect(session.state.backstage[0]?.defId).toBe('prism_chorus_cue');
    expect(getBackstageTriggerPreview(session.state, session.state.backstage[0]!).willTrigger).toBe(true);
  });

  it('词典与全量卡牌正文不含开发者术语及旧防逃课文案', () => {
    const devTerms = [
      'index 0',
      '防逃课',
      '特化动词',
      '特化规则改写',
      '不可空放',
      '默认遵循后台硬上限',
      '非驻场',
      '置入',
    ];
    for (const [term, desc] of Object.entries(KEYWORD_GLOSSARY)) {
      for (const bad of devTerms) {
        expect(term, `词典键含开发术语: ${term}`).not.toContain(bad);
        expect(desc, `词典释义含开发术语: ${term} -> ${desc}`).not.toContain(bad);
      }
    }
    expect(KEYWORD_GLOSSARY['置入']).toBeUndefined();
    expect(KEYWORD_GLOSSARY['入场']).toBeUndefined();
    expect(KEYWORD_GLOSSARY['前置需求']).toBeUndefined();

    const bannedCardPhrases = [
      '非驻场',
      '不触发入场',
      '入场（',
      '免解放',
      '纯垫脚牌',
      '无效果占位废牌',
      '常驻占格',
      '视作红黄蓝',
      '置入',
    ];
    for (const c of PHASE1_CARDS) {
      for (const phrase of bannedCardPhrases) {
        expect(c.text, `卡牌 ${c.id} 残留旧文案「${phrase}」: ${c.text}`).not.toContain(phrase);
      }
      for (const kw of c.keywords ?? []) {
        expect(KEYWORD_GLOSSARY[kw], `卡牌 ${c.id} 关键词「${kw}」缺少词典释义`).toBeTruthy();
      }
    }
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

    // V5.2 第一幕目标分阶梯校验（千局模拟定量校准定案 D-039）
    expect(ACT1_TARGET_SCORE_BASELINE.boss).toBe(620);
    expect(getAct1TargetScore('battle_easy', 1)).toBe(280);
    expect(getAct1TargetScore('battle_easy', 2)).toBe(320);
    expect(getAct1TargetScore('battle_easy', 3)).toBe(350);
    expect(getAct1TargetScore('battle_hard', 4)).toBe(380);
    expect(getAct1TargetScore('battle_hard', 5)).toBe(420);
    expect(getAct1TargetScore('battle_hard', 7)).toBe(450);
    expect(getAct1TargetScore('battle_hard', 8)).toBe(500);
    expect(getAct1TargetScore('elite', 5)).toBe(510);
    expect(getAct1TargetScore('elite', 7)).toBe(590);
    expect(getAct1TargetScore('boss', 10)).toBe(620);
    expect(getMemberCurrentScore(s.state.members[2]!)).toBe(5);
  });
});
