/**
 * 开局 3 选 1「启程祝福」抽样与即时结算引擎（纯逻辑，严禁依赖 DOM 或浏览器 API）
 */
import {
  BLESSING_BY_ID,
  CARD_BY_ID,
  getMemberAllBoundCardIds,
  getMemberBoundCardId,
  getMembersByRarity,
  MEMBER_BY_ID,
  PHASE1_CARDS,
  STARTER_BLESSINGS,
} from '../content/catalog';
import type { CardCraftKind, StarterBlessingDef, StarterBlessingSlot } from '../content/types';
import type { SeededRngStream } from '../core/rng';
import type { StorageAdapter } from '../core/save';
import type { BattleState } from './battle-types';
import { getBlessingUnlockTier, loadMetaProgress, recordMetaRunStarted } from './meta-progress';
import { getOwnedRelicDefs, rollRelicFromPool } from './relic-helpers';
import { getGeneralRewardPool } from './reward-pool';
import { recordHistoryNote } from './run-history';
import type { RunController } from './run-state';
import type { CreateRunOptions, StarterBlessingOffer } from './run-types';

export const WARMUP_MIC_BLESSING_ID = 'blessing_warmup_mic';
export const WARMUP_MIC_MAX_BATTLES = 3;

export function getBlessingsBySlot(slot: StarterBlessingSlot): StarterBlessingDef[] {
  return STARTER_BLESSINGS.filter((b) => b.slot === slot);
}

/** 按解锁档位（2 选 1：A+B / 3 选 1：A+B+C）从各槽位随机各抽 1 件祝福 */
export function generateStarterBlessingOffer(
  tier: 'choice_2' | 'choice_3',
  rng: SeededRngStream,
): StarterBlessingOffer {
  const pickA = rng.pick(getBlessingsBySlot('A'));
  const pickB = rng.pick(getBlessingsBySlot('B'));
  const optionIds = [pickA.id, pickB.id];
  if (tier === 'choice_3') {
    const pickC = rng.pick(getBlessingsBySlot('C'));
    optionIds.push(pickC.id);
  }
  return {
    tier,
    optionIds,
    resolved: false,
    pickedId: null,
  };
}

function removeStarterCopiesByDefId(run: RunController, defId: string, maxCount: number): number {
  let removed = 0;
  for (let i = run.state.deck.length - 1; i >= 0 && removed < maxCount; i -= 1) {
    if (run.state.deck[i]?.defId === defId) {
      run.state.deck.splice(i, 1);
      removed += 1;
    }
  }
  return removed;
}

