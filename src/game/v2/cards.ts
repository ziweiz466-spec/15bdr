/** 全部 V2 卡牌定义（初始 + 衍生 + 30 张通用）。 */
import { V2_CARDS as V2_STARTER_CARDS } from './combat-cards';
import { V2_GENERIC_CARDS } from './generic-cards';
import { V2_LV2_CARDS } from './lv2-anon';
import { V2_LV2_OTHER_CARDS } from './lv2-others';

export const V2_ALL_CARDS = { ...V2_STARTER_CARDS, ...V2_GENERIC_CARDS, ...V2_LV2_CARDS, ...V2_LV2_OTHER_CARDS };
