/**
 * V2 竖切片卡牌定义：MyGO 5 人 10 张初始卡 + 2 张衍生牌。
 * 数据 DSL，不含函数；效果由 combat.ts 解释。
 */
import type { V2Color } from './roster';

export type V2Effect =
  | { kind: 'flat'; amount: number; moraleScale?: number }
  | { kind: 'mult'; amount: number }
  | { kind: 'globalMult'; amount: number }
  | { kind: 'draw'; amount: number }
  | { kind: 'discardOther'; amount: number; bonusIfToken?: { cardId: string; amount: number } }
  | { kind: 'buryOther'; amount: number }
  | { kind: 'buryTop'; amount: number }
  | { kind: 'retrieveTop' }
  | { kind: 'consumeBackstage'; amount: number }
  | { kind: 'generate'; cardId: string; amount: number }
  | { kind: 'base'; target: 'self' | 'left' | 'right' | 'pos1' | 'pos2' | 'pos3' | 'pos4' | 'pos5'; amount: number }
  | { kind: 'morale'; amount: number }
  | { kind: 'doubleMorale' }
  | { kind: 'conditional'; when: 'first' | 'notFirst' | 'even' | 'third' | 'thirdPlus' | 'thirdOrSixth' | 'pos3' | 'prevDifferent' | 'prevYellow' | 'allThreeColors'; effect: V2Effect }
  | { kind: 'returnNextRed' }
  | { kind: 'toBackstage' }
  | { kind: 'buffTop'; amount: number }
  | { kind: 'buffHandColor'; color: V2Color; amount: number }
  | { kind: 'buffAllCopies'; cardId: string; amount: number }
  | { kind: 'buffSelf'; amount: number }
  | { kind: 'flatPerRetained'; base: number; per: number }
  | { kind: 'flatPerBackstage'; base: number; per: number }
  | { kind: 'flatPerPos3Base'; base: number; factor: number }
  | { kind: 'shuffleDiscardDraw'; draw: number }
  | { kind: 'lookTopDiscardNonRed'; count: number };

export interface V2CardDef {
  id: string;
  name: string;
  color: V2Color;
  owner?: string;
  text: string;
  starter?: boolean;
  token?: boolean;
  retain?: boolean;
  exhaust?: boolean;
  /** 打出前需要解放的后台牌数；不足则不能打出。 */
  backstageCost?: number;
  effects: V2Effect[];
}

