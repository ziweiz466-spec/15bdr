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
  upgradableCards,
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
  it('开局在路线图：10 张卡组、0 金币、单一起点', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    expect(run.phase).toBe('map');
    expect(run.layer).toBe(-1);
    expect(run.deckCardIds).toHaveLength(10);
    expect(run.gold).toBe(0);
    expect(run.relics).toEqual([]);
    expect(availableNodes(run)).toHaveLength(1);
    expect(run.map).toHaveLength(10);
    expect(run.map[9]?.[0]?.kind).toBe('boss');
  });

  it('选择节点后进入战斗，敌人来自该节点', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    const node = availableNodes(run)[0] as NonNullable<ReturnType<typeof availableNodes>[number]>;
    chooseNode(run, node.id);
    expect(run.phase).toBe('battle');
    expect(run.layer).toBe(0);
    expect(currentCombat(run).enemyId).toBe(node.enemyId);
  });

  it('胜利后进入奖励：金币、经验、三选一候选', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    startFirst(run);
    forceWin(run);
    expect(run.phase).toBe('reward');
    expect(run.gold).toBe(50);
    expect(run.expPool).toBe(1);
    expect(run.rewardOptions).toHaveLength(3);
    expect(new Set(run.rewardOptions).size).toBe(3);
    expect(run.rewardOptions.every((id) => content.cards.find((c) => c.id === id)?.rewardPool === 'common')).toBe(true);
  });

  it('选牌后回到路线图，卡组增加一张', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    startFirst(run);
    forceWin(run);
    const picked = run.rewardOptions[0] as string;
    chooseReward(run, picked);
    expect(run.phase).toBe('map');
    expect(run.layer).toBe(0);
    expect(run.deckCardIds).toHaveLength(11);
    expect(run.deckCardIds.at(-1)).toBe(picked);
    expect(availableNodes(run)).toHaveLength(2);
  });

  it('精英胜利：奖励来自罕见池并获得遗物', () => {
    const run = createRun({ seed: 7, bandId: 'b1' });
    startFirst(run);
    const byId = new Map(run.map.flat().map((node) => [node.id, node]));
    for (let guard = 0; guard < 10; guard++) {
      if (run.phase === 'battle' && currentNode(run)?.kind === 'elite') break;
      if (run.phase === 'battle') {
        forceWin(run);
        continue;
      }
      if (run.phase === 'reward') {
        chooseReward(run, null);
        continue;
      }
      if (run.phase !== 'map') throw new Error(`unexpected phase ${run.phase}`);
      const nodes = availableNodes(run);
      const elite = nodes.find((node) => node.kind === 'elite');
      const approach = nodes.find((node) =>
        node.next.some((id) => byId.get(id)?.kind === 'elite'),
      );
      const next = elite ?? approach ?? nodes[0];
      if (!next) throw new Error('没有可走节点');
      expect(chooseNode(run, next.id).ok).toBe(true);
      settleSpecial(run);
    }
    expect(currentNode(run)?.kind).toBe('elite');
    forceWin(run);
    expect(run.phase).toBe('reward');
    expect(run.rewardOptions.every((id) => content.cards.find((c) => c.id === id)?.rewardPool === 'rare')).toBe(true);
    claimRelic(run, true);
    expect(run.relics).toHaveLength(1);
    expect(run.lastRelic).toBe(run.relics[0]);
  });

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
