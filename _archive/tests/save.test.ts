import { describe, expect, it } from 'vitest';
import {
  SAVE_KEY,
  SAVE_VERSION,
  clearRun,
  createMemoryStorage,
  deserializeRun,
  loadRun,
  saveRun,
  serializeRun,
} from '../src/game/run/save';
import { createRun, currentCombat, runPlayCard, runEndTurn, availableNodes, chooseNode } from '../src/game/run/run';
import { canPlay } from '../src/game/combat/engine';
import { rngFromState } from '../src/core/rng';
import { fillDraftWithBand } from '../src/game/draft/draft';

function startFirst(run: ReturnType<typeof createRun>): void {
  const node = availableNodes(run)[0];
  if (!node) throw new Error('没有可走节点');
  chooseNode(run, node.id);
}

describe('单局存档', () => {
  it('战斗中存读档：手牌、分数、阶段与 RNG 状态一致', () => {
    const run = createRun({ seed: 99, bandId: 'b2' });
    startFirst(run);
    const state = currentCombat(run);
    const playable = state.hand.find((cardItem) => canPlay(state, cardItem.uid));
    if (playable) runPlayCard(run, playable.uid);

    const storage = createMemoryStorage();
    saveRun(storage, run);
    const loaded = loadRun(storage);
    expect(loaded).not.toBeNull();
    const before = currentCombat(run);
    const after = currentCombat(loaded as NonNullable<typeof loaded>);

    expect(after.hand.map((cardItem) => cardItem.uid)).toEqual(before.hand.map((cardItem) => cardItem.uid));
    expect(after.totalScore).toBe(before.totalScore);
    expect(after.turn).toBe(before.turn);
    expect(after.phase).toBe(before.phase);
    expect(after.rng).toEqual(before.rng);
    expect(rngFromState(after.rng).next()).toBe(rngFromState(before.rng).next());
  });

  it('读档后继续操作与未读档一致', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    startFirst(run);
    const storage = createMemoryStorage();
    saveRun(storage, run);
    const loaded = loadRun(storage) as NonNullable<ReturnType<typeof loadRun>>;

    runEndTurn(run);
    runEndTurn(loaded);

    expect(currentCombat(loaded).turn).toBe(currentCombat(run).turn);
    expect(currentCombat(loaded).hand.map((c) => c.uid)).toEqual(currentCombat(run).hand.map((c) => c.uid));
    expect(currentCombat(loaded).totalScore).toBe(currentCombat(run).totalScore);
  });

  it('损坏 JSON 返回 null 并清理', () => {
    const storage = createMemoryStorage();
    storage.setItem(SAVE_KEY, '{oops');
    expect(loadRun(storage)).toBeNull();
    expect(storage.getItem(SAVE_KEY)).toBeNull();
  });

  it('版本不兼容返回 null', () => {
    const storage = createMemoryStorage();
    storage.setItem(SAVE_KEY, JSON.stringify({ version: SAVE_VERSION + 1, run: {} }));
    expect(loadRun(storage)).toBeNull();
  });

  it('缺少卡组/敌人序列会被拒绝', () => {
    const raw = JSON.stringify({ version: SAVE_VERSION, run: { seed: 1, phase: 'battle' } });
    expect(() => deserializeRun(raw)).toThrow('存档卡组或路线图缺失');
  });

  it('清除存档', () => {
    const storage = createMemoryStorage();
    const run = createRun({ seed: 1, bandId: 'b1' });
    saveRun(storage, run);
    clearRun(storage);
    expect(loadRun(storage)).toBeNull();
  });

  it('存读档后奖励候选与经验池保持', () => {
    const run = createRun({ seed: 11, bandId: 'b3' });
    startFirst(run);
    currentCombat(run).scoreCard = 9999;
    runEndTurn(run);
    const storage = createMemoryStorage();
    saveRun(storage, run);
    const loaded = loadRun(storage) as NonNullable<ReturnType<typeof loadRun>>;
    expect(loaded.phase).toBe('reward');
    expect(loaded.rewardOptions).toEqual(run.rewardOptions);
    expect(loaded.expPool).toBe(run.expPool);
    expect(loaded.charExp).toEqual(run.charExp);
  });

  it('自定义跨队队伍存读档后保持一致', () => {
    const ids = ['b1-a', 'b2-d', 'b3-c', 'b4-a', 'b2-e'];
    const run = createRun({ seed: 7, bandId: 'b1', characterIds: ids });
    startFirst(run);
    const loaded = deserializeRun(serializeRun(run)).run;
    expect(loaded.characterIds).toEqual(ids);
    expect(currentCombat(loaded).characterIds).toEqual(ids);
  });

  it('旧存档缺少 characterIds 时按原乐队补齐', () => {
    const run = createRun({ seed: 9, bandId: 'b2' });
    startFirst(run);
    const raw = JSON.parse(serializeRun(run)) as {
      version: number;
      run: Record<string, unknown>;
    };
    raw.version = 2;
    raw.run = run as unknown as Record<string, unknown>;
    const expected = run.characterIds;
    delete raw.run.characterIds;
    const combat = raw.run.combat as Record<string, unknown> | null;
    if (combat) delete combat.characterIds;
    const loaded = deserializeRun(JSON.stringify(raw)).run;
    expect(loaded.characterIds).toEqual(expected);
    expect(currentCombat(loaded).characterIds).toEqual(expected);
  });

  it('levelup 阶段可存档续接', () => {
    const run = createRun({ seed: 6, bandId: 'b5', characterIds: fillDraftWithBand('b5') });
    run.phase = 'levelup';
    run.pendingLevel = { characterId: 'b5-a', level: 2 };
    run.levelupFrom = 'map';
    const loaded = deserializeRun(serializeRun(run));
    expect(loaded?.run.phase).toBe('levelup');
    expect(loaded?.run.pendingLevel).toEqual({ characterId: 'b5-a', level: 2 });
    expect(loaded?.run.levelupFrom).toBe('map');
  });
});
