import { describe, expect, it } from 'vitest';
import { validateCards, validateEnemies, validateMembers, validateRelics } from '../src/content/validate';
import { ReplayRecorder } from '../src/core/replay';
import { MultiStreamRng } from '../src/core/rng';
import { clearRoomSnapshots, loadRoomSnapshot, saveRoomSnapshot, type StorageAdapter } from '../src/core/save';
import { GameEngine } from '../src/game/engine';

function createMemoryStorage(): StorageAdapter {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe('MultiStreamRng', () => {
  it('produces deterministic sequences and isolates streams', () => {
    const a = new MultiStreamRng('TEST-SEED-1');
    const b = new MultiStreamRng('TEST-SEED-1');

    expect(a.stream('map').int(1, 100)).toBe(b.stream('map').int(1, 100));
    expect(a.stream('draw').int(1, 100)).toBe(b.stream('draw').int(1, 100));

    // Advance only 'map' on a; 'shop' stream must remain identical to b
    a.stream('map').next();
    a.stream('map').next();
    expect(a.stream('shop').int(1, 1000)).toBe(b.stream('shop').int(1, 1000));
  });

  it('restores exact state from snapshot', () => {
    const rng = new MultiStreamRng('SNAPSHOT-SEED');
    rng.stream('draw').next();
    const snap = rng.snapshot();

    const restored = new MultiStreamRng('SNAPSHOT-SEED', snap);
    expect(restored.stream('draw').next()).toBe(rng.stream('draw').next());
  });
});

describe('ReplayRecorder', () => {
  it('records and serializes action bundle', () => {
    const rec = new ReplayRecorder('REPLAY-SEED', '2026-11-30T00:00:00.000Z');
    rec.record('PLAY_CARD', { cardId: 'c1' }, 1);
    rec.record('PERFORM', undefined, 1);

    const parsed = ReplayRecorder.parse(rec.serialize());
    expect(parsed.version).toBe('v4');
    expect(parsed.seed).toBe('REPLAY-SEED');
    expect(parsed.actions).toHaveLength(2);
    expect(parsed.actions[0]?.seq).toBe(1);
    expect(parsed.actions[1]?.type).toBe('PERFORM');
  });
});

describe('Room Save & Backup Recovery', () => {
  it('saves and recovers from backup when primary is corrupted', () => {
    const storage = createMemoryStorage();
    saveRoomSnapshot(storage, { floor: 1, gold: 10 });
    saveRoomSnapshot(storage, { floor: 2, gold: 45 });

    const ok = loadRoomSnapshot<{ floor: number; gold: number }>(storage);
    expect(ok.recoveredFromBackup).toBe(false);
    expect(ok.data).toEqual({ floor: 2, gold: 45 });

    // Corrupt primary save
    storage.setItem('fifteen_band_v4_save_primary', '{corrupted-json');
    const recovered = loadRoomSnapshot<{ floor: number; gold: number }>(storage);
    expect(recovered.recoveredFromBackup).toBe(true);
    expect(recovered.data).toEqual({ floor: 1, gold: 10 });

    clearRoomSnapshots(storage);
    const empty = loadRoomSnapshot<{ floor: number; gold: number }>(storage);
    expect(empty.data).toBeNull();
  });
});

describe('Content Validation & Engine Boot', () => {
  it('validates clean definitions and rejects invalid ones', () => {
    expect(
      validateCards([
        { id: 'c_red', name: '热身和弦', color: 'red', rarity: 'starter', text: '角色基础分 +6。' },
      ]),
    ).toEqual([]);

    expect(
      validateMembers([
        {
          id: 'm1',
          name: '高松灯',
          bandId: 'mygo',
          rarity: 'SSR',
          cost: 4,
          baseScore: 11,
          starScores: [11, 14, 18],
          passiveTitle: '收集小石头',
          starPassives: [
            { title: '收集小石头', desc: '1★' },
            { title: '收集小石头', desc: '2★' },
            { title: '一辈子的呐喊', desc: '3★' },
          ],
          signatureCardIds: ['c1', 'c2', 'c3'],
          starterCardId: 'c1',
          lv1Desc: 'LV1',
          lv3Desc: 'LV3',
        },
      ]),
    ).toEqual([]);

    expect(
      validateEnemies([
        { id: 'e1', name: '路演考验', tier: 'normal', act: 1, targetScore: 120, maxTurns: 6, traitText: '无' },
      ]),
    ).toEqual([]);

    expect(validateRelics([{ id: 'r1', name: '备用拨片', rarity: 'common', relicPool: 'common', text: '全队基础倍率 +0.1。' }])).toEqual([]);

    const badEnemies = validateEnemies([
      { id: 'e_bad', name: '错回合', tier: 'normal', act: 1, targetScore: 100, maxTurns: 5, traitText: '无' },
    ]);
    expect(badEnemies.length).toBeGreaterThan(0);
  });

  it('boots GameEngine cleanly with seed and replay', () => {
    const engine = new GameEngine({ seed: 'BOOT-TEST', devMode: true });
    expect(engine.state.version).toBe('v4');
    expect(engine.state.rehearsalPoints).toBe(1);
    expect(engine.replay.list()).toHaveLength(1);
  });
});
