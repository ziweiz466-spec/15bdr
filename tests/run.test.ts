import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import {
  allocateExp,
  availableNodes,
  chooseNode,
  chooseReward,
  createRun,
  currentCombat,
  expToNextLevel,
  levelForExp,
  runEndTurn,
  settleBattle,
} from '../src/game/run/run';
import { generateMap } from '../src/game/run/map';

function forceWin(run: ReturnType<typeof createRun>): void {
  currentCombat(run).scoreCard = 99999;
  runEndTurn(run);
}

function startFirst(run: ReturnType<typeof createRun>): void {
  const node = availableNodes(run)[0];
  if (!node) throw new Error('没有可走节点');
  expect(chooseNode(run, node.id).ok).toBe(true);
}

describe('单局路线图流程', () => {
  it('开局在路线图：11 张卡组、0 金币、两个第一层节点', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    expect(run.phase).toBe('map');
    expect(run.layer).toBe(-1);
    expect(run.deckCardIds).toHaveLength(11);
    expect(run.gold).toBe(0);
    expect(run.relics).toEqual([]);
    expect(availableNodes(run)).toHaveLength(2);
    expect(run.map).toHaveLength(6);
    expect(run.map[5]?.[0]?.kind).toBe('boss');
  });

  it('选择节点后进入战斗，敌人来自该节点', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    const node = availableNodes(run)[0] as NonNullable<ReturnType<typeof availableNodes>[number]>;
    chooseNode(run, node.id);
    expect(run.phase).toBe('battle');
    expect(run.layer).toBe(0);
    expect(currentCombat(run).enemyId).toBe(node.enemyId);
  });

  it('胜利后进入奖励：金币、经验、三选一候选', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    startFirst(run);
    forceWin(run);
    expect(run.phase).toBe('reward');
    expect(run.gold).toBe(25);
    expect(run.expPool).toBe(1);
    expect(run.rewardOptions).toHaveLength(3);
    expect(new Set(run.rewardOptions).size).toBe(3);
    expect(run.rewardOptions.every((id) => content.cards.find((c) => c.id === id)?.rewardPool === 'common')).toBe(true);
  });

  it('选牌后回到路线图，卡组增加一张', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    startFirst(run);
    forceWin(run);
    const picked = run.rewardOptions[0] as string;
    chooseReward(run, picked);
    expect(run.phase).toBe('map');
    expect(run.layer).toBe(0);
    expect(run.deckCardIds).toHaveLength(12);
    expect(run.deckCardIds.at(-1)).toBe(picked);
    expect(availableNodes(run)).toHaveLength(2);
  });

  it('精英胜利：奖励来自罕见池并获得遗物', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    startFirst(run);
    forceWin(run);
    chooseReward(run, null);
    const step = availableNodes(run).at(-1);
    expect(step).toBeDefined();
    chooseNode(run, step?.id as string);
    forceWin(run);
    chooseReward(run, null);
    const elite = availableNodes(run).find((node) => node.kind === 'elite');
    expect(elite).toBeDefined();
    chooseNode(run, elite?.id as string);
    forceWin(run);
    expect(run.phase).toBe('reward');
    expect(run.rewardOptions.every((id) => content.cards.find((c) => c.id === id)?.rewardPool === 'rare')).toBe(true);
    expect(run.relics).toHaveLength(1);
    expect(run.lastRelic).toBe(run.relics[0]);
  });

  it('打到 Boss 并通关，金币与遗物累计', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    for (let i = 0; i < 10 && run.phase !== 'won' && run.phase !== 'lost'; i++) {
      if (run.phase === 'map') {
        const node = availableNodes(run)[0];
        if (!node) break;
        chooseNode(run, node.id);
      }
      if (run.phase === 'battle') forceWin(run);
      if (run.phase === 'reward') chooseReward(run, null);
    }
    expect(run.phase).toBe('won');
    expect(run.gold).toBeGreaterThan(0);
    expect(run.relics.length).toBeGreaterThanOrEqual(1);
  });

  it('同种子的路线图与奖励候选可复现', () => {
    const a = createRun({ seed: 42, bandId: 'b2' });
    const b = createRun({ seed: 42, bandId: 'b2' });
    expect(generateMap(42)).toEqual(generateMap(42));
    startFirst(a);
    startFirst(b);
    forceWin(a);
    forceWin(b);
    expect(a.rewardOptions).toEqual(b.rewardOptions);
  });

  it('非胜利状态调用 settleBattle 不改变奖励', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    startFirst(run);
    settleBattle(run);
    expect(run.phase).toBe('battle');
    expect(run.gold).toBe(0);
  });

  it('经验分配：消耗经验池、达到阈值后升级并带入下一场', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    startFirst(run);
    forceWin(run);
    const band = content.bands.find((item) => item.id === 'b1');
    const charId = band?.characterIds[0] as string;
    expect(run.expPool).toBe(1);

    expect(allocateExp(run, charId, 1).ok).toBe(true);
    expect(run.expPool).toBe(0);
    expect(run.charExp[charId]).toBe(1);
    expect(run.levels[charId] ?? 0).toBe(1);
    expect(allocateExp(run, charId, 1).ok).toBe(false);

    run.expPool = 3;
    expect(allocateExp(run, charId, 1).ok).toBe(true);
    expect(run.charExp[charId]).toBe(2);
    expect(run.levels[charId]).toBe(1);
    expect(levelForExp(2)).toBe(1);
    expect(expToNextLevel(2)).toBe(1);

    chooseReward(run, null);
    const next = availableNodes(run)[0];
    chooseNode(run, next?.id as string);
    expect(currentCombat(run).levels[charId]).toBe(1);
  });

  it('经验可在路线图界面分配，上限 Lv3，拒绝非本队角色', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    startFirst(run);
    forceWin(run);
    chooseReward(run, null);
    const charId = content.bands.find((item) => item.id === 'b1')?.characterIds[0] as string;
    run.expPool = 20;
    expect(allocateExp(run, charId, 6).ok).toBe(true);
    expect(run.levels[charId]).toBe(3);
    expect(allocateExp(run, charId, 1).ok).toBe(false);
    expect(allocateExp(run, 'char-b2-a', 1).ok).toBe(false);
  });
});
