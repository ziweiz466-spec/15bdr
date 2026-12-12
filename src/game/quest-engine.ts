/**
 * V6.0 【任务】后台追踪与同名叠加引擎（纯逻辑，严禁依赖 DOM 或浏览器 API）
 * D-044 规则：
 * 1. 非驻场占 1 常规格，可作解放/消耗代价；
 * 2. 严格仅在后台区时记录任务进度（不在后台期间不推进进度）；
 * 3. 在后台区达成条件瞬间自动消耗并赋予永久光环；
 * 4. 允许携带并完成复数张同名任务卡，光环效果叠加。
 */
import type { CardColor, QuestId } from '../content/types';
import { countBackstageDistinctColors } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import { onGbcPurpleGenerated } from './member-passives-flip';
import { QUEST_CATALOG, type BattleQuestState, type QuestCompletionEvent } from './quest-catalog';
import { onRelicPurpleGenerated } from './relic-hooks-extra';

export { countBackstageDistinctColors, QUEST_CATALOG, type BattleQuestState, type QuestCompletionEvent };

let syncingQuestsDepth = 0;

function ensureQuestRegistered(state: BattleState, questId: QuestId): BattleQuestState {
  const existing = state.quests.find((q) => q.id === questId);
  if (existing) {
    if (existing.completedCount === undefined) {
      existing.completedCount = existing.completed ? 1 : 0;
    }
    return existing;
  }
  const meta = QUEST_CATALOG[questId];
  const created: BattleQuestState = {
    id: meta.id,
    name: meta.name,
    color: meta.color,
    progress: 0,
    target: meta.target,
    completed: false,
    completedCount: 0,
    goalText: meta.goalText,
    rewardText: meta.rewardText,
  };
  state.quests.push(created);
  return created;
}

export function activateBattleQuest(state: BattleState, questId: QuestId): BattleQuestState {
  const quest = ensureQuestRegistered(state, questId);
  syncBattleQuests(state);
  return quest;
}

export function isQuestCardInBackstage(state: BattleState, questId: QuestId): boolean {
  return state.backstage.some((c) => c.questId === questId);
}

export function getQuestProgressSnapshot(
  state: BattleState,
  questId: QuestId,
  card?: Pick<CardInstance, 'counter'>,
): { progress: number; target: number; completed: boolean; completedCount: number; inBackstage: boolean } {
  const q = state.quests.find((item) => item.id === questId);
  const meta = QUEST_CATALOG[questId];
  const completedCount = q ? (q.completedCount ?? (q.completed ? 1 : 0)) : 0;
  if (card) {
    return {
      progress: Math.min(meta.target, card.counter ?? 0),
      target: meta.target,
      completed: false,
      completedCount,
      inBackstage: true,
    };
  }
  return {
    progress: q ? q.progress : 0,
    target: q ? q.target : meta.target,
    completed: completedCount > 0,
    completedCount,
    inBackstage: isQuestCardInBackstage(state, questId),
  };
}

export function recordPurpleGenerated(state: BattleState, count = 1): void {
  if (count <= 0) return;
  state.battleCounters.purpleGeneratedOrConsumed += count;
  for (const bsCard of state.backstage) {
    if (bsCard.questId === 'quest_middle_finger') {
      bsCard.counter = Math.min(QUEST_CATALOG.quest_middle_finger.target, (bsCard.counter ?? 0) + count);
    }
  }
  onRelicPurpleGenerated(state);
  onGbcPurpleGenerated(state);
  syncBattleQuests(state);
}

export function recordPurpleConsumed(state: BattleState, count = 1): void {
  if (count <= 0) return;
  state.battleCounters.purpleGeneratedOrConsumed += count;
  for (const bsCard of state.backstage) {
    if (bsCard.questId === 'quest_middle_finger') {
      bsCard.counter = Math.min(QUEST_CATALOG.quest_middle_finger.target, (bsCard.counter ?? 0) + count);
    }
  }
  syncBattleQuests(state);
}

