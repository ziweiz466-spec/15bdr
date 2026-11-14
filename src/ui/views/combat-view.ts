export interface BattleTopInput {
  kindLabel: string;
  kind: string;
  name: string;
  text: string;
  threats: string[];
  turn: number;
  turnLimit: number;
  layer: number;
  layerCount: number;
  totalScore: number;
  targetScore: number;
  earlyText: string;
}

/** 战斗顶部通栏：敌人威胁 + 目标进度。 */
export function createBattleTop(input: BattleTopInput): HTMLElement {
  const top = document.createElement('header');
  top.className = 'battle-top combat-top-bar';
  const pct = Math.min(100, Math.round((input.totalScore / input.targetScore) * 100));
  top.innerHTML = `
    <div class="enemy-box">
      <div class="enemy-title">
        <span class="enemy-kind ${input.kind}">${input.kindLabel}</span>
        <h2>${input.name}</h2>
      </div>
      <p class="enemy-text">${input.text}</p>
      ${input.threats.length ? `<p class="threat-line">下回合：${input.threats.join('；')}</p>` : ''}
    </div>
    <div class="progress-box">
      <div class="turn-line">第 <strong>${input.turn}</strong> / ${input.turnLimit} 回合 · 第 ${input.layer + 1} / ${input.layerCount} 层</div>
      <div class="score-line"><strong data-total>${input.totalScore}</strong><span> / ${input.targetScore}</span></div>
      <div class="score-bar"><i style="width:${pct}%"></i></div>
      <div class="early-hint">${input.earlyText}</div>
    </div>`;
  return top;
}

export interface ScoreStripInput {
  pool: number;
  baseMultiplier: number;
  multipliers: number[];
}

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
