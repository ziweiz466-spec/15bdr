import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import {
  allocateExp,
  availableNodes,
  chooseNode,
  chooseReward,
  claimRelic,
  createRun,
  currentCombat,
  currentNode,
  expToNextLevel,
  levelForExp,
  runEndTurn,
  settleBattle,
} from '../src/game/run/run';
import { generateMap } from '../src/game/run/map';
import {
  chooseEventOption,
  closeEvent,
  currentEvent,
  resolveEventCard,
  resolveEventCharacter,
  resolveEventRemove,
  eventDef,
} from '../src/game/run/events';
import { closeShop } from '../src/game/run/shop';
import {
  chooseRestAction,
  closeRest,
  resolveRestCard,
  resolveRestCharacter,
} from '../src/game/run/rest';

/** 事件/休整必须走完才能继续路线；测试统一选第一个可完成的分支。 */
function settleSpecial(run: ReturnType<typeof createRun>): void {
  if (run.phase === 'event') {
    const ev = currentEvent(run);
    const def = ev ? eventDef(ev.defId) : undefined;
    const option = def?.options[0];
    if (option) chooseEventOption(run, option.id);
    if (run.event?.stage === 'pickCard') resolveEventCard(run, run.event.cardChoices[0]!);
    if (run.event?.stage === 'pickCharacter') resolveEventCharacter(run, run.characterIds[0]!);
    if (run.event?.stage === 'pickRemove') resolveEventRemove(run, run.deck[0]!.uid);
    closeEvent(run);
  }
  if (run.phase === 'shop') {
    closeShop(run);
  }
  if (run.phase === 'rest') {
    chooseRestAction(run, 'train');
    resolveRestCharacter(run, run.characterIds[0]!);
    closeRest(run);
  }
}

/** 选一个普通/精英/Boss 节点（跳过事件与休整）。 */
function chooseBattle(run: ReturnType<typeof createRun>, kind?: string): void {
  for (let guard = 0; guard < 12; guard++) {
    const node = availableNodes(run).find((item) =>
      kind ? item.kind === kind : item.kind !== 'event' && item.kind !== 'rest' && item.kind !== 'shop',
    );
    if (node) {
      expect(chooseNode(run, node.id).ok).toBe(true);
      return;
    }
    const special = availableNodes(run)[0];
    if (!special) throw new Error('没有可走节点');
    chooseNode(run, special.id);
    settleSpecial(run);
  }
  throw new Error('找不到战斗节点');
}

function forceWin(run: ReturnType<typeof createRun>): void {
  currentCombat(run).scoreCard = 99999;
  runEndTurn(run);
}

function startFirst(run: ReturnType<typeof createRun>): void {
  const node = availableNodes(run)[0];
  if (!node) throw new Error('没有可走节点');
  expect(chooseNode(run, node.id).ok).toBe(true);
}

describe('单局路线图流程', () => {

  it('打到 Boss 并通关，金币与遗物累计', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    for (let i = 0; i < 24 && run.phase !== 'won' && run.phase !== 'lost'; i++) {
      if (run.phase === 'map') {
        const node = availableNodes(run)[0];
        if (!node) break;
        chooseNode(run, node.id);
        settleSpecial(run);
      }
      if (run.phase === 'battle') forceWin(run);
      if (run.phase === 'reward') chooseReward(run, null);
    }
    expect(run.phase).toBe('won');
    expect(run.gold).toBeGreaterThan(0);
    expect(run.relics.length).toBeGreaterThanOrEqual(1);
  });

  it('记录已走路线，供地图绘制金色轨迹', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    expect(run.visitedPath).toEqual([]);
    const node = availableNodes(run)[0]!;
    expect(chooseNode(run, node.id).ok).toBe(true);
    expect(run.visitedPath).toEqual([node.id]);
  });

  it('同种子的路线图与奖励候选可复现', () => {
    const a = createRun({ seed: 42, bandId: 'b2' });
    const b = createRun({ seed: 42, bandId: 'b2' });
    expect(generateMap(42)).toEqual(generateMap(42));
    startFirst(a);
    startFirst(b);
    forceWin(a);
    forceWin(b);
    expect(a.rewardOptions).toEqual(b.rewardOptions);
  });

  it('非胜利状态调用 settleBattle 不改变奖励', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    startFirst(run);
    settleBattle(run);
    expect(run.phase).toBe('battle');
    expect(run.gold).toBe(0);
  });

  it('经验分配：消耗经验池、达到阈值后升级并带入下一场', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    startFirst(run);
    forceWin(run);
    const band = content.bands.find((item) => item.id === 'b1');
    const charId = band?.characterIds[0] as string;
    expect(run.expPool).toBe(1);

    expect(allocateExp(run, charId, 1).ok).toBe(true);
    expect(run.expPool).toBe(0);
    expect(run.charExp[charId]).toBe(1);
    expect(run.levels[charId] ?? 0).toBe(1);
    expect(allocateExp(run, charId, 1).ok).toBe(false);

    run.expPool = 3;
    expect(allocateExp(run, charId, 1).ok).toBe(true);
    expect(run.charExp[charId]).toBe(2);
    expect(run.levels[charId]).toBe(1);
    expect(levelForExp(2)).toBe(1);
    expect(expToNextLevel(2)).toBe(1);

    chooseReward(run, null);
    chooseBattle(run);
    expect(currentCombat(run).levels[charId]).toBe(1);
  });

  it('经验可在路线图界面分配，上限 Lv3，拒绝非本队角色', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    startFirst(run);
    forceWin(run);
    chooseReward(run, null);
    const charId = content.bands.find((item) => item.id === 'b1')?.characterIds[0] as string;
    run.expPool = 20;
    expect(allocateExp(run, charId, 6).ok).toBe(true);
    expect(run.levels[charId]).toBe(3);
    expect(allocateExp(run, charId, 1).ok).toBe(false);
    expect(allocateExp(run, 'char-b2-a', 1).ok).toBe(false);
  });
});
