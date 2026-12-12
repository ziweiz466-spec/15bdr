import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { runAutoBattle, scoreCardPriority } from '../src/game/ai-battle-bot';
import { BattleSession } from '../src/game/battle';
import { createCardInstance } from '../src/game/battle-interactive';
import { evaluateCardIsolation, evaluateMemberIsolation, runModeASweep } from '../src/game/monte-carlo-mode-a';
import { classifyModeAAlerts, computeModeAFitness } from '../src/game/monte-carlo-mode-a-report';
import { runModeBEcosystemMonitor } from '../src/game/monte-carlo-mode-b';
import { computePercentile, evaluateDeckPurity } from '../src/game/monte-carlo-mode-b-purity';
import { classifyMemberThreeStarHealth, classifyPurpleBand, computeMedianScore } from '../src/game/monte-carlo-mode-b-report';
import { createInitialRunState } from '../src/game/run-migration';
import { isPurpleArchetypeRun } from '../src/game/sim-member-policy';
import { ACT_STATIC_BASELINES, evaluateAllCommonCardsStatic, evaluateCardStaticValue } from '../src/game/value-baseline';

describe('P3-12c-4 蒙特卡洛数值评估模型（静态基线 + 模式 A + 模式 B）', () => {
  it('1. 静态价值换算基线严格对齐 D-044 §8.2 三幕权重与 54 张通用卡池覆盖', () => {
    expect(ACT_STATIC_BASELINES[1]).toMatchObject({
      baseScore: 42,
      baseMult: 1.4,
      handOpportunityCost: -7,
      drawOne: 10,
      teamBaseMultPerTenth: 3.0,
      teamIndepMultPerTenth: 4.2,
      discardCost: -5,
      liberateCost: -6,
      consumeBackstageCost: -10,
      purePurplePenalty: -8,
    });
    expect(ACT_STATIC_BASELINES[2]).toMatchObject({
      baseScore: 140,
      baseMult: 2.2,
      handOpportunityCost: -10,
      drawOne: 13,
      teamBaseMultPerTenth: 6.4,
      teamIndepMultPerTenth: 14.0,
      purePurplePenalty: -11,
    });
    expect(ACT_STATIC_BASELINES[3]).toMatchObject({
      baseScore: 320,
      baseMult: 3.2,
      handOpportunityCost: -13,
      drawOne: 17,
      teamBaseMultPerTenth: 10.0,
      teamIndepMultPerTenth: 32.0,
      purePurplePenalty: -14,
    });

    const fullPlay = evaluateCardStaticValue(CARD_BY_ID.get('starter_full_play')!, 1);
    const duoSpot = evaluateCardStaticValue(CARD_BY_ID.get('red_duo_spotlight')!, 1);
    const fullMic = evaluateCardStaticValue(CARD_BY_ID.get('yellow_full_mic')!, 1);
    expect(fullPlay.netValue).toBe(-3); // +4 - 7
    expect(duoSpot.netValue).toBe(3); // +10 - 7
    expect(fullMic.netValue).toBe(5); // +9 (0.3*10*3) + 3 (put_self_backstage) - 7

    const allGeneral = evaluateAllCommonCardsStatic(1);
    expect(allGeneral.length).toBe(85);
    expect(allGeneral[0]!.netValue).toBeGreaterThan(allGeneral[allGeneral.length - 1]!.netValue);
  });

  it('2. ai-battle-bot 严格落实 D-044 §8.3 出牌排序与紫牌优先底部解放', () => {
    const members = [
      MEMBER_BY_ID.get('npc_no_pick_bass')!,
      MEMBER_BY_ID.get('npc_thermos_drummer')!,
      MEMBER_BY_ID.get('member_anon')!,
      MEMBER_BY_ID.get('npc_gear_photographer')!,
      MEMBER_BY_ID.get('npc_ac_roadie')!,
    ];
    const session = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_act1_nyanpasu')!,
      members,
      memberStars: [1, 1, 1, 1, 1],
      rng: new MultiStreamRng('BOT-ORDER-CHECK'),
    });
    const st = session.state;
    // 放入 2 张垫脚卡和 1 张底轨紫牌，确保所有卡牌都具备合法代价条件
    const prep1 = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    const prep2 = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    const nervous = createCardInstance(CARD_BY_ID.get('status_nervous')!);
    st.backstage = [prep1, prep2, nervous];

    const autoFlash = createCardInstance(CARD_BY_ID.get('token_flash_inspiration')!);
    const blueBottom = createCardInstance(CARD_BY_ID.get('blue_bottom_draw')!);
    const blueOrganize = createCardInstance(CARD_BY_ID.get('starter_backstage_organize')!);
    const questGuitar = createCardInstance(CARD_BY_ID.get('quest_card_guitar_hero')!);
    const countdownCard = createCardInstance(CARD_BY_ID.get('yellow_resonance_doubler')!);
    const supportCard = createCardInstance(CARD_BY_ID.get('red_distortion_pedal')!);
    const redAdd = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const redMult = createCardInstance(CARD_BY_ID.get('red_headbang')!);
    const yellowLight = createCardInstance(CARD_BY_ID.get('starter_backstage_light')!);

    st.hand = [autoFlash, blueBottom, blueOrganize, questGuitar, countdownCard, supportCard, redAdd, redMult, yellowLight];

    const pAuto = scoreCardPriority(st, autoFlash, 'smart');
    const pBottomPurple = scoreCardPriority(st, blueBottom, 'smart');
    const pBlueDraw = scoreCardPriority(st, blueOrganize, 'smart');
    const pQuest = scoreCardPriority(st, questGuitar, 'smart');
    const pCountdown = scoreCardPriority(st, countdownCard, 'smart');
    const pSupport = scoreCardPriority(st, supportCard, 'smart');
    const pRedAdd = scoreCardPriority(st, redAdd, 'smart');
    const pRedMult = scoreCardPriority(st, redMult, 'smart');
    const pYellow = scoreCardPriority(st, yellowLight, 'smart');

    expect(pAuto).toBeGreaterThan(pBottomPurple);
    expect(pBottomPurple).toBeGreaterThan(pBlueDraw);
    expect(pBlueDraw).toBeGreaterThan(pQuest);
    expect(pQuest).toBeGreaterThan(pCountdown);
    expect(pCountdown).toBeGreaterThan(pSupport);
    expect(pSupport).toBeGreaterThan(pRedAdd);
    expect(pRedAdd).toBeGreaterThan(pRedMult);
    expect(pRedMult).toBeGreaterThan(pYellow);

    let playedCalls = 0;
    let performSnapshots = 0;
    const res = runAutoBattle(session, 'smart', {
      onCardPlayed: () => { playedCalls += 1; },
      onBeforePerform: () => { performSnapshots += 1; },
    });
    expect(['victory', 'defeat']).toContain(res.outcome);
    expect(playedCalls).toBeGreaterThan(0);
    expect(performSnapshots).toBe(res.turnsUsed);
  });

  it('3. 模式 A 目标函数 Fitness 与超模/废卡红线告警及单卡/单角色隔离回归同种子可复现', () => {
    const f1 = computeModeAFitness(0.2, 0.5, 0.1, 0.45);
    // 100*0.2 + 15*0.5 - 20*0.1 - 5*(0.45-0.35) = 20 + 7.5 - 2 - 0.5 = 25.0
    expect(f1).toBe(25);
    expect(classifyModeAAlerts(0.19, 25, 0.05)).toEqual({
      alerts: ['OVER_WINRATE'],
      status: 'overpowered',
    });
    expect(classifyModeAAlerts(0.12, 29, 0.05)).toEqual({
      alerts: ['OVER_FITNESS'],
      status: 'overpowered',
    });
    expect(classifyModeAAlerts(0.005, 5, 0.4)).toEqual({
      alerts: ['LOW_WINRATE', 'HIGH_DEAD_HAND'],
      status: 'underpowered',
    });

    const cardA = evaluateCardIsolation('red_duo_spotlight', { runs: 60, seedPrefix: 'TEST-MA-CARD' });
    const cardB = evaluateCardIsolation('red_duo_spotlight', { runs: 60, seedPrefix: 'TEST-MA-CARD' });
    expect(cardA).toEqual(cardB);
    expect(cardA.baselineWinRate).toBeGreaterThan(0.2);
    expect(cardA.baselineWinRate).toBeLessThan(0.85);
    expect(cardA.deltaWinRate).toBeGreaterThan(0);

    const memA = evaluateMemberIsolation('member_mutsumi', { runs: 60, star: 1, seedPrefix: 'TEST-MA-MEM' });
    expect(memA.subjectKind).toBe('member');
    expect(memA.deltaWinRate).toBeGreaterThan(0);

    const miniSweep = runModeASweep({ runs: 20, seedPrefix: 'TEST-MA-SWEEP' });
    expect(miniSweep.cards).toHaveLength(85);
  }, 15000);

  it('4. 模式 B 整局生态监控看板完整产出 25 角色 3★ 统计、初始 4 类卡留存与紫牌指标', () => {
    expect(classifyMemberThreeStarHealth(10, 0.52)).toBe('healthy');
    expect(classifyMemberThreeStarHealth(10, 0.25)).toBe('missing_ammo');
    expect(classifyPurpleBand(20, 0.22)).toBe('healthy');
    expect(classifyPurpleBand(20, 0.08)).toBe('low');

    const purpleState = createInitialRunState({ seed: 'P312C4-PURPLE-CHECK' });
    expect(isPurpleArchetypeRun(purpleState)).toBe(false);
    purpleState.relicIds.push('relic_soul_gem');
    expect(isPurpleArchetypeRun(purpleState)).toBe(true);

    const b1 = runModeBEcosystemMonitor({ runs: 30, maxAct: 3, seedPrefix: 'TEST-MB' });
    const b2 = runModeBEcosystemMonitor({ runs: 30, maxAct: 3, seedPrefix: 'TEST-MB' });
    expect(b1).toEqual(b2);
    expect(b1.memberThreeStarStats).toHaveLength(25);
    expect(b1.starterCategoryRetention).toHaveLength(4);
    expect(b1.starterCardRetention).toHaveLength(5);
    expect(b1.act1ClearRate).toBeGreaterThan(0);
    expect(b1.purpleStats.totalDefeats).toBeGreaterThan(0);
    expect(computeMedianScore([100, 300, 200])).toBe(200);
    expect(computeMedianScore([100, 200, 300, 400])).toBe(250);
    expect(b1.act2DefeatTurn6.defeatCount).toBeGreaterThanOrEqual(0);
    expect(b1.act3DefeatTurn6.defeatCount).toBeGreaterThanOrEqual(0);
    expect(b1.puritySlicesFinal).toHaveLength(3);
    expect(b1.puritySlicesAct2Entry).toHaveLength(3);
    expect(b1.puritySlicesFinal.reduce((s, r) => s + r.runs, 0)).toBe(30);
    expect(computePercentile([100, 200, 300, 400, 500], 0.85)).toBe(440);

    // 构筑纯度切片分类校验（全卡组 12 张中删掉 4 张白板，加入 6 张集中于 discard/backstage 主轴卡 -> pure）
    const pureDeck = createInitialRunState({ seed: 'PURITY-PURE' });
    pureDeck.deck = [
      ...pureDeck.deck.filter((c) => c.defId !== 'starter_full_play').slice(0, 6),
      { uid: 'p1', defId: 'red_headbang', origin: 'reward' },
      { uid: 'p2', defId: 'red_brute_force', origin: 'reward' },
      { uid: 'p3', defId: 'blue_slacking', origin: 'reward' },
      { uid: 'p4', defId: 'red_nonsense_lit', origin: 'reward' },
      { uid: 'p5', defId: 'blue_unplug', origin: 'reward' },
      { uid: 'p6', defId: 'blue_quick_eject', origin: 'reward' },
    ];
    expect(evaluateDeckPurity(pureDeck).tier).toBe('pure');
  }, 15000);
});
