/**
 * 全 25 核心角色流派协同、排练点选择与紫牌流派识别辅助（纯逻辑，严禁 DOM / Math.random）
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import type { StorageAdapter } from '../core/save';
import { resolveSimCharPack, decideSimPackCards, type SimPlayerProfile } from './act1-sim-policy';
import { resolveSimMixedPack } from './act1-sim-scoring';
import { runAutoBattle } from './ai-battle-bot';
import { BattleSession } from './battle';
import { getInitialBlankPrepForFloor, resolveRunBattleEnemy } from './battle-scaling';
import { allocateRehearsalPointInRun, getMemberRunPermScoreBonus } from './member-roster';
import type { BattleScoreSample } from './monte-carlo-mode-b-purity';
import { getCardMechanismTags, MEMBER_MECHANISM_TAGS } from './pack-affinity';
import { chooseRehearsalGainPoint, chooseRehearsalRestStamina, ensureRehearsalRoom, leaveRehearsalRoom } from './rehearsal';
import {
  abandonRewardCharPack,
  claimRewardBonusCraftedCard,
  claimRewardGold,
  claimRewardRelic,
  confirmRewardMixedPack,
  confirmRewardPack,
  decideRewardPackCard,
  enterBattleReward,
  leaveRewardRoom,
  openRewardCharPack,
  openRewardMixedPack,
  openRewardPack,
  pickRewardCharPackMember,
  recycleRewardMixedPackSlot,
} from './reward';
import type { RunController } from './run-state';
import type { RunState } from './run-types';
import { enterDefeatSummary } from './summary';

const PURPLE_MEMBERS = new Set(['member_bocchi', 'member_kikuri', 'member_nina', 'member_rupa', 'member_uika']);
const PURPLE_CARDS = new Set([
  'red_out_of_control',
  'red_getting_louder',
  'blue_tank_pressure',
  'yellow_deep_breath',
  'yellow_distortion_wave',
  'quest_middle_finger',
]);
const PURPLE_RELICS = new Set(['relic_feedback_suppressor', 'relic_soul_gem']);

/** 判定整局是否属于「紫牌流」构筑（供模式 B 监控紫牌流胜率） */
export function isPurpleArchetypeRun(state: RunState): boolean {
  if (state.relicIds.some((id) => PURPLE_RELICS.has(id))) return true;
  if (state.members.some((m) => PURPLE_MEMBERS.has(m.defId))) return true;
  const purpleCardCount = state.deck.filter((c) => PURPLE_CARDS.has(c.defId)).length;
  return purpleCardCount >= 2;
}

/** 面向全 5 乐队 25 核心角色的排练点优先分配目标（含 3★ 双倍与协同优先级） */
export function pickBestRehearsalTargetAllBands(state: RunState): string | null {
  const nonN = state.members
    .map((m) => ({ m, def: MEMBER_BY_ID.get(m.defId) }))
    .filter((x) => x.def && x.def.rarity !== 'N');
  if (nonN.length === 0) return null;

  const hasAnon = nonN.some((x) => x.m.defId === 'member_anon');
  const priorityBonus: Readonly<Record<string, number>> = {
    member_rana: 26,
    member_tomori: 24,
    member_bocchi: 24,
    member_yui: 24,
    member_momoka: 24,
    member_sakiko: 22,
    member_mutsumi: 20,
    member_nina: 20,
    member_taki: 16,
    member_soyo: 15,
    member_mio: 16,
    member_nyamu: 16,
    member_kikuri: 16,
  };

  const ranked = [...nonN].sort((a, b) => {
    const scoreOf = (x: (typeof nonN)[number]): number => {
      let s = x.m.star >= 3 ? 200 : x.m.star * 24 + (x.m.starPoints ?? 0) * 8;
      if (hasAnon && x.m.defId === 'member_anon' && nonN.length >= 2) s -= 45;
      s += priorityBonus[x.m.defId] ?? 10;
      s += x.def?.baseScore ?? 0;
      return s;
    };
    return scoreOf(b) - scoreOf(a);
  });
  return ranked[0]?.m.defId ?? null;
}

/** 根据 25 名核心角色的机制标签计算模式 B 抓牌流派亲和加成 */
export function getFullPoolSynergyBonus(state: RunState, cardId: string): number {
  const card = CARD_BY_ID.get(cardId);
  if (!card) return 0;
  const cardTags = new Set(getCardMechanismTags(card));
  if (cardTags.size === 0) return 0;

  let bonus = 0;
  for (const m of state.members) {
    const tags = MEMBER_MECHANISM_TAGS[m.defId];
    if (!tags) continue;
    for (const tag of tags) {
      if (cardTags.has(tag)) bonus += 6;
    }
  }
  return Math.min(24, bonus);
}

export function createNoopStorage(): StorageAdapter {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, v); },
    removeItem: (k) => { store.delete(k); },
  };
}

