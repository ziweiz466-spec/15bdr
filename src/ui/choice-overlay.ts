/**
 * 交互选牌弹窗 / 牌堆查看器 / 战果结算浮层
 */
import { canPushToBackstage, cardMatchesColor } from '../game/backstage';
import type { ResolveChoiceInput } from '../game/battle-interactive';
import type { BattleState, CardInstance, PendingBattleChoice } from '../game/battle-types';
import { MOMENTUM_STATUS_ID } from '../game/card-effects';
import { escapeHtml } from './tooltip';

export type PileViewKind = 'draw' | 'discard' | 'exhaust';

export interface PreCostPickerState {
  card: CardInstance;
  memberSlot?: number;
  discardCount?: number;
}

function resolvePreCostDiscardCount(picker: PreCostPickerState): number {
  if (typeof picker.discardCount === 'number' && Number.isFinite(picker.discardCount) && picker.discardCount > 0) {
    return Math.floor(picker.discardCount);
  }
  const fromCosts = (picker.card.costs ?? []).reduce(
    (sum, c) => (c.type === 'discard_other_hand' ? sum + c.count : sum),
    0,
  );
  return Math.max(1, Math.floor(fromCosts || 1));
}

export function renderPreCostDiscardModal(
  overlay: HTMLElement,
  state: BattleState,
  picker: PreCostPickerState,
  onPick: (discardUids: string[]) => void,
  onCancel: () => void,
): void {
  const candidates = state.hand.filter((c) => c.uid !== picker.card.uid);
  const count = resolvePreCostDiscardCount(picker);
  const picked = new Set<string>();
  overlay.classList.remove('hidden');
  overlay.innerHTML = `
    <div class="modal-card" data-testid="pre-cost-discard-modal">
      <div class="modal-head">
        <h3>前置代价：弃置 ${count} 张其他手牌</h3>
        <div style="display:flex;gap:8px">
          ${count > 1 ? `<button class="btn-primary" data-action="confirm" data-testid="pre-cost-confirm" disabled>确认弃置 (0/${count})</button>` : ''}
          <button class="btn-ghost" data-action="cancel">取消打出</button>
        </div>
      </div>
      <p class="modal-desc">打出【${escapeHtml(picker.card.name)}】前，请选择 ${count} 张其他手牌弃置：</p>
      <div class="choice-card-grid">
        ${candidates.map((c) => renderMiniChoiceCard(c)).join('')}
      </div>
    </div>
  `;
  overlay.querySelector('[data-action="cancel"]')?.addEventListener('click', onCancel);
  const confirmBtn = overlay.querySelector<HTMLButtonElement>('[data-action="confirm"]');
  overlay.querySelectorAll<HTMLElement>('.choice-mini-card').forEach((el) => {
    el.addEventListener('click', () => {
      const uid = el.dataset.uid;
      if (!uid) return;
      if (count === 1) {
        onPick([uid]);
        return;
      }
      if (picked.has(uid)) {
        picked.delete(uid);
        el.classList.remove('is-picked');
      } else if (picked.size < count) {
        picked.add(uid);
        el.classList.add('is-picked');
      }
      if (confirmBtn) {
        confirmBtn.disabled = picked.size !== count;
        confirmBtn.textContent = `确认弃置 (${picked.size}/${count})`;
      }
    });
  });
  confirmBtn?.addEventListener('click', () => {
    if (picked.size === count) onPick(Array.from(picked));
  });
}

