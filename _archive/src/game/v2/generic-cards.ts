/**
 * V2 第一阶段 30 张通用卡（18 普通 / 9 罕见 / 3 稀有）。
 * 卡面与《通用卡池60》对齐；复杂后台支援先保留牌面，效果接入见 combat.ts。
 */
import type { V2CardDef } from './combat-cards';

function card(
  id: string,
  name: string,
  color: V2CardDef['color'],
  text: string,
  effects: V2CardDef['effects'],
  extra: Partial<V2CardDef> = {},
): V2CardDef {
  return { id, name, color, text, effects, ...extra };
}

export const V2_GENERIC_CARDS: Record<string, V2CardDef> = {
  'v2-g-anthem': card('v2-g-anthem', '强力节拍', 'red', '本次演奏 +12 固定分。', [{ kind: 'flat', amount: 12 }]),
  'v2-g-chorus': card('v2-g-chorus', '副歌重音', 'red', '弃置 1 张其他手牌，本次演奏 +18 固定分。', [
    { kind: 'discardOther', amount: 1 },
    { kind: 'flat', amount: 18 },
  ]),
  'v2-g-harmony': card('v2-g-harmony', '清澈和声', 'yellow', '本次演奏基础倍率 +0.25。', [{ kind: 'mult', amount: 0.25 }]),
  'v2-g-emotion': card('v2-g-emotion', '情绪推升', 'yellow', '解放后台 1 张牌，本次演奏基础倍率 +0.4。', [{ kind: 'mult', amount: 0.4 }], {
    backstageCost: 1,
  }),
  'v2-g-breath': card('v2-g-breath', '快速换气', 'blue', '抽取 2 张牌，然后弃置 1 张手牌。', [
    { kind: 'draw', amount: 2 },
    { kind: 'discardOther', amount: 1 },
  ]),
  'v2-g-safe': card('v2-g-safe', '稳妥选曲', 'blue', '保留。抽取 1 张牌。', [{ kind: 'draw', amount: 1 }], { retain: true }),
  'v2-g-standby': card('v2-g-standby', '幕后待命', 'blue', '抽取 1 张牌，将手牌中 1 张其他牌投入后台顶。', [
    { kind: 'draw', amount: 1 },
    { kind: 'buryOther', amount: 1 },
  ]),
  'v2-g-blind': card('v2-g-blind', '盲盒垫场', 'blue', '将抽牌堆顶部的 2 张牌埋入后台底部。', [{ kind: 'buryTop', amount: 2 }]),
  'v2-g-relay': card('v2-g-relay', '顺手接棒', 'red', '解放后台 1 张牌，本次演奏 +14 固定分并抽取 1 张牌。', [
    { kind: 'flat', amount: 14 },
    { kind: 'draw', amount: 1 },
  ], { backstageCost: 1 }),
  'v2-g-amp': card('v2-g-amp', '后台扩音器', 'yellow', '投入后台顶。后台支援：每回合首次解放后台牌时，基础倍率 +0.2。', [
    { kind: 'toBackstage' },
  ]),
  'v2-g-offcolor': card('v2-g-offcolor', '异色切音', 'red', '本次演奏 +8 固定分。若上一张牌颜色不同，额外 +8 固定分。', [
    { kind: 'flat', amount: 8 },
    { kind: 'conditional', when: 'prevDifferent', effect: { kind: 'flat', amount: 8 } },
  ]),
  'v2-g-samecolor': card('v2-g-samecolor', '同色共鸣', 'yellow', '本次演奏基础倍率 +0.15。若上一张牌同为黄色，改为 +0.35。', [
    { kind: 'mult', amount: 0.15 },
    { kind: 'conditional', when: 'prevYellow', effect: { kind: 'mult', amount: 0.2 } },
  ]),
  'v2-g-warmup': card('v2-g-warmup', '顺位热身', 'blue', '抽取 1 张牌。若这是本回合打出的第 3 张及以上牌，再抽取 1 张。', [
    { kind: 'draw', amount: 1 },
    { kind: 'conditional', when: 'thirdPlus', effect: { kind: 'draw', amount: 1 } },
  ]),
  'v2-g-morale': card('v2-g-morale', '热身起势', 'red', '获得 2 层【气势】（所有红色牌固定分 +4）。', [{ kind: 'morale', amount: 2 }]),
  'v2-g-riff': card('v2-g-riff', '即兴小调', 'blue', '生成 2 张【即兴音符】（衍生 · 蓝 · 消耗。本次演奏 +4 固定分）。', [
    { kind: 'generate', cardId: 'v2-note', amount: 2 },
  ]),
  'v2-g-lead': card('v2-g-lead', '领衔鼓励', 'yellow', '使 1 号位与 5 号位角色本场战斗基础分 +3。', [
    { kind: 'base', target: 'pos1', amount: 3 },
    { kind: 'base', target: 'pos5', amount: 3 },
  ]),
  'v2-g-precise': card('v2-g-precise', '精准强袭', 'red', '本次演奏 +(8 + X) 固定分。（X = 手牌中【保留】牌数 × 4）', [
    { kind: 'flatPerRetained', base: 8, per: 4 },
  ]),
  'v2-g-tacit': card('v2-g-tacit', '默契磨合', 'yellow', '本次演奏基础倍率 +0.15；使手牌中 1 张红色牌本场战斗固定分 +4。', [
    { kind: 'mult', amount: 0.15 },
    { kind: 'buffHandColor', color: 'red', amount: 4 },
  ]),
  'v2-g-deep': card('v2-g-deep', '稳健厚音', 'red', '解放后台 1 张牌，本次演奏 +(14 + X) 固定分。（X = 剩余后台牌数 × 5）', [
    { kind: 'flatPerBackstage', base: 14, per: 5 },
  ], { backstageCost: 1 }),
  'v2-g-gold': card('v2-g-gold', '黄金乘区', 'yellow', '弃置 2 张手牌，本次演奏基础倍率 +0.6。', [
    { kind: 'discardOther', amount: 2 },
    { kind: 'mult', amount: 0.6 },
  ]),
  'v2-g-search': card('v2-g-search', '深度检索', 'blue', '解放后台 1 张牌，抽取 3 张牌。', [{ kind: 'draw', amount: 3 }], {
    backstageCost: 1,
  }),
  'v2-g-tidy': card('v2-g-tidy', '后台整备', 'blue', '将后台顶部 1 张牌取回手牌并抽取 1 张牌。随后将 1 张手牌埋入后台底部。', [
    { kind: 'retrieveTop' },
    { kind: 'draw', amount: 1 },
    { kind: 'buryOther', amount: 1 },
  ]),
  'v2-g-tempo': card('v2-g-tempo', '节奏大师', 'yellow', '投入后台顶。后台支援：拥有 3 层【气势】（离开后台时失去）。', [
    { kind: 'toBackstage' },
  ]),
  'v2-g-tricolor': card('v2-g-tricolor', '三原色交响', 'yellow', '本次演奏基础倍率 +0.2。若本回合已打出红、蓝、黄三色牌，独立倍率 ×1.25。', [
    { kind: 'mult', amount: 0.2 },
    { kind: 'conditional', when: 'allThreeColors', effect: { kind: 'globalMult', amount: 1.25 } },
  ]),
  'v2-g-overload': card('v2-g-overload', '情绪过载', 'red', '解放后台 1 张牌，获得 3 层【气势】并抽取 1 张牌。', [
    { kind: 'morale', amount: 3 },
    { kind: 'draw', amount: 1 },
  ], { backstageCost: 1 }),
  'v2-g-heavy': card('v2-g-heavy', '重击大拍', 'red', '解放后台 1 张牌，本次演奏 +15 固定分。【气势】对本牌的效果生效 3 倍。', [
    { kind: 'flat', amount: 15, moraleScale: 3 },
  ], { backstageCost: 1 }),
  'v2-g-swell': card('v2-g-swell', '渐入佳境', 'red', '本次演奏 +8 固定分。本场战斗中所有【渐入佳境】固定分 +5。', [
    { kind: 'flat', amount: 8 },
    { kind: 'buffAllCopies', cardId: 'v2-g-swell', amount: 5 },
  ]),
  'v2-g-spotlight': card('v2-g-spotlight', 'C位聚光灯', 'red', '保留。消耗。解放后台 2 张牌，本次演奏 +(20 + X) 固定分。（X = 3 号位角色基础分 × 2）', [
    { kind: 'flatPerPos3Base', base: 20, factor: 2 },
  ], { retain: true, exhaust: true, backstageCost: 2 }),
  'v2-g-echo': card('v2-g-echo', '无限回响', 'blue', '消耗。将弃牌堆洗入抽牌堆，并抽取 3 张牌。', [
    { kind: 'shuffleDiscardDraw', draw: 3 },
  ], { exhaust: true }),
  'v2-g-amplify': card('v2-g-amplify', '共鸣增幅', 'yellow', '消耗。解放后台 1 张牌，使你当前的【气势】层数翻倍。', [
    { kind: 'doubleMorale' },
  ], { exhaust: true, backstageCost: 1 }),
  'v2-note': card('v2-note', '即兴音符', 'blue', '消耗。本次演奏 +4 固定分。', [{ kind: 'flat', amount: 4 }], {
    token: true,
    exhaust: true,
  }),
};

export const V2_GENERIC_IDS = Object.keys(V2_GENERIC_CARDS).filter((id) => id !== 'v2-note');
