import { describe, expect, it } from 'vitest';
import { V2Combat } from '../src/game/v2/combat';
import { V2_STARTER_DECK } from '../src/game/v2/combat-cards';
import { V2_ACT1_ENEMIES } from '../src/game/v2/enemies';

function enemy(id: string) {
  const found = V2_ACT1_ENEMIES.find((item) => item.id === id);
  if (!found) throw new Error(`缺少敌人 ${id}`);
  return found;
}

function combatWith(id: string) {
  return new V2Combat(1, 99999, V2_STARTER_DECK, enemy(id));
}

describe('V2 第一幕敌人干扰', () => {
  it('卡皮巴拉第 1 回合不计分', () => {
    const game = combatWith('v2-e-capybara');
    game.roundFlat = 100;
    game.endRound();
    expect(game.total).toBe(0);
  });

  it('丁真让起手少抽 1 张', () => {
    expect(combatWith('v2-e-ding').hand).toHaveLength(4);
  });

  it('虎先锋后台上限降为 4', () => {
    const game = combatWith('v2-e-tiger');
    const bury = (game as unknown as { bury(uid: string): void }).bury.bind(game);
    for (let i = 0; i < 5; i += 1) {
      const uid = `b${i}`;
      game.cards[uid] = 'v2-pebble';
      bury(uid);
    }
    expect(game.backstage).toHaveLength(4);
    expect(game.snapshot().backstageLimit).toBe(4);
  });

  it('疯狂星期四结算 -10', () => {
    const game = combatWith('v2-e-thursday');
    game.roundFlat = 100;
    const preview = game.previewScore();
    game.endRound();
    expect(game.total).toBe(Math.max(0, preview - 10));
  });

  it('东海帝王第 3 回合结算减半', () => {
    const game = combatWith('v2-e-teio');
    game.round = 3;
    game.roundFlat = 100;
    const preview = game.previewScore();
    game.endRound();
    expect(game.total).toBe(Math.floor(preview / 2));
  });
});
