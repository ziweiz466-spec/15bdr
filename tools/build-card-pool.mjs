import { writeFileSync } from 'node:fs';

const POOL = 50;
const cards = [];
let seq = 0;
const add = (name, color, rarity, effects, cost = { kind: 'none' }, note = '') => {
  seq += 1;
  cards.push({ id: `pool-${String(seq).padStart(3, '0')}`, name, color, rarity, cost, effects, note });
};
const S = (amount, when) => ({ kind: 'score', amount, ...(when ? { when } : {}) });
const BM = (amount, when) => ({ kind: 'baseMult', amount, ...(when ? { when } : {}) });
const M = (amount, when) => ({ kind: 'mult', amount, ...(when ? { when } : {}) });
const DR = (count, when) => ({ kind: 'draw', count, ...(when ? { when } : {}) });
const DC = (count, when) => ({ kind: 'discard', count, ...(when ? { when } : {}) });
const MV = (count, when) => ({ kind: 'moveToBackstage', count, ...(when ? { when } : {}) });
const RL = (count, when) => ({ kind: 'releaseBackstage', count, ...(when ? { when } : {}) });
const RC = (count, when) => ({ kind: 'recoverFromDiscard', count, ...(when ? { when } : {}) });
const NC = (amount, color, when) => ({ kind: 'nextCardScore', amount, colors: [color], ...(when ? { when } : {}) });
const NB = (amount, color, when) => ({ kind: 'nextCardBaseMult', amount, color, ...(when ? { when } : {}) });
const NM = (factor) => ({ kind: 'nextCardMult', factor });
const GP = (amount) => ({ kind: 'growPlayedCardScore', amount });
const SPB = (amount, cap) => ({ kind: 'scorePerBackstage', amount, cap });
const played = (count) => ({ kind: 'cardsPlayedAtLeast', count });
const color = (c) => ({ kind: 'colorPlayed', color: c });
const colors = (count) => ({ kind: 'colorsPlayedAtLeast', count });
const handAtLeast = (count) => ({ kind: 'handAtLeast', count });
const handAtMost = (count) => ({ kind: 'handAtMost', count });
const backstageAtLeast = (count) => ({ kind: 'backstageAtLeast', count });
const backstageAll = () => ({ kind: 'backstageHasAllColors' });
const topColor = (c) => ({ kind: 'backstageTopColor', color: c });
const released = () => ({ kind: 'releasedThisPlay' });
const moved = () => ({ kind: 'movedToBackstageThisPlay' });
const drew = (count) => ({ kind: 'drewAtLeast', count });
const all = (...of) => ({ kind: 'all', of });
const moveCost = (count) => ({ kind: 'moveHandToBackstage', count });
const discardCost = (count) => ({ kind: 'discardBackstage', count });

// 普通 30：基础分/倍率 6
add('稳定节拍', 'red', 'common', [S(5)], undefined, '最基础的固定分牌，任何卡组都能用。');
add('重音落点', 'red', 'common', [S(8)], discardCost(1), '用一张后台牌换 8 分，前期需要先投入。');
add('轻快拨弦', 'yellow', 'common', [BM(0.1)], undefined, '最基础的倍率牌。');
add('跟拍练习', 'yellow', 'common', [S(4), BM(0.05)], undefined, '小额分与小额倍率兼顾。');
add('开场白', 'red', 'common', [S(6)], undefined, '无条件的稳定开场分。');
add('节拍器', 'yellow', 'common', [S(4), BM(0.05)], undefined, '节奏型低费组件。');

// 抽牌/弃牌 7
add('呼吸', 'blue', 'common', [DR(1)], undefined, '最基础的抽牌。');
add('换气', 'blue', 'common', [DR(1), DC(1)], undefined, '抽一弃一，整理手牌。');
add('清嗓', 'blue', 'common', [DC(1), DR(1)], undefined, '先弃后抽，弃牌联动起手。');
add('记谱', 'blue', 'common', [DR(2), DC(1)], undefined, '净赚一张手牌。');
add('热身', 'red', 'common', [S(3), DR(1)], undefined, '出分同时补牌。');
add('分段练习', 'blue', 'common', [DR(1), DR(1, handAtMost(4))], undefined, '低手牌时额外抽。');
add('省力', 'blue', 'common', [DC(1), S(3), DR(1)], undefined, '弃牌换分与补牌。');

// 后台 6
add('递谱', 'yellow', 'common', [MV(1)], undefined, '最基础的置入后台。');
add('取回乐谱', 'blue', 'common', [RC(1)], undefined, '从弃牌堆回收一张到后台。');
add('整理后台', 'blue', 'common', [MV(1), DR(1)], undefined, '置入后台并补一张。');
add('释放压力', 'red', 'common', [RL(1), S(4)], undefined, '释放后台换分。');
add('支援和声', 'yellow', 'common', [RL(1), BM(0.1)], undefined, '释放后台换基础倍率。');
add('备用琴弦', 'yellow', 'common', [MV(1), S(4, backstageAtLeast(3))], undefined, '后台达到 3 张后追加固定分。');

