/**
 * V6.2 Layer 2 互动小游戏纯逻辑引擎：便利店唱片刮刮乐 & 地下酒吧俄式轮盘
 * 严守单文件 ≤ 350 行红线，严禁依赖 DOM / Math.random；每次操作自动落盘支持 SL。
 */
import { ACT1_RELICS } from '../content/catalog';
import type { SeededRngStream } from '../core/rng';
import {
  applyCraftToRandomDeckCard,
  EVENT_RELIC_EMPTY_FALLBACK_GOLD,
  grantEventPackOrFallback,
  isEventPayloadResolved,
} from './event-effects';
import { rollRelicFromPool } from './relics';
import { recordHistoryNote } from './run-history';
import type { RunController } from './run-state';
import type { EventMinigameState, EventPayload, RouletteChamber, ScratchTileKind } from './run-types';

export type ScratchState = Extract<EventMinigameState, { kind: 'scratch' }>;
export type RouletteState = Extract<EventMinigameState, { kind: 'roulette' }>;

export const ROULETTE_LIVE_COUNT = 2;
export const ROULETTE_CHAMBER_COUNT = 6;
export const ROULETTE_MAX_BLANKS = ROULETTE_CHAMBER_COUNT - ROULETTE_LIVE_COUNT;

export function getRoulettePotDesc(blankHits: number): string {
  if (blankHits <= 0) return '当前奖池：+0 金（尚未扣扳机）';
  if (blankHits === 1) return '当前奖池：+55 金币';
  if (blankHits === 2) return '当前奖池：+120 金币 + 恢复 1 体力';
  if (blankHits === 3) return '当前奖池：+180 金币 + 精选混搭包 ×1';
  return '传奇清膛：+240 金币 + 恢复 1 体力 + 随机稀有遗物 ×1';
}

export function createInitialScratchState(rng: SeededRngStream): ScratchState {
  const tiles = rng.shuffle<ScratchTileKind>([
    'gold_20',
    'gold_20',
    'gold_30',
    'craft_foil',
    'pack_common',
    'pack_select',
    'noise',
    'noise',
    'noise',
  ]);
  return {
    kind: 'scratch',
    tiles,
    scratched: Array.from({ length: 9 }, () => false),
    noiseHits: 0,
    busted: false,
    cashedOut: false,
  };
}

export function scratchMinigameTile(
  run: RunController,
  index: number,
): { ok: boolean; busted?: boolean; reason?: string; payload?: EventPayload } {
  const payload = run.state.currentRoom?.event;
  if (!payload || payload.minigame?.kind !== 'scratch' || payload.resolved) {
    return { ok: false, reason: '当前不在刮刮乐小游戏中' };
  }
  const mg = payload.minigame;
  if (mg.busted || mg.cashedOut) return { ok: false, reason: '本张刮刮乐已结算' };
  if (index < 0 || index >= mg.tiles.length || mg.scratched[index]) {
    return { ok: false, reason: '该格已刮开或位置无效' };
  }

  mg.scratched[index] = true;
  if (mg.tiles[index] === 'noise') {
    mg.noiseHits += 1;
    if (mg.noiseHits >= 2) {
      mg.busted = true;
      payload.chosenId = 'scratch_busted';
      run.addCardToDeck('gray_scratched_disc', { origin: 'event', acquiredFloor: run.state.floor });
      payload.addedCardIds.push('gray_scratched_disc');
      payload.resultLines.push('刮出第 2 个盗版噪点！整张刮刮卡作废，强塞 1 张【划伤唱片】');
      payload.resolved = true;
      recordHistoryNote(run.state, '便利店刮刮乐炸卡：获得【划伤唱片】', 'event');
      run.saveCheckpoint('EVENT_SCRATCH_BUST');
      return { ok: true, busted: true, payload };
    }
    run.saveCheckpoint('EVENT_SCRATCH_TILE');
    return { ok: true, busted: false, payload };
  }

  const allGoodScratched = mg.tiles.every((t, i) => t === 'noise' || mg.scratched[i]);
  if (allGoodScratched) {
    return cashOutScratchMinigame(run);
  }
  run.saveCheckpoint('EVENT_SCRATCH_TILE');
  return { ok: true, busted: false, payload };
}

