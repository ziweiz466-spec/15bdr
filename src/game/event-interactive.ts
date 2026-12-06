/**
 * D-025 交互式事件小游戏（翻牌赌局 / 3拍节奏校准 / 禁断旋钮）与工艺附魔纯逻辑
 * 严禁依赖 DOM 或浏览器 API；所有操作自动落盘存档支持 SL。
 */
import { CARD_BY_ID, PHASE1_CARDS, RELIC_BY_ID } from '../content/catalog';
import type { CardCraftKind, EventDef } from '../content/types';
import { buildDynamicEventChoices, resolveChainOrDynamicChoice } from './event-chains';
import { getGeneralRewardPool } from './reward-pool';
import { recordHistoryNote } from './run-history';
import type { RunController } from './run-state';
import type { EventPayload, FlipTileKind, RunState } from './run-types';

const CRAFT_LABELS: Readonly<Record<CardCraftKind, string>> = {
  foil: '闪膜',
  emboss: '浮雕',
  holo: '全息',
  full_art: '出框',
};

export function getCraftLabel(craft: CardCraftKind): string {
  return CRAFT_LABELS[craft] ?? craft;
}

export function applyCraftToRandomDeckCard(
  run: RunController,
  craft: CardCraftKind,
  payload: EventPayload,
): boolean {
  const candidates = run.state.deck.filter((c) => !c.craft);
  const pool = candidates.length > 0 ? candidates : run.state.deck;
  if (pool.length === 0) return false;
  const picked = run.rng.stream('event').pick(pool);
  picked.craft = craft;
  const cardName = CARD_BY_ID.get(picked.defId)?.name ?? picked.defId;
  const line = `卡牌【${cardName}】获得「${getCraftLabel(craft)}」工艺`;
  payload.resultLines.push(line);
  recordHistoryNote(run.state, line, 'event');
  return true;
}

export type EventPackGrantHook = (run: RunController, tier: 'common' | 'select' | 'master', payload: EventPayload) => void;
let registeredPackGrantHook: EventPackGrantHook | null = null;

export function registerEventPackGrantHook(hook: EventPackGrantHook): void {
  registeredPackGrantHook = hook;
}

export function grantEventPackOrFallback(
  run: RunController,
  tier: 'common' | 'select' | 'master',
  payload: EventPayload,
): void {
  if (registeredPackGrantHook) {
    registeredPackGrantHook(run, tier, payload);
    return;
  }
  const rng = run.rng.stream('event');
  const general = getGeneralRewardPool(PHASE1_CARDS);
  const filtered =
    tier === 'master'
      ? general.filter((c) => c.rarity === 'rare')
      : tier === 'select'
        ? general.filter((c) => c.rarity !== 'common')
        : general;
  const card = rng.pick(filtered.length > 0 ? filtered : general);
  run.addCardToDeck(card.id, { origin: 'event', acquiredFloor: run.state.floor });
  payload.addedCardIds.push(card.id);
  const label = tier === 'master' ? '黑金典藏包' : tier === 'select' ? '精选巡演包' : '普通演出包';
  payload.resultLines.push(`拆开${label}：获得卡牌【${card.name}】`);
}

export function addNextBattleNervous(state: RunState, stacks: number, payload: EventPayload): void {
  state.eventFlags = state.eventFlags ?? {};
  const prev = Number(state.eventFlags.nextBattleNervous ?? 0);
  state.eventFlags.nextBattleNervous = prev + stacks;
  payload.resultLines.push(`下场战斗开场后台将多出 ${stacks} 层「紧张」`);
}

export function initSpecialEventPayload(run: RunController, def: EventDef, payload: EventPayload): void {
  const rng = run.rng.stream('event');
  if (def.kind === 'minigame_flip') {
    const tiles = rng.shuffle<FlipTileKind>(['gold_35', 'craft_random', 'pack_common', 'noise', 'noise']);
    payload.minigame = {
      kind: 'flip',
      tiles,
      revealed: [false, false, false, false, false],
      noiseHits: 0,
      busted: false,
      cashedOut: false,
    };
  } else if (def.kind === 'minigame_rhythm') {
    payload.minigame = { kind: 'rhythm', started: false, completed: false, hits: 0 };
  } else if (def.kind === 'minigame_knob') {
    payload.minigame = { kind: 'knob', stage: 0, exploded: false, stopped: false };
  } else {
    const dyn = buildDynamicEventChoices(run, def);
    if (dyn) payload.dynamicChoices = dyn;
  }
}

