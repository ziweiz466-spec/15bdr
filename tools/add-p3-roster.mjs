import fs from 'node:fs';

const p = (f) => new URL(`../src/content/${f}`, import.meta.url);
const read = (f) => JSON.parse(fs.readFileSync(p(f), 'utf8'));
const write = (f, v) => fs.writeFileSync(p(f), `${JSON.stringify(v, null, 2)}\n`, 'utf8');

const chars = read('characters.json').filter((c) => c.bandId !== 'b7' && c.bandId !== 'b8');

const passive = (id, trigger, effects, text, extra = {}) => ({ id, trigger, effects, text, ...extra });
const cards = (id) => Array.from({ length: 8 }, (_, i) => `card-${id}-${i + 1}`);

const roster = [
  {
    id: 'b8-a', bandId: 'b8', letter: 'A', displayName: '平泽唯', price: 1, baseScore: 5,
    attrs: { red: 2, yellow: 5, blue: 3 },
    passive: passive('passive-b8-a', 'turnStart', [{ kind: 'grantAllColor', count: 1 }], '回合初随机使 1 张手牌获【全色】。', { oncePerTurn: false }),
    extraPassives: [passive('passive-b8-a-first', 'firstCardOfColorPlayed', [{ kind: 'baseMult', amount: 0.15 }], '每回合首次打出全色牌时基础倍率 +0.15。', { color: 'yellow', oncePerTurn: true })],
  },
  {
    id: 'b8-b', bandId: 'b8', letter: 'B', displayName: '田井中律', price: 1, baseScore: 6,
    attrs: { red: 5, yellow: 2, blue: 3 },
    passive: passive('passive-b8-b', 'firstCardOfColorPlayed', [{ kind: 'score', amount: 8 }], '每回合打出的第 1 张红牌额外 +8 固定分。', { color: 'red', oncePerTurn: true }),
    extraPassives: [passive('passive-b8-b-pos', 'onScoreSettlement', [{ kind: 'growBaseScore', amount: 2, target: 'self', when: { kind: 'positionIs', position: 1 } }], '顺位结算时若在 1 号位，自身本战基础分 +2。')],
  },
  {
    id: 'b8-c', bandId: 'b8', letter: 'C', displayName: '琴吹紬', price: 3, baseScore: 8,
    attrs: { red: 2, yellow: 3, blue: 5 },
    passive: passive('passive-b8-c', 'turnStart', [{ kind: 'generate', cardId: 'card-b8-c-tea', count: 1 }], '回合初在手牌生成 1 张【豪华茶点】。'),
    extraPassives: [passive('passive-b8-c-back', 'firstCardToBackstage', [{ kind: 'baseMult', amount: 0.2 }], '每回合首次有牌进入后台时基础倍率 +0.2。', { oncePerTurn: true })],
  },
  {
    id: 'b8-d', bandId: 'b8', letter: 'D', displayName: '中野梓', price: 3, baseScore: 9,
    attrs: { red: 5, yellow: 2, blue: 3 },
    passive: passive('passive-b8-d', 'onConsecutiveRed', [{ kind: 'redCardFlatBonus', amount: 3 }], '每回合首次连续打出 2 张红牌后，手牌所有红牌本战固定分 +3。', { oncePerTurn: true }),
    extraPassives: [passive('passive-b8-d-3', 'onScoreSettlement', [{ kind: 'mult', amount: 1.45, when: { kind: 'colorsPlayedAtLeast', count: 3 } }], '结算时若本回合打出三色，独立倍率 ×1.45。')],
  },
  {
    id: 'b8-e', bandId: 'b8', letter: 'E', displayName: '秋山澪', price: 4, baseScore: 8,
    attrs: { red: 2, yellow: 5, blue: 3 },
    passive: passive('passive-b8-e', 'onScoreSettlement', [{ kind: 'scorePerBackstage', amount: 1 }], '结算时后台每有 1 张牌基础倍率 +0.1。'),
    extraPassives: [passive('passive-b8-e-55', 'onScoreSettlement', [{ kind: 'mult', amount: 1.55, when: { kind: 'backstageAtLeast', count: 5 } }], '若后台 ≥5 张，独立倍率 ×1.55。')],
  },
  {
    id: 'b7-a', bandId: 'b7', letter: 'A', displayName: '河原木桃香', price: 5, baseScore: 12,
    attrs: { red: 5, yellow: 2, blue: 3 },
    passive: passive('passive-b7-a', 'onScoreSettlement', [{ kind: 'scorePerBackstage', amount: 5 }], '回合结束时后台顶牌本战固定分 +5。'),
    extraPassives: [passive('passive-b7-a-mult', 'onScoreSettlement', [{ kind: 'mult', amount: 1.55, when: { kind: 'releasedThisPlay' } }], '结算时若本回合取回过卡牌，独立倍率 ×1.55。')],
  },
  {
    id: 'b7-b', bandId: 'b7', letter: 'B', displayName: '井芹仁菜', price: 4, baseScore: 8,
    attrs: { red: 3, yellow: 5, blue: 2 },
    passive: passive('passive-b7-b', 'onCardExhausted', [{ kind: 'baseMult', amount: 0.25 }], '每回合首次有卡牌被消耗或离开后台时，基础倍率 +0.25。', { oncePerTurn: true }),
    extraPassives: [passive('passive-b7-b-empty', 'onScoreSettlement', [{ kind: 'mult', amount: 1.55, when: { kind: 'backstageEmpty' } }], '结算时若后台为空，独立倍率 ×1.55。')],
  },
  {
    id: 'b7-c', bandId: 'b7', letter: 'C', displayName: '安和昴', price: 2, baseScore: 7,
    attrs: { red: 2, yellow: 3, blue: 5 },
    passive: passive('passive-b7-c', 'onScoreSettlement', [{ kind: 'baseMult', amount: 0.15, when: { kind: 'copiedThisTurn' } }], '每回合首次复制卡牌时抽 1 且基础倍率 +0.15。'),
    extraPassives: [passive('passive-b7-c-mult', 'onScoreSettlement', [{ kind: 'mult', amount: 1.25, when: { kind: 'copiedThisTurn' } }], '结算时若本回合复制过卡牌，独立倍率 ×1.25。')],
  },
  {
    id: 'b7-d', bandId: 'b7', letter: 'D', displayName: '鲁帕', price: 2, baseScore: 6,
    attrs: { red: 2, yellow: 5, blue: 3 },
    passive: passive('passive-b7-d', 'onColorSwitch', [{ kind: 'baseMult', amount: 0.3 }], '每回合累计第 2 次弃牌、消耗或换色时，基础倍率 +0.3。', { maxPerTurn: 1 }),
    extraPassives: [passive('passive-b7-d-mult', 'onScoreSettlement', [{ kind: 'mult', amount: 1.3, when: { kind: 'colorsPlayedAtLeast', count: 2 } }], '结算时若本回合弃置/消耗 ≥2 张，独立倍率 ×1.3。')],
  },
  {
    id: 'b7-e', bandId: 'b7', letter: 'E', displayName: '海老冢智', price: 2, baseScore: 7,
    attrs: { red: 3, yellow: 2, blue: 5 },
    passive: passive('passive-b7-e', 'firstDiscard', [{ kind: 'baseMult', amount: 0.2 }], '每回合首次弃置抽牌堆顶牌时，抽 1 且基础倍率 +0.2。', { oncePerTurn: true }),
    extraPassives: [passive('passive-b7-e-mult', 'onScoreSettlement', [{ kind: 'mult', amount: 1.25, when: { kind: 'handAtMost', count: 3 } }], '结算时若手牌无同色重复（≤3 张），独立倍率 ×1.25。')],
  },
];

