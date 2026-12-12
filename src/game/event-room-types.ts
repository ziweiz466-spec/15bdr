/**
 * 突发事件与事件小游戏载荷类型（从 run-room-types.ts 拆分，严守 350 行红线）
 */
import type { CardCraftKind, CharPackTier } from '../content/types';
import type { MixedPackPayload } from './mixed-pack-types';
import type { CardPackPayload, RunNodeKind } from './run-room-types';

export type FlipTileKind =
  | 'gold_35'
  | 'gold_40'
  | 'craft_random'
  | 'pack_common'
  | 'char_pack_normal'
  | 'noise';

export type ScratchTileKind =
  | 'gold_20'
  | 'gold_30'
  | 'craft_foil'
  | 'pack_common'
  | 'pack_select'
  | 'noise';

export type RouletteChamber = 'live' | 'blank';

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
    }
  | {
      kind: 'scratch';
      tiles: ScratchTileKind[];
      scratched: boolean[];
      noiseHits: number;
      busted: boolean;
      cashedOut: boolean;
    }
  | {
      kind: 'roulette';
      chambers: RouletteChamber[];
      firedCount: number;
      blankHits: number;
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
  pendingRemoveFilter?: 'starter' | 'black' | 'non_locked';
  pendingCopyCount?: number;
  pendingCraftPool?: CardCraftKind[];
  pendingCraftAndCopyPool?: CardCraftKind[];
  pendingCardChoice?: string[];
  pendingRelicChoice?: string[];
  /** 退队危机等事件随机锁定的核心成员 ID */
  targetMemberDefId?: string;
  activePack?: CardPackPayload | null;
  /** V5.1 事件奖励待拆 5 选 1 混搭包 */
  activeMixedPack?: MixedPackPayload | null;
  /** 兼容保留字段 */
  activeCharPack?: {
    tier: CharPackTier;
    opened: boolean;
    resolved: boolean;
    isBossPack?: boolean;
    rerollsRemaining?: number;
    options: { memberDefId: string; rarity: 'N' | 'R' | 'SR' | 'SSR' | 'UR'; slotIndex: 0 | 1 | 2 }[];
    pickedMemberDefId?: string | null;
    replacedSlotIndex?: number | null;
    abandoned?: boolean;
    recycleGoldGained?: number;
    resultSummary?: string;
  } | null;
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