export function renderPendingChoiceModal(
  overlay: HTMLElement,
  state: BattleState,
  pending: PendingBattleChoice,
  onResolve: (input: ResolveChoiceInput) => void,
): void {
  overlay.classList.remove('hidden');

  if (pending.kind === 'scry_backstage') {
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
    return;
  }

  if (pending.kind === 'bury_hand') {
    overlay.innerHTML = `
      <div class="modal-card">
        <div class="modal-head"><h3>${escapeHtml(pending.card.name)} · 埋入后台底部</h3></div>
        <p class="modal-desc">请选择 1 张手牌<strong>埋入后台底部</strong>：</p>
        <div class="choice-card-grid">
          ${state.hand.map((c) => renderMiniChoiceCard(c)).join('')}
        </div>
      </div>
    `;
    overlay.querySelectorAll<HTMLElement>('.choice-mini-card').forEach((el) => {
      el.addEventListener('click', () => {
        if (el.dataset.uid) onResolve({ kind: 'bury_hand', buryHandUid: el.dataset.uid });
      });
    });
    return;
  }

  if (pending.kind === 'put_hand_backstage') {
    overlay.innerHTML = `
      <div class="modal-card">
        <div class="modal-head"><h3>${escapeHtml(pending.card.name)} · 投入后台</h3></div>
        <p class="modal-desc">请选择 1 张手牌<strong>投入后台${pending.position === 'bottom' ? '底部' : '顶部'}</strong>：</p>
        <div class="choice-card-grid">
          ${state.hand.map((c) => renderMiniChoiceCard(c)).join('')}
        </div>
      </div>
    `;
    overlay.querySelectorAll<HTMLElement>('.choice-mini-card').forEach((el) => {
      el.addEventListener('click', () => {
        if (el.dataset.uid) onResolve({ kind: 'put_hand_backstage', putBackstageHandUid: el.dataset.uid });
      });
    });
    return;
  }

  if (pending.kind === 'grant_retain_hand') {
    overlay.innerHTML = `
      <div class="modal-card">
        <div class="modal-head"><h3>${escapeHtml(pending.card.name)} · 赋予本场「保留」</h3></div>
        <p class="modal-desc">请选择 1 张手牌赋予本场<strong>「保留」</strong>${pending.drawAfterCount > 0 ? `，随后抽 ${pending.drawAfterCount} 张牌` : ''}：</p>
        <div class="choice-card-grid">
          ${state.hand.map((c) => renderMiniChoiceCard(c)).join('')}
        </div>
      </div>
    `;
    overlay.querySelectorAll<HTMLElement>('.choice-mini-card').forEach((el) => {
      el.addEventListener('click', () => {
        if (el.dataset.uid) onResolve({ kind: 'grant_retain_hand', retainHandUid: el.dataset.uid });
      });
    });
    return;
  }

  // discard_hand (即兴编排：选 count 张)
  const picked = new Set<string>();
  const momentumBlocked = !canPushToBackstage(
    state.backstage,
    { defId: MOMENTUM_STATUS_ID, color: 'green' },
    state.backstageCapacity,
    false,
  );
  overlay.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h3>${escapeHtml(pending.card.name)} · 弃置 ${pending.count} 张手牌</h3>
        <button class="btn-primary" data-action="confirm" disabled>确认弃置 (0/${pending.count})</button>
      </div>
      <p class="modal-desc">每弃置 1 张红牌，向后台投入 1 层「气势」。请选择 ${pending.count} 张手牌：</p>
      <p class="modal-desc hidden" id="discard-evict-warn" style="color:#fb7185;font-weight:700"></p>
      <div class="choice-card-grid">
        ${state.hand.map((c) => renderMiniChoiceCard(c)).join('')}
      </div>
    </div>
  `;
  const confirmBtn = overlay.querySelector<HTMLButtonElement>('[data-action="confirm"]');
  const evictWarn = overlay.querySelector<HTMLElement>('#discard-evict-warn');
  overlay.querySelectorAll<HTMLElement>('.choice-mini-card').forEach((el) => {
    el.addEventListener('click', () => {
      const uid = el.dataset.uid;
      if (!uid) return;
      if (picked.has(uid)) {
        picked.delete(uid);
        el.classList.remove('is-picked');
      } else if (picked.size < pending.count) {
        picked.add(uid);
        el.classList.add('is-picked');
      }
      if (confirmBtn) {
        confirmBtn.disabled = picked.size !== pending.count;
        confirmBtn.textContent = `确认弃置 (${picked.size}/${pending.count})`;
      }
      if (evictWarn) {
        const pickedRed = state.hand.some((c) => picked.has(c.uid) && cardMatchesColor(c.color, 'red'));
        if (pickedRed && momentumBlocked) {
          evictWarn.textContent = `⚠ 后台已满 ${state.backstageCapacity}/${state.backstageCapacity} 且无已有「气势」，弃红牌产生的「气势」将被硬上限阻挡`;
          evictWarn.classList.remove('hidden');
        } else {
          evictWarn.classList.add('hidden');
        }
      }
    });
  });
  confirmBtn?.addEventListener('click', () => {
    if (picked.size === pending.count) {
      onResolve({ kind: 'discard_hand', discardHandUids: Array.from(picked) });
    }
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
  preCostPicker: PreCostPickerState | null;
  pileView: PileViewKind | null;
  isAnimatingPerform: boolean;
  runMode?: boolean;
  onPickPreCost: (discardUids: string[]) => void;
  onCancelPreCost: () => void;
  onResolvePending: (input: ResolveChoiceInput) => void;
  onClosePile: () => void;
  onRestart: () => void;
  onNextEnemy: () => void;
}

export function renderBattleOverlay(overlay: HTMLElement, state: BattleState, d: OverlayDispatch): void {
  if (d.preCostPicker) {
    renderPreCostDiscardModal(overlay, state, d.preCostPicker, d.onPickPreCost, d.onCancelPreCost);
    return;
  }
  if (state.pendingChoice) {
    renderPendingChoiceModal(overlay, state, state.pendingChoice, d.onResolvePending);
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
