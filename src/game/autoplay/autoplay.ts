/**
 * 第一幕自动游玩（MVP）：从组队开始，用真实规则完整跑一局。
 * 只用于测试与数值观测，不写入正式存档，不修改游戏结果。
 */
import { createRun, availableNodes, chooseNode, currentCombat, settleBattle, chooseReward, allocateExp } from '../run/run';
import type { RunState } from '../run/types';
import { canPlay, playCard, endTurn, resolvePendingDiscard } from '../combat/engine';
import type { PlayOptions } from '../combat/types';
import { chooseEventOption, closeEvent, currentEvent, eventDef, resolveEventCard, resolveEventCharacter, resolveEventRemove } from '../run/events';
import { chooseRestAction, closeRest, resolveRestCard, resolveRestCharacter } from '../run/rest';
import { closeShop } from '../run/shop';
import { content } from '../../content';
import { levelForExp } from '../run/level';
import type { MapNode } from '../run/map';

export interface AutoRunReport {
  seed: number;
  won: boolean;
  layer: number;
  battles: number;
  turns: number;
  cardsPlayed: number;
  backstageMoves: number;
  goldStart: number;
  goldEnd: number;
  deckSize: number;
  relics: number;
  steps: number;
  error?: string;
}

export interface AutoRunOptions {
  seed: number;
  bandId: RunState['bandId'];
  characterIds?: string[];
  maxSteps?: number;
}

function entriesFor(state: ReturnType<typeof currentCombat>, uid: string): PlayOptions {
  const card = state.hand.find((item) => item.uid === uid);
  if (!card) return {};
  const def = content.cards.find((entry) => entry.id === card.cardId);
  if (!def?.cost) return {};
  const others = state.hand.filter((item) => item.uid !== uid).map((item) => item.uid);
  if (def.cost.kind === 'moveHandToBackstage') {
    return { costUids: others.slice(0, def.cost.count) };
  }
  return {};
}

/** 尽量出牌，直到没有可出的牌；返回本次战斗出牌数与后台操作数。 */
function playBattle(state: RunState): { cards: number; backstage: number } {
  const combat = currentCombat(state);
  let cards = 0;
  let backstage = 0;
  let guard = 0;
  while (combat.phase === 'player' && guard++ < 80) {
    if (combat.pendingDiscard > 0) {
      resolvePendingDiscard(combat);
      continue;
    }
    const playable = combat.hand.find((card) => canPlay(combat, card.uid));
    if (!playable) {
      endTurn(combat);
      if ((combat.phase as string) === 'won' || (combat.phase as string) === 'lost') break;
      continue;
    }
    const before = combat.stats.backstageEntered;
    const result = playCard(combat, playable.uid, entriesFor(combat, playable.uid));
    if (!result.ok) {
      // 无法支付或目标不合法：换下一张，避免死循环。
      endTurn(combat);
      if ((combat.phase as string) === 'won' || (combat.phase as string) === 'lost') break;
      continue;
    }
    cards++;
    backstage += Math.max(0, combat.stats.backstageEntered - before);
    if (combat.pendingDiscard > 0) resolvePendingDiscard(combat);
  }
  return { cards, backstage };
}

function chooseNodeFor(state: RunState): MapNode | null {
  const nodes = availableNodes(state);
  if (nodes.length === 0) return null;
  const order = { normal: 0, event: 1, rest: 2, shop: 3, elite: 4, boss: 5 } as const;
  return [...nodes].sort((a, b) => order[a.kind] - order[b.kind])[0] ?? null;
}

function handleReward(state: RunState): string | undefined {
  let expGuard = 0;
  while (state.expPool > 0 && expGuard++ < 40) {
    const target = state.characterIds.find((id) => (state.charExp[id] ?? 0) < 6 && levelForExp(state.charExp[id] ?? 0) < 3);
    if (!target) break;
    const result = allocateExp(state, target, 1);
    if (!result.ok) return result.error;
  }
  chooseReward(state, state.rewardOptions[0] ?? null);
  return undefined;
}

