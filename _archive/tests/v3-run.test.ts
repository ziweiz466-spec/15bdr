import { describe, expect, it } from 'vitest';
import { allocateExp, availableNodes, chooseNode, chooseReward, createRun, currentCombat, runEndTurn, settleBattle } from '../src/game/run/run';

const ORDER = ['b5-a', 'b5-b', 'b5-c', 'b5-d', 'b5-e'];

function v3Run(seed = 3) {
  return createRun({ seed, bandId: 'b5', characterIds: ORDER });
}

describe('V3 第一幕流程', () => {
  it('开局固定 10 张卡、五人站位与首战 6 回合', () => {
    const run = v3Run();
    expect(run.deck).toHaveLength(10);
    expect(run.characterIds).toEqual(ORDER);
    const node = availableNodes(run)[0]!;
    expect(chooseNode(run, node.id).ok).toBe(true);
    const combat = currentCombat(run);
    expect(combat.turnLimit).toBe(6);
    expect(combat.targetScore).toBe(290);
    expect(combat.characterIds).toEqual(ORDER);
  });

  it('LV1 发两张入队卡，重复分配不重复发', () => {
    const run = v3Run();
    run.expPool = 1;
    expect(allocateExp(run, 'b5-a', 1).ok).toBe(true);
    expect(run.levels['b5-a']).toBe(1);
    expect(run.deck).toHaveLength(12);
    expect(run.deck.filter((card) => card.cardId === 'card-v3-tomori-diary')).toHaveLength(1);
    run.expPool = 3;
    allocateExp(run, 'b5-a', 2);
    expect(run.deck).toHaveLength(12);
  });

  it('首战胜利后进入 2+1 奖励并可加卡', () => {
    const run = v3Run();
    const node = availableNodes(run)[0]!;
    chooseNode(run, node.id);
    currentCombat(run).scoreCard = 9999;
    runEndTurn(run);
    settleBattle(run);
    expect(run.phase).toBe('reward');
    expect(run.rewardOptions).toHaveLength(3);
    const before = run.deck.length;
    chooseReward(run, run.rewardOptions[0]!);
    expect(run.deck.length).toBe(before + 1);
  });
});
