import { describe, expect, it } from 'vitest';
import { V2Combat } from '../src/game/v2/combat';
import { V2Run } from '../src/game/v2/run';
import { createV2Route } from '../src/game/v2/route';

function autoCombat(combat: V2Combat): void {
  let rounds = 0;
  while (combat.status === 'playing' && rounds < 10) {
    rounds += 1;
    let guard = 0;
    while (combat.status === 'playing' && guard < 40) {
      guard += 1;
      let played = false;
      for (const uid of [...combat.hand]) {
        if (!combat.hand.includes(uid)) continue;
        const needed = combat.requiredChoices(uid);
        const choices = combat.hand.filter((card) => card !== uid).slice(0, needed);
        if (choices.length < needed) continue;
        if (combat.play(uid, choices).ok) {
          played = true;
          break;
        }
      }
      if (!played) break;
    }
    if (combat.status === 'playing') combat.endRound();
  }
}

function playRun(seed: number): V2Run {
  const run = new V2Run(createV2Route(`smoke-${seed}`), ['v2-tomori']);
  let guard = 0;
  while (run.phase !== 'result' && guard < 40) {
    guard += 1;
    if (run.phase === 'route') {
      const node = run.route.layers[run.layer]?.[0];
      if (!node) break;
      run.enter(node.id);
    } else if (run.phase === 'combat') {
      if (run.combat) autoCombat(run.combat);
      run.finishNode();
      if ((run.phase as string) === 'reward') run.chooseReward(run.rewardOptions[0] ?? null);
    } else if (run.phase === 'reward') {
      run.chooseReward(run.rewardOptions[0] ?? null);
    } else {
      run.finishNode();
    }
  }
  return run;
}

describe('V2 第一幕整局冒烟', () => {
  it('自动打完整局不崩溃，并能推进到第 10 层', () => {
    for (let seed = 0; seed < 5; seed += 1) {
      const run = playRun(seed);
      expect(run.phase).toBe('result');
      expect(run.layer).toBeGreaterThanOrEqual(9);
      expect(run.deck.length).toBeGreaterThanOrEqual(10);
    }
  });
});
