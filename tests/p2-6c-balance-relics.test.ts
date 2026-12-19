import { describe, expect, it } from 'vitest';
import { ACT1_RELICS, buildStarterDeck, CARD_BY_ID, ENEMY_BY_ID, PHASE1_MEMBERS, RELIC_BY_ID } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { rollBattleRewardRelic, rollRelicFromPool } from '../src/game/relics';
import { RunController } from '../src/game/run-state';
import { getMemberCurrentScore } from '../src/game/scoring';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

describe('P2-6c 遗物 4 池分流、新遗物钩子与乘算收敛验证', () => {
  it('enforces strict 4-pool relic drops (common/elite/boss never leak event relics)', () => {
    const rng = new MultiStreamRng('POOL-CHECK').stream('reward');
    for (let i = 0; i < 40; i += 1) {
      const c = rollRelicFromPool([], { act: 1, pools: ['common'] }, rng);
      expect(c?.relicPool).toBe('common');
      const eId = rollBattleRewardRelic('elite', [], 1, rng);
      expect(RELIC_BY_ID.get(eId!)?.relicPool).toBe('elite');
      const bId = rollBattleRewardRelic('boss', [], 1, rng);
      expect(RELIC_BY_ID.get(bId!)?.relicPool).toBe('boss');
    }
    const eventRelicIds = new Set(ACT1_RELICS.filter((r) => r.relicPool === 'event').map((r) => r.id));
    const allNonEventIds = ACT1_RELICS.filter((r) => r.relicPool !== 'event').map((r) => r.id);
    expect(rollRelicFromPool(allNonEventIds, { act: 1, pools: ['common', 'elite', 'boss'] }, rng)).toBeNull();
    expect(eventRelicIds.size).toBe(11);
  });

  it('executes new elite & boss relics: 高敏电容麦 / 无线返听耳机 / 双轨混音台 / 地下巡演通票 / 折叠谱架', () => {
    const cleanEnemy = { ...ENEMY_BY_ID.get('enemy_cold_crowd')!, traitId: undefined, targetScore: 9999 };
    const session = new BattleSession({
      enemy: cleanEnemy,
      members: PHASE1_MEMBERS,
      relicIds: ['relic_condenser_mic', 'relic_iem_monitor', 'relic_dual_mixer', 'relic_tour_pass', 'relic_folding_stand'],
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('NEW-RELICS'),
      handSize: 5,
    });

    // 地下巡演通票：开局抽 5+1=6 张，手牌上限维持 10，后台上限 6-1=5（不再生成紧张）
    expect(session.state.hand).toHaveLength(6);
    expect(session.state.handLimit).toBe(10);
    expect(session.state.backstageCapacity).toBe(5);
    expect(session.state.backstage).toHaveLength(0);

    // 双轨混音台：V6.5 手动换位双方各 +8（每回合限 2 次）
    const s0Before = getMemberCurrentScore(session.state.members[0]!);
    const s1Before = getMemberCurrentScore(session.state.members[1]!);
    expect(session.swapMembers(0, 1).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[0]!)).toBe(s1Before + 8);
    expect(getMemberCurrentScore(session.state.members[1]!)).toBe(s0Before + 8);
    expect(session.swapMembers(0, 1).ok).toBe(true);
    const afterTwoSwaps = getMemberCurrentScore(session.state.members[0]!);
    expect(session.swapMembers(0, 1).ok).toBe(true); // 第 3 次不加分
    expect(getMemberCurrentScore(session.state.members[1]!)).toBe(afterTwoSwaps);

    // 无线返听耳机：连续打出 3 张红牌 -> 不再抽牌，独立倍率 ×1.35
    const r1 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const r2 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const r3 = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    const fullMic = createCardInstance(CARD_BY_ID.get('yellow_full_mic')!);
    session.state.hand = [r1, r2, r3, fullMic];
    session.state.drawPile = Array.from({ length: 6 }, () => createCardInstance(CARD_BY_ID.get('starter_full_play')!));
    expect(session.playCard(r1.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(r2.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.playCard(r3.uid, { memberSlot: 0 }).ok).toBe(true);
    expect(session.state.battleCounters.iemMonitorTriggered).toBe(true);
    expect(session.state.teamIndepMults).toContain(1.35);

    // 全开麦（直接投入后台 +0.3）+ 高敏电容麦：首张后台演出黄牌触发两次 (+0.3 * 2 = +0.6)；留 1 张卡在手测试折叠谱架保留
    const keepFodder = createCardInstance(CARD_BY_ID.get('starter_full_play')!);
    session.state.hand.push(keepFodder);
    expect(session.playCard(fullMic.uid).ok).toBe(true);
    const perf = session.perform();
    expect(perf.teamBaseMult).toBeCloseTo(1.6, 4);
    expect(perf.teamIndepMultProduct).toBeCloseTo(1.35, 4);
    // 折叠谱架：回合末额外保留 1 张非状态手牌（无额外基本分）+ 下回合抽 5+1=6 张 = 7 张
    expect(session.state.hand).toHaveLength(7);
    expect(session.state.hand.some((c) => c.uid === keepFodder.uid)).toBe(true);
    expect(keepFodder.permBonusScore ?? 0).toBe(0);
  });

  it('executes event relics & buffed cards: 抢麦独唱已锁位+20 / 效果器踏板 / 集点卡 / 失真器 / 应援花篮', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'EVENT-RELICS',
      memberIds: PHASE1_MEMBERS.map((m) => m.id),
    });
    run.addRelic('relic_fan_basket');
    expect(run.upgradeMember('member_anon').ok).toBe(true); // 1★ 进度 1/2
    expect(run.upgradeMember('member_anon').ok).toBe(true); // 1★ -> 2★ -> V6.5 应援花篮自身永久 +6
    expect(run.state.members.find((m) => m.defId === 'member_anon')?.permBaseScoreBonus).toBe(6);
    expect(run.state.members.find((m) => m.defId === 'member_tomori')?.permBaseScoreBonus ?? 0).toBe(0);

    const cleanEnemy = { ...ENEMY_BY_ID.get('enemy_cold_crowd')!, traitId: undefined, targetScore: 9999 };
    const session = new BattleSession({
      enemy: cleanEnemy,
      members: PHASE1_MEMBERS,
      memberLevels: [2, 0, 0, 0, 0],
      memberPermBonuses: [3, 3, 3, 3, 3],
      relicIds: ['relic_vintage_pedal', 'relic_konbini_stamp', 'relic_modded_distortion', 'relic_fan_basket'],
      relicCounters: { konbiniStamps: 3 },
      deck: buildStarterDeck(),
      rng: new MultiStreamRng('EVENT-RELIC-BATTLE'),
    });

    // 过载改装失真器：1/5 号位额外 +4，牌库塞入空白筹备（V5.1 爱音基础分 5，乐奈 9）
    expect(getMemberCurrentScore(session.state.members[0]!)).toBe(5 + 3 + 4);
    expect(getMemberCurrentScore(session.state.members[4]!)).toBe(9 + 3 + 4);

    // 抢麦独唱：V5.1 固定 3 号位 +10 并锁位；同时触发旧款效果器踏板首红 +0.2
    const m1 = createCardInstance(CARD_BY_ID.get('red_mic_grab')!);
    const m2 = createCardInstance(CARD_BY_ID.get('red_mic_grab')!);
    const b1 = createCardInstance(CARD_BY_ID.get('starter_backstage_prep')!);
    session.state.hand = [m1, m2, b1];
    const cBefore = getMemberCurrentScore(session.state.members[2]!);
    expect(session.playCard(m1.uid).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[2]!)).toBe(cBefore + 10);
    expect(session.playCard(m2.uid).ok).toBe(true);
    expect(getMemberCurrentScore(session.state.members[2]!)).toBe(cBefore + 20);
    expect(session.playCard(b1.uid, { memberSlot: 0 }).ok).toBe(true);

    const perf = session.perform();
    // 效果器踏板首红+0.2 + 首蓝+0.2 = 1.4；集点卡 3*5=+15 基本分；应援花篮已移除 T1 ×1.2
    expect(perf.teamBaseMult).toBeCloseTo(1.4, 4);
    expect(perf.performFlatBonus).toBe(15);
    expect(perf.teamIndepMultProduct).toBeCloseTo(1.0, 4);
  });
});