export const V2_CARDS: Record<string, V2CardDef> = {
  'v2-tomori-journal': {
    id: 'v2-tomori-journal',
    name: '迷路日记',
    color: 'blue',
    owner: 'v2-tomori',
    starter: true,
    text: '抽取 1 张牌，在手牌生成 1 张【鹅卵石】。',
    effects: [{ kind: 'draw', amount: 1 }, { kind: 'generate', cardId: 'v2-pebble', amount: 1 }],
  },
  'v2-tomori-cry': {
    id: 'v2-tomori-cry',
    name: '微弱的呐喊',
    color: 'red',
    owner: 'v2-tomori',
    starter: true,
    text: '弃置 1 张其他手牌，本次演奏 +8 固定分。若弃置的是【鹅卵石】，额外 +6 固定分。',
    effects: [
      { kind: 'discardOther', amount: 1, bonusIfToken: { cardId: 'v2-pebble', amount: 6 } },
      { kind: 'flat', amount: 8 },
    ],
  },
  'v2-anon-first': {
    id: 'v2-anon-first',
    name: '第一手抢镜',
    color: 'yellow',
    owner: 'v2-anon',
    starter: true,
    text: '本次演奏基础倍率 +0.15。若这是本回合打出的第 1 张牌，改为 +0.25。',
    effects: [
      {
        kind: 'conditional',
        when: 'first',
        effect: { kind: 'mult', amount: 0.1 },
      },
      { kind: 'mult', amount: 0.15 },
    ],
  },
  'v2-anon-card': {
    id: 'v2-anon-card',
    name: '社交名片',
    color: 'blue',
    owner: 'v2-anon',
    starter: true,
    text: '抽取 1 张牌。若千早爱音处于 3 号位，使左侧相邻角色本场战斗基础分 +2。',
    effects: [
      { kind: 'draw', amount: 1 },
      { kind: 'conditional', when: 'pos3', effect: { kind: 'base', target: 'left', amount: 2 } },
    ],
  },
  'v2-soyo-tea': {
    id: 'v2-soyo-tea',
    name: '贴心茶点',
    color: 'blue',
    owner: 'v2-soyo',
    starter: true,
    text: '将手牌中 1 张其他牌埋入后台底部，抽取 1 张牌。',
    effects: [{ kind: 'buryOther', amount: 1 }, { kind: 'draw', amount: 1 }],
  },
  'v2-soyo-manner': {
    id: 'v2-soyo-manner',
    name: '优雅的礼仪',
    color: 'yellow',
    owner: 'v2-soyo',
    starter: true,
    text: '本次演奏基础倍率 +0.2。使你左侧相邻角色本场战斗基础分 +2。',
    effects: [
      { kind: 'mult', amount: 0.2 },
      { kind: 'base', target: 'left', amount: 2 },
    ],
  },
  'v2-taki-drum': {
    id: 'v2-taki-drum',
    name: '强力重鼓',
    color: 'red',
    owner: 'v2-taki',
    starter: true,
    text: '本次演奏 +8 固定分。若这是本回合第 3 张牌，额外 +10 固定分。',
    effects: [{ kind: 'flat', amount: 8 }, { kind: 'conditional', when: 'third', effect: { kind: 'flat', amount: 10 } }],
  },
  'v2-taki-score': {
    id: 'v2-taki-score',
    name: '作曲稿纸',
    color: 'blue',
    owner: 'v2-taki',
    starter: true,
    text: '抽取 1 张牌。使你左侧相邻角色本场战斗基础分 +3。',
    effects: [{ kind: 'draw', amount: 1 }, { kind: 'base', target: 'left', amount: 3 }],
  },
  'v2-rana-pluck': {
    id: 'v2-rana-pluck',
    name: '野猫拨弦',
    color: 'red',
    owner: 'v2-rana',
    starter: true,
    text: '本次演奏 +10 固定分。本回合你打出的下一张红色牌结算后，改为放回抽牌堆顶部。',
    effects: [{ kind: 'flat', amount: 10 }, { kind: 'returnNextRed' }],
  },
  'v2-rana-matcha': {
    id: 'v2-rana-matcha',
    name: '寻找抹茶',
    color: 'blue',
    owner: 'v2-rana',
    starter: true,
    text: '查看抽牌堆顶部 2 张牌，弃置其中的非红色牌，并在手牌生成 1 张【抹茶芭菲】。',
    effects: [{ kind: 'lookTopDiscardNonRed', count: 2 }, { kind: 'generate', cardId: 'v2-parfait', amount: 1 }],
  },
  'v2-pebble': {
    id: 'v2-pebble',
    name: '鹅卵石',
    color: 'blue',
    text: '保留。消耗。本次演奏 +3 固定分。',
    token: true,
    retain: true,
    exhaust: true,
    effects: [{ kind: 'flat', amount: 3 }],
  },
  'v2-parfait': {
    id: 'v2-parfait',
    name: '抹茶芭菲',
    color: 'yellow',
    text: '消耗。本次演奏基础倍率 +0.25，并使抽牌堆顶部 1 张牌本战固定分 +6。',
    token: true,
    exhaust: true,
    effects: [{ kind: 'mult', amount: 0.25 }, { kind: 'buffTop', amount: 6 }],
  },
};

export const V2_STARTER_DECK: string[] = [
  'v2-tomori-journal',
  'v2-tomori-cry',
  'v2-anon-first',
  'v2-anon-card',
  'v2-soyo-tea',
  'v2-soyo-manner',
  'v2-taki-drum',
  'v2-taki-score',
  'v2-rana-pluck',
  'v2-rana-matcha',
];