export function handleModeBRehearsal(run: RunController): void {
  const room = ensureRehearsalRoom(run);
  if (!room) { leaveRehearsalRoom(run); return; }
  const s = run.state;
  const targetId = pickBestRehearsalTargetAllBands(s);
  const needBossStamina = s.floor >= 9 && s.stamina <= 2;
  const shouldRest = s.stamina < s.maxStamina && (s.stamina <= 1 || needBossStamina || !targetId);
  if (shouldRest) {
    chooseRehearsalRestStamina(run);
  } else {
    chooseRehearsalGainPoint(run);
    while (run.state.rehearsalPoints > 0) {
      const nextTarget = pickBestRehearsalTargetAllBands(run.state);
      if (!nextTarget || !allocateRehearsalPointInRun(run, nextTarget).ok) break;
    }
  }
  leaveRehearsalRoom(run);
}

export interface ModeBBattleResult {
  outcome: 'victory' | 'defeat' | 'retreat';
  act: 1 | 2 | 3;
  scoreAtTurn6: number;
  isBoss: boolean;
  sample: BattleScoreSample;
  session: BattleSession;
  staminaConsumed: number;
}

/** 执行模式 B 单场战斗并结算战利品（纯逻辑，从 monte-carlo-mode-b.ts 拆分保 350 行红线） */
export function executeModeBBattle(run: RunController, profile: SimPlayerProfile): ModeBBattleResult {
  const s = run.state;
  const act = s.act;
  const enemy = resolveRunBattleEnemy(s);
  const sortedMembers = [...s.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const initialNervousStacks = Number(s.eventFlags?.nextBattleNervous ?? 0);
  const rawLocked = typeof s.eventFlags?.nextBattleLockedMemberIds === 'string' ? s.eventFlags.nextBattleLockedMemberIds : '';
  const initialLockedMemberIds = rawLocked ? rawLocked.split(',').filter(Boolean) : [];
  const rawBsCards = typeof s.eventFlags?.nextBattleBackstageCardIds === 'string' ? s.eventFlags.nextBattleBackstageCardIds : '';
  const initialBackstageCardIds = rawBsCards ? rawBsCards.split(',').filter(Boolean) : [];
  if (s.eventFlags) {
    if (initialNervousStacks > 0) s.eventFlags.nextBattleNervous = 0;
    if (rawLocked) s.eventFlags.nextBattleLockedMemberIds = '';
    if (rawBsCards) s.eventFlags.nextBattleBackstageCardIds = '';
  }
  let staminaConsumed = 0;
  const session = new BattleSession({
    enemy,
    runFloor: (s.act - 1) * 10 + s.floor,
    specialAffix: s.currentRoom?.specialAffix,
    initialGold: s.gold,
    members: sortedMembers.map((m) => MEMBER_BY_ID.get(m.defId)!),
    memberLevels: sortedMembers.map((m) => m.level),
    memberStars: sortedMembers.map((m) => m.star ?? 1),
    memberPermBonuses: sortedMembers.map((m) => getMemberRunPermScoreBonus(m)),
    relicIds: s.relicIds,
    relicCounters: s.relicCounters,
    initialNervousStacks,
    initialLockedMemberIds,
    initialBackstageCardIds,
    initialBlankPrepCount: getInitialBlankPrepForFloor(s.floor, s.act),
    initialStamina: s.stamina,
    onConsumeStamina: () => {
      const ok = run.consumeStamina(1);
      if (ok) staminaConsumed += 1;
      return ok;
    },
    onRestoreStamina: (amount) => run.restoreStamina(amount),
    onConsumeRelic: (relicId) => { run.removeRelic(relicId); },
    runDeck: s.deck,
    rng: run.rng,
  });
  const res = runAutoBattle(session, 'smart');
  if (res.outcome === 'victory') {
    const reward = enterBattleReward(run, {
      turnsUsed: res.turnsUsed,
      maxTurns: session.state.maxTurns,
      scoreEarned: res.totalScore,
    });
    claimRewardGold(run);
    if (reward.relicId) claimRewardRelic(run);
    if (reward.bonusRelicId) claimRewardRelic(run);
    if (reward.bonusCraftedCard) claimRewardBonusCraftedCard(run);
    if (reward.mixedPack) {
      openRewardMixedPack(run);
      resolveSimMixedPack(
        run,
        reward.mixedPack,
        profile,
        (slotIndex) => { recycleRewardMixedPackSlot(run, slotIndex); },
        (replaceSlot) => {
          confirmRewardMixedPack(run, typeof replaceSlot === 'number' ? { replaceSlotIndex: replaceSlot } : undefined);
        },
      );
    }
    if (reward.charPack) {
      openRewardCharPack(run);
      resolveSimCharPack(run, reward.charPack, profile, (id, slot) => { pickRewardCharPackMember(run, id, slot); }, () => { abandonRewardCharPack(run); });
    }
    if (reward.pack) {
      openRewardPack(run);
      decideSimPackCards(reward.pack, s.deck.length, profile, (slot, dec) => decideRewardPackCard(run, slot, dec));
      confirmRewardPack(run);
    }
    leaveRewardRoom(run);
  } else if (res.outcome === 'retreat') {
    run.transitionTo('map', { room: null });
  } else {
    enterDefeatSummary(run, { turnsUsed: res.turnsUsed, scoreEarned: res.totalScore });
  }
  return {
    outcome: res.outcome,
    act,
    scoreAtTurn6: res.scoreAtTurn6,
    isBoss: enemy.tier === 'boss',
    sample: { score6: res.scoreAtTurn6, turnsUsed: res.turnsUsed, isBoss: enemy.tier === 'boss' },
    session,
    staminaConsumed,
  };
}