export function flipMinigameTile(run: RunController, index: number): { ok: boolean; reason?: string; payload?: EventPayload } {
  const payload = run.state.currentRoom?.event;
  if (!payload || payload.minigame?.kind !== 'flip' || payload.resolved) {
    return { ok: false, reason: '当前不在翻牌小游戏中' };
  }
  const mg = payload.minigame;
  if (index < 0 || index >= mg.tiles.length || mg.revealed[index]) {
    return { ok: false, reason: '该牌已翻开或位置无效' };
  }
  mg.revealed[index] = true;
  if (mg.tiles[index] === 'noise') {
    mg.noiseHits += 1;
    if (mg.noiseHits >= 2) {
      mg.busted = true;
      payload.chosenId = 'flip_busted';
      run.addCardToDeck('gray_scratched_disc', { origin: 'event', acquiredFloor: run.state.floor });
      payload.addedCardIds.push('gray_scratched_disc');
      payload.resultLines.push('翻出第 2 张冷场杂音！累积奖品清空，强塞 1 张【划伤唱片】');
      payload.resolved = true;
      recordHistoryNote(run.state, '翻牌赌局炸局：获得【划伤唱片】', 'event');
    }
  } else if (mg.tiles.every((t, i) => t === 'noise' || mg.revealed[i])) {
    return cashOutFlipMinigame(run);
  }
  run.saveCheckpoint('EVENT_FLIP_TILE');
  return { ok: true, payload };
}

export function cashOutFlipMinigame(run: RunController): { ok: boolean; reason?: string; payload?: EventPayload } {
  const payload = run.state.currentRoom?.event;
  if (!payload || payload.minigame?.kind !== 'flip' || payload.resolved) {
    return { ok: false, reason: '当前无法收手结算' };
  }
  const mg = payload.minigame;
  mg.cashedOut = true;
  payload.chosenId = 'flip_cashout';
  let gainedAny = false;
  mg.tiles.forEach((tile, i) => {
    if (!mg.revealed[i] || tile === 'noise') return;
    gainedAny = true;
    if (tile === 'gold_35') {
      run.addGold(35);
      payload.goldDelta += 35;
      payload.resultLines.push('带走 +35 金币');
    } else if (tile === 'craft_random') {
      applyCraftToRandomDeckCard(run, 'foil', payload);
    } else if (tile === 'pack_common') {
      grantEventPackOrFallback(run, 'common', payload);
    }
  });
  if (!gainedAny) payload.resultLines.push('谨慎收手离开，全身而退');
  payload.resolved = !payload.activePack;
  recordHistoryNote(run.state, '翻牌赌局见好就收', 'event');
  run.saveCheckpoint('EVENT_FLIP_CASHOUT');
  return { ok: true, payload };
}

export function resolveRhythmMinigame(
  run: RunController,
  hits: number,
  leaveDirectly = false,
): { ok: boolean; reason?: string; payload?: EventPayload } {
  const payload = run.state.currentRoom?.event;
  if (!payload || payload.minigame?.kind !== 'rhythm' || payload.resolved) {
    return { ok: false, reason: '当前不在节拍校准小游戏中' };
  }
  const mg = payload.minigame;
  mg.started = true;
  mg.completed = true;
  mg.hits = Math.max(0, Math.min(3, Math.floor(hits)));
  payload.chosenId = leaveDirectly ? 'rhythm_leave' : `rhythm_hits_${mg.hits}`;

  if (leaveDirectly) {
    run.addGold(15);
    payload.goldDelta += 15;
    payload.resultLines.push('婉拒试音，领走 +15 金币车马费');
    payload.resolved = true;
  } else if (mg.hits >= 3) {
    payload.resultLines.push('3/3 完美校准！请选择 1 张卡贴高阶工艺（全息/出框），并获赠 1 个精选巡演包');
    payload.pendingCraftPool = ['holo', 'full_art'];
    grantEventPackOrFallback(run, 'select', payload);
    payload.resolved = false;
  } else if (mg.hits === 2) {
    run.addGold(25);
    payload.goldDelta += 25;
    payload.resultLines.push('2/3 精准命中！获得 +25 金币与 1 个普通演出包');
    grantEventPackOrFallback(run, 'common', payload);
    payload.resolved = !payload.activePack;
  } else {
    run.addGold(15);
    payload.goldDelta += 15;
    payload.resultLines.push(`${mg.hits}/3 拍手忙脚乱，仅得 +15 金币`);
    addNextBattleNervous(run.state, 1, payload);
    payload.resolved = true;
  }
  recordHistoryNote(run.state, `节拍校准结算（${leaveDirectly ? '离开' : `${mg.hits}/3`}）`, 'event');
  run.saveCheckpoint('EVENT_RHYTHM_RESOLVE');
  return { ok: true, payload };
}

