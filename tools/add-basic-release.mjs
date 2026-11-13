import { readFileSync, writeFileSync } from 'node:fs';

const cardsPath = 'src/content/cards.json';
const cards = JSON.parse(readFileSync(cardsPath, 'utf8'));
const boost = cards.find((card) => card.id === 'card-basic-boost');
boost.cost = { kind: 'moveHandToBackstage', count: 1 };
boost.text = '费用：将 1 张其他手牌置入后台；本次演奏基础倍率 +0.2。';

if (!cards.some((card) => card.id === 'card-basic-release')) {
  cards.push({
    id: 'card-basic-release',
    name: '基础解放',
    color: 'blue',
    rarity: 'common',
    cost: { kind: 'none' },
    effects: [{ kind: 'releaseBackstage', count: 1 }],
    text: '解放后台顶部 1 张牌。',
  });
}
writeFileSync(cardsPath, `${JSON.stringify(cards, null, 2)}\n`);

const fixedPath = 'src/content/fixed-cards.json';
const fixed = JSON.parse(readFileSync(fixedPath, 'utf8'));
const schedule = fixed.find((entry) => entry.cardId === 'card-basic-schedule');
if (schedule) schedule.count = 1;
if (!fixed.some((entry) => entry.cardId === 'card-basic-release')) {
  fixed.push({ cardId: 'card-basic-release', count: 1 });
}
writeFileSync(fixedPath, `${JSON.stringify(fixed, null, 2)}\n`);
console.log('done');
