/**
 * 测试 AI 矩阵：队伍 × 策略，汇总敌人维度数据。
 * 用法：npm run ai:matrix -- [seedStart] [countPerCell]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fillDraftWithBand } from '../src/game/draft/draft';
import { runAutoAct1 } from '../src/game/autoplay/autoplay';
import type { AutoPolicy } from '../src/game/autoplay/autoplay';
import { content } from '../src/content';

const start = Number(process.argv[2] ?? 6000);
const count = Number(process.argv[3] ?? 20);
const policies: AutoPolicy[] = ['random', 'greedy', 'planner'];

interface EnemyAgg {
  battles: number;
  wins: number;
  lost: number;
  score: number;
  target: number;
  turns: number;
}

const byEnemy = new Map<string, EnemyAgg>();
const bandRows: string[] = [];

for (const band of content.bands) {
  const team = fillDraftWithBand(band.id);
  for (const policy of policies) {
    let wins = 0;
    let score = 0;
    let battles = 0;
    for (let seed = start; seed < start + count; seed++) {
      const report = runAutoAct1({ seed, bandId: band.id as never, characterIds: team, policy, maxSteps: 800 });
      if (report.error) {
        console.error(`seed ${seed} policy ${policy}: ${report.error}`);
        continue;
      }
      if (report.won) wins++;
      score += report.finalScore;
      battles += report.battleRecords?.length ?? 0;
      for (const record of report.battleRecords ?? []) {
        const agg = byEnemy.get(record.enemyId) ?? { battles: 0, wins: 0, lost: 0, score: 0, target: 0, turns: 0 };
        agg.battles++;
        agg.wins += record.won ? 1 : 0;
        agg.lost += record.won ? 0 : 1;
        agg.score += record.score;
        agg.target += record.target;
        agg.turns += record.turns;
        byEnemy.set(record.enemyId, agg);
      }
    }
    bandRows.push(
      `| ${band.id} | ${policy} | ${wins}/${count} | ${((wins / count) * 100).toFixed(1)}% | ${(score / count).toFixed(1)} | ${(battles / count).toFixed(2)} |`,
    );
  }
}

const enemyRows = [...byEnemy.entries()]
  .sort((a, b) => a[1].wins / Math.max(1, a[1].battles) - b[1].wins / Math.max(1, b[1].battles))
  .map(([id, agg]) => {
    const name = content.enemies.find((enemy) => enemy.id === id)?.name ?? id;
    return `| ${id} | ${name} | ${agg.battles} | ${((agg.wins / Math.max(1, agg.battles)) * 100).toFixed(1)}% | ${(agg.score / Math.max(1, agg.battles)).toFixed(1)} | ${(agg.target / Math.max(1, agg.battles)).toFixed(1)} | ${(agg.turns / Math.max(1, agg.battles)).toFixed(1)} |`;
  });

const md = `# 测试 AI 矩阵（${new Date().toISOString().slice(0, 10)}）

种子 ${start}–${start + count - 1}，每格 ${count} 局。

## 队伍 × 策略

| 队伍 | 策略 | 通关 | 通关率 | 平均最终分 | 平均战斗数 |
|---|---|---|---:|---:|---:|
${bandRows.join('\n')}

## 敌人维度

注意：敌人按实际遭遇汇总，不同层目标分不同，胜率仅作相对参考。

| id | 敌人 | 战斗数 | 胜率 | 平均得分 | 平均目标 | 平均回合 |
|---|---|---:|---:|---:|---:|---:|
${enemyRows.join('\n')}

## 读法

- 敌人胜率低且平均得分接近目标：数值偏紧。
- 敌人胜率低但得分远低于目标：机制克制或 AI 不会应对。
- 同一敌人不同队伍胜率差异大：需要检查构筑克制。
- random 策略是规则稳定性基线；若 random 也能高胜率，说明难度过低。
`;

mkdirSync('docs', { recursive: true });
writeFileSync('docs/AI_MATRIX.md', md);
console.log(md.split('\n').slice(0, 12).join('\n'));
console.log(`\n已写入 docs/AI_MATRIX.md（${bandRows.length} 个队伍/策略格，${byEnemy.size} 个敌人）`);
