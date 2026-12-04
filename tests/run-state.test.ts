import { describe, expect, it } from 'vitest';
import { MEMBER_BY_ID, STARTER_DECK_IDS } from '../src/content/catalog';
import type { StorageAdapter } from '../src/core/save';
import {
  canTransitionRunPhase,
  inspectSavedRun,
  RunController,
} from '../src/game/run-state';

function createMemoryStorage(): StorageAdapter & { raw: Map<string, string> } {
  const raw = new Map<string, string>();
  return {
    raw,
    getItem: (key) => raw.get(key) ?? null,
    setItem: (key, value) => {
      raw.set(key, value);
    },
    removeItem: (key) => {
      raw.delete(key);
    },
  };
}

describe('RunState 状态机与房间级自动存档/SL', () => {
  it('开启新演出应初始化 5 人 LV0、9 张通用初始卡组、1 点排练点并自动写入存档', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'TEST-RUN-01' });

    expect(run.state.phase).toBe('depart');
    expect(run.state.act).toBe(1);
    expect(run.state.floor).toBe(0);
    expect(run.state.gold).toBe(0);
    expect(run.state.rehearsalPoints).toBe(1);
    expect(run.state.members).toHaveLength(5);
    expect(run.state.members.every((m) => m.level === 0)).toBe(true);
    expect(run.state.deckCardIds).toEqual([...STARTER_DECK_IDS]);

    const summary = inspectSavedRun(storage);
    expect(summary).not.toBeNull();
    expect(summary?.seed).toBe('TEST-RUN-01');
    expect(summary?.phase).toBe('depart');
    expect(summary?.recoveredFromBackup).toBe(false);
  });

  it('严格执行合法阶段迁移白名单，非法迁移应抛出异常', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'TEST-TRANSITION' });

    expect(canTransitionRunPhase('depart', 'map')).toBe(true);
    expect(canTransitionRunPhase('depart', 'battle')).toBe(false);
    expect(() => run.transitionTo('battle')).toThrow(/Illegal RunPhase transition/);

    run.transitionTo('map');
    run.transitionTo('battle', {
      floor: 1,
      room: { enemyId: 'enemy_cold_crowd', nodeKind: 'battle_easy' },
    });
    run.transitionTo('reward', {
      room: { rewardGold: 45 },
      mutate: (s) => {
        s.stats.battlesWon += 1;
      },
    });
    run.transitionTo('map', {
      room: null,
      mutate: () => {
        run.addGold(45);
      },
    });

    expect(run.state.phase).toBe('map');
    expect(run.state.floor).toBe(1);
    expect(run.state.gold).toBe(45);
    expect(run.state.stats.battlesWon).toBe(1);
  });

  it('房间级 SL 恢复应精确回到房间入口时的 RNG 与状态（忽略未落盘的房内操作）', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'SL-RNG-CHECK' });
    run.transitionTo('map');
    run.transitionTo('battle', {
      floor: 1,
      room: { enemyId: 'enemy_cold_crowd', nodeKind: 'battle_easy' },
    });

    // 记录进入战斗房间后紧接着抽牌流的 3 个随机数
    const drawSeqBeforeRefresh = [
      run.rng.stream('draw').next(),
      run.rng.stream('draw').next(),
      run.rng.stream('draw').next(),
    ];
    // 模拟房内临时改动（未调用 saveCheckpoint）
    run.state.gold = 9999;

    // 模拟刷新页面后从存档恢复
    const resumed = RunController.resume(storage);
    expect(resumed).not.toBeNull();
    expect(resumed!.recoveredFromBackup).toBe(false);
    expect(resumed!.controller.state.phase).toBe('battle');
    expect(resumed!.controller.state.floor).toBe(1);
    expect(resumed!.controller.state.gold).toBe(0);
    expect(resumed!.controller.state.currentRoom?.enemyId).toBe('enemy_cold_crowd');

    const drawSeqAfterSL = [
      resumed!.controller.rng.stream('draw').next(),
      resumed!.controller.rng.stream('draw').next(),
      resumed!.controller.rng.stream('draw').next(),
    ];
    expect(drawSeqAfterSL).toEqual(drawSeqBeforeRefresh);
  });

  it('主存档损坏时应自动从备份存档恢复，并标记 recoveredFromBackup', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'BACKUP-RECOVERY' });
    run.transitionTo('map'); // 此时 primary=map, backup=depart
    run.transitionTo('rehearsal', { floor: 2 }); // 此时 primary=rehearsal, backup=map

    // 人为破坏主存档槽
    storage.setItem('fifteen_band_v4_save_primary', '{broken json');

    const summary = inspectSavedRun(storage);
    expect(summary?.phase).toBe('map');
    expect(summary?.recoveredFromBackup).toBe(true);

    const resumed = RunController.resume(storage);
    expect(resumed?.recoveredFromBackup).toBe(true);
    expect(resumed?.controller.state.phase).toBe('map');
  });

  it('进入 summary 终态或清除存档后，主界面不再显示可继续存档', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'END-RUN' });
    run.transitionTo('map');
    run.transitionTo('battle', { floor: 1 });
    run.transitionTo('summary', { room: { outcome: 'defeat' } });

    expect(inspectSavedRun(storage)).toBeNull();
    expect(RunController.resume(storage)).toBeNull();

    const run2 = RunController.startNew(storage, { seed: 'CLEAR-RUN' });
    expect(inspectSavedRun(storage)).not.toBeNull();
    run2.clearSavedRun();
    expect(inspectSavedRun(storage)).toBeNull();
  });

  it('角色升级消耗排练点，升至 LV1 时自动将角色初始卡 ×2 加入主牌组', () => {
    const storage = createMemoryStorage();
    const run = RunController.startNew(storage, { seed: 'UPGRADE-TEST' });
    const firstMemberId = run.state.members[0]!.defId;
    const starterCardId = MEMBER_BY_ID.get(firstMemberId)!.starterCardId;

    const initialDeckSize = run.state.deckCardIds.length;
    const res1 = run.upgradeMember(firstMemberId);
    expect(res1.ok).toBe(true);
    expect(res1.newLevel).toBe(1);
    expect(run.state.rehearsalPoints).toBe(0);
    expect(run.state.deckCardIds.length).toBe(initialDeckSize + 2);
    expect(run.state.deckCardIds.filter((id) => id === starterCardId)).toHaveLength(2);

    // 排练点不足时拒绝升 LV2
    const res2 = run.upgradeMember(firstMemberId);
    expect(res2.ok).toBe(false);
    expect(res2.reason).toContain('排练点不足');
  });
});
