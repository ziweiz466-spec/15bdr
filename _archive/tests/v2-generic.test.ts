import { describe, expect, it } from 'vitest';
import { V2Combat } from '../src/game/v2/combat';

function inject(game: V2Combat, cardId: string, zone: 'hand' | 'backstage' = 'hand'): string {
  const uid = `x-${cardId}-${Math.random().toString(36).slice(2, 8)}`;
  game.cards[uid] = cardId;
  if (zone === 'hand') game.hand.push(uid);
  else game.backstage.push(uid);
  return uid;
}

describe('V2 通用卡效果', () => {
  it('基础固定分牌直接加算', () => {
    const game = new V2Combat(1, 99999);
    const uid = inject(game, 'v2-g-anthem');
    game.play(uid);
    expect(game.roundFlat).toBe(12);
  });

  it('后台费不足不能打出；支付后按剩余后台数结算', () => {
    const game = new V2Combat(1, 99999);
    const noCost = inject(game, 'v2-g-deep');
    expect(game.play(noCost).ok).toBe(false);

    inject(game, 'v2-g-deep', 'backstage');
    const paid = inject(game, 'v2-g-deep');
    const result = game.play(paid);
    expect(result.ok).toBe(true);
    expect(game.backstage.length).toBe(0);
    expect(game.roundFlat).toBe(14);
  });

  it('后台支援牌投入后台顶而非弃牌堆', () => {
    const game = new V2Combat(1, 99999);
    const uid = inject(game, 'v2-g-amp');
    game.play(uid);
    expect(game.backstage[0]).toBe(uid);
    expect(game.discard).not.toContain(uid);
  });

  it('气势只加成红色牌固定分', () => {
    const game = new V2Combat(1, 99999);
    game.play(inject(game, 'v2-g-morale'));
    game.play(inject(game, 'v2-g-anthem'));
    expect(game.morale).toBe(2);
    expect(game.roundFlat).toBe(16);
  });

  it('异色切音在上一张颜色不同时追加固定分', () => {
    const game = new V2Combat(1, 99999);
    game.play(inject(game, 'v2-g-harmony'));
    game.play(inject(game, 'v2-g-offcolor'));
    expect(game.roundFlat).toBe(16);
  });

  it('三原色交响在红蓝黄齐备时给独立倍率', () => {
    const game = new V2Combat(1, 99999);
    game.colorsThisRound = new Set(['red', 'blue']);
    const uid = inject(game, 'v2-g-tricolor');
    game.play(uid);
    expect(game.globalMult).toBeCloseTo(1.25);
    expect(game.roundMult).toBeCloseTo(1.2);
  });

  it('渐入佳境会强化本场所有同名副本', () => {
    const game = new V2Combat(1, 99999);
    game.play(inject(game, 'v2-g-swell'));
    game.roundFlat = 0;
    game.play(inject(game, 'v2-g-swell'));
    expect(game.roundFlat).toBe(13);
    expect(game.cardFlatBonus['v2-g-swell']).toBe(10);
  });
});