export function cashOutScratchMinigame(run: RunController): { ok: boolean; reason?: string; payload?: EventPayload } {
  const payload = run.state.currentRoom?.event;
  if (!payload || payload.minigame?.kind !== 'scratch' || payload.resolved) {
    return { ok: false, reason: '当前无法兑奖结算' };
  }
  const mg = payload.minigame;
  if (mg.busted || mg.cashedOut) return { ok: false, reason: '本张刮刮乐已结算' };
  mg.cashedOut = true;
  payload.chosenId = 'scratch_cashout';

  let goldSum = 0;
  let packTier: 'common' | 'select' | null = null;
  let extraPackGold = 0;
  let hasCraft = false;
  let goodCount = 0;

  mg.tiles.forEach((tile, i) => {
    if (!mg.scratched[i] || tile === 'noise') return;
    goodCount += 1;
    if (tile === 'gold_20') goldSum += 20;
    else if (tile === 'gold_30') goldSum += 30;
    else if (tile === 'craft_foil') hasCraft = true;
    else if (tile === 'pack_common') {
      if (!packTier) packTier = 'common';
      else extraPackGold += 18;
    } else if (tile === 'pack_select') {
      if (packTier === 'common') extraPackGold += 18;
      packTier = 'select';
    }
  });

  if (goodCount === 0) {
    payload.resultLines.push('收手离开便利店柜台，无事发生（+0 金）');
  } else {
    const totalGold = goldSum + extraPackGold;
    if (totalGold > 0) {
      run.addGold(totalGold);
      payload.goldDelta += totalGold;
      payload.resultLines.push(`刮刮乐兑奖：获得 +${totalGold} 金币`);
    }
    if (hasCraft) {
      applyCraftToRandomDeckCard(run, 'foil', payload);
    }
    if (packTier) {
      grantEventPackOrFallback(run, packTier, payload);
    }
  }

  payload.resolved = isEventPayloadResolved(payload);
  recordHistoryNote(run.state, goodCount > 0 ? `便利店刮刮乐兑奖（刮出 ${goodCount} 格）` : '便利店刮刮乐未刮离开', 'event');
  run.saveCheckpoint('EVENT_SCRATCH_CASHOUT');
  return { ok: true, payload };
}

export function createInitialRouletteState(rng: SeededRngStream): RouletteState {
  const chambers = rng.shuffle<RouletteChamber>([
    'live',
    'live',
    'blank',
    'blank',
    'blank',
    'blank',
  ]);
  return {
    kind: 'roulette',
    chambers,
    firedCount: 0,
    blankHits: 0,
    exploded: false,
    stopped: false,
  };
}

function grantRoulettePot(run: RunController, payload: EventPayload, blankHits: number): void {
  if (blankHits <= 0) {
    payload.resultLines.push('起身离开地下酒吧，无事发生（+0 金）');
    return;
  }
  const goldByHits = [0, 55, 120, 180, 240];
  const gold = goldByHits[Math.min(4, blankHits)] ?? 240;
  run.addGold(gold);
  payload.goldDelta += gold;
  payload.resultLines.push(`俄式轮盘结算（${blankHits} 发空弹）：获得 +${gold} 金币`);

  if (blankHits >= 2) {
    const healed = run.restoreStamina(1);
    payload.resultLines.push(healed > 0 ? '肾上腺素飙升：恢复 1 点体力' : '体力已满（+0 体力）');
  }
  if (blankHits === 3) {
    grantEventPackOrFallback(run, 'select', payload);
  } else if (blankHits >= 4) {
    const relic = rollRelicFromPool(
      run.state.relicIds,
      { act: run.state.act, pools: ['elite', 'common'], rarities: ['rare', 'uncommon'] },
      run.rng.stream('event'),
      ACT1_RELICS,
    );
    if (relic) {
      run.addRelic(relic.id);
      payload.addedRelicIds.push(relic.id);
      payload.resultLines.push(`传奇清膛大奖！获得遗物【${relic.name}】`);
    } else {
      run.addGold(EVENT_RELIC_EMPTY_FALLBACK_GOLD);
      payload.goldDelta += EVENT_RELIC_EMPTY_FALLBACK_GOLD;
      payload.resultLines.push(`遗物池已全收集，改为获得 +${EVENT_RELIC_EMPTY_FALLBACK_GOLD} 金币`);
    }
  }
}

