/**
 * 战斗交互选牌状态类型（从 battle-types.ts 拆分，严守单文件 350 行红线）
 */
import type { CardInstance, CardPlayTarget } from './battle-types';

export type PendingBattleChoice =
  | {
      kind: 'scry_backstage';
      card: CardInstance;
      target?: CardPlayTarget;
      lookedCards: CardInstance[];
      drawAfterCount: number;
      encoreCount?: number;
    }
  | {
      kind: 'discard_hand';
      card: CardInstance;
      target?: CardPlayTarget;
      count: number;
      encoreCount?: number;
    }
  | {
      kind: 'distracted_discard';
      stacks: number;
      count: number;
    }
  | {
      kind: 'bury_hand';
      card: CardInstance;
      target?: CardPlayTarget;
      encoreCount?: number;
    }
  | {
      kind: 'put_hand_backstage';
      card: CardInstance;
      target?: CardPlayTarget;
      position: 'top' | 'bottom';
      allowOverflow?: boolean;
      drawAfterCount?: number;
      triggerPerformOnce?: boolean;
      encoreCount?: number;
    }
  | {
      kind: 'grant_retain_hand';
      card: CardInstance;
      target?: CardPlayTarget;
      drawAfterCount: number;
      encoreCount?: number;
    }
  | {
      kind: 'retrieve_backstage_up_to';
      card: CardInstance;
      target?: CardPlayTarget;
      maxCount: number;
      drawAfterCount?: number;
      thenPutHandBackstage?: { position: 'top' | 'bottom'; allowOverflow?: boolean };
      encoreCount?: number;
    }
  | {
      kind: 'scry_deck';
      card: CardInstance;
      target?: CardPlayTarget;
      lookedCards: CardInstance[];
      drawAfterCount?: number;
      thenPlayTopDeckFree?: boolean;
      encoreCount?: number;
    }
  | {
      kind: 'exhaust_hand_up_to';
      card: CardInstance;
      target?: CardPlayTarget;
      maxCount: number;
      drawAfterCount?: number;
      encoreCount?: number;
    }
  | {
      kind: 'copy_hand_card';
      card: CardInstance;
      target?: CardPlayTarget;
      count: number;
      grantExhaust?: boolean;
      encoreCount?: number;
    };
