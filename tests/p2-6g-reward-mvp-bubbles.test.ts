import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, PHASE1_ENEMIES, PHASE1_MEMBERS, STARTER_DECK_IDS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { BattleSession } from '../src/game/battle';
import { enterBattleReward, getActiveReward } from '../src/game/reward';
import { RunController } from '../src/game/run-state';
import { computeBattleMvp } from '../src/game/scoring';
import { BUBBLE_DELTA_THRESHOLD, BUBBLE_MAX_PER_TURN, MYGO_SPEECH_LINES, SpeechBubbleLimiter } from '../src/ui/mygo-bubbles';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

const STARTER_DECK = STARTER_DECK_IDS.map((id) => CARD_BY_ID.get(id)!);

describe('P2-6g：单页战利品 MVP 统计、跨存档保留与 MyGO 气泡频控', () => {
  it('战斗多回合演奏后应准确累计各角色贡献分并产出合理 MVP（占比 0~100）', () => {
    const rng = new MultiStreamRng('mvp-test-seed');
    const session = new BattleSession({
      enemy: PHASE1_ENEMIES[0]!,
      members: PHASE1_MEMBERS,
      memberLevels: [1, 1, 1, 1, 1],
      deck: STARTER_DECK,
      rng,
    });
    // 给 1 号位千早爱音大幅加分，确保她成为 MVP
    session.state.members[0]!.tempBonus += 40;
    session.perform();
    const mvp = computeBattleMvp(session.state);
    expect(mvp).toBeDefined();
    expect(mvp!.memberDefId).toBe(session.state.members[0]!.defId);
    expect(mvp!.contributionScore).toBe(session.state.members[0]!.baseScore + 40);
    expect(mvp!.peakSingleTurnScore).toBe(mvp!.contributionScore);
    expect(mvp!.sharePercent).toBeGreaterThan(30);
    expect(mvp!.sharePercent).toBeLessThanOrEqual(100);
  });

  it('未执行过演奏（如开发模式强行胜利）时，computeBattleMvp 回退至当前即时能力值而不为空', () => {
    const session = new BattleSession({
      enemy: PHASE1_ENEMIES[0]!,
      members: PHASE1_MEMBERS,
      memberLevels: [1, 1, 1, 1, 1],
      deck: STARTER_DECK,
      rng: new MultiStreamRng('mvp-fallback'),
    });
    session.state.members[2]!.tempBonus += 25;
    const mvp = computeBattleMvp(session.state);
    expect(mvp).toBeDefined();
    expect(mvp!.memberDefId).toBe(session.state.members[2]!.defId);
    expect(mvp!.contributionScore).toBeGreaterThanOrEqual(30);
  });

  it('enterBattleReward 将 MVP 与 TCG 卡包持久写入房间级自动存档，读档后完整保留', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'mvp-sl-seed' });
    run.transitionTo('map');
    run.transitionTo('battle', { room: { nodeKind: 'battle_easy', enemyId: 'enemy_cold_crowd' } });
    const mvp = {
      memberDefId: 'member_anon',
      memberName: '千早爱音',
      contributionScore: 128,
      sharePercent: 46,
      peakSingleTurnScore: 68,
    };
    enterBattleReward(run, { turnsUsed: 2, maxTurns: 6, scoreEarned: 350, mvp });
    const restored = RunController.resume(storage);
    expect(restored).not.toBeNull();
    const active = getActiveReward(restored!.controller.state);
    expect(active).not.toBeNull();
    expect(active!.mvp).toEqual(mvp);
    expect(active!.scoreEarned).toBe(350);
    expect(active!.mixedPack).toBeDefined();
    expect(active!.mixedPack!.opened).toBe(false);
  });

  it('MyGO 五成员均有专属台词，气泡频控严格遵守门槛 >=+12 或乘算、每回合最多 2 条、同成员每回合最多 1 条', () => {
    for (const m of PHASE1_MEMBERS) {
      expect(MYGO_SPEECH_LINES[m.id]?.length).toBeGreaterThanOrEqual(3);
    }
    const limiter = new SpeechBubbleLimiter();
    // 低于阈值且未乘算 -> 不触发
    expect(limiter.tryPickLine(1, 'member_anon', { delta: BUBBLE_DELTA_THRESHOLD - 1, multed: false })).toBeNull();
    // 达到阈值 -> 触发第 1 条
    const l1 = limiter.tryPickLine(1, 'member_anon', { delta: BUBBLE_DELTA_THRESHOLD, multed: false });
    expect(l1).toBeTruthy();
    // 同回合同一成员再次暴涨 -> 被拦截
    expect(limiter.tryPickLine(1, 'member_anon', { delta: 30, multed: true })).toBeNull();
    // 同回合另一成员因乘算触发 -> 触发第 2 条
    const l2 = limiter.tryPickLine(1, 'member_tomori', { delta: 5, multed: true });
    expect(l2).toBeTruthy();
    // 同回合第 3 个成员 -> 达到每回合 2 条上限，被拦截
    expect(BUBBLE_MAX_PER_TURN).toBe(2);
    expect(limiter.tryPickLine(1, 'member_rana', { delta: 20, multed: false })).toBeNull();
    // 进入下一回合 -> 频控重置，可再次触发并轮换新台词
    const l3 = limiter.tryPickLine(2, 'member_anon', { delta: 15, multed: false });
    expect(l3).toBeTruthy();
    expect(l3).not.toBe(l1);
  });
});