/** 选定（或首局自动装配）启程祝福并执行一次性开局收益与代价 */
export function applyStarterBlessingImmediate(
  run: RunController,
  blessingId: string,
): { ok: boolean; reason?: string; summary: string } {
  const def = BLESSING_BY_ID.get(blessingId);
  if (!def) return { ok: false, reason: `未知启程祝福: ${blessingId}`, summary: '' };

  const offer = run.state.starterBlessingOffer;
  if (offer && !offer.resolved && !offer.optionIds.includes(blessingId)) {
    return { ok: false, reason: '该启程祝福不在本局备选列表中', summary: '' };
  }

  run.state.blessingId = blessingId;
  if (offer) {
    offer.resolved = true;
    offer.pickedId = blessingId;
  }

  const rewardRng = run.rng.stream('reward');
  const bandRng = run.rng.stream('band');
  let detail = def.text;

  switch (blessingId) {
    case WARMUP_MIC_BLESSING_ID: {
      run.state.relicCounters = run.state.relicCounters ?? {};
      run.state.relicCounters.warmupBattlesUsed = 0;
      break;
    }
    case 'blessing_travel_stipend': {
      run.addGold(75);
      detail = '开局立即获得 +75 金币';
      break;
    }
    case 'blessing_practice_memo': {
      removeStarterCopiesByDefId(run, 'starter_full_play', 2);
      const commonPool = getGeneralRewardPool(PHASE1_CARDS).filter((c) => c.rarity === 'common');
      const picked = rewardRng.pick(commonPool);
      run.addCardToDeck(picked.id, { origin: 'starter', acquiredFloor: 0 });
      detail = `移除 2 张「全力弹奏」，加入普通通用卡【${picked.name}】`;
      break;
    }
    case 'blessing_sticker_box': {
      const candidates = run.state.deck.filter((c) => c.origin === 'starter' && !c.craft);
      const chosen = rewardRng.shuffle(candidates).slice(0, 2);
      const crafts: CardCraftKind[] = ['foil', 'emboss'];
      const notes: string[] = [];
      for (const card of chosen) {
        const craft = rewardRng.pick(crafts);
        card.craft = craft;
        const cardDef = CARD_BY_ID.get(card.defId);
        if (craft === 'emboss' && !cardDef?.retain) {
          card.permRetain = true;
        }
        notes.push(`【${cardDef?.name ?? card.defId}】→ ${craft === 'foil' ? '✦闪膜' : '◆浮雕'}`);
      }
      detail = notes.length > 0 ? `工艺贴膜：${notes.join('、')}` : def.text;
      break;
    }
    case 'blessing_overdraft_contract': {
      run.state.maxStamina = Math.max(1, run.state.maxStamina - 1);
      run.state.stamina = Math.min(run.state.stamina, run.state.maxStamina);
      const elite = rollRelicFromPool(run.state.relicIds, { act: 1, pools: ['elite'] }, rewardRng);
      if (elite) {
        run.addRelic(elite.id);
        detail = `获得 Elite 遗物【${elite.name}】，最大体力上限降至 ${run.state.maxStamina}`;
      }
      break;
    }
    case 'blessing_temp_sub': {
      const npcSlots = run.state.members.filter((m) => MEMBER_BY_ID.get(m.defId)?.rarity === 'N');
      const ownedSet = new Set(run.state.members.map((m) => m.defId));
      const starterIds = new Set((run.state.starterCharPack?.options ?? []).map((o) => o.memberDefId));
      const rPool = getMembersByRarity('R').filter((m) => !ownedSet.has(m.id) && !starterIds.has(m.id));
      const fallbackRPool = getMembersByRarity('R').filter((m) => !ownedSet.has(m.id));
      const chosenPool = rPool.length > 0 ? rPool : fallbackRPool;

      let replacedMsg = '';
      if (npcSlots.length > 0 && chosenPool.length > 0) {
        const targetMember = bandRng.pick(npcSlots);
        const oldDef = MEMBER_BY_ID.get(targetMember.defId);
        const rDef = bandRng.pick(chosenPool);
        if (oldDef) {
          for (const boundId of getMemberAllBoundCardIds(oldDef)) {
            removeStarterCopiesByDefId(run, boundId, 1);
          }
        }
        targetMember.defId = rDef.id;
        targetMember.star = 1;
        targetMember.level = 1;
        targetMember.starPoints = 0;
        const sigId = getMemberBoundCardId(rDef, 1);
        run.addCardToDeck(sigId, { origin: 'member_signature', acquiredFloor: 0 });
        replacedMsg = `【${oldDef?.name ?? '路人'}】替换为 ${rDef.name}（1★）`;
      }
      run.addCardToDeck('curse_debt_flyer', { origin: 'event', acquiredFloor: 0 });
      detail = `${replacedMsg || '完成替补招募'}，并塞入 1 张「催债传单」`;
      break;
    }
    case 'blessing_underground_blindbox': {
      const removed = removeStarterCopiesByDefId(run, 'starter_full_play', 5);
      const pool = getGeneralRewardPool(PHASE1_CARDS).filter(
        (c) => c.rarity === 'common' || c.rarity === 'uncommon',
      );
      const addedNames: string[] = [];
      for (let i = 0; i < removed; i += 1) {
        const picked = rewardRng.pick(pool);
        run.addCardToDeck(picked.id, { origin: 'starter', acquiredFloor: 0 });
        addedNames.push(picked.name);
      }
      run.consumeStamina(1);
      detail = `替换 ${removed} 张「全力弹奏」为 [${addedNames.join('、')}]，扣 1 点当前体力`;
      break;
    }
    case 'blessing_crash_training': {
      run.addRehearsalPoints(2);
      run.addCardToDeck('curse_anti_fan', { origin: 'event', acquiredFloor: 0 });
      detail = '获得 +2 排练点，牌库塞入 1 张「黑粉应援」';
      break;
    }
    default:
      break;
  }

  recordHistoryNote(run.state, `启程祝福【${def.name}】：${detail}`);
  return { ok: true, summary: `已装配启程祝福【${def.name}】：${detail}` };
}

