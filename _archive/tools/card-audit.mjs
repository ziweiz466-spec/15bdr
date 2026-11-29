import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const cards = JSON.parse(readFileSync('src/content/cards.json', 'utf8'));
const POOL = 50;

function value(def) {
  let v = 0;
  for (const e of def.effects ?? []) {
    switch (e.kind) {
      case 'score': v += e.amount; break;
      case 'baseMult': v += e.amount * POOL; break;
      case 'mult': v += (e.amount - 1) * POOL; break;
      case 'draw': v += e.count * 4; break;
      case 'moveToBackstage': v += 2; break;
      case 'releaseBackstage': v += 3; break;
      case 'nextCardScore': v += (e.amount ?? 0) * 0.8; break;
      case 'nextCardBaseMult': v += (e.amount ?? 0) * POOL * 0.8; break;
      case 'nextCardMult': v += ((e.amount ?? 1) - 1) * POOL * 0.8; break;
      case 'scorePerBackstage': v += (e.amount ?? 0) * 2; break;
      case 'nextTurnDraw': v += (e.count ?? 1) * 3; break;
      case 'discard': v -= (e.count ?? 1) * 2; break;
      default: break;
    }
  }
  if (def.cost?.kind === 'moveHandToBackstage') v -= 2 * def.cost.count;
  if (def.cost?.kind === 'discardBackstage') v -= 2 * def.cost.count;
  return Math.round(v * 10) / 10;
}

const groups = new Map();
for (const def of cards) {
  const key = `${def.color}/${def.rarity}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push({ ...def, value: value(def) });
}

const lines = ['# 卡牌强度审计（启发式）', '', '估值池按 50 点，仅用于同色/同稀有度内的相对比较；条件牌按“条件未满足”的下界估算。', ''];
for (const key of [...groups.keys()].sort()) {
  const list = groups.get(key).sort((a, b) => b.value - a.value);
  const mean = list.reduce((s, c) => s + c.value, 0) / list.length;
  lines.push(`## ${key}（${list.length} 张，均值 ${mean.toFixed(1)}）`, '', '| 卡牌 | 费用 | 估值 | 效果 |', '|---|---|---|---|');
  for (const c of list) {
    const cost = c.cost ? `${c.cost.kind}${c.cost.count ?? ''}` : '—';
    const text = (c.effects ?? []).map((e) => `${e.kind}${e.amount ?? e.count ?? ''}`).join('、');
    lines.push(`| ${c.name} | ${cost} | ${c.value} | ${text} |`);
  }
  const sd = Math.sqrt(list.reduce((s, c) => s + (c.value - mean) ** 2, 0) / list.length);
  const outliers = list.filter((c) => c.value > mean + 1.5 * sd);
  lines.push('');
  if (outliers.length) lines.push(`- 偏高：${outliers.map((c) => `${c.name}(${c.value})`).join('、')}`);
  lines.push('');
}

mkdirSync('docs', { recursive: true });
writeFileSync('docs/CARD_BALANCE.md', lines.join('\n'));
console.log(lines.join('\n'));
