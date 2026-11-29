/**
 * 测试 AI 对照跑分：贪心 vs 规划型。
 * 用法：npm run ai:bench -- [seedStart] [count]
 */
import { fillDraftWithBand } from '../src/game/draft/draft';
import { runAutoAct1 } from '../src/game/autoplay/autoplay';
import type { AutoPolicy } from '../src/game/autoplay/autoplay';

const start = Number(process.argv[2] ?? 5000);
const count = Number(process.argv[3] ?? 40);
const band = 'b5' as const;
const team = fillDraftWithBand(band);
const policies: AutoPolicy[] = ['random', 'greedy', 'planner'];

for (const policy of policies) {
  let wins = 0;
  let score = 0;
  let decisions = 0;
  let layers = 0;
  for (let seed = start; seed < start + count; seed++) {
    const report = runAutoAct1({ seed, bandId: band, characterIds: team, policy, maxSteps: 800 });
    if (report.error) {
      console.error(`seed ${seed} error: ${report.error}`);
      continue;
    }
    if (report.won) wins++;
    score += report.finalScore;
    layers += report.layer;
    decisions += report.decisions?.length ?? 0;
  }
  console.log(
    `${policy.padEnd(10)} 通关 ${wins}/${count} (${((wins / count) * 100).toFixed(1)}%) · 均分 ${(score / count).toFixed(1)} · 均层 ${(layers / count).toFixed(2)} · 决策 ${decisions}`,
  );
}