/** 记录本战卡牌消耗至后台区内的【极简主义】（仅后台计进度） */
export function recordCardExhaustedForQuests(state: BattleState, count = 1): void {
  if (count <= 0) return;
  let updated = false;
  for (const bsCard of state.backstage) {
    if (bsCard.questId === 'quest_minimalism') {
      bsCard.counter = Math.min(QUEST_CATALOG.quest_minimalism.target, (bsCard.counter ?? 0) + count);
      updated = true;
    }
  }
  if (updated && syncingQuestsDepth === 0) syncBattleQuests(state);
}

/** 记录回合末保留手牌至后台区内的【静谧守望】（仅后台计进度） */
export function recordRetainedCardsForQuests(state: BattleState, retainedCount: number): void {
  if (retainedCount <= 0) return;
  let updated = false;
  for (const bsCard of state.backstage) {
    if (bsCard.questId === 'quest_quiet_watch') {
      bsCard.counter = Math.min(QUEST_CATALOG.quest_quiet_watch.target, (bsCard.counter ?? 0) + retainedCount);
      updated = true;
    }
  }
  if (updated) syncBattleQuests(state);
}

/** 记录本回合出牌数与同色累计至后台区内的【极速节拍挑战】与【完美连奏】 */
export function recordCardPlayedForQuests(state: BattleState, playWeight = 1, cardColor?: CardColor): void {
  if (playWeight <= 0) return;
  for (const bsCard of state.backstage) {
    if (bsCard.questId === 'quest_speed_beat') {
      bsCard.counter = Math.min(QUEST_CATALOG.quest_speed_beat.target, (bsCard.counter ?? 0) + playWeight);
    } else if (bsCard.questId === 'quest_perfect_combo' && cardColor) {
      const map = (bsCard.questColorCounts ??= {});
      const colors: CardColor[] = cardColor === 'prism' ? ['red', 'blue', 'yellow'] : [cardColor];
      for (const c of colors) {
        map[c] = (map[c] ?? 0) + playWeight;
      }
      const peak = Math.max(0, ...Object.values(map).map((v) => v ?? 0));
      bsCard.counter = Math.min(QUEST_CATALOG.quest_perfect_combo.target, peak);
    }
  }
}

/** 回合结束清空单回合任务卡（极速节拍挑战 / 完美连奏）的临时计数 */
export function resetTurnQuestsProgress(state: BattleState): void {
  const piles = [state.backstage, state.hand, state.drawPile, state.discardPile];
  for (const pile of piles) {
    for (const card of pile) {
      if (card.questId === 'quest_speed_beat' || card.questId === 'quest_perfect_combo') {
        card.counter = 0;
        card.questColorCounts = undefined;
      }
    }
  }
}

function measureGuitarHeroPeak(state: BattleState): number {
  let peak = 0;
  for (const m of state.members) {
    if (m.absent) continue;
    const score = Math.max(0, m.baseScore + m.permBonus + m.tempBonus);
    if (score > peak) peak = score;
  }
  return peak;
}