export function turnKnobMinigame(run: RunController): { ok: boolean; reason?: string; payload?: EventPayload } {
  const payload = run.state.currentRoom?.event;
  if (!payload || payload.minigame?.kind !== 'knob' || payload.resolved) {
    return { ok: false, reason: '当前无法拧动旋钮' };
  }
  const mg = payload.minigame;
  if (mg.exploded || mg.stopped || mg.stage >= 3) return { ok: false, reason: '旋钮事件已结束' };
  const chance = [0.85, 0.65, 0.4][mg.stage]!;
  if (run.rng.stream('event').next() >= chance) {
    mg.exploded = true;
    payload.chosenId = `knob_exploded_${mg.stage + 1}`;
    run.addCardToDeck('curse_high_pitch', { origin: 'event', acquiredFloor: run.state.floor });
    payload.addedCardIds.push('curse_high_pitch');
    payload.resultLines.push(`第 ${mg.stage + 1} 档过载爆管！强塞永久诅咒【高音啸叫】`);
    payload.resolved = !payload.pendingCraftPool;
    recordHistoryNote(run.state, `禁断旋钮第 ${mg.stage + 1} 档拧爆：获得【高音啸叫】`, 'event');
  } else {
    mg.stage = (mg.stage + 1) as 1 | 2 | 3;
    if (mg.stage === 1) {
      applyCraftToRandomDeckCard(run, run.rng.stream('event').next() < 0.5 ? 'emboss' : 'foil', payload);
      payload.resultLines.push('第 1 档超频成功！（可收手或继续拧向第 2 档 65%）');
    } else if (mg.stage === 2) {
      run.addGold(45);
      payload.goldDelta += 45;
      applyCraftToRandomDeckCard(run, 'holo', payload);
      payload.resultLines.push('第 2 档超频成功！获得 +45 金币与「全息」工艺（可收手或冲刺第 3 档 40%）');
    } else {
      run.addRelic('relic_modded_distortion');
      payload.addedRelicIds.push('relic_modded_distortion');
      const rName = RELIC_BY_ID.get('relic_modded_distortion')?.name ?? '过载改装失真器';
      payload.resultLines.push(`第 3 档极限成功！夺得专属遗物【${rName}】！`);
      payload.chosenId = 'knob_stage_3';
      mg.stopped = true;
      payload.resolved = true;
      recordHistoryNote(run.state, `禁断旋钮全通：获得【${rName}】`, 'event');
    }
  }
  run.saveCheckpoint('EVENT_KNOB_TURN');
  return { ok: true, payload };
}

export function stopKnobMinigame(run: RunController): { ok: boolean; reason?: string; payload?: EventPayload } {
  const payload = run.state.currentRoom?.event;
  if (!payload || payload.minigame?.kind !== 'knob' || payload.resolved) return { ok: false, reason: '当前无法收手' };
  payload.minigame.stopped = true;
  payload.chosenId = `knob_stop_${payload.minigame.stage}`;
  if (payload.resultLines.length === 0) payload.resultLines.push('谨慎离开废弃器材室，安然无恙');
  payload.resolved = true;
  run.saveCheckpoint('EVENT_KNOB_STOP');
  return { ok: true, payload };
}

export function applyCraftAtEvent(run: RunController, deckIndex: number): { ok: boolean; reason?: string } {
  const payload = run.state.currentRoom?.event;
  if (!payload || !payload.pendingCraftPool || payload.pendingCraftPool.length === 0) {
    return { ok: false, reason: '当前没有待贴膜的工艺奖励' };
  }
  const card = run.state.deck[deckIndex];
  if (!card) return { ok: false, reason: '无效的卡牌位置' };
  const craft = run.rng.stream('event').pick(payload.pendingCraftPool);
  card.craft = craft;
  const name = CARD_BY_ID.get(card.defId)?.name ?? card.defId;
  const line = `为【${name}】贴上了「${getCraftLabel(craft)}」工艺`;
  payload.resultLines.push(line);
  recordHistoryNote(run.state, line, 'event');
  payload.pendingCraftPool = undefined;
  payload.resolved = payload.pendingRemoveCount <= 0 && !payload.activePack;
  run.saveCheckpoint('EVENT_APPLY_CRAFT');
  return { ok: true };
}

export function resolveDynamicEventChoice(run: RunController, payload: EventPayload, choiceId: string): boolean {
  return resolveChainOrDynamicChoice(run, payload, choiceId, {
    grantPack: grantEventPackOrFallback,
    addNervous: (r, stacks, p) => addNextBattleNervous(r.state, stacks, p),
  });
}
