import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, getMemberAllBoundCardIds, getMemberBoundCardId, MEMBER_BY_ID, MYGO_MEMBERS, NPC_MEMBERS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import type { StorageAdapter } from '../src/core/save';
import { addMemberStarPoints, RARITY_RANK } from '../src/game/member-roster';
import {
  abandonMixedPack,
  confirmMixedPack,
  generateMixedPack,
  inspectMixedPackSlot,
  MIXED_PACK_SHOP_PRICES,
  openMixedPack,
  recycleMixedPackSlot,
  resolveMixedPackTierForNode,
} from '../src/game/mixed-pack';
import {
  abandonRewardMixedPack,
  confirmRewardMixedPack,
  enterBattleReward,
  openRewardMixedPack,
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

describe('P3-9b / V5.2 1+3 混搭卡包引擎与双保底状态机', () => {
  it('四档卡包构成正确：白银/黄金/黑金均为 1+3、角色卡包固定 1 R+ 角色，商店定价 50/85/55', () => {
    expect(MIXED_PACK_SHOP_PRICES).toEqual({ common: 50, select: 85, character: 55 });
    expect(resolveMixedPackTierForNode('battle_easy')).toBe('common');
    expect(resolveMixedPackTierForNode('battle_hard')).toBe('select');
    expect(resolveMixedPackTierForNode('elite')).toBe('select');
    expect(resolveMixedPackTierForNode('elite_headliner')).toBe('select');
    expect(resolveMixedPackTierForNode('boss')).toBe('master');

    const rng = new MultiStreamRng('P39B-TIERS').stream('reward');
    for (let i = 0; i < 20; i += 1) {
      const st = { relicIds: [], charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 0 }, shunnedMemberIds: [] };
      const pCommon = generateMixedPack(st, 'common', rng);
      expect(pCommon.slots).toHaveLength(4);
      expect(pCommon.slots.filter((s) => s.kind === 'member')).toHaveLength(1);
      expect(pCommon.slots.filter((s) => s.kind === 'card')).toHaveLength(3);

      const pSelect = generateMixedPack(st, 'select', rng);
      expect(pSelect.slots).toHaveLength(4);
      const sCards = pSelect.slots.filter((s) => s.kind === 'card');
      expect(sCards).toHaveLength(3);
      expect(sCards.some((c) => {
        const r = CARD_BY_ID.get(c.cardId)?.rarity;
        return r === 'uncommon' || r === 'rare';
      })).toBe(true);

      const pMaster = generateMixedPack(st, 'master', rng);
      expect(pMaster.slots).toHaveLength(4);
      const mMembers = pMaster.slots.filter((s) => s.kind === 'member');
      const mCards = pMaster.slots.filter((s) => s.kind === 'card');
      expect(mMembers).toHaveLength(1);
      expect(mCards).toHaveLength(3);
      expect(mMembers.every((m) => RARITY_RANK[m.rarity] >= RARITY_RANK.R)).toBe(true);
      expect(mCards.some((c) => CARD_BY_ID.get(c.cardId)?.rarity === 'rare')).toBe(true);
      expect(mCards.some((c) => Boolean(c.craft))).toBe(true);

      const pChar = generateMixedPack(st, 'character', rng);
      expect(pChar.slots).toHaveLength(1);
      expect(pChar.slots[0]!.kind).toBe('member');
      if (pChar.slots[0]!.kind === 'member') {
        expect(RARITY_RANK[pChar.slots[0]!.rarity]).toBeGreaterThanOrEqual(RARITY_RANK.R);
      }
    }
  });

  it('双保底生效：F1 首战必出 R/SR；连 4 包未出 SR+ 第 5 包升格 SR+；第 7 包起 SSR 软保底每包 +8%', () => {
    const rng = new MultiStreamRng('P39B-PITY').stream('reward');

    for (let i = 0; i < 30; i += 1) {
      const st = { relicIds: [], charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 0 } };
      const f1 = generateMixedPack(st, 'common', rng, { isFloor1FirstBattle: true });
      const members = f1.slots.filter((s) => s.kind === 'member');
      expect(members.some((m) => RARITY_RANK[m.rarity] >= RARITY_RANK.R)).toBe(true);
    }

    for (let i = 0; i < 20; i += 1) {
      const st = { relicIds: [], charPity: { packsSinceSrPlus: 4, packsSinceSsrPlus: 0 } };
      const pack5 = generateMixedPack(st, 'common', rng);
      const members = pack5.slots.filter((s) => s.kind === 'member');
      expect(members.some((m) => RARITY_RANK[m.rarity] >= RARITY_RANK.SR)).toBe(true);
      expect(st.charPity.packsSinceSrPlus).toBe(0);
    }

    const stSoft = { relicIds: [], charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 18 } };
    const packSoft = generateMixedPack(stSoft, 'common', rng);
    const softMembers = packSoft.slots.filter((s) => s.kind === 'member');
    expect(softMembers.some((m) => m.rarity === 'SSR')).toBe(true);
    expect(stSoft.charPity.packsSinceSsrPlus).toBe(0);
  });

  it('默认全收 + 单向回收、同名升星、3★ 重复 +4、满 5 人替换与盲盒指南 1+4', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'P39B-PICK',
      memberIds: [NPC_MEMBERS[0]!.id, ...MYGO_MEMBERS.slice(0, 4).map((m) => m.id)],
    });

    addMemberStarPoints(run, 'member_anon', 5);
    expect(run.state.members.find((m) => m.defId === 'member_anon')?.star).toBe(3);

    // 3★ 同名角色保留领取 -> 永久能力值 +4；卡牌被回收 -> 获得回收金
    const maxStarPack = {
      tier: 'select' as const,
      opened: true,
      resolved: false,
      slots: [
        { slotIndex: 0, kind: 'member' as const, memberDefId: 'member_anon', rarity: 'R' as const, state: 'kept' as const, recycleGold: 15 },
        { slotIndex: 1, kind: 'card' as const, cardId: 'red_brute_force', state: 'kept' as const, recycleGold: 6 },
      ],
    };
    expect(inspectMixedPackSlot(run.state, maxStarPack, 0).mode).toBe('member_max_star_bonus');
    expect(recycleMixedPackSlot(maxStarPack, 1).ok).toBe(true);
    const maxStarConfirm = confirmMixedPack(run, maxStarPack);
    expect(maxStarConfirm.ok).toBe(true);
    expect(run.state.members.find((m) => m.defId === 'member_anon')?.permBaseScoreBonus).toBe(4);
    expect(run.state.gold).toBe(6);

    // 满 5 人替换 N 卡（旧工具牌移出，新招牌卡入库，N 卡 0 回收金且不入冷落池）
    const npcDef = MEMBER_BY_ID.get(NPC_MEMBERS[0]!.id)!;
    const swapPack = {
      tier: 'select' as const,
      opened: true,
      resolved: false,
      slots: [
        { slotIndex: 0, kind: 'member' as const, memberDefId: 'member_rana', rarity: 'SSR' as const, state: 'kept' as const, recycleGold: 40 },
        { slotIndex: 1, kind: 'card' as const, cardId: 'red_brute_force', state: 'kept' as const, recycleGold: 6 },
      ],
    };
    const needRep = confirmMixedPack(run, swapPack);
    expect(needRep.ok).toBe(false);
    expect(needRep.needsReplacement).toBe(true);
    expect(needRep.pendingMemberDefId).toBe('member_rana');

    const swapRes = confirmMixedPack(run, swapPack, npcDef.id);
    expect(swapRes.ok).toBe(true);
    expect(swapRes.memberMode).toBe('replaced');
    expect(run.state.deck.some((c) => getMemberAllBoundCardIds(npcDef).includes(c.defId))).toBe(false);
    expect(run.state.deck.some((c) => c.defId === getMemberBoundCardId(MEMBER_BY_ID.get('member_rana')!, 1))).toBe(true);
    expect(run.state.shunnedMemberIds).not.toContain(npcDef.id);

    // 全回收获得全部槽位回收金
    const abPack = generateMixedPack(run.state, 'common', new MultiStreamRng('P39B-AB').stream('reward'));
    openMixedPack(abPack);
    const abRes = abandonMixedPack(run, abPack);
    expect(abRes.ok).toBe(true);
    expect(abRes.goldGained).toBeGreaterThan(0);

    // 持有周边盲盒指南（relic_pack_radar）：1+4（5 格）
    run.addRelic('relic_pack_radar');
    const guidePack = generateMixedPack(run.state, 'common', new MultiStreamRng('P39B-GUIDE').stream('reward'));
    expect(guidePack.slots).toHaveLength(5);
    expect(guidePack.slots.filter((s) => s.kind === 'member')).toHaveLength(1);
    expect(guidePack.slots.filter((s) => s.kind === 'card')).toHaveLength(4);

    // 战后奖励全流程闭环
    run.transitionTo('map');
    run.transitionTo('battle', { floor: 1, room: { nodeKind: 'battle_easy', enemyId: 'enemy_cold_crowd' } });
    const rw = enterBattleReward(run, { turnsUsed: 3 });
    expect(rw.mixedPack?.isFloor1FirstBattle).toBe(true);
    expect(openRewardMixedPack(run).ok).toBe(true);
    expect(abandonRewardMixedPack(run).ok).toBe(true);
    expect(confirmRewardMixedPack(run).ok).toBe(false);
  });
});
