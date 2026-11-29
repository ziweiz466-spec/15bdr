import { describe, expect, it } from 'vitest';
import { createRun } from '../src/game/run/run';
import { generateShop, SHOP_REMOVE_PRICE, startShop } from '../src/game/run/shop';

describe('会员卡遗物', () => {
  it('商品价格与移除卡牌费用打 7 折', () => {
    const base = generateShop(33, 4, []);
    const discounted = generateShop(33, 4, ['relic-member-card']);
    expect(discounted.map((item) => item.price)).toEqual(
      base.map((item) => Math.ceil(item.price * 0.7)),
    );

    const run = createRun({ seed: 33, bandId: 'b1' });
    run.layer = 4;
    run.relics.push('relic-member-card');
    startShop(run);
    expect(run.shop?.removePrice).toBe(Math.ceil(SHOP_REMOVE_PRICE * 0.7));
  });
});
