/**
 * 第一幕自动游玩（MVP）：从组队开始，用真实规则完整跑一局。
 * 只用于测试与数值观测，不写入正式存档，不修改游戏结果。
 */
import { createRun, availableNodes, chooseNode, currentCombat, settleBattle, chooseReward, allocateExp, claimRelic, chooseLv2Card, chooseLv3Option } from '../run/run';
import type { RunState } from '../run/types';
import { createCombat, canPlay, playCard, endTurn, resolvePendingDiscard, resolvePendingRecover, resolvePendingMove } from '../combat/engine';
import type { CombatState, PlayOptions } from '../combat/types';
import { chooseEventOption, closeEvent, currentEvent, eventDef, resolveEventCard, resolveEventCharacter, resolveEventRemove } from '../run/events';
import { chooseRestAction, closeRest, resolveRestCard, resolveRestCharacter } from '../run/rest';
import { buyItem, closeShop } from '../run/shop';
import { content } from '../../content';
import { levelForExp } from '../run/level';
import { createRng } from '../../core/rng';
import type { MapNode } from '../run/map';
import type { CardDef, Condition, Color } from '../data/types';

export type AutoPolicy = 'random' | 'greedy' | 'conservative' | 'planner';

export interface AutoBattleRecord {
  enemyId: string;
  layer: number;
  won: boolean;
  score: number;
  target: number;
  turns: number;
}

export interface AutoDecision {
  turn: number;
  cardId: string;
  value: number;
  candidates: number;
}


export interface AutoRunReport {
  seed: number;
  policy: AutoPolicy;
  won: boolean;
  layer: number;
  battles: number;
  turns: number;
  cardsPlayed: number;
  backstageMoves: number;
  goldStart: number;
  goldEnd: number;
  deckSize: number;
  levelSum: number;
  deckPower: number;
  relics: number;
  shopVisits: number;
  shopEntryGold: number;
  purchases: number;
  finalScore: number;
  targetScore: number;
  steps: number;
  conditionStats?: Record<string, { total: number; met: number }>;
  decisions?: AutoDecision[];
  battleRecords?: AutoBattleRecord[];
  error?: string;
}

export interface AutoRunOptions {
  seed: number;
  bandId: RunState['bandId'];
  characterIds?: string[];
  policy?: AutoPolicy;
  maxSteps?: number;
  /** 场景模拟用：把起始卡组一张基础演奏替换成指定卡。 */
  injectCardId?: string;
  /** 自动把开局 1 点排练点给 1 号位角色。 */
  autoTrain?: boolean;
}

/** 简单估值：越能直接转化为本回合得分越优先。 */
function effectWorth(effect: CardDef['effects'][number], pool: number): number {
  if (effect.kind === 'score') return effect.amount;
  if (effect.kind === 'baseMult') return effect.amount * Math.max(30, pool);
  if (effect.kind === 'mult') return (effect.amount - 1) * Math.max(24, pool * 0.8);
  if (effect.kind === 'draw') return effect.count * 4;
  if (effect.kind === 'discard') return -effect.count * 1.5;
  if (effect.kind === 'moveToBackstage') return effect.count * 3;
  if (effect.kind === 'releaseBackstage') return effect.count * 2.2;
  if (effect.kind === 'recoverFromDiscard') return effect.count * 2.6;
  if (effect.kind === 'scorePerBackstage') return Math.min(effect.cap ?? 99, effect.amount * 2);
  if (effect.kind === 'nextCardScore') return effect.amount * 0.85;
  if (effect.kind === 'nextCardBaseMult') return effect.amount * Math.max(30, pool) * 0.8;
  if (effect.kind === 'nextCardMult') return Math.max(0, (effect.factor - 1) * Math.max(24, pool * 0.8) * 0.8);
  return 0;
}

function cardValue(def: CardDef, pool = 40): number {
  let value = 0;
  for (const effect of def.effects) value += effectWorth(effect, pool);
  if (def.equip) {
    let perTurn = 0;
    for (const effect of def.equip.effects) perTurn += effectWorth(effect, pool);
    value += perTurn * (def.equip.trigger === 'backstageLeft' ? 1.2 : 2.4);
  }
  if (def.retain) value += 1.2;
  if (def.cost?.kind === 'moveHandToBackstage') value -= 2 * def.cost.count;
  if (def.cost?.kind === 'discardBackstage') value -= 2 * def.cost.count;
  return value;
}

