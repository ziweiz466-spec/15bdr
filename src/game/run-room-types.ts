/**
 * 局内房间载荷类型（奖励 / 宝箱 / 排练室 / 商店 / 交互事件 / 卡包）
 * 从 run-types.ts 拆分，严守单文件 350 行红线。
 */
import type { CardCraftKind, CardPackTier, MemberCraftKind } from '../content/types';

/** 地图节点类型 */
export type RunNodeKind =
  | 'battle_easy'
  | 'battle_hard'
  | 'elite'
  | 'elite_headliner'
  | 'boss'
  | 'rehearsal'
  | 'shop'
  | 'event'
  | 'chest';

export type RewardCardSlotKind = 'general' | 'exclusive' | 'exclusive_fallback';

export interface RewardCardOption {
  cardId: string;
  slotIndex: 0 | 1 | 2 | 3;
  slotKind: RewardCardSlotKind;
  ownerMemberId?: string;
  fallbackReason?: 'no_lv2_member' | 'empty_exclusive_pool';
  craft?: CardCraftKind;
  recycleGold?: number;
  /** 逐张分配决定：'keep' 收入卡组 / 'recycle' 回收换金 / null 未决定 */
  decision?: 'keep' | 'recycle' | null;
}

export interface CardPackPayload {
  tier: CardPackTier;
  opened: boolean;
  confirmed: boolean;
  cards: RewardCardOption[];
  recycledGoldTotal: number;
  keptCardIds: string[];
}

export interface BattleMvpSummary {
  memberDefId: string;
  memberName: string;
  contributionScore: number;
  sharePercent: number;
  peakSingleTurnScore: number;
}

export interface BattleRewardPayload {
  nodeKind: RunNodeKind;
  enemyId: string;
  enemyName: string;
  turnsUsed: number;
  maxTurns: number;
  remainingTurns: number;
  scoreEarned?: number;
  targetScore?: number;
  mvp?: BattleMvpSummary;
  baseGold: number;
  turnBonusGold: number;
  totalGold: number;
  rehearsalPoints: number;
  goldClaimed: boolean;
  rehearsalClaimed: boolean;
  relicBonusGold?: number;
  relicId?: string | null;
  relicClaimed?: boolean;
  /** P2-6e 分档卡包载荷（同步兼容旧 cardOptions 字段） */
  pack?: CardPackPayload;
  cardOptions: RewardCardOption[];
  pickedCardId: string | null;
  skippedCard: boolean;
  isBossVictory: boolean;
}

export interface ChestPayload {
  nodeKind: RunNodeKind;
  relicId: string | null;
  memberCraftReward?: { memberDefId: string; craft: MemberCraftKind } | null;
  bonusGold: number;
  opened: boolean;
  claimed: boolean;
  emptyPoolFallback: boolean;
}

export type RehearsalPrimaryAction = 'gain_points' | 'remove_card' | 'member_base_buff' | 'exclusive_card';

export interface RehearsalLv2Choice {
  memberDefId: string;
  candidateCardIds: string[];
  pickedCardId: string | null;
  skipped: boolean;
}

export interface RehearsalExclusiveChoice {
  candidateCardIds: string[];
  pickedCardId: string | null;
  skipped: boolean;
}

export interface RehearsalPayload {
  nodeKind: RunNodeKind;
  primaryAction: RehearsalPrimaryAction | null;
  pointsGained: number;
  removedCardId: string | null;
  buffedMemberId?: string | null;
  pendingExclusiveChoice?: RehearsalExclusiveChoice | null;
  pendingLv2Choice: RehearsalLv2Choice | null;
}

export interface ShopCardOffer {
  offerId: string;
  cardId: string;
  price: number;
  sold: boolean;
}

export interface ShopRelicOffer {
  offerId: string;
  relicId: string;
  price: number;
  sold: boolean;
}

export interface ShopPackOffer {
  offerId: string;
  tier: 'common' | 'select';
  price: number;
  sold: boolean;
}

export interface ShopPayload {
  nodeKind: RunNodeKind;
  cards: ShopCardOffer[];
  relics: ShopRelicOffer[];
  packs?: ShopPackOffer[];
  activePack?: CardPackPayload | null;
  removeUsed: boolean;
  removedCardId: string | null;
}

export type FlipTileKind = 'gold_35' | 'craft_random' | 'pack_common' | 'noise';

export type EventMinigameState =
  | {
      kind: 'flip';
      tiles: FlipTileKind[];
      revealed: boolean[];
      noiseHits: number;
      busted: boolean;
      cashedOut: boolean;
    }
  | {
      kind: 'rhythm';
      started: boolean;
      completed: boolean;
      hits: number;
    }
  | {
      kind: 'knob';
      stage: 0 | 1 | 2 | 3;
      exploded: boolean;
      stopped: boolean;
    };

export interface DynamicEventChoiceView {
  id: string;
  label: string;
  resultHint: string;
  memberDefId?: string;
  disabled?: boolean;
  disabledReason?: string;
}

export interface EventPayload {
  nodeKind: RunNodeKind;
  eventId: string;
  chosenId: string | null;
  pendingRemoveCount: number;
  pendingCraftPool?: CardCraftKind[];
  activePack?: CardPackPayload | null;
  minigame?: EventMinigameState;
  dynamicChoices?: DynamicEventChoiceView[];
  resultLines: string[];
  addedCardIds: string[];
  addedRelicIds: string[];
  removedCardIds: string[];
  goldDelta: number;
  rehearsalPointsDelta: number;
  resolved: boolean;
}

/** 当前所在房间的可恢复上下文（用于刷新 SL 精确回到房间入口） */
export interface RunRoomPayload {
  nodeId?: string;
  nodeKind?: RunNodeKind;
  fromQuestionMark?: boolean;
  enemyId?: string;
  rewardGold?: number;
  rewardCardIds?: string[];
  rewardClaimedCard?: boolean;
  reward?: BattleRewardPayload;
  eventId?: string;
  event?: EventPayload;
  chestRelicId?: string;
  chest?: ChestPayload;
  rehearsal?: RehearsalPayload;
  shop?: ShopPayload;
  outcome?: 'victory' | 'defeat';
}
