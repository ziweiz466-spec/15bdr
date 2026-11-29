/** 粗略自动跑 V2 战斗：每回合把能打的牌从左到右打光。仅用于目标分校准。 */
import { V2Combat } from '../src/game/v2/combat';
import { V2_STARTER_DECK } from '../src/game/v2/combat-cards';
import { V2_GENERIC_IDS } from '../src/game/v2/generic-cards';

function playRound(combat: V2Combat): void {
  let guard = 0;
  while (combat.status === 'playing' && combat.hand.length > 0 && guard < 30) {
    guard += 1;
    let played = false;
    for (const uid of [...combat.hand]) {
      if (!combat.hand.includes(uid)) continue;
      const def = combat.snapshot().hand.find((item) => item.uid === uid)?.def;
      if (!def) continue;
      const needed = combat.requiredChoices(uid);
      const others = combat.hand.filter((id) => id !== uid).slice(0, needed);
      if (others.length < needed) continue;
      const result = combat.play(uid, others);
      if (result.ok) {
        played = true;
        break;
      }
    }
    if (!played) break;
  }
}

function runOne(seed: number, _target: number, extra: string[]): number {
  const combat = new V2Combat(seed, 99999, [...V2_STARTER_DECK, ...extra]);
  while (combat.status === 'playing') {
    playRound(combat);
    combat.endRound();
  }
  return combat.total;
}

const seeds = 200;
for (const target of [300, 330, 360, 390, 420, 450, 480, 560, 600]) {
  let wins = 0;
  let score = 0;
  for (let seed = 1; seed <= seeds; seed += 1) {
    const total = runOne(seed, target, []);
    if (total >= target) wins += 1;
    score += total;
  }
  console.log(`起始10卡 target=${target}: 胜率 ${((wins / seeds) * 100).toFixed(1)}% 平均 ${(score / seeds).toFixed(0)}`);
}

for (const target of [420, 450, 480, 560, 600]) {
  let wins = 0;
  let score = 0;
  for (let seed = 1; seed <= seeds; seed += 1) {
    const rng = (seed * 9301 + 49297) % 233280;
    const extra = V2_GENERIC_IDS.slice(rng % 15, (rng % 15) + 5);
    const total = runOne(seed, target, extra);
    if (total >= target) wins += 1;
    score += total;
  }
  console.log(`+5通用 target=${target}: 胜率 ${((wins / seeds) * 100).toFixed(1)}% 平均 ${(score / seeds).toFixed(0)}`);
}