export function syncBattleQuests(state: BattleState): boolean {
  for (const bsCard of state.backstage) {
    if (bsCard.questId) ensureQuestRegistered(state, bsCard.questId);
  }

  let newlyCompleted = false;
  syncingQuestsDepth += 1;
  try {
    for (let pass = 0; pass < 8; pass += 1) {
      const guitarPeak = measureGuitarHeroPeak(state);
      const distinctColors = countBackstageDistinctColors(state.backstage);

      for (const bsCard of state.backstage) {
        if (!bsCard.questId) continue;
        const meta = QUEST_CATALOG[bsCard.questId];
        if (bsCard.questId === 'quest_guitar_hero') {
          bsCard.counter = Math.min(meta.target, guitarPeak);
        } else if (bsCard.questId === 'quest_colorful_live') {
          bsCard.counter = Math.min(meta.target, distinctColors);
        } else {
          bsCard.counter = Math.min(meta.target, bsCard.counter ?? 0);
        }
      }

      const completedList = state.backstage.filter(
        (bsCard) => bsCard.questId && (bsCard.counter ?? 0) >= QUEST_CATALOG[bsCard.questId].target,
      );
      if (completedList.length === 0) break;

      for (const doneCard of completedList) {
        const idx = state.backstage.indexOf(doneCard);
        if (idx < 0 || !doneCard.questId) continue;
        state.backstage.splice(idx, 1);
        const quest = ensureQuestRegistered(state, doneCard.questId);
        doneCard.zeroedByEnemy = false;
        state.exhaustPile.push(doneCard);
        state.battleCounters.extraFlags ??= {};
        state.battleCounters.extraFlags.exhaustedCount =
          Number(state.battleCounters.extraFlags.exhaustedCount ?? 0) + 1;
        recordCardExhaustedForQuests(state, 1);
        state.pendingQuestCompletions ??= [];
        state.pendingQuestCompletions.push({
          questId: quest.id,
          cardUid: doneCard.uid,
          cardName: doneCard.name,
          color: quest.color,
          rewardText: quest.rewardText,
        });
        quest.completedCount = (quest.completedCount ?? (quest.completed ? 1 : 0)) + 1;
        quest.completed = true;
        quest.progress = quest.target;
        newlyCompleted = true;
      }
    }
  } finally {
    syncingQuestsDepth -= 1;
  }

  const persistentCounterQuests = new Set<QuestId>(['quest_middle_finger', 'quest_minimalism', 'quest_quiet_watch']);
  for (const quest of state.quests) {
    const inBs = state.backstage.filter((c) => c.questId === quest.id);
    if (inBs.length > 0) {
      quest.progress = Math.max(...inBs.map((c) => Math.min(quest.target, c.counter ?? 0)));
    } else if ((quest.completedCount ?? 0) > 0) {
      quest.progress = quest.target;
    } else {
      const offCopies = [...state.hand, ...state.drawPile, ...state.discardPile].filter((c) => c.questId === quest.id);
      quest.progress =
        persistentCounterQuests.has(quest.id) && offCopies.length > 0
          ? Math.max(...offCopies.map((c) => Math.min(quest.target, c.counter ?? 0)))
          : 0;
    }
  }
  return newlyCompleted;
}

export function drainPendingQuestCompletions(state: BattleState): QuestCompletionEvent[] {
  if (!state.pendingQuestCompletions || state.pendingQuestCompletions.length === 0) return [];
  return state.pendingQuestCompletions.splice(0);
}

export function getCompletedQuestCount(state: BattleState, questId: QuestId): number {
  const q = state.quests.find((item) => item.id === questId);
  if (!q) return 0;
  return Math.max(q.completedCount ?? 0, q.completed ? 1 : 0);
}

export function isQuestCompleted(state: BattleState, questId: QuestId): boolean {
  return getCompletedQuestCount(state, questId) > 0;
}

export function isPurpleInverted(state: BattleState): boolean {
  return isQuestCompleted(state, 'quest_middle_finger');
}

export function getCompletedQuestDrawBonus(state: BattleState): number {
  return getCompletedQuestCount(state, 'quest_speed_beat') + getCompletedQuestCount(state, 'quest_minimalism');
}

export function getQuestMinimalismHandLimitBonus(state: BattleState): number {
  return getCompletedQuestCount(state, 'quest_minimalism');
}

export function getQuestPerfectComboBaseMult(state: BattleState): number {
  const count = getCompletedQuestCount(state, 'quest_perfect_combo');
  return count > 0 ? Number((0.2 * count).toFixed(4)) : 0;
}

export function getQuestQuietWatchIndepMult(state: BattleState, retainedCount: number): number {
  const count = getCompletedQuestCount(state, 'quest_quiet_watch');
  if (count <= 0 || retainedCount <= 0) return 1;
  return Number(Math.pow(1.1, retainedCount * count).toFixed(4));
}

export function getQuestGuitarHeroBonusFactor(state: BattleState, memberScore: number): number {
  const count = getCompletedQuestCount(state, 'quest_guitar_hero');
  if (memberScore > 30 && count > 0) return Number(Math.pow(1.5, count).toFixed(4));
  return 1;
}

export function getQuestColorfulIndepMult(state: BattleState, backstageCards?: readonly CardInstance[]): number {
  const count = getCompletedQuestCount(state, 'quest_colorful_live');
  if (count <= 0) return 1;
  const distinct = countBackstageDistinctColors(backstageCards ?? state.backstage);
  return distinct > 0 ? Number(Math.pow(1.15, distinct * count).toFixed(4)) : 1;
}
