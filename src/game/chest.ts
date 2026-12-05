/**
 * 第 6 层赞助宝箱纯逻辑（P2-1e）
 * - 进入宝箱房间时按多种子流 `chest` 确定性生成 1 件未持有遗物（+20 赞助金币；池空时保底 +60 金币）
 * - 开箱 / 领取均幂等并写入房间级自动存档，支持刷新 SL 无损恢复
 */
import { ACT1_RELICS, MEMBER_BY_ID, RELIC_BY_ID } from '../content/catalog';
import type { MemberCraftKind, RelicDef } from '../content/types';
import { MEMBER_CRAFT_META } from './crafts';
import { rollRelicFromPool } from './relics';
import { recordHistoryNote, syncHistorySnapshot } from './run-history';
import type { RunController } from './run-state';
import type { ChestPayload, RunState } from './run-types';

export const CHEST_SPONSOR_BASE_GOLD = 20;
export const CHEST_FALLBACK_GOLD = 60;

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
  const rolled = rollRelicFromPool(
    run.state.relicIds,
    { act: run.state.act, pools: ['common'], rarities: ['common', 'uncommon', 'rare'] },
    rng,
    relicPool,
  );
  // 赞助宝箱额外掉落 1 件角色轻工艺（70% 流麻立牌 / 30% 出框海报）
  const uncraftedMembers = run.state.members.filter((m) => !m.craft);
  let memberCraftReward: { memberDefId: string; craft: MemberCraftKind } | null = null;
  if (uncraftedMembers.length > 0 && rng.next() < 0.75) {
    const pickedMember = rng.pick(uncraftedMembers);
    const craft: MemberCraftKind = rng.next() < 0.7 ? 'prism_standee' : 'full_art_stage';
    memberCraftReward = { memberDefId: pickedMember.defId, craft };
  }

  const chest: ChestPayload = rolled
    ? {
        nodeKind: run.state.currentRoom?.nodeKind ?? 'chest',
        relicId: rolled.id,
        memberCraftReward,
        bonusGold: CHEST_SPONSOR_BASE_GOLD,
        opened: false,
        claimed: false,
        emptyPoolFallback: false,
      }
    : {
        nodeKind: run.state.currentRoom?.nodeKind ?? 'chest',
        relicId: null,
        memberCraftReward,
        bonusGold: CHEST_FALLBACK_GOLD,
        opened: false,
        claimed: false,
        emptyPoolFallback: true,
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

/** 领取赞助宝箱遗物与金币（幂等，自动存档） */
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
  } else {
    recordHistoryNote(run.state, `开启赞助宝箱：遗物池空保底 +${chest.bonusGold} 金币`, chest.nodeKind);
  }
  if (chest.memberCraftReward) {
    const targetMember = run.state.members.find((m) => m.defId === chest.memberCraftReward!.memberDefId);
    if (targetMember) {
      targetMember.craft = chest.memberCraftReward.craft;
      const mName = MEMBER_BY_ID.get(targetMember.defId)?.name ?? targetMember.defId;
      const cMeta = MEMBER_CRAFT_META[chest.memberCraftReward.craft];
      recordHistoryNote(run.state, `赞助宝箱附赠：${mName} 获得「${cMeta.name}」（永久基础分 +${cMeta.permBaseScore}）`, chest.nodeKind);
    }
  }
  if (chest.bonusGold > 0) {
    run.addGold(chest.bonusGold);
  }
  run.saveCheckpoint('CLAIM_CHEST');
  return { ok: true, relicId: chest.relicId, gold: chest.bonusGold };
}

/** 离开赞助宝箱并返回路线图（未手动领取时自动补领） */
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
        }
        if (chest.bonusGold > 0) run.addGold(chest.bonusGold);
      }
      syncHistorySnapshot(state);
    },
  });
}