/** 开局按账号渐进解锁进度初始化启程祝福（首局直装热身麦 / 第2局起2选1 / 见Boss后3选1） */
export function initRunStarterBlessing(
  run: RunController,
  storage: StorageAdapter,
  options: Pick<CreateRunOptions, 'memberIds' | 'devMode' | 'skipStarterBlessing'>,
): void {
  if (options.skipStarterBlessing || (options.memberIds && options.memberIds.length === 5)) return;
  const metaBefore = loadMetaProgress(storage);
  const tier = getBlessingUnlockTier(metaBefore, Boolean(options.devMode));
  recordMetaRunStarted(storage);
  if (tier === 'auto_warmup') {
    applyStarterBlessingImmediate(run, WARMUP_MIC_BLESSING_ID);
    return;
  }
  run.state.starterBlessingOffer = generateStarterBlessingOffer(tier, run.rng.stream('band'));
}

function addRandomActiveMemberTempBonus(
  state: BattleState,
  amount: number,
  pickRandomIndex?: (length: number) => number,
  applyNextTurn = false,
): void {
  const active = state.members.filter((m) => !m.absent);
  if (active.length === 0 || amount === 0) return;
  const idx = pickRandomIndex
    ? Math.min(active.length - 1, Math.max(0, pickRandomIndex(active.length)))
    : state.turnCounters.cardsPlayed % active.length;
  const target = active[idx]!;
  if (applyNextTurn) {
    state.battleCounters.nextTurnMemberTempBonuses[target.defId] =
      (state.battleCounters.nextTurnMemberTempBonuses[target.defId] ?? 0) + amount;
  } else {
    target.tempBonus += amount;
  }
}

/** 废稿回收箱：每回合首次弃置手牌时，使 1 名随机角色 +4 */
export function onBlessingHandDiscarded(
  state: BattleState,
  pickRandomIndex?: (length: number) => number,
): void {
  if (state.turnCounters.firstHandDiscardRelicTriggered) return;
  for (const relic of getOwnedRelicDefs(state.relicIds, state.blessingId)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type !== 'on_first_hand_discard_random_member_score') continue;
      state.turnCounters.firstHandDiscardRelicTriggered = true;
      addRandomActiveMemberTempBonus(state, eff.amount, pickRandomIndex);
      state.battleCounters.extraFlags ??= {};
      state.battleCounters.extraFlags.scrapBinTriggers =
        Number(state.battleCounters.extraFlags.scrapBinTriggers ?? 0) + 1;
      return;
    }
  }
}

/** 润喉糖礼盒：每当后台有紫牌离场或被清除时，随机 1 名角色 +4 */
export function onBlessingPurpleLeft(
  state: BattleState,
  count = 1,
  pickRandomIndex?: (length: number) => number,
  applyNextTurn = false,
): void {
  if (count <= 0) return;
  for (const relic of getOwnedRelicDefs(state.relicIds, state.blessingId)) {
    for (const eff of relic.effects ?? []) {
      if (eff.type !== 'on_purple_backstage_leave_random_member_score') continue;
      for (let i = 0; i < count; i += 1) {
        addRandomActiveMemberTempBonus(state, eff.amount, pickRandomIndex, applyNextTurn);
      }
      state.battleCounters.extraFlags ??= {};
      state.battleCounters.extraFlags.lozengeTriggers =
        Number(state.battleCounters.extraFlags.lozengeTriggers ?? 0) + count;
    }
  }
}
