/**
 * P3-11c 战斗开局进场演出时序 & 悬浮窗防残留机制单元测试
 */
import { describe, expect, it } from 'vitest';
import { computeBattleIntroTimings } from '../src/ui/battle-intro-fx';

describe('P3-11c: battle intro choreography timings', () => {
  it('scales intro timings monotonically across 1x / 2x / 5x speeds within crisp bounds', () => {
    const t1 = computeBattleIntroTimings(1);
    const t2 = computeBattleIntroTimings(2);
    const t5 = computeBattleIntroTimings(5);

    expect(t1.enemyHoldMs).toBeGreaterThan(t2.enemyHoldMs);
    expect(t2.enemyHoldMs).toBeGreaterThan(t5.enemyHoldMs);

    expect(t1.enemyDockMs).toBeGreaterThan(t2.enemyDockMs);
    expect(t2.enemyDockMs).toBeGreaterThan(t5.enemyDockMs);

    expect(t1.memberSlideMs).toBeGreaterThan(t2.memberSlideMs);
    expect(t2.memberSlideMs).toBeGreaterThan(t5.memberSlideMs);

    expect(t1.backstageUnfoldMs).toBeGreaterThan(t2.backstageUnfoldMs);
    expect(t2.backstageUnfoldMs).toBeGreaterThan(t5.backstageUnfoldMs);

    // 1x 舒展不拖沓（~1.7s–2.4s），2x 爽刷（~0.9s–1.4s），5x 极速（<=0.6s）
    expect(t1.totalApproxMs).toBeGreaterThanOrEqual(1600);
    expect(t1.totalApproxMs).toBeLessThanOrEqual(2400);
    expect(t2.totalApproxMs).toBeGreaterThanOrEqual(850);
    expect(t2.totalApproxMs).toBeLessThanOrEqual(1400);
    expect(t5.totalApproxMs).toBeGreaterThanOrEqual(280);
    expect(t5.totalApproxMs).toBeLessThanOrEqual(650);
  });

  it('keeps overlap shorter than enemy dock duration so stage entry begins during dock tail', () => {
    for (const speed of [1, 2, 5] as const) {
      const t = computeBattleIntroTimings(speed);
      expect(t.stageOverlapMs).toBeGreaterThan(0);
      expect(t.stageOverlapMs).toBeLessThan(t.enemyDockMs);
      expect(t.memberStaggerMs).toBeGreaterThan(0);
    }
  });
});
