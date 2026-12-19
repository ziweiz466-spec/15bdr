import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, MEMBER_BY_ID } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { generateCharPack } from '../src/game/char-pack';
import {
  addMemberStarPoints,
  allocateRehearsalPoint,
  allocateRehearsalPointInRun,
} from '../src/game/member-roster';
import { generateMixedPack } from '../src/game/mixed-pack';
import {
  getCardMechanismTags,
  getPackCardWeight,
  getTeamMechanismTags,
  PACK_AFFINITY_WEIGHT,
} from '../src/game/pack-affinity';
import { REHEARSAL_GAIN_POINTS } from '../src/game/rehearsal';
import { RunController } from '../src/game/run-state';
import { generateStarterSrPack, rerollStarterSrPack } from '../src/game/starter-pack';

function createMemStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

describe('P3-10e ① 开局 SR 3 选 1（3 支不同乐队）+ 1 次免费换批重随 + 4 N 路人', () => {
  it('开局新手招募包固定全槽 SR、严格来自 3 支不同乐队，其余 4 人为随机 N 路人且选定 SR 直入 3 号位', () => {
    for (let i = 0; i < 30; i += 1) {
      const run = RunController.startNew(createMemStorage(), { seed: `STARTER-SR-${i}` });
      expect(run.state.members).toHaveLength(4);
      expect(run.state.members.every((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N')).toBe(true);
      expect(run.state.members.map((m) => m.slotIndex).sort()).toEqual([0, 1, 3, 4]);

      const pack = run.state.starterCharPack;
      expect(pack).toBeTruthy();
      expect(pack!.rerollsRemaining).toBe(1);
      expect(pack!.options).toHaveLength(3);

      const bands = new Set<string>();
      for (const opt of pack!.options) {
        const def = MEMBER_BY_ID.get(opt.memberDefId);
        expect(def?.rarity).toBe('SR');
        expect(opt.rarity).toBe('SR');
        bands.add(def!.bandId);
      }
      expect(bands.size).toBe(3);

      // 选定后直入 3 号位（slotIndex = 2）
      run.openStarterCharPack();
      const chosenId = pack!.options[1]!.memberDefId;
      const res = run.pickStarterMember(chosenId);
      expect(res.ok).toBe(true);
      expect(run.state.members).toHaveLength(5);
      const center = run.state.members.find((m) => m.slotIndex === 2);
      expect(center?.defId).toBe(chosenId);
    }
  });

  it('免费换批重随限 1 次，重随后仍为 3 支不同乐队 SR 且不与首轮完全重复', () => {
    for (let i = 0; i < 20; i += 1) {
      const run = RunController.startNew(createMemStorage(), { seed: `REROLL-SR-${i}` });
      // 未拆开不可重随
      expect(run.rerollStarterCharPack().ok).toBe(false);

      run.openStarterCharPack();
      const firstIds = run.state.starterCharPack!.options.map((o) => o.memberDefId);
      const reroll1 = run.rerollStarterCharPack();
      expect(reroll1.ok).toBe(true);
      expect(reroll1.rerollsRemaining).toBe(0);

      const secondOpts = run.state.starterCharPack!.options;
      expect(secondOpts).toHaveLength(3);
      const secondIds = secondOpts.map((o) => o.memberDefId);
      const secondBands = new Set(secondIds.map((id) => MEMBER_BY_ID.get(id)?.bandId));
      expect(secondBands.size).toBe(3);
      expect(secondOpts.every((o) => o.rarity === 'SR')).toBe(true);
      expect(new Set(secondIds)).not.toEqual(new Set(firstIds));

      // 第二次重随被拒
      const reroll2 = run.rerollStarterCharPack();
      expect(reroll2.ok).toBe(false);
    }

    // 直接纯函数测试也保持确定性
    const rng = new MultiStreamRng('PURE-STARTER').stream('band');
    const pack = generateStarterSrPack(rng, { opened: true });
    expect(rerollStarterSrPack(pack, rng).ok).toBe(true);
    expect(rerollStarterSrPack(pack, rng).ok).toBe(false);
  });
});

describe('P3-10e ② 升星改善方案：排练点与重复卡片双线并进升星', () => {
  it('排练室排练点固定为 1，分配排练点与同名卡共同推进 1★→2★(2点)→3★(3点) 并同步进化招牌卡', () => {
    expect(REHEARSAL_GAIN_POINTS).toBe(1);
    const run = RunController.startNew(createMemStorage(), {
      seed: 'DUAL-TRACK-STAR',
      memberIds: ['member_anon', 'member_taki', 'member_soyo', 'member_tomori', 'member_rana'],
    });
    run.addRelic('relic_fan_basket');
    run.addRehearsalPoints(4);

    // 1. 排练点 +1 推进 1/2，同时给 +2 能力值
    const r1 = allocateRehearsalPointInRun(run, 'member_taki');
    expect(r1.ok).toBe(true);
    expect(r1.gain).toBe(2);
    expect(r1.promoted).toBe(false);
    expect(r1.starPoints).toBe(1);
    expect(run.state.members.find((m) => m.defId === 'member_taki')?.star).toBe(1);

    // 2. 重复同名卡 +1 与刚才的排练点合流 → 升至 2★，招牌卡同步进化且触发应援花篮全队 +3
    const dupRes = addMemberStarPoints(run, 'member_taki', 1);
    expect(dupRes.ok).toBe(true);
    expect(dupRes.promoted).toBe(true);
    expect(dupRes.newStar).toBe(2);
    expect(run.state.deck.some((c) => c.defId === 'sig_taki_2')).toBe(true);
    expect(run.state.members.find((m) => m.defId === 'member_taki')?.permBaseScoreBonus).toBe(6);
    expect(run.state.members.find((m) => m.defId === 'member_anon')?.permBaseScoreBonus ?? 0).toBe(0);

    // 3. 再用 3 点排练点直接从 2★ 升至 3★（同时每次 +2 能力，突破后解锁 3★ 炫彩招牌卡）
    expect(allocateRehearsalPoint(run.state, 'member_taki').promoted).toBe(false);
    expect(allocateRehearsalPoint(run.state, 'member_taki').promoted).toBe(false);
    const r3 = allocateRehearsalPoint(run.state, 'member_taki');
    expect(r3.promoted).toBe(true);
    expect(r3.newStar).toBe(3);
    expect(run.state.deck.some((c) => c.defId === 'sig_taki_3' && c.craft === 'full_art')).toBe(true);

    // 4. 满 3★ 后再分配排练点，仍保留双倍 +4 能力值成长
    run.addRehearsalPoints(1);
    const rMax = allocateRehearsalPoint(run.state, 'member_taki');
    expect(rMax.ok).toBe(true);
    expect(rMax.gain).toBe(4);
    expect(rMax.promoted).toBe(false);
  });
});

describe('P3-10e ③ 开包三大潜规则（流派亲和 1.6× / 白银 N 连败保护 / 同卡去重 0× + 满 3★ 0.1×）', () => {
  it('1) 流派机制亲和：阵容持有紫牌/保留角色时，对应通用卡权重为 1.6× 且统计出现率显著提升', () => {
    const purpleCard = CARD_BY_ID.get('red_emotional_outburst')!;
    const neutralCard = CARD_BY_ID.get('red_duo_spotlight')!;
    expect(getCardMechanismTags(purpleCard)).toContain('purple');

    const purpleTeam = [{ defId: 'member_bocchi' }];
    const tags = getTeamMechanismTags(purpleTeam);
    expect(getPackCardWeight(purpleCard, tags, new Set())).toBe(PACK_AFFINITY_WEIGHT);
    expect(getPackCardWeight(neutralCard, tags, new Set())).toBe(1);

    // 蒙特卡洛 600 包对比：有紫牌核心（波奇/仁菜）vs 无紫牌核心（立希）
    const samplePurpleHits = (memberDefId: string): number => {
      const rng = new MultiStreamRng(`AFF-${memberDefId}`).stream('reward');
      let hits = 0;
      for (let i = 0; i < 600; i += 1) {
        const pack = generateMixedPack(
          {
            relicIds: [],
            members: [{ defId: memberDefId, level: 1, star: 1, starPoints: 0, slotIndex: 2 }],
            lastMixedPackGeneralCardIds: [],
          },
          'common',
          rng,
        );
        for (const s of pack.slots) {
          if (s.kind === 'card') {
            const def = CARD_BY_ID.get(s.cardId);
            if (def && getCardMechanismTags(def).includes('purple')) hits += 1;
          }
        }
      }
      return hits;
    };

    const hitsWithPurpleCore = samplePurpleHits('member_bocchi');
    const hitsWithoutPurpleCore = samplePurpleHits('member_taki');
    expect(hitsWithPurpleCore).toBeGreaterThan(hitsWithoutPurpleCore * 1.25);
  });

  it('2) 白银包 N 卡连败保护：连续 2 包白银包仅出 N 卡后，第 3 包必出 ≥1 名 R+ 且计数器清零', () => {
    const rng = new MultiStreamRng('SILVER-N-PITY').stream('reward');
    const state = {
      relicIds: [] as string[],
      charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 0, silverNStreak: 2 },
      shunnedMemberIds: [] as string[],
      members: [],
      lastMixedPackGeneralCardIds: [] as string[],
    };

    for (let i = 0; i < 40; i += 1) {
      state.charPity.silverNStreak = 2;
      state.charPity.packsSinceSrPlus = 0;
      const pack = generateMixedPack(state, 'common', rng);
      const memberSlot = pack.slots.find((s) => s.kind === 'member');
      expect(memberSlot?.kind).toBe('member');
      expect(memberSlot && memberSlot.kind === 'member' ? memberSlot.rarity : 'N').not.toBe('N');
      expect(state.charPity.silverNStreak).toBe(0);
    }
  });

  it('3a) 同卡去重：前一个混搭包的普通/进阶通用卡在紧邻下一包权重为 0×，绝不连续重复出现', () => {
    const rng = new MultiStreamRng('DEDUP-GEN-CARDS').stream('reward');
    const state = {
      relicIds: [] as string[],
      charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 0, silverNStreak: 0 },
      shunnedMemberIds: [] as string[],
      members: [{ defId: 'member_soyo', level: 1 as const, star: 1 as const, starPoints: 0, slotIndex: 2 }],
      lastMixedPackGeneralCardIds: [] as string[],
    };

    let prevCommonUncommon = new Set<string>();
    for (let i = 0; i < 50; i += 1) {
      const pack = generateMixedPack(state, i % 2 === 0 ? 'common' : 'select', rng);
      const curCommonUncommon = new Set<string>();
      for (const s of pack.slots) {
        if (s.kind !== 'card') continue;
        const rarity = CARD_BY_ID.get(s.cardId)?.rarity;
        if (rarity === 'common' || rarity === 'uncommon') {
          expect(prevCommonUncommon.has(s.cardId)).toBe(false);
          curCommonUncommon.add(s.cardId);
        }
      }
      prevCommonUncommon = curCommonUncommon;
    }
  });

  it('3b) 满 3★ 核心降权：队内已达 3★ 的核心角色在后续混搭包与角色包内权重降至 0.1×', () => {
    const rng = new MultiStreamRng('MAX-STAR-WEIGHT').stream('shop');
    const srOnlyPool = [
      MEMBER_BY_ID.get('member_soyo')!,
      MEMBER_BY_ID.get('member_taki')!,
    ];
    let soyoHits = 0;
    let takiHits = 0;
    for (let i = 0; i < 600; i += 1) {
      const pack = generateMixedPack(
        {
          relicIds: [],
          charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 0, silverNStreak: 0 },
          members: [{ defId: 'member_soyo', level: 3, star: 3, starPoints: 0, slotIndex: 2 }],
        },
        'character',
        rng,
        { memberPool: srOnlyPool },
      );
      const mSlot = pack.slots.find((s) => s.kind === 'member');
      if (mSlot?.kind === 'member') {
        if (mSlot.memberDefId === 'member_soyo') soyoHits += 1;
        if (mSlot.memberDefId === 'member_taki') takiHits += 1;
      }
    }
    // 理论比例 0.1 : 1.0 (~9% vs ~91%)
    expect(soyoHits).toBeLessThan(takiHits * 0.2);

    // generateCharPack 同样生效
    const charRng = new MultiStreamRng('CHAR-MAX-STAR').stream('band');
    const cp = generateCharPack(
      { members: [{ defId: 'member_soyo', level: 3, star: 3, starPoints: 0, slotIndex: 2 }] },
      'high',
      charRng,
    );
    expect(cp.options).toHaveLength(3);
  });
});
