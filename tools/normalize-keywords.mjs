import { readFileSync, writeFileSync } from 'node:fs';

const path = 'src/content/cards.json';
const cards = JSON.parse(readFileSync(path, 'utf8'));
const rules = [
  [/将后台顶部 (\d+) 张返回手牌/g, '回收 $1 张'],
  [/将后台顶部 (\d+) 张牌返回手牌/g, '回收 $1 张'],
  [/将后台顶部 1 张返回手牌/g, '回收 1 张'],
  [/从弃牌堆选择 (\d+) 张置入后台/g, '从弃牌堆将 $1 张加入后台顶'],
  [/将 (\d+) 张其他手牌置入后台/g, '投入 $1 张其他手牌'],
  [/将 (\d+) 张手牌置入后台/g, '投入 $1 张手牌'],
  [/弃置后台顶部 (\d+) 张/g, '解放 $1 张'],
  [/弃置后台 (\d+) 张/g, '解放 $1 张'],
  [/若本次成功释放后台/g, '若本次成功回收'],
  [/本次成功释放/g, '本次成功回收'],
  [/抽 (\d+) 张/g, '抽取 $1 张'],
  [/弃 (\d+) 张/g, '弃置 $1 张'],
  [/弃 1 张手牌/g, '弃置 1 张手牌'],
];
let changed = 0;
for (const card of cards) {
  const before = card.text;
  for (const [pattern, replacement] of rules) card.text = card.text.replace(pattern, replacement);
  if (card.text !== before) changed++;
}
writeFileSync(path, `${JSON.stringify(cards, null, 2)}\n`);

const charPath = 'src/content/characters.json';
const chars = JSON.parse(readFileSync(charPath, 'utf8'));
let charChanged = 0;
for (const char of chars) {
  const before = char.passive.text;
  char.passive.text = char.passive.text
    .replace(/首次弃牌后/g, '首次弃置后')
    .replace(/每回合首次弃牌/g, '每回合首次弃置')
    .replace(/弃置时/g, '弃置时');
  if (char.passive.text !== before) charChanged++;
}
writeFileSync(charPath, `${JSON.stringify(chars, null, 2)}\n`);
console.log(`cards changed ${changed}, characters changed ${charChanged}`);