function conditionMet(state: ReturnType<typeof currentCombat>, condition: Condition): boolean {
  switch (condition.kind) {
    case 'cardsPlayedAtLeast': return state.stats.cardsPlayed >= condition.count;
    case 'colorPlayed': return (state.stats.colorCount[condition.color] ?? 0) > 0;
    case 'colorPlayedAtLeast': return (state.stats.colorCount[condition.color] ?? 0) >= condition.count;
    case 'colorsPlayedAtLeast': return new Set(state.stats.colors).size >= condition.count;
    case 'backstageEnteredAtLeast': return state.stats.backstageEntered >= condition.count;
    case 'backstageLeftAtLeast': return state.stats.backstageLeft >= condition.count;
    case 'handAtLeast': return state.hand.length >= condition.count;
    case 'handAtMost': return state.hand.length <= condition.count;
    case 'backstageAtLeast': return state.backstage.length >= condition.count;
    case 'backstageHasAllColors': {
      const colors = new Set(state.backstage.map((item) => content.cards.find((card) => card.id === item.cardId)?.color));
      return colors.has('red') && colors.has('yellow') && colors.has('blue');
    }
    case 'backstageTopColor': {
      const top = state.backstage[state.backstage.length - 1];
      return Boolean(top && content.cards.find((card) => card.id === top.cardId)?.color === condition.color);
    }
    case 'drewAtLeast': return state.stats.drawn >= condition.count;
    case 'movedToBackstageThisPlay': return false;
    case 'releasedThisPlay': return false;
    case 'not': return !conditionMet(state, condition.of);
    case 'all': return condition.of.every((item) => conditionMet(state, item));
    case 'any': return condition.of.some((item) => conditionMet(state, item));
    default: return false;
  }
}

function unmetConditions(state: ReturnType<typeof currentCombat>, def: CardDef): Condition[] {
  return def.effects.flatMap((effect) => (effect.when && !conditionMet(state, effect.when) ? [effect.when] : []));
}

function conditionPenalty(state: ReturnType<typeof currentCombat>, def: CardDef): number {
  let penalty = 0;
  for (const effect of def.effects) {
    if (effect.when && !conditionMet(state, effect.when)) penalty += effectWorth(effect, 40) * 0.55;
  }
  return penalty;
}

/** 组合估值：后台为空且手里有倍率牌时，优先把牌送进后台做铺垫。 */
function comboValue(state: ReturnType<typeof currentCombat>, def: CardDef): number {
  let value = cardValue(def) - conditionPenalty(state, def);
  const needs = state.hand
    .map((item) => content.cards.find((entry) => entry.id === item.cardId))
    .filter((card): card is CardDef => Boolean(card))
    .flatMap((card) => unmetConditions(state, card));
  const needsBackstage = needs.some((condition) =>
    ['backstageAtLeast', 'backstageHasAllColors', 'backstageTopColor', 'backstageEnteredAtLeast'].includes(condition.kind),
  );
  const needsColor = new Set<Color>();
  for (const condition of needs) {
    if (condition.kind === 'colorPlayed' || condition.kind === 'colorPlayedAtLeast') needsColor.add(condition.color);
  }
  if (needsBackstage && (def.effects.some((effect) => effect.kind === 'moveToBackstage') || def.deployToBackstage)) {
    value += 6;
  }
  if (needsColor.has(def.color as Color)) value += 2.5;
  return value;
}

function entriesFor(state: ReturnType<typeof currentCombat>, uid: string): PlayOptions {
  const card = state.hand.find((item) => item.uid === uid);
  if (!card) return {};
  const def = content.cards.find((entry) => entry.id === card.cardId);
  if (!def?.cost) return {};
  const others = state.hand
    .filter((item) => item.uid !== uid)
    .map((item) => ({
      uid: item.uid,
      value: cardValue(content.cards.find((entry) => entry.id === item.cardId)!),
    }))
    .sort((a, b) => a.value - b.value);
  if (def.cost.kind === 'moveHandToBackstage') {
    return { costUids: others.slice(0, def.cost.count).map((item) => item.uid) };
  }
  return {};
}

