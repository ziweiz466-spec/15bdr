/**
 * V5.0《痛包 4×4 网格 / 搜打撤》小游戏纯逻辑引擎（P3-5）
 * - 4×4 透明痛包网格，预置 1 个 2×2 防震废纸盒（可花 1 次免费清理移走或绕开）
 * - 6–7 件演出谷子支持旋转/摆放，随时点击【拉上拉链撤离】带走包内全部战利品
 * - 贪心强塞触发「爆包溢出」时随机挤掉包内 1 件最高价值物并强制退出结算
 * 纯逻辑模块：严禁依赖 DOM / 浏览器 API / Math.random。
 */
import type { SeededRngStream } from '../core/rng';
import { generateMixedPack, openMixedPack } from './mixed-pack';
import { recordHistoryNote } from './run-history';
import type { RunController } from './run-state';
import type {
  EventMinigameState,
  EventPayload,
  ItabagItemPlacement,
  ItabagPendingItem,
} from './run-types';

export type ItabagState = Extract<EventMinigameState, { kind: 'itabag' }>;

export function createInitialItabagState(rng: SeededRngStream): ItabagState {
  // 2×2 防震废纸盒预占 4×4 网格的 1 个角/区（row 0..2, col 0..2）
  const boxRow = rng.int(0, 2);
  const boxCol = rng.int(0, 2);
  const obstacle: ItabagItemPlacement = {
    itemId: 'obstacle_box',
    kind: 'cardboard_box',
    name: '防震废纸盒',
    w: 2,
    h: 2,
    valueRank: 0,
    row: boxRow,
    col: boxCol,
    rotated: false,
  };

  const baseQueue: ItabagPendingItem[] = [
    { itemId: 'item_standee_1', kind: 'standee', name: '角色立牌', w: 1, h: 3, valueRank: 4, rewardDesc: '精选混搭包 ×1' },
    { itemId: 'item_badge_1', kind: 'glitter_badge', name: '闪粉徽章', w: 2, h: 2, valueRank: 3, rewardDesc: '指定 1 牌贴「闪膜」' },
    { itemId: 'item_sticker_1', kind: 'sticker_pack', name: '贴纸包', w: 2, h: 1, valueRank: 2, rewardDesc: '普通混搭包 ×1' },
    { itemId: 'item_sticker_2', kind: 'sticker_pack', name: '限定贴纸包', w: 2, h: 1, valueRank: 2, rewardDesc: '普通混搭包 / +18 金' },
    { itemId: 'item_ticket_1', kind: 'ticket', name: '门票券 A', w: 1, h: 2, valueRank: 1, rewardDesc: '+18 金币' },
    { itemId: 'item_ticket_2', kind: 'ticket', name: '门票券 B', w: 1, h: 2, valueRank: 1, rewardDesc: '+18 金币' },
  ];
  if (rng.next() < 0.6) {
    baseQueue.push({
      itemId: 'item_ticket_3',
      kind: 'ticket',
      name: '加场门票券',
      w: 1,
      h: 2,
      valueRank: 1,
      rewardDesc: '+18 金币',
    });
  }

  return {
    kind: 'itabag',
    gridSize: 4,
    placed: [obstacle],
    queue: rng.shuffle(baseQueue),
    clearsLeft: 1,
    overflowed: false,
    zipped: false,
  };
}

/** 计算指定物品旋转后的宽高 */
export function getItemDimensions(item: Pick<ItabagPendingItem, 'w' | 'h'>, rotated: boolean): { w: number; h: number } {
  return rotated ? { w: item.h, h: item.w } : { w: item.w, h: item.h };
}

/** 构建 4×4 网格占用表（单元格存放置物 itemId 或 null） */
export function buildItabagOccupancyGrid(placed: readonly ItabagItemPlacement[], gridSize = 4): (string | null)[][] {
  const grid: (string | null)[][] = Array.from({ length: gridSize }, () => Array<string | null>(gridSize).fill(null));
  for (const p of placed) {
    for (let r = p.row; r < p.row + p.h; r += 1) {
      for (let c = p.col; c < p.col + p.w; c += 1) {
        if (r >= 0 && r < gridSize && c >= 0 && c < gridSize) {
          grid[r]![c] = p.itemId;
        }
      }
    }
  }
  return grid;
}

