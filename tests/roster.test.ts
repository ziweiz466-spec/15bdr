import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { fillDraftWithBand } from '../src/game/draft/draft';
import { runAutoAct1 } from '../src/game/autoplay/autoplay';

const SEEDS = Array.from({ length: 100 }, (_, index) => 3000 + index);

describe('角色池强度抽样', () => {
  it('七支乐队各 100 局，记录通关率与平均层数', () => {
    const rows: string[] = [];
    for (const band of content.bands) {
      const team = fillDraftWithBand(band.id);
      expect(team).toHaveLength(5);
      let wins = 0;
      let layers = 0;
      for (const seed of SEEDS) {
        const report = runAutoAct1({
          seed,
          bandId: band.id as never,
          characterIds: team,
          policy: 'greedy',
          maxSteps: 600,
        });
        expect(report.error).toBeUndefined();
        if (report.won) wins += 1;
        layers += report.layer;
      }
      const rate = (wins / SEEDS.length) * 100;
      rows.push(`${band.id} ${wins}/${SEEDS.length} (${rate.toFixed(1)}%) 均层 ${(layers / SEEDS.length).toFixed(2)}`);
      expect(Number.isFinite(rate)).toBe(true);
      expect(rate).toBeLessThanOrEqual(100);
    }
    console.log(rows.join('\n'));
  }, 120_000);
});
