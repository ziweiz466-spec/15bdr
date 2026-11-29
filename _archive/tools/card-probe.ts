/**
 * 条件卡探针：强制满足 / 不满足前置条件，测同一张牌的触发前后价值。
 * 输出 docs/CONDITION_CARDS.md；不改卡。
 */
import { writeFileSync } from 'node:fs';
import { content } from '../src/content';
import { createCombat, playCard } from '../src/game/combat/engine';
import type { CombatState } from '../src/game/combat/types';
import type { CardDef, Condition, Color } from '../src/game/data/types';

const DUMMY: Record<Color, string> = {
  red: 'card-basic-play',
  yellow: 'card-basic-boost',
  blue: 'card-basic-schedule',
};

function newState(): CombatState {
  return createCombat({
    seed: 123,
    bandId: 'b5',
    characterIds: ['b5-a', 'b5-b', 'b5-c', 'b5-d', 'b5-e'],
    enemyId: 'enemy-practice-room',
    deckCardIds: ['card-basic-play', 'card-basic-play', 'card-basic-play'],
  });
}

function addHand(state: CombatState, cardId: string, uid: string): void {
  state.hand.push({ uid, cardId });
}

function backstageColor(state: CombatState, color: Color): void {
  state.backstage.push({ uid: `probe-${color}-${state.backstage.length}`, cardId: DUMMY[color] });
}

function satisfy(state: CombatState, condition: Condition): void {
  switch (condition.kind) {
    case 'cardsPlayedAtLeast':
      state.stats.cardsPlayed = Math.max(state.stats.cardsPlayed, condition.count);
      break;
    case 'colorPlayed':
      state.stats.colorCount[condition.color] = Math.max(1, state.stats.colorCount[condition.color] ?? 0);
      break;
    case 'colorPlayedAtLeast':
      state.stats.colorCount[condition.color] = Math.max(
        condition.count,
        state.stats.colorCount[condition.color] ?? 0,
      );
      break;
    case 'colorsPlayedAtLeast': {
      const colors = [...new Set(state.stats.colors)];
      for (const color of ['red', 'yellow', 'blue'] as Color[]) {
        if (colors.length >= condition.count) break;
        state.stats.colorCount[color] = Math.max(1, state.stats.colorCount[color] ?? 0);
        colors.push(color);
      }
      state.stats.colors = colors;
      break;
    }
    case 'backstageAtLeast':
      while (state.backstage.length < condition.count) backstageColor(state, 'red');
      break;
    case 'backstageHasAllColors':
      backstageColor(state, 'red');
      backstageColor(state, 'yellow');
      backstageColor(state, 'blue');
      break;
    case 'backstageTopColor':
      backstageColor(state, condition.color);
      break;
    case 'handAtMost':
      while (state.hand.length > condition.count) {
        const index = state.hand.findIndex((card) => card.uid !== 'probe');
        if (index < 0) break;
        state.hand.splice(index, 1);
      }
      break;
    case 'handAtLeast':
      while (state.hand.length < condition.count) addHand(state, 'card-basic-play', `filler-${state.hand.length}`);
      break;
    case 'drewAtLeast':
      state.stats.drawn = Math.max(state.stats.drawn, condition.count);
      break;
    case 'backstageEnteredAtLeast':
      state.stats.backstageEntered = Math.max(state.stats.backstageEntered, condition.count);
      break;
    case 'backstageLeftAtLeast':
      state.stats.backstageLeft = Math.max(state.stats.backstageLeft, condition.count);
      break;
    case 'movedToBackstageThisPlay':
    case 'releasedThisPlay':
      break;
    case 'any':
      if (condition.of[0]) satisfy(state, condition.of[0]);
      break;
    case 'all':
      for (const item of condition.of) satisfy(state, item);
      break;
    case 'not':
      break;
    default:
      break;
  }
}

function valueOf(state: CombatState, def: CardDef): number {
  const beforeScore = state.scoreCard + state.scorePassive;
  const beforeBase = state.baseMultiplier;
  const beforeMult = state.multipliers.reduce((product, item) => product * item, 1);
  const uid = state.hand.find((card) => card.cardId === def.id)?.uid;
  if (!uid) throw new Error(`no uid ${def.id}`);
  const result = playCard(state, uid, {});
  if (!result.ok) return Number.NaN;
  const score = state.scoreCard + state.scorePassive - beforeScore;
  const base = (state.baseMultiplier - beforeBase) * 40;
  const mult = (state.multipliers.reduce((product, item) => product * item, 1) - beforeMult) * 32;
  return score + base + mult;
}

function probe(def: CardDef): { off: number; on: number } | null {
  const conditions = def.effects.flatMap((effect) => (effect.when ? [effect.when] : []));
  if (conditions.length === 0) return null;

  const off = newState();
  addHand(off, def.id, 'probe');
  const offValue = valueOf(off, def);

  const on = newState();
  addHand(on, def.id, 'probe');
  for (const condition of conditions) satisfy(on, condition);
  // 费用资源：后台/手牌至少给够，不参与条件本身。
  if (def.cost.kind === 'discardBackstage') {
    while (on.backstage.length < def.cost.count + 1) backstageColor(on, 'red');
  }
  if (def.cost.kind === 'moveHandToBackstage') {
    while (on.hand.length < def.cost.count + 1) addHand(on, 'card-basic-play', `cost-${on.hand.length}`);
  }
  const onValue = valueOf(on, def);
  return { off: offValue, on: onValue };
}

const rows = content.cards
  .map((card) => ({ card, result: probe(card) }))
  .filter((entry): entry is { card: CardDef; result: { off: number; on: number } } => Boolean(entry.result))
  .map(({ card, result }) => ({
    ...card,
    off: result.off,
    on: result.on,
    gap: result.on - result.off,
    ratio: result.off > 0 ? result.on / result.off : Number.POSITIVE_INFINITY,
  }))
  .sort((a, b) => b.gap - a.gap);

const lines = [
  '# 条件卡探针（2026-11-14）',
  '',
  '同一张牌分别在“条件不满足”和“条件满足”下打出，估算触发前后价值。',
  '价值 ≈ 固定分变化 + 基础倍率 ×40 + 独立倍率 ×32；不含费用与铺垫成本。',
  '',
  '| 卡牌 | 池 | 不触发 | 触发 | 差值 | 倍率 | 条件 |',
  '|---|---|---:|---:|---:|---:|---|',
];
for (const row of rows) {
  const conditionText = row.effects
    .flatMap((effect) => (effect.when ? [effect.when] : []))
    .map((condition) => condition.kind)
    .join(' + ');
  lines.push(
    `| ${row.name} | ${row.rewardPool ?? '专属'} | ${row.off.toFixed(1)} | ${row.on.toFixed(1)} | ${row.gap.toFixed(1)} | ${Number.isFinite(row.ratio) ? `${row.ratio.toFixed(2)}×` : '—'} | ${conditionText} |`,
  );
}
lines.push('', '说明：', '- 差值大、倍率高：典型条件卡，不能按普通中位数砍。', '- 触发后也只有 3–5 分：条件收益本身偏低，可考虑降条件或加基础值。', '- 费用/铺垫成本未计入；后续与场景模拟合并。');
writeFileSync('docs/CONDITION_CARDS.md', `${lines.join('\n')}\n`);
console.log(`probed ${rows.length} condition cards`);
