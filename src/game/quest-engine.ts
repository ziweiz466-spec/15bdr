/**
 * V5.3 【任务】后台追踪与同名叠加引擎（纯逻辑，严禁依赖 DOM 或浏览器 API）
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
import { onRelicCardExhausted, onRelicPurpleGenerated } from './relic-hooks-extra';

export interface BattleQuestState {
  id: QuestId;
  name: string;
  color: CardColor;
  progress: number;
  target: number;
  completed: boolean;
  completedCount?: number;
  goalText: string;
  rewardText: string;
}

export interface QuestCompletionEvent {
  questId: QuestId;
  cardUid: string;
  cardName: string;
  color: CardColor;
  rewardText: string;
}

interface QuestMeta {
  id: QuestId;
  name: string;
  color: CardColor;
  target: number;
  goalText: string;
  rewardText: string;
}

export const QUEST_CATALOG: Readonly<Record<QuestId, QuestMeta>> = {
  quest_guitar_hero: {
    id: 'quest_guitar_hero',
    name: '吉他英雄之路',
    color: 'red',
    target: 35,
    goalText: '单人叠加至 35 分',
    rewardText: '演奏时超 30 分角色额外 ×1.5',
  },
  quest_speed_beat: {
    id: 'quest_speed_beat',
    name: '极速节拍挑战',
    color: 'blue',
    target: 6,
    goalText: '单回合打出 6 张牌',
    rewardText: '每回合多抽 1 张牌',
  },
  quest_colorful_live: {
    id: 'quest_colorful_live',
    name: '五彩斑斓的Live',
    color: 'yellow',
    target: 5,
    goalText: '后台同时集齐 5 种颜色',
    rewardText: '演奏时后台每有 1 种颜色独立 ×1.15',
  },
  quest_middle_finger: {
    id: 'quest_middle_finger',
    name: '向世界竖起中指',
    color: 'purple',
    target: 6,
    goalText: '累计生成或消耗 6 张紫牌',
    rewardText: '所有紫牌惩罚翻转为等额增益',
  },
};

export { countBackstageDistinctColors };

/** 确保指定任务已注册到任务状态表（已存在时直接复用，绝不覆盖已完成次数） */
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

/** 激活指定任务，并立即同步当前在后台的任务进度与完成判定 */
export function activateBattleQuest(state: BattleState, questId: QuestId): BattleQuestState {
  const quest = ensureQuestRegistered(state, questId);
  syncBattleQuests(state);
  return quest;
}

/** 查询对应任务卡当前是否位于后台区 */
export function isQuestCardInBackstage(state: BattleState, questId: QuestId): boolean {
  return state.backstage.some((c) => c.questId === questId);
}

/** 获取指定任务（或特定任务卡实例）的实时进度快照 */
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

/** 记录本战生成紫牌（仅在后台区内的【向世界竖起中指】才会累计任务进度） */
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

/** 记录本战消耗紫牌（仅在后台区内的【向世界竖起中指】才会累计任务进度） */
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

/** 记录本回合出牌数至后台区内的【极速节拍挑战】（仅后台计进度） */
export function recordCardPlayedForQuests(state: BattleState, playWeight = 1): void {
  if (playWeight <= 0) return;
  for (const bsCard of state.backstage) {
    if (bsCard.questId === 'quest_speed_beat') {
      bsCard.counter = Math.min(QUEST_CATALOG.quest_speed_beat.target, (bsCard.counter ?? 0) + playWeight);
    }
  }
}

/** 回合结束清空单回合任务卡（极速节拍挑战）的临时计数 */
export function resetTurnQuestsProgress(state: BattleState): void {
  const piles = [state.backstage, state.hand, state.drawPile, state.discardPile];
  for (const pile of piles) {
    for (const card of pile) {
      if (card.questId === 'quest_speed_beat') {
        card.counter = 0;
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

/**
 * 同步后台区任务卡的实时进度与完成状态：
 * 1. 严格仅在后台区时记录任务进度（离场不推进，但保留既有事件型进度或受当前局面约束）；
 * 2. 允许复数同名任务卡各自独立在后台追踪与达成，完成时全部消耗并叠加光环次数。
 */
export function syncBattleQuests(state: BattleState): boolean {
  for (const bsCard of state.backstage) {
    if (bsCard.questId) ensureQuestRegistered(state, bsCard.questId);
  }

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

  const completedList: CardInstance[] = [];
  for (const bsCard of state.backstage) {
    if (!bsCard.questId) continue;
    const meta = QUEST_CATALOG[bsCard.questId];
    if ((bsCard.counter ?? 0) >= meta.target) {
      completedList.push(bsCard);
    }
  }

  let newlyCompleted = false;
  for (const doneCard of completedList) {
    const idx = state.backstage.indexOf(doneCard);
    if (idx < 0 || !doneCard.questId) continue;
    state.backstage.splice(idx, 1);
    const quest = ensureQuestRegistered(state, doneCard.questId);
    doneCard.zeroedByEnemy = false;
    state.exhaustPile.push(doneCard);
    onRelicCardExhausted(state, 1);
    if (!state.pendingQuestCompletions) state.pendingQuestCompletions = [];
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

  for (const quest of state.quests) {
    const inBs = state.backstage.filter((c) => c.questId === quest.id);
    if (inBs.length > 0) {
      quest.progress = Math.max(...inBs.map((c) => Math.min(quest.target, c.counter ?? 0)));
    } else if ((quest.completedCount ?? 0) > 0) {
      quest.progress = quest.target;
    } else {
      const offCopies = [...state.hand, ...state.drawPile, ...state.discardPile].filter(
        (c) => c.questId === quest.id,
      );
      quest.progress =
        quest.id === 'quest_middle_finger' && offCopies.length > 0
          ? Math.max(...offCopies.map((c) => Math.min(quest.target, c.counter ?? 0)))
          : 0;
    }
  }

  return newlyCompleted;
}

/** 取出并清空待播放的任务达成动画队列（由 UI 消费） */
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

/** 任务【向世界竖起中指】完成后，所有紫牌惩罚翻转为等额增益 */
export function isPurpleInverted(state: BattleState): boolean {
  return isQuestCompleted(state, 'quest_middle_finger');
}

/** 任务【极速节拍挑战】每完成 1 次，每回合多抽 1 牌（可叠加） */
export function getCompletedQuestDrawBonus(state: BattleState): number {
  return getCompletedQuestCount(state, 'quest_speed_beat');
}

/** 任务【吉他英雄之路】每完成 1 次，单人演奏能力值超过 30 分时额外 ×1.5（可叠加） */
export function getQuestGuitarHeroBonusFactor(state: BattleState, memberScore: number): number {
  const count = getCompletedQuestCount(state, 'quest_guitar_hero');
  if (memberScore > 30 && count > 0) {
    return Number(Math.pow(1.5, count).toFixed(4));
  }
  return 1;
}

/** 任务【五彩斑斓的Live】每完成 1 次，演奏时后台每有 1 种颜色独立倍率 ×1.15（可叠加） */
export function getQuestColorfulIndepMult(state: BattleState, backstageCards?: readonly CardInstance[]): number {
  const count = getCompletedQuestCount(state, 'quest_colorful_live');
  if (count <= 0) return 1;
  const distinct = countBackstageDistinctColors(backstageCards ?? state.backstage);
  return distinct > 0 ? Number(Math.pow(1.15, distinct * count).toFixed(4)) : 1;
}