/** 出牌直到没有值得出的牌；返回本次战斗出牌数与后台操作数。 */
function evaluateCombat(combat: CombatState): number {
  const progress = Math.min(1.5, combat.totalScore / Math.max(1, combat.targetScore));
  const hand = combat.hand.reduce((sum, item) => {
    const def = content.cards.find((entry) => entry.id === item.cardId);
    return sum + (def ? Math.min(12, comboValue(combat, def)) * 0.08 : 0);
  }, 0);
  const mult = combat.baseMultiplier * combat.multipliers.reduce((acc, value) => acc * value, 1);
  const remaining = combat.turnLimit - combat.turn;
  const risk = combat.totalScore >= combat.targetScore ? 15 : remaining <= 1 ? -30 : 0;
  return (
    combat.totalScore +
    progress * 40 +
    combat.scoreCard * 0.6 +
    combat.backstage.length * 1.5 +
    hand +
    mult * 8 +
    risk
  );
}

function simulatePlay(combat: CombatState, uid: string, hiddenInfo = true): CombatState | null {
  const copy = structuredClone(combat) as CombatState;
  if (hiddenInfo) {
    const rng = createRng((copy.rng.s ^ uid.length * 2654435761) >>> 0);
    copy.drawPile = rng.shuffle(copy.drawPile);
    copy.discard = rng.shuffle(copy.discard);
  }
  const result = playCard(copy, uid, entriesFor(copy, uid));
  if (!result.ok) return null;
  for (let guard = 0; guard < 8; guard++) {
    if (copy.pendingRecover > 0 && copy.discard.length > 0) {
      resolvePendingRecover(copy, copy.discard[0]!.uid);
      continue;
    }
    if (copy.pendingMove > 0 && copy.hand.length > 0 && copy.backstage.length < copy.backstageCap) {
      resolvePendingMove(copy, copy.hand[0]!.uid);
      continue;
    }
    if (copy.pendingDiscard > 0) {
      resolvePendingDiscard(copy);
      continue;
    }
    break;
  }
  return copy;
}

