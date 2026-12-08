/**
 * V5.1 【任务】跨回合状态机与永久光环引擎（纯逻辑，严禁依赖 DOM 或浏览器 API）
 * 支持四大终局任务：吉他英雄之路 / 极速节拍挑战 / 五彩斑斓的Live / 向世界竖起中指。
 */
import type { CardColor, QuestId } from '../content/types';
import type { BattleState, CardInstance } from './battle-types';
import { onGbcPurpleGenerated } from './member-passives-flip';

export interface BattleQuestState {
  id: QuestId;
  name: string;
  color: CardColor;
  progress: number;
  target: number;
  completed: boolean;
  goalText: string;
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
    target: 10,
    goalText: '单回合打出 10 张牌',
    rewardText: '每回合多抽 2 张牌',
  },
  quest_colorful_live: {
    id: 'quest_colorful_live',
    name: '五彩斑斓的Live',
    color: 'yellow',
    target: 4,
    goalText: '后台同时集齐 4 种颜色',
    rewardText: '演奏独立倍率 ×1.6',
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

/** 统计后台当前存在的不同颜色种类（彩牌 prism 同时计入红/黄/蓝三色） */
export function countBackstageDistinctColors(backstage: readonly Pick<CardInstance, 'color'>[]): number {
  const colors = new Set<CardColor>();
  for (const card of backstage) {
    if (card.color === 'prism') {
      colors.add('red');
      colors.add('blue');
      colors.add('yellow');
    } else {
      colors.add(card.color);
    }
  }
  return colors.size;
}

/** 激活指定任务（重复打出同一任务卡不会重复添加），并立即同步当前进度 */
export function activateBattleQuest(state: BattleState, questId: QuestId): BattleQuestState {
  const existing = state.quests.find((q) => q.id === questId);
  if (existing) {
    syncBattleQuests(state);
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
    goalText: meta.goalText,
    rewardText: meta.rewardText,
  };
  state.quests.push(created);
  syncBattleQuests(state);
  return created;
}

/** 记录本战生成紫牌（供【任务】向世界竖起中指累计与井芹仁菜被动触发） */
export function recordPurpleGenerated(state: BattleState, count = 1): void {
  if (count <= 0) return;
  state.battleCounters.purpleGeneratedOrConsumed += count;
  onGbcPurpleGenerated(state);
  syncBattleQuests(state);
}

/** 记录本战消耗紫牌（供【任务】向世界竖起中指累计） */
export function recordPurpleConsumed(state: BattleState, count = 1): void {
  if (count <= 0) return;
  state.battleCounters.purpleGeneratedOrConsumed += count;
  syncBattleQuests(state);
}

function measureQuestCurrentProgress(state: BattleState, questId: QuestId): number {
  if (questId === 'quest_guitar_hero') {
    let peak = 0;
    for (const m of state.members) {
      if (m.absent) continue;
      const score = Math.max(0, m.baseScore + m.permBonus + m.tempBonus);
      if (score > peak) peak = score;
    }
    return peak;
  }
  if (questId === 'quest_speed_beat') {
    return state.turnCounters.cardsPlayed;
  }
  if (questId === 'quest_colorful_live') {
    return countBackstageDistinctColors(state.backstage);
  }
  return state.battleCounters.purpleGeneratedOrConsumed;
}

/** 同步所有已激活任务的实时进度与完成状态（单调保留最高进度，达成后永久生效） */
export function syncBattleQuests(state: BattleState): boolean {
  let newlyCompleted = false;
  for (const quest of state.quests) {
    if (quest.completed) continue;
    const cur = measureQuestCurrentProgress(state, quest.id);
    if (cur > quest.progress) quest.progress = Math.min(quest.target, cur);
    if (quest.progress >= quest.target) {
      quest.progress = quest.target;
      quest.completed = true;
      newlyCompleted = true;
    }
  }
  return newlyCompleted;
}

export function isQuestCompleted(state: BattleState, questId: QuestId): boolean {
  return state.quests.some((q) => q.id === questId && q.completed);
}

/** 任务【向世界竖起中指】完成后，所有紫牌惩罚翻转为等额增益 */
export function isPurpleInverted(state: BattleState): boolean {
  return isQuestCompleted(state, 'quest_middle_finger');
}

/** 任务【极速节拍挑战】完成后，每回合多抽 2 牌 */
export function getCompletedQuestDrawBonus(state: BattleState): number {
  return isQuestCompleted(state, 'quest_speed_beat') ? 2 : 0;
}

/** 任务【吉他英雄之路】完成后，单人演奏能力值超过 30 分时额外 ×1.5 */
export function getQuestGuitarHeroBonusFactor(state: BattleState, memberScore: number): number {
  if (memberScore > 30 && isQuestCompleted(state, 'quest_guitar_hero')) {
    return 1.5;
  }
  return 1;
}

/** 任务【五彩斑斓的Live】完成后，演奏独立倍率 ×1.6 */
export function getQuestColorfulIndepMult(state: BattleState): number {
  return isQuestCompleted(state, 'quest_colorful_live') ? 1.6 : 1;
}
