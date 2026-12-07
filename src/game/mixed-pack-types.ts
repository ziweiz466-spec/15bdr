/**
 * V5.1 5 选 1 混搭卡包类型定义（从 run-room-types.ts 拆分，严守 350 行红线）
 * 纯逻辑类型，严禁依赖 DOM 或浏览器 API。
 */
import type { CardCraftKind, MemberRarity } from '../content/types';

export type MixedPackTier = 'common' | 'select' | 'master';

export type MixedPackSlot =
  | {
      slotIndex: number;
      kind: 'member';
      memberDefId: string;
      rarity: MemberRarity;
    }
  | {
      slotIndex: number;
      kind: 'card';
      cardId: string;
      craft?: CardCraftKind;
    };

export interface MixedPackPayload {
  tier: MixedPackTier;
  opened: boolean;
  resolved: boolean;
  isFloor1FirstBattle?: boolean;
  guaranteeRoleRarity?: 'R_OR_SR' | 'R_PLUS';
  slots: MixedPackSlot[];
  pickedSlotIndex?: number | null;
  replacedSlotIndex?: number | null;
  abandoned?: boolean;
  abandonBonusGold?: number;
  resultSummary?: string;
}
