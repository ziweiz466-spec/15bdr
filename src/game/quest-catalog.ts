/**
 * V6.0 跨回合【任务】目录与数据结构（从 quest-engine.ts 拆分，严守 350 行红线）
 */
import type { CardColor, QuestId } from '../content/types';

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

export interface QuestMeta {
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
  quest_minimalism: {
    id: 'quest_minimalism',
    name: '极简主义',
    color: 'blue',
    target: 8,
    goalText: '本战累计消耗 8 张牌',
    rewardText: '每回合抽牌数与手牌上限 +1',
  },
  quest_perfect_combo: {
    id: 'quest_perfect_combo',
    name: '完美连奏',
    color: 'red',
    target: 3,
    goalText: '在后台累计触发 3 次【连击】',
    rewardText: '每当你触发【连击】，全队基础倍率 +0.2',
  },
  quest_quiet_watch: {
    id: 'quest_quiet_watch',
    name: '静谧守望',
    color: 'yellow',
    target: 6,
    goalText: '累计回合末保留 6 张手牌',
    rewardText: '回合末每保留 1 牌，下回合独立倍率 ×1.1',
  },
};