// 颜色/顺序 3
add('红蓝交替', 'red', 'common', [S(6, color('blue'))], undefined, '本回合先打过蓝卡后追加 6 分。');
add('同色连奏', 'yellow', 'common', [S(5, color('yellow'))], undefined, '本回合先打过黄卡后追加 5 分。');
add('三色练习', 'blue', 'common', [S(8, colors(3))], undefined, '本回合打出三种颜色后追加 8 分。');

// 资源/转换 4
add('借力', 'red', 'common', [DC(1), S(7)], undefined, '弃一张换 7 分。');
add('调音', 'blue', 'common', [DR(1), S(3)], undefined, '抽牌并补分。');
add('快打', 'red', 'common', [S(4), DR(1)], undefined, '出分并补充手牌。');
add('慢练', 'yellow', 'common', [BM(0.1, handAtLeast(5))], undefined, '手牌多时额外倍率。');

// 复合 4
add('收尾', 'yellow', 'common', [S(8, handAtMost(1))], undefined, '手牌只剩 1 张时追加 8 分。');
add('稳场', 'blue', 'common', [S(5, handAtLeast(6))], undefined, '手牌不少于 6 张时追加 5 分。');
add('轮指', 'blue', 'common', [DR(1, color('red'))], undefined, '本回合打过红卡后抽 1。');
add('复调', 'yellow', 'common', [BM(0.1, colors(2))], undefined, '本回合打出两种颜色后额外倍率。');

// 罕见 20
add('加重音头', 'red', 'rare', [S(14)], undefined, '高固定分终结牌。');
add('连续切分', 'red', 'rare', [S(8), DR(1)], undefined, '出分并继续手牌。');
add('层层推进', 'yellow', 'rare', [BM(0.2, played(2))], undefined, '本回合第 2 张后额外倍率。');
add('渐强终句', 'yellow', 'rare', [BM(0.2)], undefined, '稳定基础倍率。');
add('疾速换谱', 'blue', 'rare', [DR(3), DC(1)], undefined, '高效手牌过滤。');
add('换位循环', 'blue', 'rare', [RL(1), DR(1, released()), S(4)], undefined, '释放后补牌并补 4 分。');
add('后台共鸣', 'yellow', 'rare', [S(10, backstageAtLeast(3))], undefined, '后台 3 张后 10 分。');
add('三色后台', 'blue', 'rare', [BM(0.2, backstageAll())], undefined, '后台三色时额外倍率。');
add('顶部优势', 'yellow', 'rare', [BM(0.2, topColor('yellow'))], undefined, '后台顶为黄时额外倍率。');
add('回收再利用', 'blue', 'rare', [RC(1), DR(1), S(4)], undefined, '回收后台、抽牌并补 4 分。');
add('红色打磨', 'red', 'rare', [S(3), GP(3)], undefined, '本场战斗中这张牌越打越强。');
add('舞台热场', 'red', 'rare', [NC(6, 'red'), S(6)], undefined, '下一张红卡 +6；自身也补 6 分。');
add('蓝色预判', 'blue', 'rare', [NB(0.1, 'blue'), S(6)], undefined, '下一张蓝卡额外倍率；自身补 6 分。');
add('抢拍', 'yellow', 'rare', [NM(1.2), S(4)], undefined, '下一张牌独立倍率，自身补 4 分。');
add('保留实力', 'blue', 'rare', [S(11, handAtLeast(7))], undefined, '手牌多时补 11 分。');
add('费用转换', 'blue', 'rare', [MV(1), RC(1), S(6)], undefined, '把手牌转成后台资源再回收，补 6 分。');
add('双重和声', 'yellow', 'rare', [BM(0.2), S(6)], undefined, '倍率与固定分兼顾。');
add('满场呼应', 'red', 'rare', [S(12, handAtLeast(5))], undefined, '手牌多时 12 分。');
add('后台爆发', 'yellow', 'rare', [S(12, backstageAtLeast(4))], undefined, '后台 4 张后 12 分。');
add('最后的余音', 'red', 'rare', [S(10, handAtMost(2))], undefined, '手牌少时 10 分。');

// 传说 10
add('终曲齐鸣', 'yellow', 'legendary', [M(1.4, all(color('red'), color('blue')))], undefined, '红蓝都打过后 1.4 倍。');
add('全曲复现', 'blue', 'legendary', [DR(3), DR(2, drew(3))], undefined, '抽 3，若已抽过 3 再抽 2。');
add('后台交响', 'yellow', 'legendary', [SPB(6, 30)], undefined, '每张后台牌 +6，最多 30。');
add('双色终章', 'red', 'legendary', [S(10), BM(0.2, colors(2))], undefined, '双色后 10 分与额外倍率。');
add('全员合奏', 'blue', 'legendary', [DR(2), MV(1), BM(0.2)], undefined, '抽牌、置入后台与倍率三合一。');
add('无限返场', 'blue', 'legendary', [RC(2), DR(2), S(8)], undefined, '从弃牌堆回收两张、抽牌并补 8 分。');
add('压轴重音', 'red', 'legendary', [S(18), S(8, played(3))], undefined, '18 分，连打三张再 +8。');
add('指挥手势', 'blue', 'legendary', [DR(3), MV(1), BM(0.2, moved())], undefined, '调度牌，置入成功再给倍率。');
add('谢幕和弦', 'red', 'legendary', [S(14), S(8, all(color('red'), color('yellow')))], undefined, '红黄都打过后追加 8。');
add('循环终曲', 'yellow', 'legendary', [M(1.3), M(1.2, backstageAtLeast(3))], undefined, '基础 1.3 倍，后台 3 张再乘 1.2。');

