import { describe, expect, it } from 'vitest';
import { fillDraftWithBand } from '../src/game/draft/draft';
import { runAutoAct1 } from '../src/game/autoplay/autoplay';

const team = fillDraftWithBand('b5');

describe('规划型测试 AI', () => {
  it('会记录候选决策，且同种子可复现', () => {
    const a = runAutoAct1({ seed: 5100, bandId: 'b5', characterIds: team, policy: 'planner', maxSteps: 800 });
    const b = runAutoAct1({ seed: 5100, bandId: 'b5', characterIds: team, policy: 'planner', maxSteps: 800 });
    expect(a.error).toBeUndefined();
    expect(a.decisions && a.decisions.length).toBeGreaterThan(0);
    expect(a.decisions).toEqual(b.decisions);
    expect(a.won).toBe(b.won);
  }, 60_000);

  it('规划型在固定种子组上不劣于贪心太多', () => {
    const seeds = Array.from({ length: 12 }, (_, index) => 5100 + index);
    const win = (policy: 'greedy' | 'planner') =>
      seeds.filter((seed) => runAutoAct1({ seed, bandId: 'b5', characterIds: team, policy, maxSteps: 800 }).won).length;
    expect(win('planner')).toBeGreaterThanOrEqual(win('greedy') - 2);
  }, 60_000);
});
