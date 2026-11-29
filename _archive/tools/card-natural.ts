/**
 * 条件卡自然触发率：用自动游玩统计“带条件卡每次打出时条件是否满足”，
 * 与探针的触发前后价值合成期望值。不改卡。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { runAutoAct1 } from '../src/game/autoplay/autoplay';
import { content } from '../src/content';

interface Row {
  name: string;
  pool: string;
  off: number;
  on: number;
}

function parseTable(): Row[] {
  const text = readFileSync('docs/CONDITION_CARDS.md', 'utf8');
  const rows: Row[] = [];
  for (const line of text.split('\n')) {
    const match = line.match(/^\| (.+?) \| (.+?) \| ([\d.]+) \| ([\d.]+) \| ([\d.]+) \|/);
    if (!match) continue;
    if (match[1] === '卡牌') continue;
    rows.push({ name: match[1]!, pool: match[2]!, off: Number(match[3]), on: Number(match[4]) });
  }
  return rows;
}

const SEEDS = Array.from({ length: 300 }, (_, index) => 6000 + index);
const totals = new Map<string, { total: number; met: number }>();
for (const seed of SEEDS) {
  const report = runAutoAct1({
    seed,
    bandId: 'b5',
    characterIds: ['b5-a', 'b5-b', 'b5-c', 'b5-d', 'b5-e'],
    policy: 'greedy',
    maxSteps: 700,
  });
  for (const [cardId, item] of Object.entries(report.conditionStats ?? {})) {
    const entry = totals.get(cardId) ?? { total: 0, met: 0 };
    entry.total += item.total;
    entry.met += item.met;
    totals.set(cardId, entry);
  }
}

const byName = new Map(content.cards.map((card) => [card.name, card.id]));
const rows = parseTable()
  .map((row) => {
    const cardId = byName.get(row.name);
    const hit = cardId ? totals.get(cardId) ?? { total: 0, met: 0 } : { total: 0, met: 0 };
    const p = hit.total > 0 ? hit.met / hit.total : 0;
    return { ...row, ...hit, p, expected: row.off + p * (row.on - row.off) };
  })
  .sort((a, b) => b.expected - a.expected);

const lines = [
  '# 条件卡自然触发率（2026-11-14）',
  '',
  `样本：MyGO 队 greedy ${SEEDS.length} 局。p = 条件满足次数 / 打出次数；期望 = 不触发值 + p × (触发值 − 不触发值)。`,
  '低样本（打出 < 20 次）标记 *，其 p 不可靠。',
  '',
  '| 卡牌 | 池 | 打出 | 满足 | p | 不触发 | 触发 | 期望 |',
  '|---|---|---:|---:|---:|---:|---:|---:|',
];
for (const row of rows) {
  const low = row.total < 20 ? '*' : '';
  lines.push(
    `| ${row.name}${low} | ${row.pool} | ${row.total} | ${row.met} | ${(row.p * 100).toFixed(0)}% | ${row.off.toFixed(1)} | ${row.on.toFixed(1)} | ${row.expected.toFixed(1)} |`,
  );
}
lines.push('', '说明：', '- 期望高且 p 高：真实强卡，优先考虑限制。', '- 期望低但 p 高：条件容易达成却收益低，可加数值。', '- p 低不等于卡弱：AI 不会铺垫，玩家可能更会凑条件。');
writeFileSync('docs/CONDITION_NATURAL.md', `${lines.join('\n')}\n`);
console.log(`natural stats for ${rows.length} cards`);
