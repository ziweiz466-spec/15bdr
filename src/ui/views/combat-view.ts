export interface ScoreStripInput {
  pool: number;
  baseMultiplier: number;
  multipliers: number[];
}

/**
 * 战斗五段式骨架中的计分条：基础得分 × 倍率 → 本回合得分。
 * 只负责结构，不参与结算。
 */
export function createScoreStrip(input: ScoreStripInput): HTMLElement {
  const independent = input.multipliers.reduce((product, value) => product * value, 1);
  const strip = document.createElement('div');
  strip.className = 'score-strip';
  strip.innerHTML = `
    <div class="score-block" data-pool><span>基础得分</span><strong>${input.pool}</strong></div>
    <div class="score-block" data-mult><span>倍率</span><strong>×${input.baseMultiplier.toFixed(1)}</strong>${
      input.multipliers.length ? `<em>额外 ×${independent.toFixed(2)}</em>` : ''
    }</div>
    <div class="score-block turn" data-turn><span>本回合得分</span><strong>0</strong></div>
  `;
  return strip;
}
