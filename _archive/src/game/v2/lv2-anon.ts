/** MyGO 千早爱音 LV2 专属：4 张普通/进阶，进第 3 槽并三选一。 */
import type { V2CardDef } from './combat-cards';

export const V2_LV2_CARDS: Record<string, V2CardDef> = {
  'v2-anon-lv2-declare': {
    id: 'v2-anon-lv2-declare',
    name: 'C位宣言',
    color: 'yellow',
    owner: 'v2-anon',
    text: '使 3 号位角色本场战斗基础分 +4。若千早爱音处于 3 号位，本次演奏基础倍率 +0.25。',
    effects: [
      { kind: 'base', target: 'pos3', amount: 4 },
      { kind: 'conditional', when: 'pos3', effect: { kind: 'mult', amount: 0.25 } },
    ],
  },
  'v2-anon-lv2-runaway': {
    id: 'v2-anon-lv2-runaway',
    name: '伦敦跑路经验',
    color: 'blue',
    owner: 'v2-anon',
    text: '抽取 2 张牌，然后弃置 1 张手牌。若这是本回合打出的第 1 张牌，改为不弃牌。',
    effects: [
      { kind: 'draw', amount: 2 },
      { kind: 'conditional', when: 'notFirst', effect: { kind: 'discardOther', amount: 1 } },
    ],
  },
  'v2-anon-lv2-cheer': {
    id: 'v2-anon-lv2-cheer',
    name: '双侧应援',
    color: 'yellow',
    owner: 'v2-anon',
    text: '解放后台 1 张牌，使 2 号位与 4 号位角色本场战斗基础分 +4。若千早爱音在 3 号位，本次演奏基础倍率 +0.35。',
    backstageCost: 1,
    effects: [
      { kind: 'base', target: 'pos2', amount: 4 },
      { kind: 'base', target: 'pos4', amount: 4 },
      { kind: 'conditional', when: 'pos3', effect: { kind: 'mult', amount: 0.35 } },
    ],
  },
  'v2-anon-lv2-pink': {
    id: 'v2-anon-lv2-pink',
    name: '粉毛出击',
    color: 'red',
    owner: 'v2-anon',
    text: '弃置 1 张其他手牌，本次演奏 +12 固定分。若这是本回合第 1 张牌，本场战斗此牌固定分 +5。',
    effects: [
      { kind: 'discardOther', amount: 1 },
      { kind: 'flat', amount: 12 },
      { kind: 'conditional', when: 'first', effect: { kind: 'buffSelf', amount: 5 } },
    ],
  },
};

/** 爱音 LV2 三选一候选。 */
export const V2_ANON_LV2_CHOICES = [
  'v2-anon-lv2-declare',
  'v2-anon-lv2-runaway',
  'v2-anon-lv2-cheer',
  'v2-anon-lv2-pink',
];
