import { describe, expect, it } from 'vitest';
import { runAutoAct1, runAutoAct1Batch } from '../src/game/autoplay/autoplay';

describe('第一幕自动游玩 MVP', () => {
  it('两种策略各跑十局，输出对照且同种子可复现', () => {
    const seeds = Array.from({ length: 10 }, (_, index) => 100 + index);
    const greedy = runAutoAct1Batch(seeds, 'b1', 'greedy');
    const conservative = runAutoAct1Batch(seeds, 'b1', 'conservative');

    for (const report of [...greedy.reports, ...conservative.reports]) {
      expect(report.error ?? '').toBe('');
      expect(report.battles).toBeGreaterThan(0);
      expect(report.steps).toBeLessThan(400);
    }

    const again = runAutoAct1({ seed: 100, bandId: 'b1', policy: 'conservative' });
    expect(again).toEqual(runAutoAct1({ seed: 100, bandId: 'b1', policy: 'conservative' }));

    const avg = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    const summarize = (batch: typeof greedy, label: string) => {
      const rows = batch.reports.map(
        (report) =>
          `${label} | ${report.seed} | ${report.won ? 'Y' : 'N'} | ${report.layer + 1} | ${report.battles} | ${report.turns} | ${report.cardsPlayed} | ${report.deckSize} | ${report.goldEnd - report.goldStart} | ${report.shopVisits}/${report.shopEntryGold} | ${report.purchases}`,
      );
      return [
        `${label} 通关 ${batch.wins}/10 · 平均抵达层 ${avg(batch.reports.map((r) => r.layer + 1)).toFixed(2)} · 平均金币变化 ${avg(batch.reports.map((r) => r.goldEnd - r.goldStart)).toFixed(1)} · 商店访问 ${batch.reports.reduce((s, r) => s + r.shopVisits, 0)} · 购买 ${batch.reports.reduce((s, r) => s + r.purchases, 0)}`,
        ...rows,
      ].join('\n');
    };
    console.log(
      [
        'policy | seed | win | layer | battles | turns | cards | deck | goldΔ | shops/gold | buys',
        summarize(greedy, 'greedy'),
        summarize(conservative, 'conservative'),
      ].join('\n'),
    );

    expect(greedy.wins + conservative.wins).toBeGreaterThanOrEqual(0);
  }, 30_000);
});