export function pullRouletteTrigger(run: RunController): {
  ok: boolean;
  fired?: RouletteChamber;
  reason?: string;
  payload?: EventPayload;
} {
  const payload = run.state.currentRoom?.event;
  if (!payload || payload.minigame?.kind !== 'roulette' || payload.resolved) {
    return { ok: false, reason: '当前不在俄式轮盘事件中' };
  }
  const mg = payload.minigame;
  if (mg.exploded || mg.stopped || mg.firedCount >= mg.chambers.length) {
    return { ok: false, reason: '本局轮盘已结束' };
  }

  const chamber = mg.chambers[mg.firedCount]!;
  mg.firedCount += 1;

  if (chamber === 'live') {
    mg.exploded = true;
    mg.stopped = true;
    payload.chosenId = `roulette_bang_${mg.firedCount}`;
    if (run.consumeStamina(1)) {
      payload.resultLines.push(`💥 第 ${mg.firedCount} 枪击发实弹！奖池清零，扣除 1 点体力！`);
    } else {
      run.addCardToDeck('curse_joint_default', { origin: 'event', acquiredFloor: run.state.floor });
      run.addCardToDeck('curse_high_pitch', { origin: 'event', acquiredFloor: run.state.floor });
      payload.addedCardIds.push('curse_joint_default', 'curse_high_pitch');
      payload.resultLines.push(`💥 第 ${mg.firedCount} 枪击发实弹！体力耗尽，改为强塞【连带违约】+【高音啸叫】！`);
    }
    payload.resolved = true;
    recordHistoryNote(run.state, `地下酒吧俄式轮盘走火（第 ${mg.firedCount} 枪）`, 'event');
    run.saveCheckpoint('EVENT_ROULETTE_BANG');
    return { ok: true, fired: 'live', payload };
  }

  mg.blankHits += 1;
  if (mg.blankHits >= ROULETTE_MAX_BLANKS) {
    mg.stopped = true;
    payload.chosenId = 'roulette_clear_4';
    grantRoulettePot(run, payload, mg.blankHits);
    payload.resolved = isEventPayloadResolved(payload);
    recordHistoryNote(run.state, '地下酒吧俄式轮盘 4 连空弹全清膛！', 'event');
    run.saveCheckpoint('EVENT_ROULETTE_CLEAR');
    return { ok: true, fired: 'blank', payload };
  }

  run.saveCheckpoint('EVENT_ROULETTE_CLICK');
  return { ok: true, fired: 'blank', payload };
}

export function stopRouletteMinigame(run: RunController): { ok: boolean; reason?: string; payload?: EventPayload } {
  const payload = run.state.currentRoom?.event;
  if (!payload || payload.minigame?.kind !== 'roulette' || payload.resolved) {
    return { ok: false, reason: '当前无法收手' };
  }
  const mg = payload.minigame;
  if (mg.exploded || mg.stopped) return { ok: false, reason: '本局轮盘已结束' };
  mg.stopped = true;
  payload.chosenId = `roulette_stop_${mg.blankHits}`;
  grantRoulettePot(run, payload, mg.blankHits);
  payload.resolved = isEventPayloadResolved(payload);
  recordHistoryNote(run.state, `地下酒吧俄式轮盘收手（${mg.blankHits} 发空弹）`, 'event');
  run.saveCheckpoint('EVENT_ROULETTE_STOP');
  return { ok: true, payload };
}
