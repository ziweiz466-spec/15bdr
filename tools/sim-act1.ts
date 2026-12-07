/**
 * V4.5 第一幕千局 AI 模拟数值校准脚本
 * 用法：npm run sim:act1  或  npx vite-node tools/sim-act1.ts --runs=1000
 */
import { runAct1SimulationBatch, type Act1SimBatchReport, type SimPlayerProfile } from '../src/game/act1-sim';

function parseRunsArg(): number {
  const arg = process.argv.find((a) => a.startsWith('--runs='));
  if (!arg) return 1000;
  const n = Number(arg.split('=')[1]);
  return Number.isFinite(n) && n >= 10 ? Math.floor(n) : 1000;
}

function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

function printReport(r: Act1SimBatchReport): void {
  console.log(`\n==================== [${r.profile}] (${r.totalRuns} 局) ====================`);
  console.log(
    `总通关率: ${pct(r.winRate)} (${r.wins}/${r.totalRuns}) | 平均抵达: F${r.avgFloorReached.toFixed(2)}`,
  );
  console.log(
    `通关画像: 卡组 ${r.avgDeckSizeOnWin.toFixed(1)} 张 | 累计金币 ${r.avgGoldEarnedOnWin.toFixed(0)} | 遗物 ${r.avgRelicsOnWin.toFixed(1)} 件 | 队伍总星 ${r.avgTotalStarsAllOnWin.toFixed(2)}★ (2★:${r.avgTwoStarOnWin.toFixed(2)} / 3★:${r.avgThreeStarOnWin.toFixed(2)}) | 总回合 ${r.avgTurnsOnWin.toFixed(1)}`,
  );

  console.log('--- 分节点战斗曲线 ---');
  const order = ['F1_easy', 'F2-3_easy', 'F4-8_hard', 'elite', 'elite_headliner', 'boss'];
  for (const key of order) {
    const b = r.battleBuckets[key];
    if (!b || b.fights === 0) continue;
    console.log(
      `  ${key.padEnd(16)} 场次:${String(b.fights).padStart(4)} | 胜率:${pct(b.wins / b.fights).padStart(6)} | 均回合:${(b.totalTurns / b.fights).toFixed(2)} | ≤4回合速通:${pct(b.fastWins / b.fights).padStart(6)} | 均得分:${(b.totalScore / b.fights).toFixed(0)}`,
    );
  }

  const deaths = Object.entries(r.deathByKind)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k}:${v}`)
    .join(', ');
  console.log(`死因分布: ${deaths || '无败北'}`);

  if (r.topCards.length > 0) {
    console.log(
      `高胜率卡 Top5: ${r.topCards
        .slice(0, 5)
        .map((c) => `${c.name}(${pct(c.winRate)}/${c.runs}局)`)
        .join(' | ')}`,
    );
    console.log(
      `低胜率卡 Bot5: ${r.bottomCards
        .slice(0, 5)
        .map((c) => `${c.name}(${pct(c.winRate)}/${c.runs}局)`)
        .join(' | ')}`,
    );
  }
  if (r.relicStats.length > 0) {
    console.log(
      `遗物胜率: ${r.relicStats
        .map((x) => `${x.name}(${pct(x.winRate)}/${x.runs})`)
        .join(' | ')}`,
    );
  }
}

const totalRuns = parseRunsArg();
const startMs = Date.now();
const profiles: { profile: SimPlayerProfile; count: number }[] = [
  { profile: 'casual', count: Math.round(totalRuns * 0.15) },
  { profile: 'balanced', count: Math.round(totalRuns * 0.35) },
  { profile: 'specialized', count: Math.round(totalRuns * 0.35) },
  { profile: 'greedy_elite', count: totalRuns - Math.round(totalRuns * 0.15) - Math.round(totalRuns * 0.35) * 2 },
];

console.log(`🎵 开始运行 V5.1 第一幕 AI 批量模拟（合计 ${totalRuns} 局）...`);
for (const cfg of profiles) {
  const report = runAct1SimulationBatch({ count: cfg.count, profile: cfg.profile });
  printReport(report);
}
console.log(`\n⏱️ 模拟耗时：${((Date.now() - startMs) / 1000).toFixed(2)} 秒`);
