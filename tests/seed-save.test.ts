import { describe, expect, it } from 'vitest';
import {
  hashSeed,
  normalizeMasterSeed,
  randomMasterSeed,
  streamSeed,
} from '../src/core/rng';
import { createRun, availableNodes, chooseNode } from '../src/game/run/run';
import { fillDraftWithBand } from '../src/game/draft/draft';
import { serializeRun, deserializeRun } from '../src/game/run/save';

function newRun(masterSeed: string) {
  return createRun({
    seed: hashSeed(masterSeed),
    masterSeed,
    bandId: 'b5',
    characterIds: fillDraftWithBand('b5'),
  });
}

describe('主种子与确定性', () => {
  it('规范化 6–8 位且排除易混淆字符', () => {
    expect(normalizeMasterSeed('abc234')).toBe('ABC234');
    expect(normalizeMasterSeed('ABCD2345')).toBe('ABCD2345');
    expect(normalizeMasterSeed('ABCD23456')).toBeNull();
    expect(normalizeMasterSeed('ABC23')).toBeNull();
    expect(normalizeMasterSeed('ABC01O')).toBeNull();
    expect(randomMasterSeed()).toMatch(/^[23456789A-HJ-NP-Z]{6}$/);
  });

  it('同主种子生成同一条路线', () => {
    const a = newRun('ABC234');
    const b = newRun('ABC234');
    expect(a.map.map((layer) => layer.map((node) => node.id))).toEqual(
      b.map.map((layer) => layer.map((node) => node.id)),
    );
    expect(availableNodes(a).map((node) => node.id)).toEqual(
      availableNodes(b).map((node) => node.id),
    );
  });

  it('五条流互不相同且可复现', () => {
    const streams = ['map', 'card', 'relic', 'event', 'combat'] as const;
    const seeds = streams.map((stream) => streamSeed('ABC234', stream, 1));
    expect(new Set(seeds).size).toBe(streams.length);
    expect(streamSeed('ABC234', 'card', 1)).toBe(seeds[1]);
    expect(streamSeed('ABC234', 'card', 2)).not.toBe(seeds[1]);
  });

  it('存档写入 V3.2 主种子与流状态', () => {
    const run = newRun('ABC234');
    const raw = serializeRun(run, 123);
    const envelope = JSON.parse(raw) as {
      version: number;
      format: string;
      data: {
        masterSeed: string;
        rngStates: { cardRngState: number; relicRngState: number; eventRngState: number };
      };
    };
    expect(envelope.format).toBe('V3.2');
    expect(envelope.data.masterSeed).toBe('ABC234');
    expect((envelope as { run?: unknown }).run).toBeUndefined();
    expect(envelope.data.rngStates).toEqual({
      cardRngState: 0,
      relicRngState: 0,
      eventRngState: 0,
    });
  });

  it('战斗前快照保留第一回合手牌种子', () => {
    const run = newRun('ABC234');
    const node = availableNodes(run)[0];
    if (!node) throw new Error('no node');
    chooseNode(run, node.id);
    expect(run.phase).toBe('battle');
    const first = serializeRun(run);
    const second = serializeRun(run);
    expect(JSON.parse(first).data.progress.currentEnemyId).toBe(
      JSON.parse(second).data.progress.currentEnemyId,
    );
    const loaded = deserializeRun(first).run;
    expect(loaded.phase).toBe('battle');
    expect(loaded.combat?.turn).toBe(1);
    expect(loaded.combat?.hand.length).toBe(run.combat?.hand.length);
  });
});
