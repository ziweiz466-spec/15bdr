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
      <div class="turn-line">第 <strong id="cur-round">${input.turn}</strong> / ${input.turnLimit} 回合 · 第 ${input.layer + 1} / ${input.layerCount} 层</div>
    </div>
    <div class="progress-box">
      <div class="score-line"><strong data-total>${input.totalScore}</strong><span id="target-score-text"> / ${input.targetScore}</span></div>
      <div class="score-bar" id="score-bar"><i style="width:${pct}%"></i></div>
      <div class="early-hint">${input.earlyText}</div>
    </div>
    <div class="enemy-rules-box">
      <span class="rules-label">舞台规则 / 干扰能力</span>
      <p class="enemy-text">${input.text}</p>
      ${input.threats.length ? `<p class="threat-line">下回合：${input.threats.join('；')}</p>` : ''}
    </div>`;
  if (input.threats.length) top.title = `下回合：${input.threats.join('；')}`;
  return top;
}

export interface ScoreStripInput {
  pool: number;
  baseMultiplier: number;
  multipliers: number[];
  bossMultFactor: number;
}

/** 倍率统一最多两位小数，并去掉无意义的尾零；避免浮点长尾进入 UI。 */
function formatMult(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(/0+$/, '').replace(/\.$/, '');
}

export function createScoreStrip(input: ScoreStripInput): HTMLElement {
  const independent = input.multipliers.reduce((product, value) => product * value, 1);
  const strip = document.createElement('div');
  strip.className = 'score-strip';
  const extra = input.multipliers.length ? `<em>额外 ×${formatMult(independent)}</em>` : '';
  const boss = input.bossMultFactor < 1 ? `<em class="boss-penalty">敌方 ×${formatMult(input.bossMultFactor)}</em>` : '';
  strip.innerHTML = `
    <div class="score-block" data-pool><span>基础得分</span><strong id="board-base-score">${input.pool}</strong></div>
    <div class="score-block" data-mult><span>倍率</span><strong id="board-mult-score">×${formatMult(input.baseMultiplier * input.bossMultFactor)}</strong>${extra}${boss}</div>
    <div class="score-block turn" data-turn><span>本回合得分</span><strong id="board-round-score">0</strong></div>
  `;
  return strip;
}
