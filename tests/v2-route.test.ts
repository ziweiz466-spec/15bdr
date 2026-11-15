import { describe, expect, it } from 'vitest';
import { V2_ACT1_ENEMIES, enemiesByKind } from '../src/game/v2/enemies';
import { createV2Route } from '../src/game/v2/route';
import { V2Run } from '../src/game/v2/run';

describe('V2 第一幕路线与敌人池', () => {
  it('固定 10 层，首层热身、第 9 层休整、第 10 层 Boss', () => {
    const route = createV2Route('seed-1');
    expect(route.layers).toHaveLength(10);
    expect(route.layers[0]!.every((node) => node.kind === 'warmup')).toBe(true);
    expect(route.layers[8]!.map((node) => node.kind)).toEqual(['rest']);
    expect(route.layers[9]!.map((node) => node.kind)).toEqual(['boss']);
    expect(route.layers[9]![0]!.enemyId).toMatch(/^v2-e-/);
  });

  it('前 3 层不出现精英，节点 id 唯一', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const route = createV2Route(seed);
      for (let layer = 0; layer < 3; layer += 1) {
        expect(route.layers[layer]!.some((node) => node.kind === 'elite')).toBe(false);
      }
      const ids = route.layers.flat().map((node) => node.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('同种子生成相同路线', () => {
    const a = createV2Route('same');
    const b = createV2Route('same');
    expect(b.layers.map((layer) => layer.map((node) => `${node.kind}:${node.enemyId ?? ''}`))).toEqual(
      a.layers.map((layer) => layer.map((node) => `${node.kind}:${node.enemyId ?? ''}`)),
    );
  });

  it('敌人目标分随层级递增，Boss 三个', () => {
    const boss = enemiesByKind('boss');
    expect(boss.map((enemy) => enemy.name)).toEqual(['温迪', '东海帝王', '弗洛洛']);
    expect(Math.min(...boss.map((enemy) => enemy.target))).toBeGreaterThan(
      Math.max(...enemiesByKind('elite').map((enemy) => enemy.target)),
    );
    expect(V2_ACT1_ENEMIES.find((enemy) => enemy.name === '空旷练习室')?.kind).toBe('warmup');
  });

  it('run 首战胜利进入奖励，选牌后增加卡组并推进一层', () => {
    const run = new V2Run(createV2Route('run-seed'), ['v2-tomori', 'v2-anon', 'v2-soyo', 'v2-taki', 'v2-rana']);
    const first = run.route.layers[0]![0]!;
    expect(run.enter(first.id)).toBe(true);
    expect(run.phase).toBe('combat');
    expect(run.combat?.target).toBe(300);
    run.combat!.total = run.combat!.target;
    run.combat!.endRound();
    expect(run.finishNode()).toBe(true);
    expect(run.phase).toBe('reward');
    expect(run.rewardOptions).toHaveLength(3);
    expect(new Set(run.rewardOptions).size).toBe(3);
    const deckBefore = run.deck.length;
    expect(run.chooseReward(run.rewardOptions[0]!)).toBe(true);
    expect(run.deck.length).toBe(deckBefore + 1);
    expect(run.layer).toBe(1);
    expect(run.phase).toBe('route');
  });
});
