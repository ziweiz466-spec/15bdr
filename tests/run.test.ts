import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import {
  allocateExp,
  createRun,
  currentCombat,
  chooseReward,
  expToNextLevel,
  levelForExp,
  runEndTurn,
  settleBattle,
} from '../src/game/run/run';

function forceWin(run: ReturnType<typeof createRun>): void {
  currentCombat(run).scoreCard = 99999;
  runEndTurn(run);
}

describe('单局流程', () => {
  it('开局：第一场战斗、12 张卡组、0 金币', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    expect(run.phase).toBe('battle');
    expect(run.battleIndex).toBe(0);
    expect(run.deckCardIds).toHaveLength(12);
    expect(run.gold).toBe(0);
    expect(currentCombat(run).enemyId).toBe('enemy-practice-room');
  });

  it('胜利后进入奖励：金币、经验、三选一候选', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    forceWin(run);
    expect(run.phase).toBe('reward');
    expect(run.gold).toBe(25);
    expect(run.expPool).toBe(1);
    expect(run.rewardOptions).toHaveLength(3);
    expect(new Set(run.rewardOptions).size).toBe(3);
  });

  it('选牌后进入下一场，卡组增加一张', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    forceWin(run);
    const card = run.rewardOptions[0] as string;
    chooseReward(run, card);
    expect(run.phase).toBe('battle');
    expect(run.battleIndex).toBe(1);
    expect(run.deckCardIds).toHaveLength(13);
    expect(run.deckCardIds.at(-1)).toBe(card);
    expect(currentCombat(run).enemyId).toBe('enemy-metronome');
  });

  it('跳过奖励也能继续', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    forceWin(run);
    chooseReward(run, null);
    expect(run.phase).toBe('battle');
    expect(run.battleIndex).toBe(1);
    expect(run.deckCardIds).toHaveLength(12);
  });

  it('连续三场胜利后通关，金币累计、经验累计', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    forceWin(run);
    chooseReward(run, run.rewardOptions[0] ?? null);
    forceWin(run);
    chooseReward(run, run.rewardOptions[0] ?? null);
    forceWin(run);
    expect(run.phase).toBe('won');
    expect(run.gold).toBe(75);
    expect(run.expPool).toBe(3);
    expect(run.deckCardIds).toHaveLength(14);
  });

  it('同种子的奖励候选可复现', () => {
    const a = createRun({ seed: 42, bandId: 'b2' });
    const b = createRun({ seed: 42, bandId: 'b2' });
    forceWin(a);
    forceWin(b);
    expect(a.rewardOptions).toEqual(b.rewardOptions);
  });

  it('非胜利状态调用 settleBattle 不改变奖励', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    settleBattle(run);
    expect(run.phase).toBe('battle');
    expect(run.gold).toBe(0);
  });

  it('经验分配：消耗经验池、达到阈值后升级并带入下一场', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    forceWin(run);
    const band = content.bands.find((item) => item.id === 'b1');
    const charId = band?.characterIds[0] as string;
    expect(run.expPool).toBe(1);

    expect(allocateExp(run, charId, 1).ok).toBe(true);
    expect(run.expPool).toBe(0);
    expect(run.charExp[charId]).toBe(1);
    expect(run.levels[charId] ?? 0).toBe(0);
    expect(allocateExp(run, charId, 1).ok).toBe(false);

    run.expPool = 3;
    expect(allocateExp(run, charId, 1).ok).toBe(true);
    expect(run.charExp[charId]).toBe(2);
    expect(run.levels[charId]).toBe(1);
    expect(levelForExp(2)).toBe(2);
    expect(expToNextLevel(2)).toBe(3);

    chooseReward(run, null);
    expect(currentCombat(run).levels[charId]).toBe(1);
  });

  it('经验分配上限为 Lv3，且拒绝非本队角色', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    forceWin(run);
    const charId = content.bands.find((item) => item.id === 'b1')?.characterIds[0] as string;
    run.expPool = 20;
    expect(allocateExp(run, charId, 5).ok).toBe(true);
    expect(run.levels[charId]).toBe(2);
    expect(allocateExp(run, charId, 1).ok).toBe(false);
    expect(allocateExp(run, 'char-b2-a', 1).ok).toBe(false);
  });
});