for (const c of roster) {
  chars.push({
    id: c.id, bandId: c.bandId, letter: c.letter, displayName: c.displayName,
    price: c.price, baseScore: c.baseScore, attrs: c.attrs,
    passive: c.passive, starterCards: cards(c.id).slice(0, 2), lv2Cards: cards(c.id).slice(2, 6),
    lv3Options: [{
      id: `lv3-${c.id}`, name: `${c.displayName}·LV3`, description: 'LV3 质变。',
      passives: [c.passive, ...(c.extraPassives ?? [])],
    }],
    extraPassives: c.extraPassives ?? [], lv3Cards: cards(c.id).slice(6, 8),
  });
}
write('characters.json', chars);

const bands = read('bands.json').filter((b) => b.id !== 'b8');
const b6 = bands.find((b) => b.id === 'b6');
if (b6) { b6.name = '孤独摇滚'; b6.characterIds = ['b6-a', 'b6-b', 'b6-c', 'b6-d']; }
const b7 = bands.find((b) => b.id === 'b7');
if (b7) { b7.name = 'TOGENASHI TOGEARI'; b7.characterIds = ['b7-a', 'b7-b', 'b7-c', 'b7-d', 'b7-e']; }
bands.push({ id: 'b8', name: '放课后茶会', characterIds: ['b8-a', 'b8-b', 'b8-c', 'b8-d', 'b8-e'] });
write('bands.json', bands);

let idx = fs.readFileSync(p('index.ts'), 'utf8');
if (!idx.includes("htt-cards.json")) {
  idx = idx
    .replace("import kessokuRanaJson from './kessoku-rana.json' with { type: 'json' };", "import kessokuRanaJson from './kessoku-rana.json' with { type: 'json' };\nimport httCardsJson from './htt-cards.json' with { type: 'json' };\nimport gbcCardsJson from './gbc-cards.json' with { type: 'json' };")
    .replace('...kessokuRanaJson]', '...kessokuRanaJson, ...httCardsJson, ...gbcCardsJson]');
  fs.writeFileSync(p('index.ts'), idx, 'utf8');
}
console.log('roster added', roster.length);
