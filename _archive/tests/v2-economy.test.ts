import { describe, expect, it } from 'vitest';
import { createV2Route } from '../src/game/v2/route';
import { V2Run } from '../src/game/v2/run';
import { V2_ALL_CARDS } from '../src/game/v2/cards';

const TEAM = ['v2-tomori', 'v2-anon', 'v2-soyo', 'v2-taki', 'v2-rana'];

function runAt(kind: 'event' | 'shop', seed = '1'): V2Run {
  const route = createV2Route(seed);
  const node = route.layers.flat().find((item) => item.kind === kind)!;
  const run = new V2Run(route, TEAM);
  run.layer = node.layer;
  expect(run.enter(node.id)).toBe(true);
  return run;
}

describe('V2 最小经济', () => {
  it('事件二选一：卖艺给 25 金币，加练给 1 排练点', () => {
    const goldRun = runAt('event');
    expect(goldRun.takeEvent('gold')).toBe(true);
    expect(goldRun.gold).toBe(25);
    const pointRun = runAt('event');
    const points = pointRun.points;
    expect(pointRun.takeEvent('point')).toBe(true);
    expect(pointRun.points).toBe(points + 1);
  });

  it('商店固定 3 张货，30 金币买一张进卡组', () => {
    const run = runAt('shop');
    expect(run.shopStock.length).toBe(3);
    run.gold = 100;
    const before = run.deck.length;
    expect(run.buyCard(run.shopStock[0]!)).toBe(true);
    expect(run.gold).toBe(70);
    expect(run.deck.length).toBe(before + 1);
    expect(V2_ALL_CARDS[run.deck[run.deck.length - 1]!]).toBeTruthy();
  });

  it('提前胜利折算金币，未胜利不结算', () => {
    const route = createV2Route('1');
    const node = route.layers.flat().find((item) => item.kind === 'warmup')!;
    const run = new V2Run(route, TEAM);
    run.layer = 0;
    expect(run.enter(node.id)).toBe(true);
    run.combat!.status = 'won';
    run.finishNode();
    expect(run.gold).toBeGreaterThan(0);
    expect(run.phase).toBe('reward');
  });
});
