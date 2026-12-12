/**
 * V5.0 交互式事件小游戏（翻牌寻宝 / 3 拍节奏校准 / 痛包 4×4 网格）与工艺附魔纯逻辑
 * 严禁依赖 DOM 或浏览器 API；所有操作自动落盘存档支持 SL。
 */
import { CARD_BY_ID, RELIC_BY_ID } from '../content/catalog';
import type { EventDef } from '../content/types';
import { buildDynamicEventChoices, resolveChainOrDynamicChoice } from './event-chains';
import { buildLayer1DynamicChoices } from './event-layer1-choices';
import { resolveLayer1DynamicChoice } from './event-layer1-resolve';
import {
  abandonEventCharPack,
  addNextBattleNervous,
  applyCraftToRandomDeckCard,
  confirmEventPack,
  decideEventPackCard,
  getCraftLabel,
  grantEventCharPack,
  grantEventPackOrFallback,
  isEventPayloadResolved,
  pickEventCharPackMember,
  recycleAllEventPackCards,
} from './event-effects';
import {
  clearItabagObstacle,
  createInitialItabagState,
  placeItabagItem,
  unplaceItabagItem,
  zipItabagAndSettle,
} from './event-itabag';
import {
  cashOutScratchMinigame,
  createInitialRouletteState,
  createInitialScratchState,
  pullRouletteTrigger,
  scratchMinigameTile,
  stopRouletteMinigame,
} from './event-minigames-l2';
import { buildSpecialBattleEventChoices } from './event-special';
import { recordHistoryNote } from './run-history';
import type { RunController } from './run-state';
import type { EventPayload, FlipTileKind } from './run-types';

export {
  abandonEventCharPack,
  addNextBattleNervous,
  applyCraftToRandomDeckCard,
  cashOutScratchMinigame,
  clearItabagObstacle,
  confirmEventPack,
  decideEventPackCard,
  getCraftLabel,
  grantEventCharPack,
  grantEventPackOrFallback,
  isEventPayloadResolved,
  pickEventCharPackMember,
  placeItabagItem,
  pullRouletteTrigger,
  recycleAllEventPackCards,
  scratchMinigameTile,
  stopRouletteMinigame,
  unplaceItabagItem,
  zipItabagAndSettle,
};

export function initSpecialEventPayload(run: RunController, def: EventDef, payload: EventPayload): void {
  const rng = run.rng.stream('event');
  if (def.kind === 'minigame_flip') {
    const tiles = rng.shuffle<FlipTileKind>(['gold_40', 'char_pack_normal', 'craft_random', 'noise', 'noise']);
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
  } else if (def.kind === 'minigame_itabag') {
    payload.minigame = createInitialItabagState(rng);
  } else if (def.kind === 'minigame_scratch') {
    payload.minigame = createInitialScratchState(rng);
  } else if (def.kind === 'minigame_roulette') {
    payload.minigame = createInitialRouletteState(rng);
  } else if (def.kind === 'special_battle') {
    const choices = buildSpecialBattleEventChoices(def, run.state);
    if (choices) payload.dynamicChoices = choices;
  } else {
    const dyn = buildLayer1DynamicChoices(run, def, payload) ?? buildDynamicEventChoices(run, def);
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
      recordHistoryNote(run.state, '翻牌寻宝炸局：获得【划伤唱片】', 'event');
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
    if (tile === 'gold_40' || tile === 'gold_35') {
      const amt = 25;
      run.addGold(amt);
      payload.goldDelta += amt;
      payload.resultLines.push(`带走 +${amt} 金币`);
    } else if (tile === 'craft_random') {
      applyCraftToRandomDeckCard(run, 'foil', payload);
    } else if (tile === 'pack_common' || tile === 'char_pack_normal') {
      grantEventPackOrFallback(run, 'common', payload);
    }
  });
  if (!gainedAny) payload.resultLines.push('谨慎收手离开，全身而退');
  payload.resolved = isEventPayloadResolved(payload);
  recordHistoryNote(run.state, '翻牌寻宝见好就收', 'event');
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
    payload.resultLines.push('婉拒快闪路演，平稳离开（+0 金）');
    payload.resolved = true;
  } else if (mg.hits >= 3) {
    payload.resultLines.push('3/3 完美校准！请选择 1 张卡贴高阶工艺（全息/出框），并获赠 1 个精选混搭包');
    payload.pendingCraftPool = ['holo', 'full_art'];
    grantEventPackOrFallback(run, 'select', payload);
    payload.resolved = false;
  } else if (mg.hits === 2) {
    run.addGold(15);
    payload.goldDelta += 15;
    payload.resultLines.push('2/3 精准命中！获得 +15 金币与 1 个普通混搭包');
    grantEventPackOrFallback(run, 'common', payload);
    payload.resolved = isEventPayloadResolved(payload);
  } else if (mg.hits === 1) {
    run.addGold(10);
    payload.goldDelta += 10;
    payload.resultLines.push('1/3 拍手忙脚乱，仅得 +10 金币');
    addNextBattleNervous(run.state, 1, payload);
    payload.resolved = true;
  } else {
    payload.resultLines.push('0/3 节奏全漏！在路人嘘声中尴尬撤退');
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
    payload.resolved = isEventPayloadResolved(payload);
  } else {
    mg.stage = (mg.stage + 1) as 1 | 2 | 3;
    if (mg.stage === 1) applyCraftToRandomDeckCard(run, 'foil', payload);
    else if (mg.stage === 2) {
      run.addGold(45);
      payload.goldDelta += 45;
      applyCraftToRandomDeckCard(run, 'holo', payload);
    } else {
      run.addRelic('relic_modded_distortion');
      payload.addedRelicIds.push('relic_modded_distortion');
      const rName = RELIC_BY_ID.get('relic_modded_distortion')?.name ?? '过载改装失真器';
      payload.resultLines.push(`第 3 档极限成功！夺得专属遗物【${rName}】！`);
      payload.chosenId = 'knob_stage_3';
      mg.stopped = true;
      payload.resolved = isEventPayloadResolved(payload);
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
  payload.resolved = isEventPayloadResolved(payload);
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
  if (craft === 'emboss' && !CARD_BY_ID.get(card.defId)?.retain) card.permRetain = true;
  const name = CARD_BY_ID.get(card.defId)?.name ?? card.defId;
  const line = `为【${name}】贴上了「${getCraftLabel(craft)}」工艺`;
  payload.resultLines.push(line);
  recordHistoryNote(run.state, line, 'event');
  payload.pendingCraftPool = undefined;
  payload.resolved = isEventPayloadResolved(payload);
  run.saveCheckpoint('EVENT_APPLY_CRAFT');
  return { ok: true };
}

export function resolveDynamicEventChoice(
  run: RunController,
  def: EventDef,
  payload: EventPayload,
  choiceId: string,
): { handled: boolean; enteredBattle?: boolean } {
  const l1 = resolveLayer1DynamicChoice(run, def, payload, choiceId);
  if (l1.handled) return l1;
  const legacy = resolveChainOrDynamicChoice(run, payload, choiceId, {
    grantPack: grantEventPackOrFallback,
    addNervous: (r, stacks, p) => addNextBattleNervous(r.state, stacks, p),
  });
  return { handled: legacy };
}
