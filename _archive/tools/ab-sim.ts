import { content } from '../src/content';
import { runAutoAct1 } from '../src/game/autoplay/autoplay';
import type { CardDef } from '../src/game/data/types';

const SEEDS = Array.from({ length: 100 }, (_, index) => 5000 + index);
const TEAM = ['b5-a', 'b5-b', 'b5-c', 'b5-d', 'b5-e'];

function run(cardId?: string) {
  let wins = 0;
  let score = 0;
  for (const seed of SEEDS) {
    const report = runAutoAct1({
      seed,
      bandId: 'b5',
      characterIds: TEAM,
      policy: 'greedy',
      maxSteps: 600,
      injectCardId: cardId,
    });
    if (report.won) wins += 1;
    score += report.finalScore;
  }
  return { win: (wins / SEEDS.length) * 100, score: score / SEEDS.length };
}

const baseline = run();
console.log(`基线 通关 ${baseline.win.toFixed(1)}% 均分 ${baseline.score.toFixed(1)}`);

function ab(cardId: string, label: string, patch: Partial<CardDef>) {
  const card = content.cards.find((entry) => entry.id === cardId)!;
  const backup = structuredClone({ cost: card.cost, effects: card.effects, text: card.text });
  Object.assign(card, patch);
  const result = run(cardId);
  Object.assign(card, backup);
  console.log(
    `${label}: 通关 ${result.win.toFixed(1)}% (Δ${(result.win - baseline.win).toFixed(1)}) 均分 ${result.score.toFixed(1)} (Δ${(result.score - baseline.score).toFixed(1)})`,
  );
}

ab('pool-055', '全员·弃后台1', { cost: { kind: 'discardBackstage', count: 1 } });
ab('pool-055', '全员·无抽牌/0.2', {
  effects: [
    { kind: 'moveToBackstage', count: 1 },
    { kind: 'baseMult', amount: 0.2 },
  ],
  text: '将 1 张手牌加入后台顶；本次演奏基础倍率 +0.2。',
});
ab('pool-047', '双重·弃后台1', { cost: { kind: 'discardBackstage', count: 1 } });
ab('pool-047', '双重·0.15+4', {
  effects: [
    { kind: 'baseMult', amount: 0.15 },
    { kind: 'score', amount: 4 },
  ],
  text: '本次演奏基础倍率 +0.15；本次演奏 +4 固定分。',
});