/** 检测某尺寸物品能否无冲突地放入 (row, col) */
export function canPlaceItabagRect(
  placed: readonly ItabagItemPlacement[],
  gridSize: number,
  row: number,
  col: number,
  w: number,
  h: number,
): boolean {
  if (row < 0 || col < 0 || row + h > gridSize || col + w > gridSize) return false;
  const grid = buildItabagOccupancyGrid(placed, gridSize);
  for (let r = row; r < row + h; r += 1) {
    for (let c = col; c < col + w; c += 1) {
      if (grid[r]![c] !== null) return false;
    }
  }
  return true;
}

/** 消耗 1 次清理机会移走 2×2 防震废纸盒 */
export function clearItabagObstacle(run: RunController): { ok: boolean; reason?: string; payload?: EventPayload } {
  const payload = run.state.currentRoom?.event;
  if (!payload || payload.minigame?.kind !== 'itabag' || payload.resolved) {
    return { ok: false, reason: '当前不在痛包小游戏中' };
  }
  const mg = payload.minigame;
  if (mg.zipped || mg.clearsLeft <= 0) return { ok: false, reason: '没有剩余清理次数' };
  const idx = mg.placed.findIndex((p) => p.kind === 'cardboard_box');
  if (idx < 0) return { ok: false, reason: '包内已无防震废纸盒' };

  mg.placed.splice(idx, 1);
  mg.clearsLeft -= 1;
  payload.resultLines.push('清除了 2×2 防震废纸盒，腾出 4 格痛包空间！');
  run.saveCheckpoint('EVENT_ITABAG_CLEAR');
  return { ok: true, payload };
}

function settleItabagContents(run: RunController, payload: EventPayload, mg: ItabagState): void {
  const lootItems = mg.placed.filter((p) => p.kind !== 'cardboard_box');
  let grantedMixedPackTier: 'common' | 'select' | null = null;
  let bonusGold = 0;

  for (const item of lootItems) {
    if (item.kind === 'ticket') {
      bonusGold += 18;
      payload.resultLines.push(`痛包带出【${item.name}】：+18 金币`);
    } else if (item.kind === 'sticker_pack') {
      if (!grantedMixedPackTier) {
        grantedMixedPackTier = 'common';
        payload.resultLines.push(`痛包带出【${item.name}】：开启 1 个普通混搭包`);
      } else {
        bonusGold += 18;
        payload.resultLines.push(`痛包带出额外【${item.name}】：折算 +18 金币`);
      }
    } else if (item.kind === 'glitter_badge') {
      payload.pendingCraftPool = ['foil'];
      payload.resultLines.push(`痛包带出【${item.name}】：请选择 1 张卡贴「闪膜」工艺`);
    } else if (item.kind === 'standee') {
      if (grantedMixedPackTier !== 'select') {
        grantedMixedPackTier = 'select';
        payload.resultLines.push(`痛包带出【${item.name}】：升级开启 1 个精选混搭包`);
      } else {
        bonusGold += 25;
        payload.resultLines.push(`痛包带出额外【${item.name}】：折算 +25 金币`);
      }
    }
  }

  if (grantedMixedPackTier) {
    const mp = generateMixedPack(run.state, grantedMixedPackTier, run.rng.stream('event'), { isBattleReward: false });
    openMixedPack(mp);
    payload.activeMixedPack = mp;
  }

  if (bonusGold > 0) {
    run.addGold(bonusGold);
    payload.goldDelta += bonusGold;
  }
  if (lootItems.length === 0) {
    payload.resultLines.push('空包拉上拉链离开，颗粒未收但安全撤离');
  }
  payload.resolved = !payload.pendingCraftPool && !payload.activeMixedPack && !payload.activePack && !payload.activeCharPack;
}

