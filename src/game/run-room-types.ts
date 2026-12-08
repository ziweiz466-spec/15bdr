/**
 * 局内房间载荷类型（奖励 / 宝箱 / 排练室 / 商店 / 交互事件 / 卡包 / V5.0 角色卡包）
 * 从 run-types.ts 拆分，严守单文件 350 行红线。
 */
import type {
  CardCraftKind,
  CardPackTier,
  CharPackTier,
  MemberCraftKind,
  MemberRarity,
  RelicPool,
} from '../content/types';
import type { SpecialBattleAffixId } from './battle-affixes';
import type { MixedPackPayload, MixedPackTier } from './mixed-pack-types';

export type { MixedPackPayload, MixedPackSlot, MixedPackTier } from './mixed-pack-types';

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

/** V5.0 角色卡包单槽候选 */
export interface CharPackSlotOption {
  memberDefId: string;
  rarity: MemberRarity;
  slotIndex: 0 | 1 | 2;
}

/** V5.0 角色卡包载荷（新手招募包 / 普通角色包 / 高阶巡演包） */
export interface CharPackPayload {
  tier: CharPackTier;
  opened: boolean;
  resolved: boolean;
  isBossPack?: boolean;
  /** 开局新手 SR 招募包剩余免费换批重随次数（默认 1） */
  rerollsRemaining?: number;
  options: CharPackSlotOption[];
  pickedMemberDefId?: string | null;
  replacedSlotIndex?: number | null;
  abandoned?: boolean;
  recycleGoldGained?: number;
  resultSummary?: string;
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
  /** V5.1 5 选 1 混搭卡包（统一替代分立的通用包+角色包） */
  mixedPack?: MixedPackPayload | null;
  /** 兼容保留字段（旧存档用） */
  pack?: CardPackPayload;
  charPack?: CharPackPayload | null;
  /** 特殊战附加奖励：随机工艺稀有通用卡 */
  bonusCraftedCard?: { cardId: string; craft: CardCraftKind; claimed: boolean } | null;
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

export type RehearsalPrimaryAction =
  | 'rest_stamina'
  | 'gain_rehearsal_point'
  | 'free_star_up'
  | 'free_remove_card'
  | 'free_craft_card'
  | 'free_char_pack'
  | 'paid_star_up'
  | 'gain_points'
  | 'remove_card'
  | 'member_base_buff'
  | 'exclusive_card';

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
  /** V5.2 选项 A 休息回体实际恢复的体力值 */
  staminaRestored?: number;
  /** 兼容保留字段 */
  craftOptions?: CardCraftKind[];
  craftedCardId?: string | null;
  craftedKind?: CardCraftKind | null;
  activeCharPack?: CharPackPayload | null;
  starUpCount?: number;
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
  tier: 'common' | 'select' | 'character';
  price: number;
  sold: boolean;
  purchaseCount?: number;
}

export interface ShopCharPackOffer {
  offerId: string;
  tier: 'normal';
  price: number;
  sold: boolean;
}

export interface ShopPayload {
  nodeKind: RunNodeKind;
  cards: ShopCardOffer[];
  relics: ShopRelicOffer[];
  packs?: ShopPackOffer[];
  packBuyCount?: number;
  activePack?: CardPackPayload | null;
  activeMixedPack?: MixedPackPayload | null;
  starUpUsed?: boolean;
  starUpMemberId?: string | null;
  charPack?: ShopCharPackOffer | null;
  activeCharPack?: CharPackPayload | null;
  removeUsed: boolean;
  removedCardId: string | null;
}

export type FlipTileKind =
  | 'gold_35'
  | 'gold_40'
  | 'craft_random'
  | 'pack_common'
  | 'char_pack_normal'
  | 'noise';

export interface ItabagItemPlacement {
  itemId: string;
  kind: 'ticket' | 'sticker_pack' | 'glitter_badge' | 'standee' | 'cardboard_box';
  name: string;
  w: number;
  h: number;
  valueRank: number;
  row: number;
  col: number;
  rotated: boolean;
}

export interface ItabagPendingItem {
  itemId: string;
  kind: 'ticket' | 'sticker_pack' | 'glitter_badge' | 'standee';
  name: string;
  w: number;
  h: number;
  valueRank: number;
  rewardDesc: string;
}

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
    }
  | {
      kind: 'itabag';
      gridSize: 4;
      placed: ItabagItemPlacement[];
      queue: ItabagPendingItem[];
      clearsLeft: number;
      overflowed: boolean;
      evictedItemName?: string;
      zipped: boolean;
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
  /** V5.1 事件奖励待拆 5 选 1 混搭包 */
  activeMixedPack?: MixedPackPayload | null;
  /** 兼容保留字段 */
  activeCharPack?: CharPackPayload | null;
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

/** 特殊战斗事件附加奖励配置 */
export interface SpecialBattleRewardSpec {
  eventId: string;
  bonusGold?: number;
  bonusMixedPackTier?: MixedPackTier;
  guaranteeRoleRarity?: 'R_OR_SR' | 'R_PLUS';
  bonusCardPackTier?: CardPackTier;
  bonusCharPackTier?: CharPackTier;
  bonusRelicPool?: RelicPool;
  bonusCraftedRareCard?: boolean;
}

/** 当前所在房间的可恢复上下文（用于刷新 SL 精确回到房间入口） */
export interface RunRoomPayload {
  nodeId?: string;
  nodeKind?: RunNodeKind;
  fromQuestionMark?: boolean;
  enemyId?: string;
  /** V5.0 特殊战斗词缀与附加战利品 */
  specialAffix?: SpecialBattleAffixId;
  specialReward?: SpecialBattleRewardSpec;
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
