/** V2 第一幕整局冒烟：自动打牌、选奖励、走完 10 层。 */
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

function playRun(seed: number): { won: boolean; layer: number; deck: number } {
  const run = new V2Run(createV2Route(String(seed)), ['v2-tomori']);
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
      if (run.phase === 'reward') run.chooseReward(run.rewardOptions[0] ?? null);
    } else if (run.phase === 'reward') {
      run.chooseReward(run.rewardOptions[0] ?? null);
    } else {
      run.finishNode();
    }
  }
  return { won: run.result === 'won', layer: run.layer + 1, deck: run.deck.length };
}

const total = Number(process.argv[2] ?? 200);
const runs = Array.from({ length: total }, (_, seed) => playRun(seed));
const wins = runs.filter((run) => run.won).length;
const reached = Array.from({ length: 10 }, (_, layer) => runs.filter((run) => run.layer >= layer + 1).length);
console.log(`整局 ${total} 局，通关 ${wins}（${((wins / total) * 100).toFixed(1)}%）`);
console.log('各层到达率：', reached.map((count, index) => `${index + 1}层 ${((count / total) * 100).toFixed(0)}%`).join(' / '));
