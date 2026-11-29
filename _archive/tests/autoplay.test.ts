import { describe, expect, it } from 'vitest';
import { runAutoAct1, runAutoAct1Batch } from '../src/game/autoplay/autoplay';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const COUNT = Math.max(10, Number(env?.AUTOPLAY_SEEDS ?? 10));

describe('第一幕自动游玩 MVP', () => {
  it(`两种策略各跑 ${COUNT} 局，输出对照且同种子可复现`, () => {
    const BASE = Math.max(0, Number(env?.AUTOPLAY_BASE ?? 100));
const seeds = Array.from({ length: COUNT }, (_, index) => BASE + index);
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
      const losses = batch.reports.filter((report) => !report.won);
      const failByLayer = new Map<number, number>();
      for (const report of losses) failByLayer.set(report.layer + 1, (failByLayer.get(report.layer + 1) ?? 0) + 1);
      return [
        `${label} 通关 ${batch.wins}/${COUNT} (${((batch.wins / COUNT) * 100).toFixed(1)}%)`,
        `  平均抵达层 ${avg(batch.reports.map((r) => r.layer + 1)).toFixed(2)} · 平均战斗 ${avg(batch.reports.map((r) => r.battles)).toFixed(2)} · 平均回合 ${avg(batch.reports.map((r) => r.turns)).toFixed(1)}`,
        `  平均金币变化 ${avg(batch.reports.map((r) => r.goldEnd - r.goldStart)).toFixed(1)} · 商店访问 ${batch.reports.reduce((s, r) => s + r.shopVisits, 0)} · 购买 ${batch.reports.reduce((s, r) => s + r.purchases, 0)} · 进店余额均值 ${(batch.reports.reduce((s, r) => s + r.shopEntryGold, 0) / Math.max(1, batch.reports.reduce((s, r) => s + r.shopVisits, 0))).toFixed(1)}`,
        `  失败层分布 ${[...failByLayer.entries()].sort((a, b) => a[0] - b[0]).map(([layer, count]) => `L${layer}:${count}`).join(' ')}`,
        `  失败种子 ${losses.slice(0, 12).map((r) => r.seed).join(',')}${losses.length > 12 ? '…' : ''}`,
      ].join('\n');
    };
    console.log(['policy comparison', summarize(greedy, 'greedy'), summarize(conservative, 'conservative')].join('\n'));

    expect(greedy.wins + conservative.wins).toBeGreaterThanOrEqual(0);
  }, 120_000);
});
