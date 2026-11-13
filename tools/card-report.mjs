import { readFileSync, writeFileSync } from 'node:fs';

const cards = JSON.parse(readFileSync('src/content/cards.json', 'utf8'));
const byEffect = new Map();
const byText = new Map();
const byName = new Map();
const issues = [];

for (const card of cards) {
  if (byName.has(card.name)) issues.push(`重名：${card.id} 与 ${byName.get(card.name)} 都叫「${card.name}」`);
  byName.set(card.name, card.id);

  const textKey = (card.text ?? '').replace(/\s+/g, '');
  if (byText.has(textKey)) issues.push(`同文本：${card.id} 与 ${byText.get(textKey)} 描述相同`);
  byText.set(textKey, card.id);

  if (card.color === 'colorless') continue;
  const sig = JSON.stringify({ effects: card.effects ?? [], cost: card.cost ?? null });
  if (!byEffect.has(sig)) byEffect.set(sig, []);
  byEffect.get(sig).push(card);

  const text = card.text ?? '';
  const numbers = [];
  for (const effect of card.effects ?? []) {
    const raw = effect.amount ?? effect.count ?? null;
    if (raw !== null) numbers.push(String(raw));
  }
  for (const n of numbers) {
    if (!text.includes(n)) issues.push(`数值不一致：${card.id}「${card.name}」效果含 ${n}，描述未出现（${text}）`);
  }

  const hasCost = card.cost && card.cost.kind !== 'none';
  if (hasCost && !text.includes('费用')) issues.push(`费用描述缺失：${card.id}「${card.name}」有费用但描述未写“费用”`);
  if (!hasCost && text.includes('费用：')) issues.push(`费用描述多余：${card.id}「${card.name}」描述写了费用，但数据无费用`);
}

const duplicateGroups = [...byEffect.entries()]
  .filter(([, list]) => list.length > 1)
  .map(([sig, list]) => ({ sig: JSON.parse(sig), list }));

const lines = ['# 卡牌整理报告', '', `生成时间：2026-11-13；卡牌总数：${cards.length}`, ''];

const countBy = (key) => {
  const map = new Map();
  for (const c of cards) map.set(c[key], (map.get(c[key]) ?? 0) + 1);
  return [...map.entries()].sort();
};
const countEffects = () => {
  const map = new Map();
  for (const c of cards) for (const e of c.effects ?? []) map.set(e.kind, (map.get(e.kind) ?? 0) + 1);
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
};

lines.push('## 统计', '');
lines.push(`- 按颜色：${countBy('color').map(([k, v]) => `${k} ${v}`).join('，')}`);
lines.push(`- 按稀有度：${countBy('rarity').map(([k, v]) => `${k} ${v}`).join('，')}`);
lines.push(`- 奖励池：${countBy('rewardPool').map(([k, v]) => `${k ?? '非奖励池'} ${v}`).join('，')}`);
lines.push(`- 按效果：${countEffects().map(([k, v]) => `${k} ${v}`).join('，')}`, '');

lines.push('## 重复效果组', '');
if (!duplicateGroups.length) lines.push('无。');
for (const group of duplicateGroups) {
  lines.push(`- ${group.list.map((c) => `${c.name}(${c.id}, ${c.color}/${c.rarity})`).join('、')}`);
}
lines.push('');

lines.push('## 校验发现', '');
if (!issues.length) lines.push('未发现描述/数值/费用不一致。');
else for (const issue of [...new Set(issues)]) lines.push(`- ${issue}`);
lines.push('');

writeFileSync('docs/CARD_REPORT.md', lines.join('\n'));
console.log('卡片总数', cards.length);
console.log('重复组', duplicateGroups.length);
console.log('问题数', new Set(issues).size);
for (const issue of [...new Set(issues)]) console.log(issue);
for (const group of duplicateGroups) console.log('重复组:', group.list.map((c) => c.name).join('/'));
