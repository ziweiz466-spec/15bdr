import { describe, expect, it } from 'vitest';
import { V2_ALL_CARDS } from '../src/game/v2/cards';
import { V2Combat } from '../src/game/v2/combat';
import { createV2Route } from '../src/game/v2/route';
import { V2Run } from '../src/game/v2/run';

function playable(combat: V2Combat): string | undefined {
  return combat
    .snapshot()
    .hand.find((card) => (card.def.backstageCost ?? 0) === 0 && combat.requiredChoices(card.uid) === 0)?.uid;
}

describe('MyGO LV1 被动', () => {
  it('灯在回合开始生成鹅卵石', () => {
    const combat = new V2Combat(7, 420, undefined, undefined, { 'v2-tomori': 1 });
    const hand = combat.snapshot().hand.map((card) => card.def.id);
    expect(hand.filter((id) => id === 'v2-pebble').length).toBeGreaterThanOrEqual(1);
  });

  it('爱音在 3 号位首次结算时强化相邻角色', () => {
    const combat = new V2Combat(3, 420, undefined, undefined, { 'v2-anon': 1 });
    const anon = combat.members.find((member) => member.id === 'v2-anon')!;
    const soyo = combat.members.find((member) => member.id === 'v2-soyo')!;
    anon.pos = 2;
    soyo.pos = 1;
    const before = new Map(combat.members.map((member) => [member.id, member.base]));
    combat.endRound();
    for (const member of combat.members) {
      const gain = Math.abs(member.pos - 2) === 1 ? 2 : 0;
      expect(member.base).toBe((before.get(member.id) ?? 0) + gain);
    }
  });

  it('交换站位后爱音被动在 3 号位生效', () => {
    const combat = new V2Combat(3, 420, undefined, undefined, { 'v2-anon': 1 });
    expect(combat.swapPositions('v2-anon', 1)).toBe(true);
    const anon = combat.members.find((member) => member.id === 'v2-anon')!;
    expect(anon.pos).toBe(2);
    const before = new Map(combat.members.map((member) => [member.id, member.base]));
    combat.endRound();
    for (const member of combat.members) {
      const gain = Math.abs(member.pos - 2) === 1 ? 2 : 0;
      expect(member.base).toBe((before.get(member.id) ?? 0) + gain);
    }
  });

  it('立希第 3 张牌额外 +12 固定分', () => {
    const plain = new V2Combat(11, 420);
    const withTaki = new V2Combat(11, 420, undefined, undefined, { 'v2-taki': 1 });
    for (let i = 0; i < 3; i += 1) {
      const a = playable(plain);
      const b = playable(withTaki);
      expect(a).toBeDefined();
      expect(b).toBeDefined();
      expect(plain.play(a!)).toMatchObject({ ok: true });
      expect(withTaki.play(b!)).toMatchObject({ ok: true });
    }
    expect(withTaki.snapshot().roundFlat - plain.snapshot().roundFlat).toBe(12);
  });
});

describe('V2 三选一与卡牌', () => {
  it('累计 3 点后爱音可开启 LV2 三选一并加入卡组', () => {
    const run = new V2Run(createV2Route('9'), ['v2-tomori', 'v2-anon', 'v2-soyo', 'v2-taki', 'v2-rana']);
    run.earnedPoints = 3;
    expect(run.canOfferLv2('v2-anon')).toBe(true);
    expect(run.offerLv2('v2-anon')).toBe(true);
    expect(run.pendingLv2?.options.length).toBe(3);
    const before = run.deck.length;
    expect(run.chooseLv2(run.pendingLv2!.options[0]!)).toBe(true);
    expect(run.levels['v2-anon']).toBe(2);
    expect(run.deck.length).toBe(before + 1);
  });

  it('其余四人也各有 LV2 三选一池', () => {
    for (const id of ['v2-tomori', 'v2-soyo', 'v2-taki', 'v2-rana']) {
      const run = new V2Run(createV2Route('10'), ['v2-tomori', 'v2-anon', 'v2-soyo', 'v2-taki', 'v2-rana']);
      run.earnedPoints = 3;
      expect(run.canOfferLv2(id)).toBe(true);
      expect(run.offerLv2(id)).toBe(true);
      expect(run.pendingLv2?.options.length).toBe(3);
      expect(run.chooseLv2(run.pendingLv2!.options[0]!)).toBe(true);
      expect(run.levels[id]).toBe(2);
      expect(V2_ALL_CARDS[run.deck[run.deck.length - 1]!]?.owner).toBe(id);
    }
  });

  it('累计 6 点且已 LV2 后可将角色升到 LV3', () => {
    const run = new V2Run(createV2Route('11'), ['v2-tomori', 'v2-anon', 'v2-soyo', 'v2-taki', 'v2-rana']);
    run.earnedPoints = 6;
    run.levels['v2-tomori'] = 2;
    expect(run.canUpgradeLv3('v2-tomori')).toBe(true);
    expect(run.upgradeLv3('v2-tomori')).toBe(true);
    expect(run.levels['v2-tomori']).toBe(3);
    expect(run.upgradeLv3('v2-tomori')).toBe(false);
  });

  it('爱音 LV3 在 3 号位给相邻 +4 并触发独立倍率', () => {
    const combat = new V2Combat(3, 9999, [], undefined, { 'v2-anon': 3 });
    expect(combat.swapPositions('v2-anon', 1)).toBe(true);
    combat.endRound();
    expect(combat.log.join(' ')).toContain('独立倍率 ×1.2');
  });

  it('C 位宣言给 3 号位 +4，并在爱音居中时 +0.25 倍率', () => {
    const combat = new V2Combat(2, 420, ['v2-anon-lv2-declare'], undefined, { 'v2-anon': 1 });
    expect(combat.swapPositions('v2-anon', 1)).toBe(true);
    const anon = combat.members.find((member) => member.id === 'v2-anon')!;
    const beforeBase = anon.base;
    expect(combat.play(combat.hand[0]!)).toMatchObject({ ok: true });
    expect(anon.base).toBe(beforeBase + 4);
    expect(combat.roundMult).toBeCloseTo(1.25);
  });
});

describe('V2Run 排练点', () => {
  it('花费 1 点解锁 LV1，并带入战斗', () => {
    const run = new V2Run(createV2Route('5'), ['v2-tomori', 'v2-anon', 'v2-soyo', 'v2-taki', 'v2-rana']);
    expect(run.points).toBe(1);
    expect(run.unlockLevel('v2-tomori')).toBe(true);
    expect(run.points).toBe(0);
    expect(run.levels['v2-tomori']).toBe(1);
    expect(run.unlockLevel('v2-anon')).toBe(false);
    const first = run.route.layers[0]![0]!;
    expect(run.enter(first.id)).toBe(true);
    const tomori = run.combat?.snapshot().members.find((member) => member.id === 'v2-tomori');
    expect(tomori?.level).toBe(1);
  });

  it('战斗内交换站位会带进下一场', () => {
    const run = new V2Run(createV2Route('8'), ['v2-tomori', 'v2-anon', 'v2-soyo', 'v2-taki', 'v2-rana']);
    expect(run.enter(run.route.layers[0]![0]!.id)).toBe(true);
    expect(run.combat?.swapPositions('v2-anon', 1)).toBe(true);
    run.combat!.status = 'won';
    expect(run.finishNode()).toBe(true);
    expect(run.team.indexOf('v2-anon')).toBe(2);
    expect(run.team.indexOf('v2-soyo')).toBe(1);
  });
});