/** AI-2/3：在当前回合内做有限深度束搜索，返回当前应打出的牌。 */
function searchTurn(combat: CombatState, depth: number): { uid: string | null; value: number; candidates: number } {
  const playable = combat.hand
    .filter((card) => canPlay(combat, card.uid))
    .map((card) => ({ uid: card.uid, value: comboValue(combat, content.cards.find((entry) => entry.id === card.cardId)!) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);
  let bestUid: string | null = null;
  const endState = structuredClone(combat) as CombatState;
  endTurn(endState);
  let bestValue = evaluateCombat(endState);
  for (const candidate of playable) {
    const next = simulatePlay(combat, candidate.uid);
    if (!next) continue;
    let value = evaluateCombat(next);
    if (depth > 1 && next.phase === 'player') {
      value = Math.max(value, searchTurn(next, depth - 1).value);
    }
    if (value > bestValue) {
      bestValue = value;
      bestUid = candidate.uid;
    }
  }
  return { uid: bestUid, value: bestValue, candidates: playable.length };
}

function playBattle(state: RunState, policy: AutoPolicy): { cards: number; backstage: number; conditionStats: Record<string, { total: number; met: number }>; decisions: AutoDecision[] } {
  const combat = currentCombat(state);
  let cards = 0;
  let backstage = 0;
  let guard = 0;
  const decisions: AutoDecision[] = [];
  // 抽牌/弃牌循环可能让手牌不减少；给每回合一个出牌上限，避免自动玩家卡死。
  while (combat.phase === 'player' && guard++ < 60) {
    if (combat.pendingRecover > 0) {
      if (combat.discard.length > 0) resolvePendingRecover(combat, combat.discard[0]!.uid);
      else break;
      continue;
    }
    if (combat.pendingMove > 0) {
      const target = combat.hand[0];
      if (target && combat.backstage.length < combat.backstageCap) {
        resolvePendingMove(combat, target.uid);
        continue;
      }
      endTurn(combat);
      if ((combat.phase as string) === 'won' || (combat.phase as string) === 'lost') break;
      continue;
    }
    if (combat.pendingDiscard > 0) {
      resolvePendingDiscard(combat);
      continue;
    }
    if (policy === 'random') {
      const playable = combat.hand.filter((card) => canPlay(combat, card.uid));
      const roll = (combat.rng.s + combat.turn * 13 + combat.hand.length * 7) % 10;
      if (playable.length === 0 || roll < 2) {
        endTurn(combat);
        if ((combat.phase as string) === 'won' || (combat.phase as string) === 'lost') break;
        continue;
      }
      const chosen = playable[roll % playable.length]!;
      const before = combat.stats.backstageEntered;
      const result = playCard(combat, chosen.uid, entriesFor(combat, chosen.uid));
      for (let guard = 0; guard < 8; guard++) {
        if (combat.pendingRecover > 0 && combat.discard.length > 0) {
          resolvePendingRecover(combat, combat.discard[0]!.uid);
          continue;
        }
        if (combat.pendingMove > 0 && combat.hand.length > 0 && combat.backstage.length < combat.backstageCap) {
          resolvePendingMove(combat, combat.hand[0]!.uid);
          continue;
        }
        if (combat.pendingDiscard > 0) resolvePendingDiscard(combat);
        break;
      }
      if (!result.ok) {
        endTurn(combat);
        if ((combat.phase as string) === 'won' || (combat.phase as string) === 'lost') break;
        continue;
      }
      cards++;
      backstage += Math.max(0, combat.stats.backstageEntered - before);
      continue;
    }

    if (policy === 'planner') {
      const plan = searchTurn(combat, 2);
      const chosen = plan.uid ? combat.hand.find((card) => card.uid === plan.uid) : null;
      if (!chosen || plan.value <= evaluateCombat(combat)) {
        endTurn(combat);
        if ((combat.phase as string) === 'won' || (combat.phase as string) === 'lost') break;
        continue;
      }
      const before = combat.stats.backstageEntered;
      const result = playCard(combat, chosen.uid, entriesFor(combat, chosen.uid));
      for (let guard = 0; guard < 8; guard++) {
        if (combat.pendingRecover > 0 && combat.discard.length > 0) {
          resolvePendingRecover(combat, combat.discard[0]!.uid);
          continue;
        }
        if (combat.pendingMove > 0 && combat.hand.length > 0 && combat.backstage.length < combat.backstageCap) {
          resolvePendingMove(combat, combat.hand[0]!.uid);
          continue;
        }
        if (combat.pendingDiscard > 0) resolvePendingDiscard(combat);
        break;
      }
      if (!result.ok) {
        endTurn(combat);
        if ((combat.phase as string) === 'won' || (combat.phase as string) === 'lost') break;
        continue;
      }
      decisions.push({
        turn: combat.turn,
        cardId: chosen.cardId,
        value: Math.round(plan.value),
        candidates: plan.candidates,
      });
      cards++;
      backstage += Math.max(0, combat.stats.backstageEntered - before);
      continue;
    }
    const candidates = combat.hand
      .filter((card) => canPlay(combat, card.uid))
      .map((card) => ({ card, value: comboValue(combat, content.cards.find((entry) => entry.id === card.cardId)!) }))
      .sort((a, b) => b.value - a.value);
    const best = candidates[0];
    const floor = policy === 'conservative' ? 2 : 0;
    if (!best || best.value < floor) {
      endTurn(combat);
      if ((combat.phase as string) === 'won' || (combat.phase as string) === 'lost') break;
      continue;
    }
    const before = combat.stats.backstageEntered;
    const result = playCard(combat, best.card.uid, entriesFor(combat, best.card.uid));
    while (combat.pendingRecover > 0 && combat.discard.length > 0) {
      resolvePendingRecover(combat, combat.discard[0]!.uid);
    }
    if (!result.ok) {
      endTurn(combat);
      if ((combat.phase as string) === 'won' || (combat.phase as string) === 'lost') break;
      continue;
    }
    cards++;
    backstage += Math.max(0, combat.stats.backstageEntered - before);
    if (combat.pendingDiscard > 0) resolvePendingDiscard(combat);
  }
  if (combat.phase === 'player') endTurn(combat);
  return { cards, backstage, conditionStats: combat.conditionStats ?? {}, decisions };
}

function chooseNodeFor(state: RunState, policy: AutoPolicy): MapNode | null {
  const nodes = availableNodes(state);
  if (nodes.length === 0) return null;
  if (policy === 'random') {
    return nodes[(state.seed + state.layer * 17) % nodes.length] ?? null;
  }
  if (policy === 'conservative') {
    const order = { chest: 0, rest: 1, event: 2, shop: 3, normal: 4, elite: 5, boss: 6 } as const;
    return [...nodes].sort((a, b) => order[a.kind] - order[b.kind])[0] ?? null;
  }
  if (state.layer >= 3) {
    const rest = nodes.find((node) => node.kind === 'rest');
    if (rest) return rest;
  }
  const order = { chest: 0, normal: 1, event: 2, rest: 3, shop: 4, elite: 5, boss: 6 } as const;
  return [...nodes].sort((a, b) => order[a.kind] - order[b.kind])[0] ?? null;
}

function bestRewardCard(state: RunState): string | null {
  const options = state.rewardOptions
    .map((id) => ({ id, def: content.cards.find((card) => card.id === id) }))
    .filter((entry): entry is { id: string; def: CardDef } => Boolean(entry.def))
    .sort((a, b) => cardValue(b.def) - cardValue(a.def));
  return options[0]?.id ?? null;
}

function handleLevelUp(state: RunState): void {
  const pending = state.pendingLevel;
  if (!pending) return;
  const char = content.characters.find((item) => item.id === pending.characterId);
  if (!char) throw new Error('升级角色不存在');
  if (pending.level === 2) {
    const cardId = state.lv2Offer?.[0] ?? char.lv2Cards?.[0];
    if (!cardId) throw new Error('角色缺少 LV2 专属卡');
    if (!chooseLv2Card(state, cardId).ok) throw new Error('选择 LV2 卡失败');
    return;
  }
  const optionId = char.lv3Options?.[0]?.id;
  if (!optionId) throw new Error('角色缺少 LV3 选项');
  if (!chooseLv3Option(state, optionId).ok) throw new Error('选择 LV3 失败');
}

function handleReward(state: RunState, policy: AutoPolicy): string | undefined {
  if (state.pendingRelic) claimRelic(state, true);
  let expGuard = 0;
  while (state.phase === 'reward' && state.expPool > 0 && expGuard++ < 40) {
    const order =
      policy === 'conservative'
        ? [...state.characterIds].sort((a, b) => (state.charExp[b] ?? 0) - (state.charExp[a] ?? 0))
        : state.characterIds;
    const target = order.find((id) => (state.charExp[id] ?? 0) < 6 && levelForExp(state.charExp[id] ?? 0) < 3);
    if (!target) break;
    const result = allocateExp(state, target, 1);
    if (!result.ok) return result.error;
  }
  if (state.phase !== 'reward') return undefined;
  chooseReward(state, bestRewardCard(state));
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
      if (!result.ok) return `${def.id}/${option.id}: ${result.error} (gold=${state.gold})`;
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
      const uid = ev.cardChoices[0];
      if (!uid) return '事件没有可移除卡牌';
      const result = resolveEventRemove(state, uid);
      if (!result.ok) return result.error;
    } else if (ev.stage === 'allocate') {
      let guardAlloc = 0;
      while (state.expPool > 0 && guardAlloc++ < 10) {
        const target = [...state.characterIds]
          .sort((a, b) => (state.charExp[a] ?? 0) - (state.charExp[b] ?? 0))[0];
        if (!target) return '没有可分经验的角色';
        const result = allocateExp(state, target, 1);
        if (!result.ok) return result.error;
      }
      ev.stage = 'result';
    } else if (ev.stage === 'result') {
      closeEvent(state);
    }
  }
  return undefined;
}

