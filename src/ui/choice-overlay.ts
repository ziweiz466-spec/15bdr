/**
 * 牌堆查看器 / 检视牌堆顶弹窗 / 战果结算浮层
 */
import type { ResolveChoiceInput } from '../game/battle-interactive';
import type { BattleState, CardInstance, PendingBattleChoice } from '../game/battle-types';
import { escapeHtml } from './tooltip';

export type PileViewKind = 'draw' | 'discard' | 'exhaust';

export function renderScryChoiceModal(
  overlay: HTMLElement,
  pending: Extract<PendingBattleChoice, { kind: 'scry_backstage' }>,
  onResolve: (input: ResolveChoiceInput) => void,
): void {
  overlay.classList.remove('hidden');
  overlay.innerHTML = `
    <div class="modal-card">
      <div class="modal-head"><h3>${escapeHtml(pending.card.name)} · 检视牌堆顶</h3></div>
      <p class="modal-desc">选择 1 张牌<strong>投入后台顶部</strong>，其余进入弃牌堆，随后抽 ${pending.drawAfterCount} 张牌：</p>
      <div class="choice-card-grid">
        ${pending.lookedCards.map((c, idx) => renderMiniChoiceCard(c, String(idx))).join('')}
      </div>
    </div>
  `;
  overlay.querySelectorAll<HTMLElement>('.choice-mini-card').forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.dataset.idx);
      if (!Number.isNaN(idx)) onResolve({ kind: 'scry_backstage', scryPickIndex: idx });
    });
  });
}

export function renderPileViewerModal(
  overlay: HTMLElement,
  state: BattleState,
  kind: PileViewKind,
  onClose: () => void,
): void {
  const titleMap: Record<PileViewKind, string> = {
    draw: `抽牌堆（${state.drawPile.length} 张 · 已乱序展示）`,
    discard: `弃牌堆（${state.discardPile.length} 张）`,
    exhaust: `消耗堆（${state.exhaustPile.length} 张）`,
  };
  const cards =
    kind === 'draw'
      ? [...state.drawPile].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
      : kind === 'discard'
        ? state.discardPile
        : state.exhaustPile;

  overlay.classList.remove('hidden');
  overlay.innerHTML = `
    <div class="modal-card wide">
      <div class="modal-head">
        <h3>${titleMap[kind]}</h3>
        <button class="btn-ghost" data-action="close">关闭</button>
      </div>
      <div class="choice-card-grid">
        ${cards.length > 0 ? cards.map((c) => renderMiniChoiceCard(c)).join('') : '<p class="modal-desc">当前堆为空。</p>'}
      </div>
    </div>
  `;
  overlay.querySelector('[data-action="close"]')?.addEventListener('click', onClose);
}

export function renderResultModal(
  overlay: HTMLElement,
  state: BattleState,
  onRestart: () => void,
  onNextEnemy: () => void,
  runMode = false,
): void {
  const win = state.phase === 'victory';
  overlay.classList.remove('hidden');
  const actionsHtml = runMode
    ? win
      ? '<button class="btn-primary" data-action="next">领取战后奖励 →</button>'
      : '<button class="btn-primary" data-action="restart">查看战绩结算 →</button>'
    : `
        <button class="btn-ghost" data-action="restart">重开本场</button>
        ${win ? '<button class="btn-primary" data-action="next">挑战下一位对手</button>' : ''}
      `;
  overlay.innerHTML = `
    <div class="modal-card result-modal ${win ? 'is-win' : 'is-lose'}">
      <div class="result-badge">${win ? 'LIVE CLEAR · 演出达标！' : 'ENCORE FAILED · 遗憾退场'}</div>
      <h2>${win ? `击败「${escapeHtml(state.enemy.name)}」` : `未能跨过「${escapeHtml(state.enemy.name)}」`}</h2>
      <div class="result-stats">
        <div><span>总得分</span><strong>${state.totalScore} / ${state.targetScore}</strong></div>
        <div><span>用时回合</span><strong>${state.turn} / ${state.maxTurns}</strong></div>
        <div><span>剩余回合折算</span><strong>+${state.remainingTurnGold} 金币</strong></div>
      </div>
      <div class="result-actions">${actionsHtml}</div>
    </div>
  `;
  overlay.querySelector('[data-action="restart"]')?.addEventListener('click', onRestart);
  overlay.querySelector('[data-action="next"]')?.addEventListener('click', onNextEnemy);
}

function renderMiniChoiceCard(c: CardInstance, idxAttr?: string): string {
  return `
    <div class="choice-mini-card color-${c.color}" data-uid="${escapeHtml(c.uid)}" ${idxAttr !== undefined ? `data-idx="${idxAttr}"` : ''}>
      <div class="mini-name">${escapeHtml(c.name)}</div>
      <div class="mini-text">${escapeHtml(c.text)}</div>
    </div>
  `;
}

export interface OverlayDispatch {
  pileView: PileViewKind | null;
  isAnimatingPerform: boolean;
  runMode?: boolean;
  onResolvePending: (input: ResolveChoiceInput) => void;
  onClosePile: () => void;
  onRestart: () => void;
  onNextEnemy: () => void;
}

export function renderBattleOverlay(overlay: HTMLElement, state: BattleState, d: OverlayDispatch): void {
  if (state.pendingChoice?.kind === 'scry_backstage') {
    renderScryChoiceModal(overlay, state.pendingChoice, d.onResolvePending);
    return;
  }
  if (d.pileView) {
    renderPileViewerModal(overlay, state, d.pileView, d.onClosePile);
    return;
  }
  if ((state.phase === 'victory' || state.phase === 'defeat') && !d.isAnimatingPerform) {
    renderResultModal(overlay, state, d.onRestart, d.onNextEnemy, Boolean(d.runMode));
    return;
  }
  overlay.classList.add('hidden');
  overlay.innerHTML = '';
}
