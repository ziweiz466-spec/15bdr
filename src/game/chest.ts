/**
 * V5.2 第 6 层纯遗物赞助宝箱纯逻辑（D-037 #7）
 * - 回归第 6 层固定节点，纯粹产出 1 件未持有遗物（不发额外金币、不加角色能力值/工艺）
 * - 开箱 / 领取均幂等并写入房间级自动存档，支持刷新 SL 无损恢复
 */
import { ACT1_RELICS, RELIC_BY_ID } from '../content/catalog';
import type { RelicDef } from '../content/types';
import { rollRelicFromPool } from './relics';
import { recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type { ChestPayload, RunState } from './run-types';

/** V5.2/V6.2 F6 赞助宝箱：第 1 幕稳出普通遗物（0 金币），第 2/3 幕收紧为 35% 遗物 / 65% +45 金 */
export const CHEST_SPONSOR_BASE_GOLD = 0;
export const CHEST_FALLBACK_GOLD = 0;
export const CHEST_LATE_ACT_RELIC_CHANCE = 0.35;
export const CHEST_LATE_ACT_GOLD = 45;

export function getActiveChest(state: RunState): ChestPayload | null {
  if (state.phase !== 'chest') return null;
  return state.currentRoom?.chest ?? null;
}

/** 初始化或读取当前赞助宝箱载荷（幂等且在首次创建时落盘存档以防 SL 刷遗物） */
export function ensureChestRoom(
  run: RunController,
  relicPool: readonly RelicDef[] = ACT1_RELICS,
): ChestPayload | null {
  if (run.state.phase !== 'chest') return null;
  const existing = run.state.currentRoom?.chest;
  if (existing) return existing;

  const rng = run.rng.stream('chest');
  const isAct1 = run.state.act <= 1;
  const grantRelic = isAct1 || rng.next() < CHEST_LATE_ACT_RELIC_CHANCE;
  const rolled = grantRelic
    ? rollRelicFromPool(
        run.state.relicIds,
        {
          act: run.state.act,
          pools: ['common'],
          rarities: isAct1 ? ['common'] : ['common', 'uncommon'],
        },
        rng,
        relicPool,
      )
    : null;
  const bonusGold = rolled ? 0 : grantRelic ? 0 : CHEST_LATE_ACT_GOLD;

  const chest: ChestPayload = {
    nodeKind: run.state.currentRoom?.nodeKind ?? 'chest',
    relicId: rolled?.id ?? null,
    bonusGold,
    opened: false,
    claimed: false,
    emptyPoolFallback: grantRelic && !rolled,
  };

  run.state.currentRoom = {
    ...(run.state.currentRoom ?? { nodeKind: 'chest' }),
    chestRelicId: chest.relicId ?? undefined,
    chest,
  };
  run.saveCheckpoint('INIT_CHEST');
  return chest;
}

/** 打开赞助宝箱（幂等，自动存档） */
export function openSponsorChest(
  run: RunController,
  relicPool: readonly RelicDef[] = ACT1_RELICS,
): { ok: boolean; chest: ChestPayload | null } {
  const chest = ensureChestRoom(run, relicPool);
  if (!chest) return { ok: false, chest: null };
  if (chest.opened) return { ok: false, chest };

  chest.opened = true;
  run.saveCheckpoint('OPEN_CHEST');
  return { ok: true, chest };
}

/** 领取赞助宝箱纯遗物（幂等，自动存档；不发金币、不加角色能力值） */
export function claimSponsorChest(
  run: RunController,
  relicPool: readonly RelicDef[] = ACT1_RELICS,
): { ok: boolean; relicId: string | null; gold: number } {
  const chest = ensureChestRoom(run, relicPool);
  if (!chest || chest.claimed) {
    return { ok: false, relicId: null, gold: 0 };
  }

  chest.opened = true;
  chest.claimed = true;
  if (chest.relicId) {
    run.addRelic(chest.relicId);
    const relicName = RELIC_BY_ID.get(chest.relicId)?.name ?? chest.relicId;
    recordHistoryNote(run.state, `开启赞助宝箱：获得遗物【${relicName}】`, chest.nodeKind);
  } else if (chest.bonusGold > 0) {
    run.addGold(chest.bonusGold);
    recordHistoryNote(run.state, `开启赞助宝箱：获得巡演赞助经费 +${chest.bonusGold} 金`, chest.nodeKind);
  } else {
    recordHistoryNote(run.state, '开启赞助宝箱：普通遗物池已集齐，空箱离开', chest.nodeKind);
  }
  run.saveCheckpoint('CLAIM_CHEST');
  return { ok: true, relicId: chest.relicId, gold: chest.bonusGold };
}

/** 离开赞助宝箱并返回路线图（未手动领取时自动补领遗物/金币） */
export function leaveChestRoom(run: RunController): void {
  const chest = ensureChestRoom(run);
  run.transitionTo('map', {
    room: null,
    mutate: (state) => {
      if (chest && !chest.claimed) {
        chest.opened = true;
        chest.claimed = true;
        if (chest.relicId) {
          run.addRelic(chest.relicId);
          const relicName = RELIC_BY_ID.get(chest.relicId)?.name ?? chest.relicId;
          recordHistoryNote(state, `开启赞助宝箱：获得遗物【${relicName}】`, chest.nodeKind);
        } else if (chest.bonusGold > 0) {
          run.addGold(chest.bonusGold);
          recordHistoryNote(state, `开启赞助宝箱：获得巡演赞助经费 +${chest.bonusGold} 金`, chest.nodeKind);
        }
      }
      syncHistorySnapshot(state);
    },
  });
}
