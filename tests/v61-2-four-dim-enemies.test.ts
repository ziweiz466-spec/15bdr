import { describe, expect, it } from 'vitest';
import { buildStarterDeck, CARD_BY_ID, ENEMY_BY_ID, PHASE1_MEMBERS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { scoreTraitOverride } from '../src/game/ai-battle-bot-traits';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { getCardDisplayInfo, getProjectedPerformSummary } from '../src/game/card-preview';
import { evaluateEnemyLiveStatus } from '../src/game/enemy-buff-status';

function makeBattle(
  enemyId: string,
  opts?: { initialGold?: number; initialStamina?: number; relicIds?: string[]; seed?: string; onGoldDelta?: (d: number) => void },
) {
  return new BattleSession({
    enemy: ENEMY_BY_ID.get(enemyId)!,
    members: PHASE1_MEMBERS,
    deck: buildStarterDeck(),
    initialGold: opts?.initialGold,
    initialStamina: opts?.initialStamina,
    relicIds: opts?.relicIds,
    onGoldDelta: opts?.onGoldDelta,
    rng: new MultiStreamRng(opts?.seed ?? `V61-2-${enemyId}`),
  });
}

describe('V6.1-2 三幕 45 敌池四维考题重构（17 席改造验收）', () => {
  it('Act 1（4 席）：丁真僵直、波澜哥第2/4回栈顶啸叫、丰川定治减免壁垒、薇欧拉怯场诅咒', () => {
    // 1. 丁真：手牌上限 9；首黄底部生僵直，下回合初锁 1 人
    const dz = makeBattle('enemy_act1_dingzhen');
    expect(dz.state.handLimit).toBe(9);
    const light = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);
    dz.state.hand = [light];
    dz.state.backstage = [createCardInstance(CARD_BY_ID.get('token_blank_prep')!)];
    expect(dz.playCard(light.uid).ok).toBe(true);
    expect(dz.state.backstage[dz.state.backstage.length - 1]?.defId).toBe('status_stiff');
    expect(evaluateEnemyLiveStatus(dz.state).items[0]?.label).toBe('首黄僵直');
    dz.perform();
    expect(dz.state.members.some((m) => m.locked)).toBe(true);

    // 2. 波澜哥：第 2、4 回合初向后台栈顶投入「音频啸叫」，第 6 回合不投
    const blg = makeBattle('enemy_act1_bolange');
    expect(blg.state.backstage).toHaveLength(0);
    blg.perform(); // -> T2
    expect(blg.state.backstage[0]?.defId).toBe('token_audio_feedback');
    blg.state.backstage.unshift(createCardInstance(CARD_BY_ID.get('token_blank_prep')!));
    blg.perform(); // -> T3
    blg.perform(); // -> T4
    expect(blg.state.backstage[0]?.defId).toBe('token_audio_feedback');
    blg.state.backstage = [];
    blg.perform(); // -> T5
    blg.perform(); // -> T6
    expect(blg.state.backstage.some((c) => c.defId === 'token_audio_feedback')).toBe(false);

    // 3. 丰川定治：后台 4 格，基本分固定 -18（每红牌减免 6）
    const sd = makeBattle('enemy_act1_sadaharu');
    expect(sd.state.backstageCapacity).toBe(4);
    const r1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const r2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const r3 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    sd.state.hand = [r1, r2, r3];
    sd.playCard(r1.uid, { memberSlot: 0 });
    sd.playCard(r2.uid, { memberSlot: 0 });
    expect(evaluateEnemyLiveStatus(sd.state).items[1]?.value).toBe('基本分-6');
    sd.playCard(r3.uid, { memberSlot: 0 });
    expect(sd.perform().enemyPenalty).toBe(0);

    // 4. 薇欧拉：第 1 回合初投入「怯场诅咒」，打 2 红牌立即销毁解除；否则回末生 1 紧张
    const viola = makeBattle('enemy_act1_viola');
    expect(viola.state.backstage.some((c) => c.defId === 'token_stage_fright')).toBe(true);
    const vr1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const vr2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    viola.state.hand = [vr1, vr2];
    viola.playCard(vr1.uid, { memberSlot: 0 });
    viola.playCard(vr2.uid, { memberSlot: 0 });
    expect(viola.state.backstage.some((c) => c.defId === 'token_stage_fright')).toBe(false);

    const violaFail = makeBattle('enemy_act1_viola');
    violaFail.state.hand = [];
    violaFail.perform();
    expect(violaFail.state.backstage.some((c) => c.defId === 'status_nervous')).toBe(true);
  });

  it('Act 2（7 席）：王境泽/金坷垃/Happy猫/大张伟/老八/华强/砂金', () => {
    // 1. 王境泽：偶回合禁红；蓝/黄给下回合全队基础倍率 +0.15
    const wjz = makeBattle('enemy_act2_wangjingze');
    const b1 = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    const y1 = createCardInstance(CARD_BY_ID.get('yellow_full_mic')!);
    wjz.state.hand = [b1, y1];
    wjz.playCard(b1.uid, { memberSlot: 0 });
    wjz.playCard(y1.uid);
    wjz.perform(); // -> T2 (even): +0.30 base mult bonus
    expect(wjz.state.enemyState?.currentTurnBaseMultBonus).toBeCloseTo(0.3, 4);
    expect(getProjectedPerformSummary(wjz.state).baseMult).toBeCloseTo(1.3, 2);
    expect(wjz.perform().teamBaseMult).toBeCloseTo(1.3, 4);

    // 2. 金坷垃：后台每张绿/白/紫衍生物，目标分 +25 且全队基础倍率 +0.1
    const jkl = makeBattle('enemy_act2_jinkela');
    pushToBackstage(jkl.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', jkl.state.discardPile, 6);
    pushToBackstage(jkl.state.backstage, createCardInstance(CARD_BY_ID.get('status_harmony')!, 2), 'bottom', jkl.state.discardPile, 6);
    const jklTargetBefore = jkl.state.targetScore;
    const jklPerf = jkl.perform();
    expect(jkl.state.targetScore).toBe(jklTargetBefore + 3 * 25);
    expect(jklPerf.teamBaseMult).toBeCloseTo(1.3, 4);

    // 3. Happy/尖叫猫：奇数回合基础倍率封顶 ×2.0（不封独立倍率），偶数回合全队基础分 +20
    const hc = makeBattle('enemy_act2_happycat');
    hc.state.teamBaseMult = 3.5;
    hc.state.teamIndepMults = [1.5];
    const hcOdd = hc.perform();
    expect(hcOdd.teamBaseMult).toBe(2.0);
    expect(hcOdd.teamIndepMultProduct).toBeCloseTo(1.5, 4);
    const hcEven = hc.perform();
    expect(hcEven.performFlatBonus).toBe(20);

    // 4. 大张伟：禁止连续打出同色牌（彩/白豁免），违规第 2 张失效且生 1 破音；AI 避坑且卡面预警
    const dzw = makeBattle('enemy_act2_dazhangwei');
    const dr1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const dr2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const dp = createCardInstance(CARD_BY_ID.get('prism_improv_mod')!);
    const dw1 = createCardInstance(CARD_BY_ID.get('token_blank_prep')!);
    const dw2 = createCardInstance(CARD_BY_ID.get('token_blank_prep')!);
    dzw.state.hand = [dr1, dr2, dp, dw1, dw2];
    dzw.playCard(dr1.uid, { memberSlot: 0 });
    expect(getCardDisplayInfo(dzw.state, dr2).enemyBadge?.text).toBe('同色失效!');
    expect(scoreTraitOverride(dzw.state, dr2, { topIsNervous: false, bsNeed: { kind: 'none', need: 0 }, wouldSacrificeValuable: false })).toBe(-150);
    const scoreBeforeBad = dzw.state.members[0]!.tempBonus;
    dzw.playCard(dr2.uid, { memberSlot: 0 });
    expect(dzw.state.members[0]!.tempBonus).toBe(scoreBeforeBad); // 第 2 张红失效
    expect(dzw.state.backstage.some((c) => c.defId === 'status_off_pitch')).toBe(true);
    // 彩牌豁免，且白牌连续豁免
    expect(dzw.playCard(dp.uid).ok).toBe(true);
    dzw.playCard(dw1.uid);
    dzw.playCard(dw2.uid);
    expect(dzw.state.backstage.filter((c) => c.defId === 'token_blank_prep')).toHaveLength(2);

    // 5. 老八：奇数回合初洗入「信号串扰」入牌库，偶数回合不洗
    const lb = makeBattle('enemy_act2_laoba');
    expect(lb.state.drawPile.filter((c) => c.defId === 'token_signal_crosstalk')).toHaveLength(1);
    lb.perform(); // -> T2 (even)
    const countT2 = [...lb.state.drawPile, ...lb.state.discardPile, ...lb.state.exhaustPile].filter((c) => c.defId === 'token_signal_crosstalk').length;
    expect(countT2).toBe(1);

    // 6. 华强：< 180 锁位扣 8 金；>= 180 不处罚
    let hqGold = 20;
    const hqOk = makeBattle('enemy_act2_huaqiang', { initialGold: 20, onGoldDelta: (d) => { hqGold += d; } });
    hqOk.state.members[0]!.tempBonus = 200;
    hqOk.perform();
    expect(hqGold).toBe(20);
    expect(hqOk.state.enemyState?.huaqiangPermLockedIds).toHaveLength(0);

    let hqFailGold = 20;
    const hqFail = makeBattle('enemy_act2_huaqiang', { initialGold: 20, onGoldDelta: (d) => { hqFailGold += d; } });
    hqFail.perform();
    expect(hqFailGold).toBe(12);
    expect(hqFail.state.enemyState?.huaqiangPermLockedIds).toHaveLength(1);

    // 7. 砂金：>= 350 掠夺 +15 金，< 350 被扣 10 金
    let avGold = 30;
    const avWin = makeBattle('enemy_act2_aventurine', { initialGold: 30, onGoldDelta: (d) => { avGold += d; } });
    avWin.state.members[0]!.tempBonus = 400;
    avWin.perform();
    expect(avGold).toBe(45);

    let avLoseGold = 30;
    const avLose = makeBattle('enemy_act2_aventurine', { initialGold: 30, onGoldDelta: (d) => { avLoseGold += d; } });
    avLose.perform();
    expect(avLoseGold).toBe(20);
  });

  it('Act 3（6 席）：黑人抬棺体力续命、五条悟禁效果安可连击、康娜优先吞白、斑限伤90、大树守卫、白次男', () => {
    // 1. 黑人抬棺：第 3 回合末未达标时，消耗 1 体力并延长至第 4 回合
    const coffin = makeBattle('enemy_act3_coffin', {
      initialStamina: 2,
    });
    expect(coffin.state.maxTurns).toBe(3);
    coffin.perform();
    coffin.perform();
    const t3 = coffin.perform();
    expect(t3.overtimeGranted).toBe(true);
    expect(t3.staminaConsumed).toBe(true);
    expect(coffin.state.maxTurns).toBe(4);
    expect(coffin.state.phase).toBe('setup');

    // 2. 五条悟：前 2 张效果归 0 且不可触发【安可】或【连击】（不消耗共振，不触发借个拨片抽牌/无线返听耳机）
    const gojo = makeBattle('enemy_act3_gojo', { relicIds: ['relic_iem_monitor'] });
    pushToBackstage(gojo.state.backstage, createCardInstance(CARD_BY_ID.get('token_blank_prep')!), 'top', gojo.state.discardPile, 6);
    pushToBackstage(gojo.state.backstage, createCardInstance(CARD_BY_ID.get('status_resonance')!, 1), 'bottom', gojo.state.discardPile, 6);
    const borrow = createCardInstance(CARD_BY_ID.get('npc_tool_borrow_pick')!);
    const resonanceCard = createCardInstance(CARD_BY_ID.get('blue_backstage_resonance')!);
    const r3 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    gojo.state.drawPile = [
      createCardInstance(CARD_BY_ID.get('starter_full_play')!),
      createCardInstance(CARD_BY_ID.get('starter_full_play')!),
    ];
    gojo.state.hand = [borrow, resonanceCard, r3];
    gojo.playCard(borrow.uid); // 第 1 张：效果归 0，不抽牌且不消耗共振
    expect(gojo.state.hand).toHaveLength(2);
    expect(gojo.state.backstage.some((c) => c.defId === 'status_resonance')).toBe(true);
    expect(gojo.state.turnCounters.colorStreakCount).toBe(0);
    gojo.playCard(resonanceCard.uid); // 第 2 张：无效果、不顺色连击、不消耗共振
    expect(gojo.state.backstage.some((c) => c.defId === 'status_resonance')).toBe(true);
    expect(gojo.state.turnCounters.colorStreakCount).toBe(0);
    gojo.playCard(r3.uid, { memberSlot: 0 }); // 第 3 张：正常加分(+4)且消耗 1 层共振触发安可 1 → +8
    expect(gojo.state.members[0]!.tempBonus).toBe(8);

    // 3. 康娜：最多吞 2 张绿/白牌，优先非状态白牌，每张目标分 +150
    const kanna = makeBattle('enemy_act3_kanna');
    const g1 = createCardInstance(CARD_BY_ID.get('status_harmony')!, 1);
    const g2 = createCardInstance(CARD_BY_ID.get('status_momentum')!, 1);
    const w1 = createCardInstance(CARD_BY_ID.get('token_blank_prep')!);
    kanna.state.backstage = [g1, g2, w1];
    const kTargetBefore = kanna.state.targetScore;
    kanna.perform();
    expect(kanna.state.targetScore).toBe(kTargetBefore + 300);
    expect(kanna.state.backstage.some((c) => c.uid === w1.uid)).toBe(false);
    expect(kanna.state.backstage).toHaveLength(1);

    // 4. 宇智波斑：单人有效能力值上限 90，每次触发截断使目标分 +150（预览不改 targetScore）
    const madara = makeBattle('enemy_act3_madara');
    madara.state.members[0]!.tempBonus = 140;
    madara.state.members[1]!.tempBonus = 110;
    const mTargetBefore = madara.state.targetScore;
    const preview = getProjectedPerformSummary(madara.state);
    expect(madara.state.targetScore).toBe(mTargetBefore);
    expect(preview.sumMembers).toBe(90 + 90 + madara.state.members.slice(2).reduce((s, m) => s + m.baseScore, 0));
    const mPerf = madara.perform();
    expect(mPerf.sumMemberSegments).toBe(preview.sumMembers);
    expect(madara.state.targetScore).toBe(mTargetBefore + 300);

    // 5. 大树守卫：T1 < 15% 目标分 +450 并往栈顶投入「音频啸叫」
    const ts = makeBattle('enemy_act3_treesentinel');
    const tsTargetBefore = ts.state.targetScore;
    ts.perform();
    expect(ts.state.targetScore).toBe(tsTargetBefore + 450);
    expect(ts.state.backstage[0]?.defId).toBe('token_audio_feedback');

    // 6. 白次男：全队最低 <12 或 ≥30 人数 <2 才生破音；全员 ≥12 且 ≥2 人 ≥30 则不生破音
    const bnPass = makeBattle('enemy_act3_bainan');
    bnPass.state.members.forEach((m, idx) => { m.tempBonus = idx < 2 ? 30 : 10; });
    bnPass.perform();
    expect(bnPass.state.backstage.some((c) => c.defId === 'status_off_pitch')).toBe(false);

    const bnFail = makeBattle('enemy_act3_bainan');
    bnFail.state.members.forEach((m, idx) => { m.tempBonus = idx === 0 ? 40 : 10; }); // 只有 1 人 >= 30
    bnFail.perform();
    expect(bnFail.state.backstage.some((c) => c.defId === 'status_off_pitch')).toBe(true);
  });
});
