import { describe, expect, it } from 'vitest';
import { V2Combat } from '../src/game/v2/combat';

function play(combat: V2Combat, cardId: string): void {
  const uid = combat.hand.find((id) => combat.cards[id] === cardId);
  expect(uid).toBeTruthy();
  expect(combat.play(uid!, [])).toMatchObject({ ok: true });
}

describe('V2 后台支援', () => {
  it('后台扩音器在首次解放后台牌时 +0.2 倍率', () => {
    const combat = new V2Combat(1, 9999, ['v2-g-amp', 'v2-g-emotion']);
    play(combat, 'v2-g-amp');
    play(combat, 'v2-g-emotion');
    expect(combat.roundMult).toBeCloseTo(1.6);
  });

  it('节奏大师提供 3 层气势，离开后台时失去', () => {
    const combat = new V2Combat(2, 9999, ['v2-g-tempo', 'v2-g-emotion']);
    play(combat, 'v2-g-tempo');
    expect(combat.morale).toBe(3);
    play(combat, 'v2-g-emotion');
    expect(combat.morale).toBe(0);
  });
});