function handleEvent(state: RunState): string | undefined {
  let guard = 0;
  while (state.phase === 'event' && guard++ < 20) {
    const ev = currentEvent(state);
    if (!ev) return '事件状态缺失';
    const def = eventDef(ev.defId);
    if (!def) return '事件定义缺失';
    if (ev.stage === 'choice') {
      const option = def.options.find((entry) => !entry.cost || entry.cost <= state.gold) ?? def.options[0];
      if (!option) return '事件没有可选项';
      const result = chooseEventOption(state, option.id);
      if (!result.ok) return result.error;
    } else if (ev.stage === 'pickCard') {
      const cardId = ev.cardChoices[0];
      if (!cardId) return '事件没有可选卡牌';
      const result = resolveEventCard(state, cardId);
      if (!result.ok) return result.error;
    } else if (ev.stage === 'pickCharacter') {
      const charId = state.characterIds[0];
      if (!charId) return '没有角色';
      const result = resolveEventCharacter(state, charId);
      if (!result.ok) return result.error;
    } else if (ev.stage === 'pickRemove') {
      const card = state.deck[0];
      if (!card) return '卡组为空';
      const result = resolveEventRemove(state, card.uid);
      if (!result.ok) return result.error;
    } else if (ev.stage === 'result') {
      closeEvent(state);
    }
  }
  return undefined;
}

function handleRest(state: RunState): string | undefined {
  if (chooseRestAction(state, 'train').ok) {
    resolveRestCharacter(state, state.characterIds[0] ?? '');
  } else if (chooseRestAction(state, 'upgrade').ok) {
    const card = state.deck.find((entry) => !entry.upgraded);
    if (card) resolveRestCard(state, card.uid);
  }
  closeRest(state);
  return undefined;
}

export function runAutoAct1(options: AutoRunOptions): AutoRunReport {
  const state = createRun({ seed: options.seed, bandId: options.bandId, characterIds: options.characterIds });
  const report: AutoRunReport = {
    seed: options.seed,
    won: false,
    layer: 0,
    battles: 0,
    turns: 0,
    cardsPlayed: 0,
    backstageMoves: 0,
    goldStart: state.gold,
    goldEnd: 0,
    deckSize: 0,
    relics: 0,
    steps: 0,
  };
  const maxSteps = options.maxSteps ?? 400;

  try {
    while (state.phase !== 'won' && state.phase !== 'lost' && report.steps < maxSteps) {
      report.steps++;
      if (state.phase === 'map') {
        const node = chooseNodeFor(state);
        if (!node) throw new Error('路线没有可前往节点');
        const result = chooseNode(state, node.id);
        if (!result.ok) throw new Error(result.error ?? '无法前往节点');
      } else if (state.phase === 'battle') {
        report.battles++;
        const combat = currentCombat(state);
        const stats = playBattle(state);
        report.cardsPlayed += stats.cards;
        report.backstageMoves += stats.backstage;
        report.turns += combat.turn;
        settleBattle(state);
      } else if (state.phase === 'reward') {
        const error = handleReward(state);
        if (error) throw new Error(error);
      } else if (state.phase === 'event') {
        const error = handleEvent(state);
        if (error) throw new Error(error);
      } else if (state.phase === 'rest') {
        handleRest(state);
      } else if (state.phase === 'shop') {
        closeShop(state);
      } else {
        throw new Error(`未知阶段：${state.phase}`);
      }
    }
  } catch (error) {
    report.error = error instanceof Error ? error.message : String(error);
  }

  report.won = state.phase === 'won';
  report.layer = state.layer;
  report.goldEnd = state.gold;
  report.deckSize = state.deck.length;
  report.relics = state.relics.length;
  if (!report.won && !report.error && report.steps >= maxSteps) report.error = '达到最大步数仍未结束';
  return report;
}

/** 批量运行并汇总。 */
export function runAutoAct1Batch(seeds: number[], bandId: RunState['bandId'], characterIds?: string[]): {
  reports: AutoRunReport[];
  wins: number;
  errors: number;
} {
  const reports = seeds.map((seed) => runAutoAct1({ seed, bandId, characterIds }));
  return {
    reports,
    wins: reports.filter((report) => report.won).length,
    errors: reports.filter((report) => report.error && !report.won).length,
  };
}

export type { RunState };
