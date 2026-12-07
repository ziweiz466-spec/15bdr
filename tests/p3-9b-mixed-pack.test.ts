import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, getMemberAllBoundCardIds, getMemberBoundCardId, MEMBER_BY_ID, MYGO_MEMBERS, NPC_MEMBERS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { addMemberStarPoints, RARITY_RANK } from '../src/game/member-roster';
import {
  abandonMixedPack,
  generateMixedPack,
  inspectMixedPackSlot,
  MIXED_PACK_SHOP_PRICES,
  openMixedPack,
  pickMixedPackSlot,
  resolveMixedPackTierForNode,
} from '../src/game/mixed-pack';
import {
  abandonRewardMixedPack,
  enterBattleReward,
  openRewardMixedPack,
  pickRewardMixedPackSlot,
} from '../src/game/reward';
import { RunController } from '../src/game/run-state';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

describe('P3-9b V5.1 5 选 1 混搭卡包引擎与新双保底状态机', () => {
  it('三档混搭包构成正确：普通(1-2人)/精选(1-2人+进阶保底)/黑金(2 R+人+稀有与工艺保底)，定价 45/80', () => {
    expect(MIXED_PACK_SHOP_PRICES).toEqual({ common: 45, select: 80 });
    expect(resolveMixedPackTierForNode('battle_easy')).toBe('common');
    expect(resolveMixedPackTierForNode('battle_hard')).toBe('select');
    expect(resolveMixedPackTierForNode('elite')).toBe('select');
    expect(resolveMixedPackTierForNode('elite_headliner')).toBe('select');
    expect(resolveMixedPackTierForNode('boss')).toBe('master');

    const rng = new MultiStreamRng('P39B-TIERS').stream('reward');
    for (let i = 0; i < 20; i += 1) {
      const st = { relicIds: [], charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 0 } };
      const pCommon = generateMixedPack(st, 'common', rng);
      expect(pCommon.slots).toHaveLength(5);
      const cMembers = pCommon.slots.filter((s) => s.kind === 'member');
      expect(cMembers.length).toBeGreaterThanOrEqual(1);
      expect(cMembers.length).toBeLessThanOrEqual(2);

      const pSelect = generateMixedPack(st, 'select', rng);
      expect(pSelect.slots).toHaveLength(5);
      const sCards = pSelect.slots.filter((s) => s.kind === 'card');
      expect(sCards.some((c) => {
        const r = CARD_BY_ID.get(c.cardId)?.rarity;
        return r === 'uncommon' || r === 'rare';
      })).toBe(true);

      const pMaster = generateMixedPack(st, 'master', rng);
      expect(pMaster.slots).toHaveLength(5);
      const mMembers = pMaster.slots.filter((s) => s.kind === 'member');
      const mCards = pMaster.slots.filter((s) => s.kind === 'card');
      expect(mMembers).toHaveLength(2);
      expect(mCards).toHaveLength(3);
      expect(mMembers.every((m) => RARITY_RANK[m.rarity] >= RARITY_RANK.R)).toBe(true);
      expect(mCards.some((c) => CARD_BY_ID.get(c.cardId)?.rarity === 'rare')).toBe(true);
      expect(mCards.some((c) => Boolean(c.craft))).toBe(true);
    }
  });

  it('新双保底生效：F1 首战必出 R/SR；连 4 包未出 SR+ 第 5 包升格 SR+；第 7 包起 SSR 软保底每包 +8%', () => {
    const rng = new MultiStreamRng('P39B-PITY').stream('reward');

    // F1 首战保护：30 次抽样均必含 ≥1 名 R 或 SR+ 角色
    for (let i = 0; i < 30; i += 1) {
      const st = { relicIds: [], charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 0 } };
      const f1 = generateMixedPack(st, 'common', rng, { isFloor1FirstBattle: true });
      const members = f1.slots.filter((s) => s.kind === 'member');
      expect(members.some((m) => RARITY_RANK[m.rarity] >= RARITY_RANK.R)).toBe(true);
    }

    // 连续 4 包未见 SR+ → 第 5 包必升格 SR+ 并重置 packsSinceSrPlus
    for (let i = 0; i < 20; i += 1) {
      const st = { relicIds: [], charPity: { packsSinceSrPlus: 4, packsSinceSsrPlus: 0 } };
      const pack5 = generateMixedPack(st, 'common', rng);
      const members = pack5.slots.filter((s) => s.kind === 'member');
      expect(members.some((m) => RARITY_RANK[m.rarity] >= RARITY_RANK.SR)).toBe(true);
      expect(st.charPity.packsSinceSrPlus).toBe(0);
    }

    // 第 7 包起 SSR 软保底每包 +8%（当 packsSinceSsrPlus=18 时 +104%，必出 SSR）
    const stSoft = { relicIds: [], charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 18 } };
    const packSoft = generateMixedPack(stSoft, 'common', rng);
    const softMembers = packSoft.slots.filter((s) => s.kind === 'member');
    expect(softMembers.some((m) => m.rarity === 'SSR')).toBe(true);
    expect(stSoft.charPity.packsSinceSsrPlus).toBe(0);
  });

  it('强互斥 5 选 1、同名 +1、满 3★ 禁选、满 5 人无偿换人与 0 回收金（含盲盒指南 6 选 1）', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'P39B-PICK',
      memberIds: [NPC_MEMBERS[0]!.id, ...MYGO_MEMBERS.slice(0, 4).map((m) => m.id)],
    });

    // 把爱音升满 3★（累计 5 点）
    addMemberStarPoints(run, 'member_anon', 5);
    expect(run.state.members.find((m) => m.defId === 'member_anon')?.star).toBe(3);

    const mockPack = {
      tier: 'select' as const,
      opened: true,
      resolved: false,
      slots: [
        { slotIndex: 0, kind: 'member' as const, memberDefId: 'member_anon', rarity: 'R' as const },
        { slotIndex: 1, kind: 'member' as const, memberDefId: 'member_rana', rarity: 'SSR' as const },
        { slotIndex: 2, kind: 'member' as const, memberDefId: 'member_taki', rarity: 'SR' as const },
        { slotIndex: 3, kind: 'member' as const, memberDefId: NPC_MEMBERS[0]!.id, rarity: 'N' as const },
        { slotIndex: 4, kind: 'card' as const, cardId: 'red_brute_force' },
      ],
    };

    // V5.2：满 3★ 角色不再禁选（重复入队 +4 永久能力值），已在队 N 卡依然不可选
    expect(inspectMixedPackSlot(run.state, mockPack, 0)).toEqual({ ok: true, mode: 'member_star_up' });
    expect(inspectMixedPackSlot(run.state, mockPack, 3).ok).toBe(false);
    const maxStarPack = { ...mockPack, slots: [...mockPack.slots] };
    const maxStarPick = pickMixedPackSlot(run, maxStarPack, 0);
    expect(maxStarPick.ok).toBe(true);
    expect(run.state.members.find((m) => m.defId === 'member_anon')?.permBaseScoreBonus).toBe(4);

    // 选已在队但未满星的立希 → +1 升星点，整包立刻结束强互斥，再选其他格失败
    expect(inspectMixedPackSlot(run.state, mockPack, 2).mode).toBe('member_star_up');
    const goldBefore = run.state.gold;
    const resStar = pickMixedPackSlot(run, mockPack, 2);
    expect(resStar.ok).toBe(true);
    expect(resStar.mode).toBe('member_star_up');
    expect(run.state.members.find((m) => m.defId === 'member_taki')?.starPoints).toBe(1);
    expect(run.state.gold).toBe(goldBefore);
    expect(pickMixedPackSlot(run, mockPack, 4).ok).toBe(false);

    // 满 5 人无偿替换 N 卡（0 回收金，旧工具牌移出，新招牌卡入库）
    const npcDef = MEMBER_BY_ID.get(NPC_MEMBERS[0]!.id)!;
    const swapPack = {
      tier: 'select' as const,
      opened: true,
      resolved: false,
      slots: [
        { slotIndex: 0, kind: 'member' as const, memberDefId: 'member_rana', rarity: 'SSR' as const },
        { slotIndex: 1, kind: 'card' as const, cardId: 'red_brute_force' },
      ],
    };
    const swapRes = pickMixedPackSlot(run, swapPack, 0, { replaceSlotIndex: 0 });
    expect(swapRes.ok).toBe(true);
    expect(swapRes.mode).toBe('member_replace');
    expect(run.state.gold).toBe(goldBefore);
    expect(run.state.deck.some((c) => getMemberAllBoundCardIds(npcDef).includes(c.defId))).toBe(false);
    expect(run.state.deck.some((c) => c.defId === getMemberBoundCardId(MEMBER_BY_ID.get('member_rana')!, 1))).toBe(true);

    // 全弃 0 金
    const abPack = generateMixedPack(run.state, 'common', new MultiStreamRng('P39B-AB').stream('reward'));
    openMixedPack(abPack);
    expect(abandonMixedPack(run, abPack)).toEqual({ ok: true, goldGained: 0 });

    // 持有周边盲盒指南（relic_pack_radar）：展示 +1 格（6 选 1）
    run.addRelic('relic_pack_radar');
    const guidePack = generateMixedPack(run.state, 'common', new MultiStreamRng('P39B-GUIDE').stream('reward'));
    expect(guidePack.slots).toHaveLength(6);

    // 战后奖励全流程 SL 闭环
    run.transitionTo('map');
    run.transitionTo('battle', { floor: 1, room: { nodeKind: 'battle_easy', enemyId: 'enemy_cold_crowd' } });
    const rw = enterBattleReward(run, { turnsUsed: 3 });
    expect(rw.mixedPack?.isFloor1FirstBattle).toBe(true);
    expect(openRewardMixedPack(run).ok).toBe(true);
    expect(abandonRewardMixedPack(run).ok).toBe(true);
    expect(pickRewardMixedPackSlot(run, 0).ok).toBe(false);
  });
});