function value(def) {
  let v = 0;
  for (const e of def.effects) {
    switch (e.kind) {
      case 'score': v += e.amount; break;
      case 'baseMult': v += e.amount * POOL; break;
      case 'mult': v += (e.amount - 1) * POOL; break;
      case 'draw': v += e.count * 4; break;
      case 'discard': v -= e.count * 2; break;
      case 'moveToBackstage': v += 2; break;
      case 'releaseBackstage': v += 3; break;
      case 'recoverFromDiscard': v += 3; break;
      case 'nextCardScore': v += e.amount * 0.8; break;
      case 'nextCardBaseMult': v += e.amount * POOL * 0.8; break;
      case 'nextCardMult': v += (e.factor - 1) * POOL * 0.8; break;
      case 'growPlayedCardScore': v += e.amount * 3; break;
      case 'scorePerBackstage': v += e.amount * 3; break;
      default: break;
    }
  }
  if (def.cost.kind === 'moveHandToBackstage') v -= 2 * def.cost.count;
  if (def.cost.kind === 'discardBackstage') v -= 2 * def.cost.count;
  return Math.round(v * 10) / 10;
}

for (const card of cards) card.value = value(card);

const byRarity = new Map();
for (const card of cards) {
  if (!byRarity.has(card.rarity)) byRarity.set(card.rarity, []);
  byRarity.get(card.rarity).push(card);
}
const bands = { common: [2, 10], rare: [10, 20], legendary: [17, 32] };
const labels = { common: '普通', rare: '罕见', legendary: '稀有' };
const rows = [];
const warnings = [];
for (const rarity of ['common', 'rare', 'legendary']) {
  const list = byRarity.get(rarity) ?? [];
  const values = list.map((card) => card.value);
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const [lo, hi] = bands[rarity];
  rows.push(`\n### ${labels[rarity]}（${list.length} 张，估值均值 ${mean.toFixed(1)}，目标区间 ${lo}–${hi}）\n`);
  rows.push('| 卡牌 | 颜色 | 费用 | 效果 | 估值 |');
  rows.push('|---|---|---|---|---|');
  for (const card of list.sort((a, b) => b.value - a.value)) {
    const cost = card.cost.kind === 'none' ? '—' : card.cost.kind === 'discardBackstage' ? `弃后台${card.cost.count}` : `移手牌${card.cost.count}`;
    rows.push(`| ${card.name} | ${card.color} | ${cost} | ${card.note} | ${card.value} |`);
    if (card.value < lo || card.value > hi) warnings.push(`${labels[rarity]}·${card.name}：${card.value}（区间 ${lo}–${hi}）`);
  }
}

const json = { version: 1, budget: 60, counts: { common: 30, rare: 20, legendary: 10 }, cards };
writeFileSync('docs/card-pool-v1.json', `${JSON.stringify(json, null, 2)}\n`);
writeFileSync(
  'docs/CARD_POOL_V1.md',
  `# 通用卡池 V1（60 张）

状态：草案 / 待模拟验收。规则依据 \`通用卡池设计.txt\`。
结构：普通 30 / 罕见 20 / 稀有 10；功能覆盖基础分与倍率、抽弃、后台、颜色与顺序、资源转换、复合联动。

估值口径：固定分 1:1；基础倍率 0.1 = 5 点；独立倍率 1.1 = 5 点；抽牌 4 点；弃牌 -2 点；置入后台 2 点；释放 3 点；回收 3 点；条件效果按当前估值计入，未额外打折。**估值只用于同稀有度内相对比较，不代表实战强度。**

${rows.join('\n')}

## 估值异常

${warnings.length ? warnings.map((line) => `- ${line}`).join('\n') : '- 无'}

## 与现有卡池的关系

- 本表是设计池，尚未写入 \`src/content/cards.json\`；接入时需要把奖励池从 18 张扩到 60 张，并重跑奖励/内容测试。
- 现有 6 张固定卡（基础演奏/强化/调度/投入/回收/释放）保留，不属于本表。
- 接入顺序建议：先按稀有度写入普通/罕见池，稀有卡单独走 Boss/精英奖励，再重跑 1000 局模拟。

## 待确认

- 是否所有 60 张都进入普通/罕见/稀有奖励池，还是保留一部分作为后续角色专属卡。
- “稀有”与现有“罕见”命名统一为普通/罕见/稀有/传奇，还是保持四档。
`,
);
console.log(`cards ${cards.length}`);
console.log(warnings.length ? warnings.join('\n') : 'no outliers');
