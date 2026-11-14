/**
 * 卡牌场景模拟 v1（粗粒度）。
 *
 * 做法：固定 MyGO 五人队，起始卡组把一张基础演奏替换成目标卡；
 * 用 greedy 自动玩家跑 100 个固定种子，对比同一批种子的基线。
 * 输出 ΔWin / ΔScore / ΔLayer，与静态价值表并排，找“静态与模拟同时离群”的卡。
 *
 * 注意：只替换一张、自动 AI 估值粗糙、不含经济路径，结果仅作方向性参考。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { content } from '../src/content';
import { fillDraftWithBand } from '../src/game/draft/draft';
import { runAutoAct1 } from '../src/game/autoplay/autoplay';

const SEEDS = Array.from({ length: 100 }, (_, index) => 5000 + index);
const TEAM = fillDraftWithBand('b5');
const CARDS = content.cards.filter((card) => card.rewardPool);

function batch(injectCardId?: string) {
  let wins = 0;
  let score = 0;
  let layer = 0;
  let cards = 0;
  let turns = 0;
  for (const seed of SEEDS) {
    const report = runAutoAct1({
      seed,
      bandId: 'b5',
      characterIds: TEAM,
      policy: 'greedy',
      maxSteps: 800,
      injectCardId,
    });
    if (report.won) wins += 1;
    score += report.finalScore;
    layer += report.layer;
    cards += report.cardsPlayed;
    turns += report.turns;
  }
  return {
    winRate: (wins / SEEDS.length) * 100,
    score: score / SEEDS.length,
    layer: layer / SEEDS.length,
    cardsPerTurn: cards / Math.max(1, turns),
  };
}

const baseline = batch();
console.log(`baseline win=${baseline.winRate.toFixed(1)}% score=${baseline.score.toFixed(1)}`);

const rows = [];
for (const [index, card] of CARDS.entries()) {
  const result = batch(card.id);
  rows.push({
    id: card.id,
    name: card.name,
    pool: card.rewardPool!,
    color: card.color,
    cost: card.cost?.kind === 'none' || !card.cost ? 0 : card.cost.count ?? 0,
    dWin: result.winRate - baseline.winRate,
    dScore: result.score - baseline.score,
    dLayer: result.layer - baseline.layer,
    cardsPerTurn: result.cardsPerTurn,
    winRate: result.winRate,
    score: result.score,
  });
  if ((index + 1) % 10 === 0) console.log(`simulated ${index + 1}/${CARDS.length}`);
}

// 读静态价值，便于并排看。
const staticMap = new Map();
try {
  const lines = readFileSync('docs/CARD_VALUE_TABLE.csv', 'utf8').trim().split('\n').slice(1);
  for (const line of lines) {
    const cells = line.match(/("([^"]|"")*"|[^,]*)/g)?.filter((cell) => cell !== '') ?? [];
    const clean = cells.map((cell) => cell.replace(/^"|"$/g, '').replaceAll('""', '"'));
    if (clean.length >= 8) {
      staticMap.set(clean[0], { expected: Number(clean[6]), ceiling: Number(clean[7]) });
    }
  }
} catch {
  // 没有静态表也能跑。
}

for (const row of rows) {
  const staticRow = staticMap.get(row.id);
  row.expected = staticRow?.expected ?? null;
  row.ceiling = staticRow?.ceiling ?? null;
}

rows.sort((a, b) => b.dScore - a.dScore);
const md = [];
md.push('# 卡牌场景模拟 v1（2026-11-14）');
md.push('');
md.push(`基线：MyGO 五人队，100 个固定种子（5000–5099），greedy；基线通关 ${baseline.winRate.toFixed(1)}%，均分 ${baseline.score.toFixed(1)}。`);
md.push('');
md.push('> 每次只把 1 张基础演奏替换为目标卡；Δ 为相对基线。用于和静态价值表交叉验证，不是最终平衡结论。');
md.push('');
md.push('| 卡牌 | 池 | 静态期望/上限 | 通关率 | 卡/回合 | ΔWin | ΔScore | ΔLayer |');
md.push('|---|---|---:|---:|---:|---:|---:|');
for (const row of rows) {
  const staticText = row.expected === null ? '-' : `${row.expected.toFixed(1)} / ${row.ceiling!.toFixed(1)}`;
  md.push(
    `| ${row.name} | ${row.pool} | ${staticText} | ${row.winRate.toFixed(1)}% | ${row.cardsPerTurn.toFixed(2)} | ${row.dWin >= 0 ? '+' : ''}${row.dWin.toFixed(1)} | ${row.dScore >= 0 ? '+' : ''}${row.dScore.toFixed(1)} | ${row.dLayer >= 0 ? '+' : ''}${row.dLayer.toFixed(2)} |`,
  );
}
writeFileSync('docs/CARD_SIM_TABLE.md', `${md.join('\n')}\n`);

const csv = ['id,name,pool,winRate,cardsPerTurn,dWin,dScore,dLayer,staticExpected,staticCeiling'];
for (const row of rows) {
  csv.push(
    [row.id, row.name, row.pool, row.winRate.toFixed(2), row.dWin.toFixed(2), row.dScore.toFixed(2), row.dLayer.toFixed(2), row.expected ?? '', row.ceiling ?? '']
      .map((cell) => `"${String(cell).replaceAll('"', '""')}"`)
      .join(','),
  );
}
writeFileSync('docs/CARD_SIM_TABLE.csv', `${csv.join('\n')}\n`);

console.log('top:', rows.slice(0, 5).map((row) => `${row.name} ${row.dScore.toFixed(1)}`).join(' | '));
console.log('bottom:', rows.slice(-5).map((row) => `${row.name} ${row.dScore.toFixed(1)}`).join(' | '));
