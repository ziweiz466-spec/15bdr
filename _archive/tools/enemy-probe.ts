/**
 * 固定卡组/固定等级的单场敌人探针。
 * 用法：npm run enemy:probe -- [seedStart] [count]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { content } from '../src/content';
import { fillDraftWithBand } from '../src/game/draft/draft';
import { runFixedBattle } from '../src/game/autoplay/autoplay';

const start = Number(process.argv[2] ?? 9000);
const count = Number(process.argv[3] ?? 60);
const team = fillDraftWithBand('b5');
const rows: string[] = [];

for (const enemy of content.enemies) {
  let wins = 0;
  let score = 0;
  let turns = 0;
  for (let seed = start; seed < start + count; seed++) {
    const report = runFixedBattle({
      enemyId: enemy.id,
      seed,
      bandId: 'b5',
      characterIds: team,
      levels: {},
      policy: 'planner',
    });
    if (report.won) wins++;
    score += report.score;
    turns += report.turns;
  }
  const rate = (wins / count) * 100;
  rows.push(
    `| ${enemy.id} | ${enemy.name} | ${enemy.kind} | ${enemy.targetScore} | ${wins}/${count} | ${rate.toFixed(1)}% | ${(score / count).toFixed(1)} | ${(turns / count).toFixed(2)} |`,
  );
}

const md = `# 敌人固定条件探针（${new Date().toISOString().slice(0, 10)}）

条件：MyGO 全队、Lv0、初始卡组、planner AI；种子 ${start}–${start + count - 1}，每个敌人 ${count} 局。

| id | 敌人 | 类型 | 目标分 | 胜场 | 胜率 | 均分 | 均回合 |
|---|---|---|---:|---:|---:|---:|---:|
${rows.join('\n')}

## 说明

- 固定卡组排除了“路上拿到强卡”的影响，更接近敌人本身的强度。
- Lv0 排除了升级与 LV2/LV3 的影响。
- 仍是 AI 视角；人类初见可能更差，但相对排序可用。
- 少数敌人目标分按层级成长；此表使用数据文件中的基础目标分。
`;
mkdirSync('docs', { recursive: true });
writeFileSync('docs/ENEMY_PROBE.md', md);
console.log(md);