function handleRest(state: RunState): string | undefined {
  if (chooseRestAction(state, 'train').ok) {
    resolveRestCharacter(state, state.characterIds[0] ?? '');
  } else if (chooseRestAction(state, 'remove').ok) {
    const card = state.deck[state.deck.length - 1];
    if (card) resolveRestCard(state, card.uid);
  }
  closeRest(state);
  return undefined;
}

function handleShop(state: RunState, report: AutoRunReport): void {
  report.shopVisits++;
  report.shopEntryGold += state.gold;
  if (state.shop) {
    for (const item of [...state.shop.items]) {
      if (item.sold || state.gold < item.price) continue;
      if (buyItem(state, item.id).ok) report.purchases++;
      if (report.purchases > 0) break;
    }
  }
  closeShop(state);
}

export function runAutoAct1(options: AutoRunOptions): AutoRunReport {
  const policy = options.policy ?? 'greedy';
  const state = createRun({ seed: options.seed, bandId: options.bandId, characterIds: options.characterIds });
  if (options.injectCardId) {
    const slot =
      state.deck.find((card) => card.cardId === 'card-basic-play' && !card.upgraded) ??
      state.deck[state.deck.length - 1];
    if (slot) {
      slot.cardId = options.injectCardId;
      slot.upgraded = false;
      state.deckCardIds = state.deck.map((card) => card.cardId);
    }
  }
  const trainer = state.characterIds[0];
  if (options.autoTrain && trainer) allocateExp(state, trainer, 1);
  const report: AutoRunReport = {
    seed: options.seed,
    policy,
    won: false,
    layer: 0,
    battles: 0,
    turns: 0,
    cardsPlayed: 0,
    backstageMoves: 0,
    goldStart: state.gold,
    goldEnd: 0,
    deckSize: 0,
    levelSum: 0,
    deckPower: 0,
    relics: 0,
    shopVisits: 0,
    shopEntryGold: 0,
    purchases: 0,
    finalScore: 0,
    targetScore: 0,
    steps: 0,
    battleRecords: [],
  };
  const maxSteps = options.maxSteps ?? 400;

  try {
    while (state.phase !== 'won' && state.phase !== 'lost' && report.steps < maxSteps) {
      report.steps++;
      if (state.phase === 'map') {
        const node = chooseNodeFor(state, policy);
        if (!node) throw new Error('路线没有可前往节点');
        const result = chooseNode(state, node.id);
        if (!result.ok) throw new Error(result.error ?? '无法前往节点');
      } else if (state.phase === 'battle') {
        report.battles++;
        const combat = currentCombat(state);
        const stats = playBattle(state, policy);
        report.cardsPlayed += stats.cards;
        report.backstageMoves += stats.backstage;
        const aggregate = report.conditionStats ?? (report.conditionStats = {});
    if (stats.decisions.length > 0) (report.decisions ??= []).push(...stats.decisions);
        for (const [cardId, item] of Object.entries(stats.conditionStats ?? {})) {
          const entry = aggregate[cardId] ?? { total: 0, met: 0 };
          entry.total += item.total;
          entry.met += item.met;
          aggregate[cardId] = entry;
        }
        report.turns += combat.turn;
        report.battleRecords?.push({
          enemyId: combat.enemyId,
          layer: state.layer,
          won: combat.phase === 'won',
          score: combat.totalScore,
          target: combat.targetScore,
          turns: combat.turn,
        });
        settleBattle(state);
      } else if (state.phase === 'reward') {
        const error = handleReward(state, policy);
        if (error) throw new Error(error);
      } else if (state.phase === 'levelup') {
        handleLevelUp(state);
      } else if (state.phase === 'event') {
        const error = handleEvent(state);
        if (error) throw new Error(error);
      } else if (state.phase === 'rest') {
        handleRest(state);
      } else if (state.phase === 'shop') {
        handleShop(state, report);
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
  report.levelSum = Object.values(state.levels).reduce((sum, level) => sum + level, 0);
  report.deckPower = state.deck.reduce((sum, ref) => sum + cardValue(content.cards.find((card) => card.id === ref.cardId)!), 0);
  report.relics = state.relics.length;
  report.finalScore = state.combat?.totalScore ?? 0;
  report.targetScore = state.combat?.targetScore ?? 0;
  if (!report.won && !report.error && report.steps >= maxSteps) report.error = `达到最大步数仍未结束（phase=${state.phase}, layer=${state.layer}, combat=${state.combat?.phase}/${state.combat?.turn}/${state.combat?.totalScore}, pendingRelic=${state.pendingRelic ?? 'none'}）`;
  return report;
}

/** 批量运行并汇总。 */
export function runAutoAct1Batch(seeds: number[], bandId: RunState['bandId'], policy: AutoPolicy = 'greedy'): {
  reports: AutoRunReport[];
  wins: number;
  errors: number;
} {
  const reports = seeds.map((seed) => runAutoAct1({ seed, bandId, policy }));
  return {
    reports,
    wins: reports.filter((report) => report.won).length,
    errors: reports.filter((report) => report.error).length,
  };
}

export type { RunState };

export interface FixedBattleReport {
  won: boolean;
  score: number;
  target: number;
  turns: number;
  cards: number;
}

/** 固定卡组/固定敌人/固定等级的单场对战，用于隔离敌人强度。 */
export function runFixedBattle(options: {
  enemyId: string;
  seed: number;
  bandId: RunState['bandId'];
  characterIds?: string[];
  levels?: Record<string, number>;
  policy?: AutoPolicy;
}): FixedBattleReport {
  const combat = createCombat({
    seed: options.seed,
    bandId: options.bandId,
    characterIds: options.characterIds,
    enemyId: options.enemyId,
    levels: options.levels ?? {},
  });
  const fake = { combat } as RunState;
  const stats = playBattle(fake, options.policy ?? 'planner');
  return {
    won: combat.phase === 'won',
    score: combat.totalScore,
    target: combat.targetScore,
    turns: combat.turn,
    cards: stats.cards,
  };
}
