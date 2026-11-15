import { describe, expect, it } from 'vitest';
import { V2Combat } from '../src/game/v2/combat';
import { V2_GENERIC_CARDS, V2_GENERIC_IDS } from '../src/game/v2/generic-cards';

let uidSeed = 0;

function inject(game: V2Combat, cardId: string, zone: 'hand' | 'backstage'): string {
  uidSeed += 1;
  const uid = `z${uidSeed}`;
  game.cards[uid] = cardId;
  if (zone === 'hand') game.hand.push(uid);
  else game.backstage.push(uid);
  return uid;
}

describe('V2 通用卡池完整性', () => {
  it('第一阶段正好 30 张通用卡，名称唯一', () => {
    expect(V2_GENERIC_IDS).toHaveLength(30);
    const names = V2_GENERIC_IDS.map((id) => V2_GENERIC_CARDS[id]!.name);
    expect(new Set(names).size).toBe(30);
    expect(V2_GENERIC_CARDS['v2-note']).toBeDefined();
  });

  it('30 张卡在资源充足时都能打出且不抛错', () => {
    for (const id of V2_GENERIC_IDS) {
      const game = new V2Combat(7, 99999);
      game.hand = [];
      game.draw = [];
      game.discard = [];
      game.backstage = [];
      const fillers = [0, 1, 2].map(() => inject(game, 'v2-pebble', 'hand'));
      inject(game, 'v2-g-amp', 'backstage');
      inject(game, 'v2-g-tempo', 'backstage');
      const target = inject(game, id, 'hand');
      const result = game.play(target, fillers);
      expect(result.ok, `${V2_GENERIC_CARDS[id]!.name} 应能打出：${result.error ?? ''}`).toBe(true);
    }
  });
});