/** 将待装区谷子放入 (row, col)；若空间重叠/越界且传入 allowOverflowTrigger=true（强塞），触发爆包溢出挤掉 1 件最高价值物并强制撤离 */
export function placeItabagItem(
  run: RunController,
  itemId: string,
  row: number,
  col: number,
  rotated = false,
  allowOverflowTrigger = false,
): { ok: boolean; overflowed?: boolean; reason?: string; payload?: EventPayload } {
  const payload = run.state.currentRoom?.event;
  if (!payload || payload.minigame?.kind !== 'itabag' || payload.resolved) {
    return { ok: false, reason: '当前不在痛包小游戏中' };
  }
  const mg = payload.minigame;
  if (mg.zipped) return { ok: false, reason: '痛包已拉上拉链' };
  const qIdx = mg.queue.findIndex((q) => q.itemId === itemId);
  if (qIdx < 0) return { ok: false, reason: '待装区未找到该周边物品' };
  const item = mg.queue[qIdx]!;
  const { w, h } = getItemDimensions(item, rotated);

  if (canPlaceItabagRect(mg.placed, mg.gridSize, row, col, w, h)) {
    mg.queue.splice(qIdx, 1);
    mg.placed.push({
      itemId: item.itemId,
      kind: item.kind,
      name: item.name,
      w,
      h,
      valueRank: item.valueRank,
      row,
      col,
      rotated,
    });
    run.saveCheckpoint('EVENT_ITABAG_PLACE');
    return { ok: true, overflowed: false, payload };
  }

  if (!allowOverflowTrigger) {
    return { ok: false, overflowed: false, reason: '该位置放不下（格子重叠或超出 4×4 边界）' };
  }

  // 触发爆包溢出：随机挤掉包内 1 件最高价值周边，拉链崩开并强制退出结算剩余战利品
  const loot = mg.placed.filter((p) => p.kind !== 'cardboard_box');
  if (loot.length > 0) {
    const maxRank = Math.max(...loot.map((l) => l.valueRank));
    const topItems = loot.filter((l) => l.valueRank === maxRank);
    const evicted = run.rng.stream('event').pick(topItems);
    mg.placed = mg.placed.filter((p) => p.itemId !== evicted.itemId);
    mg.evictedItemName = evicted.name;
    payload.resultLines.push(`💥 贪心强塞触发「爆包溢出」！拉链崩开，最高价值物【${evicted.name}】被挤飞丢失，强制结束搜刮！`);
  } else {
    payload.resultLines.push('💥 痛包强塞触发「爆包溢出」，被迫提前离场！');
  }
  mg.overflowed = true;
  mg.zipped = true;
  payload.chosenId = 'itabag_overflow';
  settleItabagContents(run, payload, mg);
  recordHistoryNote(run.state, `痛包搜打撤触发爆包溢出${mg.evictedItemName ? `（丢失【${mg.evictedItemName}】）` : ''}`, 'event');
  run.saveCheckpoint('EVENT_ITABAG_OVERFLOW');
  return { ok: true, overflowed: true, payload };
}

/** 随时将已放入的非障碍物品取出放回待装区（扣上拉链前可自由调整） */
export function unplaceItabagItem(run: RunController, itemId: string): { ok: boolean; reason?: string; payload?: EventPayload } {
  const payload = run.state.currentRoom?.event;
  if (!payload || payload.minigame?.kind !== 'itabag' || payload.resolved) {
    return { ok: false, reason: '当前不在器材箱小游戏中' };
  }
  const mg = payload.minigame;
  if (mg.zipped) return { ok: false, reason: '器材箱已扣上拉链' };
  const idx = mg.placed.findIndex((p) => p.itemId === itemId && p.kind !== 'cardboard_box');
  if (idx < 0) return { ok: false, reason: '未找到可取出的物品' };
  const [removed] = mg.placed.splice(idx, 1);
  if (!removed) return { ok: false, reason: '未找到可取出的物品' };
  const baseW = removed.rotated ? removed.h : removed.w;
  const baseH = removed.rotated ? removed.w : removed.h;
  const rewardDesc =
    removed.kind === 'standee' ? '精选混搭包 ×1'
      : removed.kind === 'glitter_badge' ? '指定 1 牌贴「闪膜」'
        : removed.kind === 'sticker_pack' ? (removed.itemId === 'item_sticker_2' ? '普通混搭包 / +18 金' : '普通混搭包 ×1')
          : '+18 金币';
  mg.queue.unshift({
    itemId: removed.itemId,
    kind: removed.kind as ItabagPendingItem['kind'],
    name: removed.name,
    w: baseW,
    h: baseH,
    valueRank: removed.valueRank,
    rewardDesc,
  });
  run.saveCheckpoint('EVENT_ITABAG_UNPLACE');
  return { ok: true, payload };
}

/** 随时主动【拉上拉链撤离】，带走痛包内全部战利品 */
export function zipItabagAndSettle(run: RunController): { ok: boolean; reason?: string; payload?: EventPayload } {
  const payload = run.state.currentRoom?.event;
  if (!payload || payload.minigame?.kind !== 'itabag' || payload.resolved) {
    return { ok: false, reason: '当前无法拉链撤离' };
  }
  const mg = payload.minigame;
  if (mg.zipped) return { ok: false, reason: '痛包已撤离结算' };
  mg.zipped = true;
  payload.chosenId = 'itabag_zip_leave';
  settleItabagContents(run, payload, mg);
  recordHistoryNote(run.state, '痛包 4×4 搜打撤成功拉链撤离', 'event');
  run.saveCheckpoint('EVENT_ITABAG_ZIP');
  return { ok: true, payload };
}
