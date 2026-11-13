import { readFileSync, writeFileSync } from 'node:fs';

const path = 'src/content/characters.json';
const chars = JSON.parse(readFileSync(path, 'utf8'));

const passives = {
  'b1-a': {
    id: 'passive-b1-a',
    trigger: 'onScoreSettlement',
    effects: [{ kind: 'growCharacterScore', amount: 1, target: 'self', when: { kind: 'cardsPlayedAtLeast', count: 3 } }],
    text: '持续演奏：每回合演奏结算后，若本回合打出至少 3 张牌，自己基础表演分 +1（本场战斗）。',
  },
  'b1-b': {
    id: 'passive-b1-b',
    trigger: 'firstCardOfColorPlayed',
    color: 'red',
    oncePerTurn: true,
    effects: [{ kind: 'growPlayedCardScore', amount: 2 }],
    text: '红色打磨：每回合首次打出红色卡牌时，该卡牌本场战斗以后每次打出额外 +2 固定分。',
  },
  'b1-c': {
    id: 'passive-b1-c',
    trigger: 'firstCardOfColorPlayed',
    color: 'yellow',
    oncePerTurn: true,
    effects: [{ kind: 'growCharacterScore', amount: 1, target: 'self' }],
    text: '黄色积累：每回合首次打出黄色卡牌时，自己基础表演分 +1（本场战斗）。',
  },
  'b1-d': {
    id: 'passive-b1-d',
    trigger: 'firstCardToBackstage',
    oncePerTurn: true,
    effects: [{ kind: 'growHandCardScore', amount: 2 }],
    text: '后台练习：每回合首次有卡牌进入后台时，一张手牌本场战斗以后每次打出额外 +2 固定分。',
  },
  'b1-e': {
    id: 'passive-b1-e',
    trigger: 'firstCardOfColorPlayed',
    color: 'blue',
    oncePerTurn: true,
    effects: [
      {
        kind: 'growCharacterScore',
        amount: 1,
        target: 'self',
        when: { kind: 'drewAtLeast', count: 1 },
      },
    ],
    text: '蓝色熟练：每回合首次打出蓝色卡牌时，若本回合曾抽过牌，自己基础表演分 +1（本场战斗）。',
  },
  'b2-a': {
    id: 'passive-b2-a',
    trigger: 'onScoreSettlement',
    effects: [{ kind: 'mult', amount: 1.5, when: { kind: 'backstageLeftAtLeast', count: 1 } }],
    text: '后台共鸣：演奏结算时，若本回合至少 1 张牌从后台取回手牌，本次演奏 ×1.5。',
  },
  'b2-b': {
    id: 'passive-b2-b',
    trigger: 'firstBackstageLeave',
    oncePerTurn: true,
    effects: [{ kind: 'baseMult', amount: 0.3 }],
    text: '蓄势：每回合首次取回后台顶部卡牌时，本次演奏倍率 +0.3。',
  },
  'b2-c': {
    id: 'passive-b2-c',
    trigger: 'firstBackstageLeave',
    oncePerTurn: true,
    effects: [{ kind: 'score', amount: 8 }],
    text: '解放：每回合首次解放后台顶部卡牌时，本次演奏 +8 固定分。',
  },
  'b2-d': {
    id: 'passive-b2-d',
    trigger: 'onScoreSettlement',
    effects: [
      {
        kind: 'mult',
        amount: 1.4,
        when: {
          kind: 'all',
          of: [
            { kind: 'backstageEnteredAtLeast', count: 2 },
            { kind: 'backstageLeftAtLeast', count: 1 },
          ],
        },
      },
    ],
    text: '资源转换：演奏结算时，若本回合至少 2 张牌进入后台且至少 1 张离开后台，本次演奏 ×1.4。',
  },
  'b2-e': {
    id: 'passive-b2-e',
    trigger: 'firstBackstageLeave',
    oncePerTurn: true,
    effects: [{ kind: 'nextCardMult', factor: 1.2 }],
    text: '最后一击：每回合首次解放后台顶部卡牌后，下一张打出的牌使本次演奏 ×1.2。',
  },
  'b3-a': {
    id: 'passive-b3-a',
    trigger: 'firstDraw',
    effects: [{ kind: 'draw', count: 1, when: { kind: 'handAtMost', count: 4 } }],
    text: '快速进入状态：每回合抽牌阶段结束时，若手牌少于 5 张，额外抽 1 张。',
  },
  'b3-b': {
    id: 'passive-b3-b',
    trigger: 'firstCardOfColorPlayed',
    color: 'blue',
    oncePerTurn: true,
    effects: [{ kind: 'draw', count: 2 }, { kind: 'discard', count: 1 }],
    text: '蓝色调度：每回合首次打出蓝色卡牌时，抽 2 张，然后弃 1 张手牌。',
  },
  'b3-c': {
    id: 'passive-b3-c',
    trigger: 'firstDiscard',
    oncePerTurn: true,
    effects: [{ kind: 'draw', count: 1 }],
    text: '弃牌利用：每回合首次因卡牌效果弃掉手牌时，抽 1 张。',
  },
  'b3-d': {
    id: 'passive-b3-d',
    trigger: 'firstCardToBackstage',
    oncePerTurn: true,
    effects: [{ kind: 'draw', count: 1 }],
    text: '后台周转：每回合首次有卡牌进入后台时，抽 1 张。',
  },
  'b3-e': {
    id: 'passive-b3-e',
    trigger: 'thirdCardPlayed',
    oncePerTurn: true,
    effects: [{ kind: 'discardToDrawTop', count: 1 }],
    text: '重新组织：每回合首次打出第 3 张卡牌时，将弃牌堆顶 1 张放回抽牌堆顶。',
  },
  'b4-a': {
    id: 'passive-b4-a',
    trigger: 'onScoreSettlement',
    effects: [{ kind: 'scorePerBackstage', amount: 2, cap: 10 }],
    text: '后台共鸣：演奏结算时，后台每有 1 张牌，本次演奏 +2 固定分，最多 +10。',
  },
  'b4-b': {
    id: 'passive-b4-b',
    trigger: 'onScoreSettlement',
    effects: [{ kind: 'baseMult', amount: 0.2, when: { kind: 'backstageAtLeast', count: 3 } }],
    text: '后台积蓄：演奏结算时，若后台至少有 3 张牌，本次演奏倍率 +0.2。',
  },
  'b4-c': {
    id: 'passive-b4-c',
    trigger: 'onScoreSettlement',
    effects: [{ kind: 'score', amount: 8, when: { kind: 'backstageHasAllColors' } }],
    text: '色彩储备：演奏结算时，若后台有红、黄、蓝三种颜色的卡牌，本次演奏 +8 固定分。',
  },
  'b4-d': {
    id: 'passive-b4-d',
    trigger: 'onScoreSettlement',
    effects: [{ kind: 'mult', amount: 1.3, when: { kind: 'backstageTopColor', color: 'yellow' } }],
    text: '顶部优势：演奏结算时，若后台顶部卡牌为黄色，本次演奏 ×1.3。',
  },
  'b4-e': {
    id: 'passive-b4-e',
    trigger: 'onScoreSettlement',
    effects: [{ kind: 'nextTurnDraw', count: 1, when: { kind: 'backstageAtLeast', count: 1 } }],
    text: '留存资源：回合结束时，若后台至少有 1 张牌，下回合抽牌阶段额外抽 1 张。',
  },
};

for (const character of chars) {
  const passive = passives[character.id];
  if (!passive) throw new Error(`missing passive for ${character.id}`);
  character.passive = passive;
}

writeFileSync(path, `${JSON.stringify(chars, null, 2)}\n`);
console.log('updated', chars.length);
