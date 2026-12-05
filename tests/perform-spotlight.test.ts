import { describe, expect, it } from 'vitest';
import {
  calcSpotlightDurations,
  resolveBackstageExitMode,
  resolveSpotlightBubbleSpec,
} from '../src/ui/perform-spotlight-fx';

describe('D-2.6A Task 3 中心舞台聚光特写与蓝/红双域贴脸气泡', () => {
  it('calcSpotlightDurations 按 1x/2x/5x 与全因果阶梯加速系数缩放且保底 0.42', () => {
    const s1Full = calcSpotlightDurations(1, 1);
    const s1Fast = calcSpotlightDurations(1, 0.42);
    const s1Floor = calcSpotlightDurations(1, 0.1);
    expect(s1Full.enterMs).toBe(190);
    expect(s1Full.exitMs).toBe(230);
    expect(s1Fast.enterMs).toBe(Math.round(190 * 0.42));
    expect(s1Floor).toEqual(s1Fast);

    const s2 = calcSpotlightDurations(2, 1);
    expect(s2.enterMs).toBeLessThan(s1Full.enterMs);
    expect(s2.exitMs).toBeLessThan(s1Full.exitMs);

    const s5 = calcSpotlightDurations(5, 1);
    expect(s5.enterMs).toBe(0);
    expect(s5.exitMs).toBe(0);
  });

  it('resolveBackstageExitMode 严格分流常驻归位、演出弃置、消耗与销毁', () => {
    expect(
      resolveBackstageExitMode({
        color: 'yellow',
        stacks: 1,
        backstagePerform: true,
        exhaust: false,
        destroyOnLeaveBackstage: false,
      }),
    ).toBe('discard');

    expect(
      resolveBackstageExitMode({
        color: 'yellow',
        stacks: 1,
        backstagePerform: true,
        exhaust: true,
        destroyOnLeaveBackstage: false,
      }),
    ).toBe('exhaust');

    expect(
      resolveBackstageExitMode({
        color: 'white',
        stacks: 1,
        backstagePerform: true,
        exhaust: false,
        destroyOnLeaveBackstage: true,
      }),
    ).toBe('destroy');

    expect(
      resolveBackstageExitMode({
        color: 'yellow',
        stacks: 1,
        backstagePerform: false,
        exhaust: false,
        destroyOnLeaveBackstage: false,
      }),
    ).toBe('return_slot');

    // 正面状态常驻、负面状态紧张仅剩 1 层时演完自动 -1 销毁
    expect(resolveBackstageExitMode({ color: 'green', stacks: 2 })).toBe('return_slot');
    expect(resolveBackstageExitMode({ color: 'purple', stacks: 2 })).toBe('return_slot');
    expect(resolveBackstageExitMode({ color: 'purple', stacks: 1 })).toBe('destroy');
  });

  it('resolveSpotlightBubbleSpec 严格隔离蓝域加分、红域 +倍/×倍 与敌方/慢热锁定', () => {
    expect(
      resolveSpotlightBubbleSpec({
        block: 'backstage',
        sourceId: 'c1',
        sourceName: '气势',
        deltaScore: 15,
        note: '气势 +15',
      }),
    ).toEqual({ text: '+15', tone: 'chips_add' });

    expect(
      resolveSpotlightBubbleSpec({
        block: 'backstage',
        sourceId: 'c2',
        sourceName: '紧张',
        deltaScore: -6,
        note: '紧张 -6',
      }),
    ).toEqual({ text: '-6', tone: 'enemy_lock' });

    expect(
      resolveSpotlightBubbleSpec({
        block: 'backstage',
        sourceId: 'c3',
        sourceName: '后台打光',
        deltaBaseMult: 0.4,
        note: '倍率 +0.4',
      }),
    ).toEqual({ text: '+0.4 倍', tone: 'mult_add' });

    expect(
      resolveSpotlightBubbleSpec({
        block: 'backstage',
        sourceId: 'r1',
        sourceName: '大功率音响',
        indepMult: 2,
        note: '独立倍率 ×2',
      }),
    ).toEqual({ text: '×2', tone: 'mult_mul' });

    expect(
      resolveSpotlightBubbleSpec(
        {
          block: 'backstage',
          sourceId: 'c3',
          sourceName: '后台打光',
          deltaBaseMult: 0.4,
          note: '倍率 +0.4',
        },
        true,
      ),
    ).toEqual({ text: '🔒 慢热锁定', tone: 'enemy_lock' });

    expect(
      resolveSpotlightBubbleSpec({
        block: 'enemy',
        sourceId: 'e1',
        sourceName: '冷场观众',
        note: '慢热锁定',
      }),
    ).toEqual({ text: '⚠ 干扰', tone: 'enemy_lock' });
  });
});
