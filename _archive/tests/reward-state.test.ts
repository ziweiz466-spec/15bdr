import { describe, expect, it } from 'vitest';
import { availableNodes, chooseNode, chooseReward, claimRelic, createRun, settleBattle } from '../src/game/run/run';
import { deserializeRun, serializeRun } from '../src/game/run/save';

function wonBattle() {
  const run = createRun({ seed: 7, bandId: 'b1' });
  const node = availableNodes(run).find((entry) => entry.kind === 'normal')!;
  chooseNode(run, node.id);
  const combat = run.combat!;
  combat.totalScore = combat.targetScore;
  combat.phase = 'won';
  settleBattle(run);
  return run;
}

describe('奖励状态防重', () => {
  it('同一场胜利结算两次，金币不重复发放', () => {
    const run = wonBattle();
    const gold = run.gold;
    settleBattle(run);
    expect(run.gold).toBe(gold);
  });

  it('同一份奖励选择两次，卡组只增加一张', () => {
    const run = wonBattle();
    const cardId = run.rewardOptions[0]!;
    const size = run.deckCardIds.length;
    chooseReward(run, cardId);
    expect(() => chooseReward(run, cardId)).not.toThrow();
    expect(run.deckCardIds).toHaveLength(size + 1);
  });

  it('遗物领取两次只加入一次；跳过不会加入', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    run.pendingRelic = 'relic-stage-light';
    claimRelic(run, true);
    claimRelic(run, true);
    expect(run.relics.filter((id) => id === 'relic-stage-light')).toHaveLength(1);

    const skip = createRun({ seed: 8, bandId: 'b1' });
    skip.pendingRelic = 'relic-stage-light';
    claimRelic(skip, false);
    expect(skip.relics).not.toContain('relic-stage-light');
    expect(skip.relicResolved).toBe(true);
  });

  it('待领取遗物与已领取状态可随存档恢复', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    run.pendingRelic = 'relic-stage-light';
    run.relicResolved = false;
    const restored = deserializeRun(serializeRun(run))!.run;
    expect(restored.pendingRelic).toBe('relic-stage-light');
    expect(restored.relicResolved).toBe(false);
    claimRelic(restored, true);
    expect(restored.relics).toContain('relic-stage-light');
  });
});
