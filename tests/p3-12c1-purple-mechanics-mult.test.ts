import { describe, expect, it } from 'vitest';
import { buildStarterDeck, CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID, MYGO_MEMBERS } from '../src/content/catalog';
import type { EnemyDef } from '../src/content/types';
import { MultiStreamRng } from '../src/core/rng';
import { pushToBackstage } from '../src/game/backstage';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { getProjectedPerformSummary } from '../src/game/card-preview';
import { applyEnemyTurnStartTrait } from '../src/game/enemy-traits';
import { shuffleCardIntoDrawPile } from '../src/game/enemy-traits-turns';
import { flipMemberToMask } from '../src/game/member-passives-flip';
import { activateBattleQuest } from '../src/game/quest-engine';
import { getMemberCurrentScore } from '../src/game/scoring';
import { buildPerformPlan } from '../src/ui/perform-timeline';

function makeCleanEnemy(targetScore = 9999): EnemyDef {
  return {
    id: 'test_clean_p312c1',
    name: '干净靶子',
    tier: 'normal',
    act: 1,
    targetScore,
    maxTurns: 6,
    traitText: '无特质',
  };
}

describe('P3-12c-1 纯净紫牌重定 + 三类新机制引擎 + 实时个人倍率飘字', () => {
  it('① 纯净紫牌重定：紧张(-8) / 破音(-0.15, 底 0.2) / 走神(回合初抽牌后玩家选择弃 1 留底 2) 且默认入底禁止洗入牌库', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312C1-PURPLE-CORE'),
    });

    // 先放一张普通蓝牌在后台顶部，再生成紧张/破音/走神，全部必须插入后台栈底且不合并普通牌
    const prep = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    pushToBackstage(session.state.backstage, prep, 'top', session.state.discardPile, 6);
    const nervous = createCardInstance(CARD_BY_ID.get('status_nervous')!, 2);
    const offPitch = createCardInstance(CARD_BY_ID.get('status_off_pitch')!, 7); // 7 * -0.15 = -1.05 -> baseMult 1.0 - 1.05 = -0.05 -> 保底 0.2
    const distracted = createCardInstance(CARD_BY_ID.get('status_distracted')!, 3);
    pushToBackstage(session.state.backstage, nervous, 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, offPitch, 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, distracted, 'top', session.state.discardPile, 6);

    expect(session.state.backstage[0]?.defId).toBe('starter_backstage_prep');
    expect(session.state.backstage.slice(1).map((c) => c.defId)).toEqual([
      'status_nervous',
      'status_off_pitch',
      'status_distracted',
    ]);
    // 走神不再扣减手牌上限
    expect(session.state.handLimit).toBe(10);

    // 预估与实算一致：紧张 2 层 = -16 基本分；破音 7 层扣至最低保留 0.2 倍率
    const preview = getProjectedPerformSummary(session.state);
    expect(preview.enemyPenalty).toBe(16);
    expect(preview.baseMult).toBeCloseTo(0.2, 2);

    const res = session.perform();
    expect(res.enemyPenalty).toBe(16);
    expect(res.teamBaseMult).toBeCloseTo(0.2, 2);

    // 演奏结束进入第 2 回合：默认抽 5 张，3 层走神触发玩家选择弃 3 张，最终手牌保留下限 2 张
    expect(session.state.turn).toBe(2);
    expect(session.state.pendingChoice).toMatchObject({ kind: 'distracted_discard', stacks: 3, count: 3 });
    expect(session.state.hand).toHaveLength(5);
    const chosen = session.state.hand.slice(0, 3).map((c) => c.uid);
    expect(session.resolvePendingChoice({ kind: 'distracted_discard', discardHandUids: chosen }).ok).toBe(true);
    expect(session.state.pendingChoice).toBeUndefined();
    expect(session.state.hand).toHaveLength(2);
    expect(session.state.turnCounters.actualCardsPlayed).toBe(0);
    expect(session.state.turnCounters.discardedCountThisTurn).toBe(3);
    expect(session.state.enemyState?.lastTraitLog).toContain('走神');

    // 禁止敌人洗入纯净紫牌入牌库 & 冈部伦太郎重洗也不将紫牌洗入牌库/手牌
    const beforeLen = session.state.drawPile.length;
    shuffleCardIntoDrawPile(session.state, createCardInstance(CARD_BY_ID.get('status_nervous')!, 1), {
      createStatusInstance: (id: string, _name: string, stacks: number) => createCardInstance(CARD_BY_ID.get(id)!, stacks),
      createCardById: (id: string) => createCardInstance(CARD_BY_ID.get(id)!),
      pickRandomIndex: () => 0,
      hasOverflowRelic: () => false,
      onBackstageEvicted: () => {},
      recordEnterBackstage: () => {},
    });
    expect(session.state.drawPile).toHaveLength(beforeLen);

    const okabeSession = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_act3_okabe')!,
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312C1-OKABE'),
    });
    pushToBackstage(okabeSession.state.backstage, createCardInstance(CARD_BY_ID.get('status_nervous')!, 2), 'bottom', okabeSession.state.discardPile, 6);
    okabeSession.state.turn = 3;
    applyEnemyTurnStartTrait(okabeSession.state, {
      createStatusInstance: (id: string, _name: string, stacks: number) => createCardInstance(CARD_BY_ID.get(id)!, stacks),
      createCardById: (id: string) => createCardInstance(CARD_BY_ID.get(id)!),
      pickRandomIndex: (len: number) => (len > 1 ? 1 : 0),
      hasOverflowRelic: () => false,
      onBackstageEvicted: () => {},
      recordEnterBackstage: () => {},
    });
    expect(okabeSession.state.drawPile.some((c) => c.color === 'purple')).toBe(false);
    expect(okabeSession.state.hand.some((c) => c.color === 'purple')).toBe(false);
    expect(okabeSession.state.backstage.some((c) => c.defId === 'status_nervous')).toBe(true);
  });

  it('② 倒计时紫牌【音频啸叫】：默认入底占格不合并，T3 初引爆 -0.6 基础倍率并销毁（支持任务反转）', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312C1-AUDIO-FEEDBACK'),
    });
    const prep = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    pushToBackstage(session.state.backstage, prep, 'top', session.state.discardPile, 6);
    const fb1 = createCardInstance(CARD_BY_ID.get('token_audio_feedback')!);
    const fb2 = createCardInstance(CARD_BY_ID.get('token_audio_feedback')!);
    pushToBackstage(session.state.backstage, fb1, 'top', session.state.discardPile, 6);
    pushToBackstage(session.state.backstage, fb2, 'top', session.state.discardPile, 6);

    expect(session.state.backstage).toHaveLength(3); // 独立占格，不合并
    expect(session.state.backstage[0]?.defId).toBe('starter_backstage_prep');

    session.perform(); // T1 -> T2（倒计时 2 -> 1）
    expect(fb1.countdown).toBe(1);
    expect(session.state.teamBaseMult).toBe(1);

    session.perform(); // T2 -> T3（T2 末归 0，T3 进入 0T 激活态留场，并于 T3 演奏阶段结算 2 × -0.6 后销毁）
    expect(fb1.countdown).toBe(0);
    expect(session.state.backstage.some((c) => c.defId === 'token_audio_feedback')).toBe(true);

    const res = session.perform(); // T3 演奏：1 + 2*(-0.6) = -0.2 -> 保底 0.2，且演后销毁不进弃/耗
    expect(res.teamBaseMult).toBeCloseTo(0.2, 2);
    expect(session.state.backstage.some((c) => c.defId === 'token_audio_feedback')).toBe(false);
    expect(session.state.discardPile.some((c) => c.defId === 'token_audio_feedback')).toBe(false);
    expect(session.state.exhaustPile.some((c) => c.defId === 'token_audio_feedback')).toBe(false);

    // 验证任务反转后倒计时紫牌在 0T 演奏变为 +0.6
    const q = activateBattleQuest(session.state, 'quest_middle_finger');
    q.completed = true;
    const fbInv = createCardInstance(CARD_BY_ID.get('token_audio_feedback')!);
    pushToBackstage(session.state.backstage, fbInv, 'bottom', session.state.discardPile, 6);
    session.perform(); // 2 -> 1
    session.perform(); // 1 -> 0 (T+1 0T激活态留场)
    const resInv = session.perform(); // 0T 演奏反转 +0.6
    expect(resInv.teamBaseMult).toBeCloseTo(1.6, 2);
  });

  it('③ 负面任务卡【怯场诅咒】：未打 ≥2 红牌回合末生 1「紧张」；打出 2 红牌立即销毁解咒', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312C1-STAGE-FRIGHT'),
    });
    const curse = createCardInstance(CARD_BY_ID.get('token_stage_fright')!);
    pushToBackstage(session.state.backstage, curse, 'bottom', session.state.discardPile, 6);

    // T1 打出 1 张红牌（未达 2 张）-> 回合末生 1 层紧张，且怯场诅咒留在后台
    const red1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.hand = [red1];
    expect(session.playCard(red1.uid, { memberSlot: 0 }).ok).toBe(true);
    session.perform();
    expect(session.state.backstage.some((c) => c.uid === curse.uid)).toBe(true);
    expect(session.state.backstage.find((c) => c.defId === 'status_nervous')?.stacks).toBe(1);

    // T2 打出 2 张红牌 -> 第 2 张红牌结算瞬间立即销毁解咒（不进弃/消耗堆）
    const rA = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const rB = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.hand = [rA, rB];
    expect(session.playCard(rA.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.state.backstage.some((c) => c.uid === curse.uid)).toBe(true);
    expect(session.playCard(rB.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.state.backstage.some((c) => c.uid === curse.uid)).toBe(false);
    expect(session.state.discardPile.some((c) => c.uid === curse.uid)).toBe(false);
    expect(session.state.exhaustPile.some((c) => c.uid === curse.uid)).toBe(false);
  });

  it('④ 抽到自动打出【灵光一闪】与【信号串扰】：不占出牌动作与手牌位，自动补抽且支持消耗/弃牌分流', () => {
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members: MYGO_MEMBERS,
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312C1-AUTODRAW'),
    });
    session.state.hand = [];
    session.state.discardPile = [];
    session.state.exhaustPile = [];
    const baseSumBefore = session.state.members.reduce((s, m) => s + getMemberCurrentScore(m), 0);

    // 1. 【灵光一闪】紧接 1 张普通牌：抽 1 张仍能抓到普通牌，且随机角色 +10、灵光一闪进弃牌堆、不计入出牌数
    const flash = createCardInstance(CARD_BY_ID.get('token_flash_inspiration')!);
    const normal1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.drawPile = [flash, normal1];
    const drawn1 = session.drawCards(1, true);
    expect(drawn1).toHaveLength(1);
    expect(drawn1[0]?.uid).toBe(normal1.uid);
    expect(session.state.discardPile.some((c) => c.uid === flash.uid)).toBe(true);
    expect(session.state.turnCounters.cardsPlayed).toBe(0);
    expect(session.state.turnCounters.actualCardsPlayed).toBe(0);
    expect(session.state.members.reduce((s, m) => s + getMemberCurrentScore(m), 0)).toBe(baseSumBefore + 10);
    expect(session.state.pendingAutoPlayLogs?.some((l) => l.cardDefId === 'token_flash_inspiration')).toBe(true);

    // 2. 【信号串扰】后台为空时生 1 层「破音」入底并消耗；后台非空时解放 1 张后台牌并消耗
    const crosstalk1 = createCardInstance(CARD_BY_ID.get('token_signal_crosstalk')!);
    const normal2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.drawPile = [crosstalk1, normal2];
    const drawn2 = session.drawCards(1, true);
    expect(drawn2[0]?.uid).toBe(normal2.uid);
    expect(session.state.exhaustPile.some((c) => c.uid === crosstalk1.uid)).toBe(true);
    expect(session.state.backstage.find((c) => c.defId === 'status_off_pitch')?.stacks).toBe(1);

    // 后台顶部放一张普通牌，再抽第 2 张【信号串扰】-> 解放顶部普通牌，保留底部破音
    const prep = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    pushToBackstage(session.state.backstage, prep, 'top', session.state.discardPile, 6);
    const crosstalk2 = createCardInstance(CARD_BY_ID.get('token_signal_crosstalk')!);
    const normal3 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.drawPile = [crosstalk2, normal3];
    session.drawCards(1, true);
    expect(session.state.backstage.some((c) => c.uid === prep.uid)).toBe(false);
    expect(session.state.discardPile.some((c) => c.uid === prep.uid)).toBe(true);
    expect(session.state.exhaustPile.some((c) => c.uid === crosstalk2.uid)).toBe(true);
  });

  it('⑤ 实时个人乘区与演奏期 1→5 飘字：操作阶段记录 ×1.X 队列，演奏阶段精确传递 memberMultFactor 至时间轴气泡', () => {
    const members = [
      MEMBER_BY_ID.get('member_tomori')!, // 0: 9
      MEMBER_BY_ID.get('member_anon')!, // 1
      MEMBER_BY_ID.get('member_taki')!, // 2
      MEMBER_BY_ID.get('member_nyamu')!, // 3: 7 (Amoris 吸取 2/4 号位)
      MEMBER_BY_ID.get('member_rana')!, // 4
    ];
    const session = new BattleSession({
      enemy: makeCleanEnemy(),
      members,
      memberStars: [1, 1, 1, 3, 1],
      relicIds: ['relic_scouter'], // ≥30 分角色演奏时 ×1.25
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312C1-MEMBER-MULT'),
    });

    // 操作阶段打出【王炸破音】对 1 号位高松灯（9 -> +12=21 -> ×2 = 42）
    const prep = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const redBoost = createCardInstance(CARD_BY_ID.get('red_emotional_outburst')!); // +16
    const wangzha = createCardInstance(CARD_BY_ID.get('red_overdrive_scream')!); // 弃2，1人 ×2.4
    const f1 = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    const f2 = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    session.state.hand = [redBoost, wangzha, f1, f2, prep];
    expect(session.playCard(redBoost.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(wangzha.uid, { memberSlot: 0, preCostDiscardUids: [f1.uid, f2.uid] }).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[0]!)).toBe(Math.floor((9 + 16) * 3.2));
    expect(session.state.pendingMemberMultPops).toEqual([{ memberDefId: 'member_tomori', factor: 3.2 }]);

    // 翻面若麦 Amoris（3★：每弃1吸取左邻35%并实时 ×1.25），通过【撕毁假面】弃1触发实时连乘并叠加战力探测器
    flipMemberToMask(session.state, 'member_nyamu');
    const nyamu = session.state.members[3]!;
    const sigNyamu3 = createCardInstance(CARD_BY_ID.get('sig_nyamu_3')!); // V6.5 弃1，自身实时 ×3.2
    const d1 = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    session.state.hand.push(sigNyamu3, d1);
    session.state.pendingMemberMultPops = [];
    expect(session.playCard(sigNyamu3.uid, { discardHandUid: d1.uid }).ok).toBe(true);
    expect(session.state.pendingMemberMultPops).toEqual([
      { memberDefId: 'member_nyamu', factor: 1.25 },
      { memberDefId: 'member_nyamu', factor: 3.2 },
    ]);
    // 给若麦再补分使其 >=35 以触发演奏期战力探测器 ×1.5
    nyamu.tempBonus += 10;
    const preRoster = session.state.members.map((m) => ({
      defId: m.defId,
      slotIndex: m.slotIndex,
      name: m.name,
      rawScore: getMemberCurrentScore(m),
    }));
    const res = session.perform();

    // 验证 1 号位灯与 4 号位若麦均触发演奏期战力探测器 ×1.5
    const tomoriStep = res.steps.find((s) => s.block === 'members' && s.sourceId === 'member_tomori');
    const nyamuStep = res.steps.find((s) => s.block === 'members' && s.sourceId === 'member_nyamu');
    expect(tomoriStep?.memberMultFactor).toBeCloseTo(1.5, 2);
    expect(nyamuStep?.memberMultFactor).toBeCloseTo(1.5, 2);

    const plan = buildPerformPlan(res, 1, preRoster);
    const tomoriPlan = plan.memberSteps.find((m) => m.defId === 'member_tomori');
    const nyamuPlan = plan.memberSteps.find((m) => m.defId === 'member_nyamu');
    expect(tomoriPlan?.preBoostLabel).toBe('×1.5');
    expect(nyamuPlan?.preBoostLabel).toBe('×1.5');
    expect(plan.memberSteps.map((m) => m.slotIndex)).toEqual([0, 1, 2, 3, 4]);
  });

  it('⑥ 走神玩家选择弃牌：完整触发被弃置效果（废话文学/摸鱼划水）、角色弃牌计数（山田凉/桃香/若麦翻面）与星神阿哈换位', () => {
    const members = [
      MEMBER_BY_ID.get('member_ryo')!,
      MEMBER_BY_ID.get('member_momoka')!,
      MEMBER_BY_ID.get('member_nyamu')!,
      MEMBER_BY_ID.get('npc_no_pick_bass')!,
      MEMBER_BY_ID.get('npc_thermos_drummer')!,
    ];
    const aha = ENEMY_BY_ID.get('enemy_act3_aha')!;
    const session = new BattleSession({
      enemy: { ...aha, targetScore: 99999 },
      members,
      memberStars: [1, 1, 1, 1, 1],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('P312C1-DISTRACTED-TRIGGERS'),
    });

    // 塞入 3 层走神进入后台，确保下回合初需要玩家选择弃 3 张手牌
    pushToBackstage(session.state.backstage, createCardInstance(CARD_BY_ID.get('status_distracted')!, 3), 'bottom', session.state.discardPile, 6);
    const nonsense = createCardInstance(CARD_BY_ID.get('red_nonsense_lit')!); // 被弃置时随机角色 +10
    const slacking = createCardInstance(CARD_BY_ID.get('blue_slacking')!); // 被弃置时直接投入后台
    const f1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const f2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const f3 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.drawPile = [nonsense, slacking, f1, f2, f3];

    session.perform();
    expect(session.state.turn).toBe(2);
    expect(session.state.pendingChoice).toEqual({ kind: 'distracted_discard', stacks: 3, count: 3 });

    const ryoBefore = getMemberCurrentScore(members.find((m) => m.id === 'member_ryo') ? session.state.members.find((m) => m.defId === 'member_ryo')! : session.state.members[0]!);
    expect(ryoBefore).toBe(7);

    // 故意选「废话文学 + 摸鱼划水 + 全力弹奏」弃置
    const res = session.resolvePendingChoice({
      kind: 'distracted_discard',
      discardHandUids: [nonsense.uid, slacking.uid, f1.uid],
    });
    expect(res.ok).toBe(true);
    expect(session.state.pendingChoice).toBeUndefined();
    expect(session.state.hand.map((c) => c.uid)).toEqual([f2.uid, f3.uid]);

    // 1. 废话文学被弃置触发 +10（总队伍临时分增量校验）；摸鱼划水被弃置直接投入后台顶部
    expect(session.state.backstage[0]?.defId).toBe('blue_slacking');
    // 2. 山田凉 1★ 每弃 1 +4 => +12；桃香 1★ 每弃 1 +6 => +18；若麦 1★ 表·素颜每弃 1 +4 => +12 且累计 3 次直接翻面
    const ryo = session.state.members.find((m) => m.defId === 'member_ryo')!;
    const momoka = session.state.members.find((m) => m.defId === 'member_momoka')!;
    const nyamu = session.state.members.find((m) => m.defId === 'member_nyamu')!;
    expect(ryo.tempBonus).toBeGreaterThanOrEqual(12);
    expect(momoka.tempBonus).toBeGreaterThanOrEqual(18);
    expect(nyamu.tempBonus).toBeGreaterThanOrEqual(12);
    expect(nyamu.flipped).toBe(true);
    expect(session.state.turnCounters.discardedCountThisTurn).toBe(3);
    // 3. 走神不计入出牌数，也不会自身被当作打出牌进弃牌堆
    expect(session.state.turnCounters.actualCardsPlayed).toBe(0);
    expect(session.state.backstage.some((c) => c.defId === 'status_distracted')).toBe(true);
    expect(session.state.discardPile.some((c) => c.defId === 'status_distracted')).toBe(false);
    // 4. 触发星神阿哈弃置换位日志
    expect(session.state.enemyState?.lastTraitLog).toContain('走神');
  });
});
