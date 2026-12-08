import { describe, expect, it } from 'vitest';
import { CARD_BY_ID, ENEMY_BY_ID, MEMBER_BY_ID } from '../src/content/catalog';
import type { StorageAdapter } from '../src/core/save';
import { MultiStreamRng } from '../src/core/rng';
import { BattleSession, createCardInstance } from '../src/game/battle';
import { syncBattleMemberRehearsalFromRun } from '../src/game/battle-play';
import { resolveRunBattleEnemy } from '../src/game/battle-scaling';
import { generateActMap, resolveNodeEnemyId } from '../src/game/map-gen';
import {
  DUPLICATE_N_RECYCLE_GOLD,
  allocateRehearsalPointInRun,
  getMemberRecycleGold,
} from '../src/game/member-roster';
import {
  MIXED_PACK_SHOP_PRICES,
  ORDINARY_GOLD_UPGRADE_CHANCE,
  generateMixedPack,
  openMixedPack,
  recycleMixedPackSlot,
  resolveMixedPackTierForNode,
} from '../src/game/mixed-pack';
import { RunController } from '../src/game/run-state';

function createMemoryStorage(): StorageAdapter {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, v); },
    removeItem: (k) => { store.delete(k); },
  };
}

describe('P3-11a 实机反馈核修（地图简版/去缩放/掉包/一键退带/重复N卡回收/战中升星同步）', () => {
  it('1) 地图不再生成困难战与巡演头牌，F4+ 普通战自动抽选高阶普通怪且直接使用敌人静态目标分', () => {
    const rng = new MultiStreamRng('P3-11A-MAP');
    const map = generateActMap(1, rng.stream('map'));
    expect(map.nodes.some((n) => n.kind === 'battle_hard' || n.kind === 'elite_headliner')).toBe(false);

    const f1EnemyId = resolveNodeEnemyId('battle_easy', map, 1, rng.stream('event'), [])!;
    const f4EnemyId = resolveNodeEnemyId('battle_easy', map, 4, rng.stream('event'), [])!;
    expect(ENEMY_BY_ID.get(f1EnemyId)?.pool).toBe('easy');
    expect(ENEMY_BY_ID.get(f4EnemyId)?.pool).toBe('hard');

    const resolved = resolveRunBattleEnemy({
      act: 1,
      floor: 8,
      currentRoom: { nodeKind: 'battle_easy', enemyId: f4EnemyId },
    });
    expect(resolved.targetScore).toBe(ENEMY_BY_ID.get(f4EnemyId)?.targetScore);
  });

  it('2) 掉落规则：普通战白银（F2+约15%升黄金）、精英必黄金、Boss必黑金；一键退带改为解放2抽3', () => {
    expect(resolveMixedPackTierForNode('elite')).toBe('select');
    expect(resolveMixedPackTierForNode('boss')).toBe('master');
    expect(ORDINARY_GOLD_UPGRADE_CHANCE).toBe(0.15);

    const rng = new MultiStreamRng('P3-11A-DROP');
    let selectCount = 0;
    for (let i = 0; i < 400; i += 1) {
      if (resolveMixedPackTierForNode('battle_easy', rng.stream('reward'), 3) === 'select') {
        selectCount += 1;
      }
    }
    expect(selectCount).toBeGreaterThan(25);
    expect(selectCount).toBeLessThan(100);

    const quickEject = CARD_BY_ID.get('blue_quick_eject')!;
    expect(quickEject.text).toContain('抽 3 张牌');
    expect(quickEject.playEffects?.some((e) => e.type === 'draw_cards' && e.count === 3)).toBe(true);
  });

  it('3) 重复 N 卡回收补贴 8 金、非重复 N 卡 0 金（白银包仍防套利）', () => {
    expect(getMemberRecycleGold('N', false)).toBe(0);
    expect(getMemberRecycleGold('N', true)).toBe(DUPLICATE_N_RECYCLE_GOLD);
    expect(DUPLICATE_N_RECYCLE_GOLD).toBeLessThan(MIXED_PACK_SHOP_PRICES.common);

    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'DUP-N-RECYCLE', devMode: false });
    const existingN = run.state.members.find((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N')!;
    const pack = generateMixedPack(run.state, 'common', new MultiStreamRng('DUP-N-PACK').stream('reward'));
    pack.slots[0] = {
      slotIndex: 0,
      kind: 'member',
      memberDefId: existingN.defId,
      rarity: 'N',
      state: 'kept',
      recycleGold: getMemberRecycleGold('N', true),
    };
    openMixedPack(pack);
    const res = recycleMixedPackSlot(pack, 0, run.state.relicIds);
    expect(res.ok).toBe(true);
    expect(res.recycleGold).toBe(DUPLICATE_N_RECYCLE_GOLD);
  });

  it('4) 战中分配排练点升星后，实时同步战斗内成员星级与绑定招牌卡进化', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'MID-BATTLE-STAR', devMode: false });
    const anonMember = run.state.members.find((m) => m.defId === 'member_anon');
    if (!anonMember) {
      run.state.members[2] = { defId: 'member_anon', level: 1, star: 1, starPoints: 0, slotIndex: 2 };
      run.addCardToDeck('sig_anon_1', { origin: 'member_signature', acquiredFloor: 1 });
    }
    run.state.rehearsalPoints = 2;

    const battle = new BattleSession({
      enemy: ENEMY_BY_ID.get('enemy_act1_nyanpasu')!,
      members: run.state.members.map((m) => MEMBER_BY_ID.get(m.defId)!),
      memberStars: run.state.members.map((m) => m.star),
      runDeck: run.state.deck,
      rng: new MultiStreamRng('MID-BATTLE-SYNC'),
    });
    // 确保 sig_anon_1 在手牌可观测
    battle.state.hand.push(createCardInstance(CARD_BY_ID.get('sig_anon_1')!));

    const r1 = allocateRehearsalPointInRun(run, 'member_anon');
    expect(r1.ok).toBe(true);
    syncBattleMemberRehearsalFromRun(battle.state, run.state.members, 'member_anon', r1.gain ?? 2);
    expect(battle.state.members.find((m) => m.defId === 'member_anon')?.star).toBe(1);

    const r2 = allocateRehearsalPointInRun(run, 'member_anon');
    expect(r2.ok).toBe(true);
    expect(r2.promoted).toBe(true);
    syncBattleMemberRehearsalFromRun(battle.state, run.state.members, 'member_anon', r2.gain ?? 2);

    const bm = battle.state.members.find((m) => m.defId === 'member_anon')!;
    expect(bm.star).toBe(2);
    expect(bm.level).toBe(2);
    expect(bm.permBonus).toBe(4);
    expect(battle.state.hand.some((c) => c.defId === 'sig_anon_2')).toBe(true);
  });
});
