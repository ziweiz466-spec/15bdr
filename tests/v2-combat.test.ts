import { describe, expect, it } from 'vitest';
import { V2Combat } from '../src/game/v2/combat';

function put(combat: V2Combat, cardId: string, uid: string): string {
  combat.hand.push(uid);
  combat.cards[uid] = cardId;
  return uid;
}

describe('V2 战斗核心', () => {
  it('开局 5 人、10 张牌、抽 5 张', () => {
    const combat = new V2Combat('seed-1');
    expect(combat.members).toHaveLength(5);
    expect(combat.members.map((m) => m.base)).toEqual([10, 8, 9, 10, 11]);
    expect(combat.draw.length + combat.hand.length).toBe(10);
    expect(combat.hand).toHaveLength(5);
    expect(combat.round).toBe(1);
  });

  it('同种子起手完全一致', () => {
    const a = new V2Combat(42);
    const b = new V2Combat(42);
    expect(a.hand).toEqual(b.hand);
  });

  it('第一手抢镜仅首张时给到 +0.25 总倍率', () => {
    const combat = new V2Combat(1);
    const uid = put(combat, 'v2-anon-first', 'x1');
    combat.play(uid);
    expect(combat.roundMult).toBeCloseTo(1.25);
  });

  it('强力重鼓作为第 3 张牌时 +18 固定分', () => {
    const combat = new V2Combat(1);
    combat.playsThisRound = 2;
    const uid = put(combat, 'v2-taki-drum', 'x1');
    combat.play(uid);
    expect(combat.roundFlat).toBe(18);
  });

  it('微弱的呐喊弃置鹅卵石时 +14，且牌进弃牌堆', () => {
    const combat = new V2Combat(1);
    const cry = put(combat, 'v2-tomori-cry', 'x1');
    const pebble = put(combat, 'v2-pebble', 'x2');
    const result = combat.play(cry, [pebble]);
    expect(result.ok).toBe(true);
    expect(combat.roundFlat).toBe(14);
    expect(combat.discard).toContain(pebble);
  });

  it('优雅的礼仪给左侧相邻的千早爱音 +2 基础分', () => {
    const combat = new V2Combat(1);
    const uid = put(combat, 'v2-soyo-manner', 'x1');
    combat.play(uid);
    expect(combat.members[1]!.base).toBe(10);
    expect(combat.members[0]!.base).toBe(10);
  });

  it('社交名片的 3 号位条件不满足时不加基础分', () => {
    const combat = new V2Combat(1);
    const uid = put(combat, 'v2-anon-card', 'x1');
    combat.play(uid);
    expect(combat.members.map((member) => member.base)).toEqual([10, 8, 9, 10, 11]);
  });

  it('贴心茶点把牌埋到后台底部并抽 1', () => {
    const combat = new V2Combat(1);
    const tea = put(combat, 'v2-soyo-tea', 'x1');
    const other = put(combat, 'v2-pebble', 'x2');
    const handBefore = combat.hand.length;
    combat.play(tea, [other]);
    expect(combat.backstage.at(-1)).toBe(other);
    expect(combat.hand.length).toBe(handBefore - 2 + 1);
  });

  it('作曲稿纸使左侧队友本战基础分 +3', () => {
    const combat = new V2Combat(1);
    const uid = put(combat, 'v2-taki-score', 'x1');
    combat.play(uid);
    expect(combat.members[2]?.base).toBe(12);
  });

  it('野猫拨弦后下一张红牌回到抽牌堆顶', () => {
    const combat = new V2Combat(1);
    const pluck = put(combat, 'v2-rana-pluck', 'x1');
    combat.play(pluck);
    const red = put(combat, 'v2-taki-drum', 'x2');
    combat.play(red);
    expect(combat.draw[0]).toBe(red);
  });

  it('鹅卵石保留到下一回合，其他手牌弃掉并补到 5 张', () => {
    const combat = new V2Combat(1);
    const pebble = put(combat, 'v2-pebble', 'x1');
    put(combat, 'v2-anon-first', 'x2');
    combat.endRound();
    expect(combat.round).toBe(2);
    expect(combat.hand).toContain(pebble);
    expect(combat.hand).toHaveLength(5);
  });

  it('抹茶芭菲给抽牌堆顶 +6 增益', () => {
    const combat = new V2Combat(1);
    const top = combat.draw[0];
    expect(top).toBeTruthy();
    const parfait = put(combat, 'v2-parfait', 'x1');
    combat.play(parfait);
    expect(combat.buffs[top as string]).toBe(6);
    expect(combat.roundMult).toBeCloseTo(1.25);
  });

  it('需要弃牌的卡未给选择时拒绝打出', () => {
    const combat = new V2Combat(1);
    const cry = put(combat, 'v2-tomori-cry', 'x1');
    const result = combat.play(cry);
    expect(result.ok).toBe(false);
    expect(result.needsChoices).toBe(1);
    expect(combat.hand).toContain(cry);
  });

  it('达到目标立即获胜，6 回合未达目标失败', () => {
    const win = new V2Combat(1, 1);
    const uid = put(win, 'v2-rana-pluck', 'x1');
    win.play(uid);
    expect(win.status).toBe('won');

    const lose = new V2Combat(1, 99999);
    for (let i = 0; i < 6; i += 1) lose.endRound();
    expect(lose.status).toBe('lost');
  });
});
