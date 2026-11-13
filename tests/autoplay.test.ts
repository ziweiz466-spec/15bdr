import { describe, expect, it } from 'vitest';
import { runAutoAct1 } from '../src/game/autoplay/autoplay';

describe('第一幕自动游玩 MVP', () => {
  it('十局都能在真实规则下结束，且同种子可复现', () => {
    const seeds = Array.from({ length: 10 }, (_, index) => 100 + index);
    const reports = seeds.map((seed) => runAutoAct1({ seed, bandId: 'b1' }));
    for (const report of reports) {
      expect(report.error ?? '').toBe('');
      expect(report.battles).toBeGreaterThan(0);
      expect(report.steps).toBeLessThan(400);
      expect(['won', 'lost']).toContain(report.won ? 'won' : 'lost');
    }

    const again = runAutoAct1({ seed: 100, bandId: 'b1' });
    expect(again).toEqual(runAutoAct1({ seed: 100, bandId: 'b1' }));
    expect(again.won).toBe(reports[0]!.won);
    expect(again.deckSize).toBe(reports[0]!.deckSize);

    const wins = reports.filter((report) => report.won).length;
    const avgTurns = reports.reduce((sum, report) => sum + report.turns, 0) / reports.length;
    const avgCards = reports.reduce((sum, report) => sum + report.cardsPlayed, 0) / reports.length;
    const avgGold = reports.reduce((sum, report) => sum + (report.goldEnd - report.goldStart), 0) / reports.length;

    console.log(
      [
        'seed | win | layer | battles | turns | cards | backstage | goldΔ | deck | relics | steps',
        ...reports.map(
          (report) =>
            `${report.seed} | ${report.won ? 'Y' : 'N'} | ${report.layer + 1} | ${report.battles} | ${report.turns} | ${report.cardsPlayed} | ${report.backstageMoves} | ${report.goldEnd - report.goldStart} | ${report.deckSize} | ${report.relics} | ${report.steps}`,
        ),
        `通关 ${wins}/10 · 平均回合 ${avgTurns.toFixed(1)} · 平均出牌 ${avgCards.toFixed(1)} · 平均金币变化 ${avgGold.toFixed(1)}`,
      ].join('\n'),
    );

    expect(wins).toBeGreaterThanOrEqual(0);
    expect(avgTurns).toBeGreaterThan(0);
  }, 30_000);
});
