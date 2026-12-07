import { describe, expect, it } from 'vitest';
import { MYGO_MEMBERS } from '../src/content/catalog';
import type { StorageAdapter } from '../src/core/save';
import { RunController } from '../src/game/run-state';
import { ensureShopRoom } from '../src/game/shop';
import { buildPresetDeck } from '../src/ui/battle-hud';
import { buildDepartRosterSummary } from '../src/ui/depart-view';
import { loadUserPrefs, saveUserPrefs, USER_PREFS_STORAGE_KEY } from '../src/ui/user-prefs';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

describe('P2-6a 技术债清理与 P0 Bug 热修回归', () => {
  it('用户偏好持久化：倍速与静音读写、非法值兜底且不污染存档键', () => {
    const storage = createMemoryStorage();
    expect(loadUserPrefs(storage)).toEqual({ speed: 1, muted: false });

    saveUserPrefs({ speed: 2 }, storage);
    expect(loadUserPrefs(storage)).toEqual({ speed: 2, muted: false });

    saveUserPrefs({ muted: true }, storage);
    expect(loadUserPrefs(storage)).toEqual({ speed: 2, muted: true });

    saveUserPrefs({ speed: 5, muted: false }, storage);
    expect(loadUserPrefs(storage)).toEqual({ speed: 5, muted: false });

    // 非法 JSON / 非法倍速安全降级
    storage.setItem(USER_PREFS_STORAGE_KEY, '{"speed":99,"muted":"yes"}');
    expect(loadUserPrefs(storage)).toEqual({ speed: 1, muted: false });

    storage.setItem(USER_PREFS_STORAGE_KEY, '{broken');
    expect(loadUserPrefs(storage)).toEqual({ speed: 1, muted: false });
  });

  it('战后站位同步：RunController.syncMemberOrder 正确更新 slotIndex、排序并随存档持久化', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'P26A-LINEUP',
      devMode: false,
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    const initialIds = run.state.members.map((m) => m.defId);
    const reordered = [initialIds[2]!, initialIds[0]!, initialIds[4]!, initialIds[1]!, initialIds[3]!];

    expect(run.syncMemberOrder(reordered)).toBe(true);
    expect(run.state.members.map((m) => m.defId)).toEqual(reordered);
    expect(run.state.members.map((m) => m.slotIndex)).toEqual([0, 1, 2, 3, 4]);

    // 存档恢复后站位仍保持同步结果
    run.saveCheckpoint('AFTER_BATTLE_SYNC');
    const restored = RunController.resume(storage);
    expect(restored).not.toBeNull();
    expect(restored!.controller.state.members.map((m) => m.defId)).toEqual(reordered);

    // 非法输入（重复/缺失/长度不对）安全拒绝，不破坏原阵容
    expect(run.syncMemberOrder([initialIds[0]!, initialIds[0]!, initialIds[1]!, initialIds[2]!, initialIds[3]!])).toBe(false);
    expect(run.syncMemberOrder(initialIds.slice(0, 3))).toBe(false);
    expect(run.state.members.map((m) => m.defId)).toEqual(reordered);
  });

  it('过期文案底层数据源对齐：出发页总预算 15 块/基础分 46，沙盒预置卡组张数准确', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, {
      seed: 'P26A-COPY',
      devMode: false,
      memberIds: MYGO_MEMBERS.map((m) => m.id),
    });
    const summary = buildDepartRosterSummary(run.state.members);
    expect(summary.totalCost).toBe(15);
    expect(summary.budgetLimit).toBe(15);
    expect(summary.totalBaseScore).toBe(46);

    expect(buildPresetDeck('starter_lv1').deck.length).toBe(22);
    expect(buildPresetDeck('showcase').deck.length).toBe(35);
    expect(buildPresetDeck('lv3_high').deck.length).toBe(35);
  });

  it('V5.1 乐器行商店 2×2 四区块结构：0 明牌单卡、2 混搭包、2 不重复遗物', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'P26A-SHOP', devMode: false });
    run.transitionTo('map');
    run.transitionTo('shop', { room: { nodeKind: 'shop' } });
    const shop = ensureShopRoom(run);
    expect(shop).not.toBeNull();
    expect(shop!.cards).toHaveLength(0);
    expect(shop!.packs).toHaveLength(2);
    expect(shop!.relics).toHaveLength(2);
    expect(new Set(shop!.relics.map((r) => r.relicId)).size).toBe(2);
  });
});
