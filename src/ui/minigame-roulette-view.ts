/**
 * V6.2 独立互动小游戏 3：地下酒吧俄式轮盘（6 发转轮 SVG 弹窗视图）
 */
import {
  getRoulettePotDesc,
  ROULETTE_CHAMBER_COUNT,
  ROULETTE_LIVE_COUNT,
  type RouletteState,
} from '../game/event-minigames-l2';
import { escapeHtml } from './card-meta';
import { playMinigameSfx } from './minigame-audio';

const POT_LADDER = [
  { hits: 1, label: '1 空弹：+55 金' },
  { hits: 2, label: '2 空弹：+120 金 + 1 体力' },
  { hits: 3, label: '3 空弹：+180 金 + 精选包' },
  { hits: 4, label: '4 空弹清膛：+240 金 + 1 体 + 遗物' },
];

function renderRevolverSvg(mg: RouletteState): string {
  const rotDeg = -(mg.firedCount * 60);
  const holes = Array.from({ length: ROULETTE_CHAMBER_COUNT }, (_, i) => {
    const angle = (i * 60 - 90) * (Math.PI / 180);
    const cx = 60 + Math.cos(angle) * 34;
    const cy = 60 + Math.sin(angle) * 34;
    const fired = i < mg.firedCount;
    const isLive = fired && mg.chambers[i] === 'live';
    const fill = !fired ? '#1e293b' : isLive ? '#ff335c' : '#12c978';
    const stroke = !fired ? '#94a3b8' : '#ffffff';
    return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="10.5" fill="${fill}" stroke="${stroke}" stroke-width="2.5" />`;
  }).join('');

  return `
    <div class="mg-revolver-wrap ${mg.exploded ? 'is-bang' : ''}">
      <div class="mg-revolver-pin">▼</div>
      <svg class="mg-revolver-svg" viewBox="0 0 120 120" style="transform: rotate(${rotDeg}deg)">
        <circle cx="60" cy="60" r="54" fill="#0f172a" stroke="#d9f926" stroke-width="3.5" />
        <circle cx="60" cy="60" r="14" fill="#334155" stroke="#94a3b8" stroke-width="2" />
        ${holes}
      </svg>
    </div>
  `;
}

export function renderRouletteModalBodyHtml(mg: RouletteState, resolved: boolean): string {
  const remaining = Math.max(0, ROULETTE_CHAMBER_COUNT - mg.firedCount);
  const remainingLive = mg.exploded ? 0 : ROULETTE_LIVE_COUNT;
  const riskPct = remaining > 0 ? Math.round((remainingLive / remaining) * 100) : 0;
  const locked = resolved || mg.exploded || mg.stopped;

  const ladderHtml = POT_LADDER.map((tier) => {
    const cls = mg.blankHits >= tier.hits ? 'is-reached' : mg.blankHits + 1 === tier.hits && !locked ? 'is-next' : '';
    return `<div class="mg-roulette-tier ${cls}">${escapeHtml(tier.label)}</div>`;
  }).join('');

  return `
    <div class="mg-panel mg-roulette-panel" data-testid="mg-roulette-panel">
      <div class="mg-roulette-stage">
        ${renderRevolverSvg(mg)}
        <div class="mg-roulette-meta">
          <div class="mg-roulette-odds">
            <span>剩余弹槽：<strong>${remaining} / 6</strong>（含 ${remainingLive} 发实弹）</span>
            <span class="mg-risk-pill ${riskPct >= 50 ? 'is-hot' : ''}">当前中弹率：<strong>${riskPct}%</strong></span>
          </div>
          <div class="mg-roulette-pot">${escapeHtml(mg.exploded ? '💥 走火！奖池已清零' : getRoulettePotDesc(mg.blankHits))}</div>
          <div class="mg-roulette-ladder">${ladderHtml}</div>
        </div>
      </div>
      ${
        !locked
          ? `<div class="mg-actions">
               <button type="button" class="shell-btn shell-btn-danger mg-cta-lg" id="btn-mg-roulette-pull" data-testid="btn-mg-roulette-pull">
                 🔫 扣动扳机（中弹率 ${riskPct}%）
               </button>
               <button type="button" class="shell-btn shell-btn-ghost" id="btn-mg-roulette-stop" data-testid="btn-mg-roulette-stop">
                 ${mg.blankHits > 0 ? '💼 见好就收 · 带走奖池' : '起身离开（+0 金）'}
               </button>
             </div>`
          : ''
      }
    </div>
  `;
}

export function bindRouletteModalEvents(
  mount: HTMLElement,
  onPull: () => { fired?: 'live' | 'blank' } | void,
  onStop: () => void,
): () => void {
  mount.querySelector('#btn-mg-roulette-pull')?.addEventListener('click', () => {
    const res = onPull();
    if (res && res.fired === 'live') playMinigameSfx('roulette_bang');
    else playMinigameSfx('roulette_blank');
  });
  mount.querySelector('#btn-mg-roulette-stop')?.addEventListener('click', () => onStop());
  return () => {};
}
