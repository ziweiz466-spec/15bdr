/**
 * 卡牌静态价值模型 v0。
 *
 * 目的：给每张卡一个“分/张”的静态估值，按奖励池分组计算中位数与 z 值，
 * 用于筛选明显超模/偏弱的卡。它不是最终平衡依据，后续用模拟模型校准。
 *
 * 口径（分/张）：
 * - 固定分 1:1；基础倍率 +0.1 ≈ +5；独立倍率 ×1.2 ≈ +8。
 * - 抽 1 ≈ +3.5；弃 1 ≈ -1.5；后台 1 ≈ +2.2；回收/解放 ≈ +2.2。
 * - 占 1 次出牌 ≈ -0.8；弃后台费用 ≈ -3；手牌费用 ≈ -1.8。
 * - 条件收益按粗略触发率折算；装备按剩余约 3 回合折算并打 0.85 折。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const cards = JSON.parse(readFileSync('src/content/cards.json', 'utf8'));

// 条件卡自然触发率（有样本时优先于启发式概率）。
const naturalP = new Map();
try {
  const table = readFileSync('docs/CONDITION_NATURAL.md', 'utf8');
  for (const line of table.split('\n')) {
    const match = line.match(/^\| (.+?) \| .+? \| (\d+) \| \d+ \| (\d+)% \|/);
    if (!match) continue;
    const total = Number(match[1]);
    if (total >= 20) naturalP.set(match[0], Number(match[2]) / 100);
  }
} catch {
  // 没有自然触发率表时退回启发式。
}

const SCORE = 1;
const BASE_MULT = 50; // +0.1 基础倍率的价值
const MULT_POOL = 40; // 独立倍率作用池
const DRAW = 3.5;
const DISCARD = -1.5;
const BACKSTAGE = 2.2;
const RECOVER = 2.8;
const PLAY_SLOT = -0.8;
const MOVE_COST = 1.8;
const DISCARD_BACKSTAGE_COST = 3;

function conditionProbability(when, context) {
  if (!when) return 1;
  if (context.naturalP !== undefined) return context.naturalP;
  const count = when.count ?? 1;
  switch (when.kind) {
    case 'all':
      return (when.of ?? []).reduce((p, item) => p * conditionProbability(item, context), 1);
    case 'any':
      return 1 - (when.of ?? []).reduce((p, item) => p * (1 - conditionProbability(item, context)), 1);
    case 'not':
      return 1 - conditionProbability(when.of, context);
    case 'colorPlayed':
      return 0.55;
    case 'cardsPlayedAtLeast':
      return count <= 2 ? 0.72 : count === 3 ? 0.52 : count === 4 ? 0.32 : 0.2;
    case 'handAtMost':
      return count >= 5 ? 0.78 : count === 4 ? 0.55 : 0.32;
    case 'handAtLeast':
      return count <= 3 ? 0.7 : count === 4 ? 0.5 : 0.35;
    case 'backstageAtLeast':
      return count <= 2 ? 0.45 : count === 3 ? 0.25 : 0.15;
    case 'colorsPlayedAtLeast':
      return count <= 2 ? 0.6 : 0.35;
    case 'movedToBackstageThisPlay':
      return 0.5;
    case 'releasedThisPlay':
      return 0.4;
    case 'backstageHasAllColors':
      return 0.15;
    case 'backstageTopColor':
      return 0.4;
    case 'drewAtLeast':
      return 0.7;
    case 'backstageLeftAtLeast':
      return 0.45;
    default:
      return 0.5;
  }
}

function effectValue(effect, context, force = false) {
  const p = force ? 1 : conditionProbability(effect.when, context);
  let value = 0;
  switch (effect.kind) {
    case 'score':
      value = (effect.amount ?? 0) * SCORE;
      break;
    case 'baseMult':
      value = (effect.amount ?? 0) * BASE_MULT;
      break;
    case 'mult':
      value = Math.max(0, ((effect.factor ?? effect.amount ?? 1) - 1) * MULT_POOL);
      break;
    case 'draw':
      value = (effect.count ?? 1) * DRAW;
      break;
    case 'discard':
      value = (effect.count ?? 1) * DISCARD;
      break;
    case 'moveToBackstage':
      value = (effect.count ?? 1) * BACKSTAGE;
      break;
    case 'releaseBackstage':
      value = (effect.count ?? 1) * BACKSTAGE;
      break;
    case 'recoverFromDiscard':
      value = (effect.count ?? 1) * RECOVER;
      break;
    case 'scorePerBackstage':
      value = Math.min(effect.cap ?? Infinity, (effect.amount ?? 0) * context.backstage);
      break;
    case 'nextCardScore':
      value = (effect.amount ?? 0) * 0.85;
      break;
    case 'nextCardBaseMult':
      value = (effect.amount ?? 0) * BASE_MULT * 0.8;
      break;
    case 'nextCardMult':
      value = Math.max(0, ((effect.factor ?? 1) - 1) * MULT_POOL * 0.8);
      break;
    case 'growPlayedCardScore':
    case 'growHandCardScore':
      value = (effect.amount ?? 0) * 2.5;
      break;
    default:
      value = 0;
  }
  return value * p;
}

function equipValue(equip, context) {
  const perTurn = (equip?.effects ?? []).reduce((sum, effect) => {
    switch (effect.kind) {
      case 'draw':
        return sum + (effect.count ?? 1) * DRAW;
      case 'baseMult':
        return sum + (effect.amount ?? 0) * BASE_MULT;
      case 'score':
        return sum + (effect.amount ?? 0);
      case 'mult':
        return sum + Math.max(0, ((effect.factor ?? 1) - 1) * MULT_POOL);
      default:
        return sum;
    }
  }, 0);
  if (equip?.trigger === 'backstageLeft') return perTurn * 1.5 * 0.85;
  return perTurn * 3 * 0.85;
}

function costValue(cost) {
  if (!cost || cost.kind === 'none') return PLAY_SLOT;
  if (cost.kind === 'moveHandToBackstage') return PLAY_SLOT - (cost.count ?? 1) * MOVE_COST;
  if (cost.kind === 'discardBackstage') return PLAY_SLOT - (cost.count ?? 1) * DISCARD_BACKSTAGE_COST;
  return PLAY_SLOT;
}

const context = { cardsPlayed: 2.4, hand: 4, backstage: 2, colors: 2 };

const rows = cards.map((card) => {
  const cardContext = { ...context, naturalP: naturalP.get(card.name) };
  const effects = (card.effects ?? []).reduce((sum, effect) => sum + effectValue(effect, cardContext), 0);
  const ceilingEffects = (card.effects ?? []).reduce(
    (sum, effect) => sum + effectValue(effect, cardContext, true),
    0,
  );
  const equip = card.equip ? equipValue(card.equip, context) : 0;
  const retain = card.retain ? 1.2 : 0;
  const cost = costValue(card.cost);
  const value = effects + equip + retain + cost;
  const ceiling = ceilingEffects + equip + retain + cost;
  return {
    id: card.id,
    name: card.name,
    pool: card.rewardPool ?? '-',
    rarity: card.rarity,
    color: card.color,
    cost: card.cost?.kind === 'none' || !card.cost ? 0 : card.cost.count ?? 0,
    value: Number(value.toFixed(2)),
    ceiling: Number(ceiling.toFixed(2)),
    parts: {
      effects: Number(effects.toFixed(2)),
      ceiling: Number(ceiling.toFixed(2)),
      equip: Number(equip.toFixed(2)),
      retain: Number(retain.toFixed(2)),
      cost: Number(cost.toFixed(2)),
    },
    keywords: [card.retain ? '保留' : '', card.equip ? '装备' : ''].filter(Boolean).join('/'),
  };
});

function stats(values) {
  if (!values.length) return { median: 0, std: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  const variance = sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length;
  return { median, std: Math.sqrt(variance), mean };
}

const byPool = new Map();
for (const row of rows) {
  if (!byPool.has(row.pool)) byPool.set(row.pool, []);
  byPool.get(row.pool).push(row);
}

for (const [pool, list] of byPool) {
  const valueStats = stats(list.map((row) => row.value));
  const ceilingStats = stats(list.map((row) => row.ceiling));
  for (const row of list) {
    row.z = valueStats.std > 0 ? Number(((row.value - valueStats.median) / valueStats.std).toFixed(2)) : 0;
    row.zCeil =
      ceilingStats.std > 0
        ? Number(((row.ceiling - ceilingStats.median) / ceilingStats.std).toFixed(2))
        : 0;
    row.poolMedian = Number(ceilingStats.median.toFixed(2));
    row.flag =
      row.zCeil >= 2
        ? '超模候选'
        : row.zCeil >= 1.5
          ? '偏强'
          : row.zCeil <= -2
            ? '偏弱候选'
            : row.zCeil <= -1.5
              ? '偏弱'
              : '';
    if (!row.flag && row.z <= -1.8 && row.zCeil > -0.5) row.flag = '条件卡·看上限';
  }
}

const order = { legendary: 0, rare: 1, common: 2, '-': 3 };
rows.sort((a, b) => (order[a.pool] ?? 9) - (order[b.pool] ?? 9) || b.value - a.value);

mkdirSync('docs', { recursive: true });
const header = [
  'id',
  'name',
  'pool',
  'rarity',
  'color',
  'cost',
  'value',
  'ceiling',
  'z',
  'zCeil',
  'effects',
  'equip',
  'retain',
  'costValue',
  'keywords',
  'flag',
];
const lines = [header.join(',')];
for (const row of rows) {
  lines.push(
    [
      row.id,
      row.name,
      row.pool,
      row.rarity,
      row.color,
      row.cost,
      row.value,
      row.ceiling,
      row.z ?? '',
      row.zCeil ?? '',
      row.parts.effects,
      row.parts.equip,
      row.parts.retain,
      row.parts.cost,
      row.keywords,
      row.flag,
    ]
      .map((cell) => `"${String(cell).replaceAll('"', '""')}"`)
      .join(','),
  );
}
writeFileSync('docs/CARD_VALUE_TABLE.csv', `${lines.join('\n')}\n`);

const md = [];
md.push('# 卡牌静态价值表 v0（2026-11-14）');
md.push('');
md.push('> 模型：`tools/card-value.mjs`；单位“分/张”；仅用于筛选离群卡，最终平衡以模拟为准。');
md.push('> 估值口径写在脚本头部；装备按 3 回合、0.85 折；条件按粗略触发率折算。');
md.push('');
for (const pool of ['common', 'rare', 'legendary']) {
  const list = rows.filter((row) => row.pool === pool);
  if (!list.length) continue;
  const { median, std } = stats(list.map((row) => row.value));
  md.push(`## ${pool}（${list.length} 张，中位 ${median.toFixed(1)}，σ ${std.toFixed(1)}）`);
  md.push('');
  md.push('| 卡牌 | 期望 | 上限 | z期望 | z上限 | 构成 | 标记 |');
  md.push('|---|---:|---:|---:|---:|---|---|');
  for (const row of list) {
    md.push(
      `| ${row.name} | ${row.value.toFixed(1)} | ${row.ceiling.toFixed(1)} | ${(row.z ?? 0).toFixed(1)} | ${(row.zCeil ?? 0).toFixed(1)} | 效果 ${row.parts.effects} / 装备 ${row.parts.equip} / 保留 ${row.parts.retain} / 费用 ${row.parts.cost} | ${row.flag} |`,
    );
  }
  md.push('');
}
md.push('## 非奖励池（初始/LV2）');
md.push('');
md.push('| 卡牌 | 期望 / 上限 | 说明 |');
md.push('|---|---:|---|');
for (const row of rows.filter((row) => row.pool === '-')) {
  md.push(`| ${row.name} | ${row.value.toFixed(1)} / ${row.ceiling.toFixed(1)} | ${row.keywords || '初始/专属'} |`);
}
writeFileSync('docs/CARD_VALUE_TABLE.md', `${md.join('\n')}\n`);

const outliers = rows.filter((row) => row.flag.includes('候选'));
console.log(`cards=${rows.length} csv=docs/CARD_VALUE_TABLE.csv md=docs/CARD_VALUE_TABLE.md`);
for (const row of outliers) {
  console.log(`${row.flag} ${row.pool} ${row.name} value=${row.value} z=${row.z}`);
}
