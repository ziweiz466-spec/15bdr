import { getStageHost } from './stage';
/**
 * 尖塔式轻教程：TipTracker 浏览器实例与「勾选不再显示」情境气泡控制器
 */
import type { StorageAdapter } from '../core/save';
import type { BattleState } from '../game/battle-types';
import type { RunState } from '../game/run-types';
import {
  TUTORIAL_TIP_DEFS,
  TipTracker,
  type TutorialTipDef,
  type TutorialTipId,
} from '../game/tutorial-tracker';
import { escapeHtml } from './tooltip';
import { openTutorialGuideModal } from './tutorial-guide-modal';

function getBrowserTutorialStorage(): Pick<StorageAdapter, 'getItem' | 'setItem'> | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

let sharedTracker: TipTracker | null = null;

export function getSharedTipTracker(): TipTracker {
  if (!sharedTracker) {
    sharedTracker = new TipTracker(getBrowserTutorialStorage());
  } else {
    sharedTracker.reload();
  }
  return sharedTracker;
}

function hasBlockingModal(root: HTMLElement): boolean {
  if (root.querySelector('.tutorial-guide-overlay, .battle-settings-overlay, .roster-modal-overlay, .deck-viewer-overlay')) {
    return true;
  }
  const modal = root.querySelector<HTMLElement>('#modal-overlay');
  if (modal && !modal.classList.contains('hidden')) return true;
  if (document.body.querySelector('.tutorial-guide-overlay, .battle-settings-overlay, .roster-modal-overlay, .pack-stage-modal, .minigame-modal-overlay')) {
    return true;
  }
  return false;
}

function positionTipBubble(bubble: HTMLElement, anchor: HTMLElement, side: TutorialTipDef['preferredSide']): void {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  const rect = anchor.getBoundingClientRect();
  const bw = bubble.offsetWidth || 286;
  const bh = bubble.offsetHeight || 118;
  const gap = 8;

  let left = rect.left + rect.width / 2 - bw / 2;
  let top = rect.bottom + gap;

  if (side === 'top') {
    top = rect.top - bh - gap;
    if (top < 12) top = rect.bottom + gap;
  } else if (side === 'left') {
    left = rect.left - bw - gap;
    top = rect.top + Math.min(28, rect.height / 3);
    if (left < 12) left = rect.right + gap;
  } else if (side === 'right') {
    left = rect.right + gap;
    top = rect.top + 12;
  } else if (top + bh > vh - 12) {
    top = rect.top - bh - gap;
  }

  left = Math.max(12, Math.min(vw - bw - 12, left));
  top = Math.max(12, Math.min(vh - bh - 12, top));
  bubble.style.left = `${Math.round(left)}px`;
  bubble.style.top = `${Math.round(top)}px`;
}

export class ContextualTipController {
  private activeId: TutorialTipId | null = null;
  private activeTracker: TipTracker | null = null;
  private bubbleEl: HTMLElement | null = null;
  private readonly sessionDismissed = new Set<TutorialTipId>();

  /** 新战斗/新场景开始时清空「本次暂闭」记录（未勾选不再显示的提示可再次出现） */
  resetSession(): void {
    this.dismiss();
    this.sessionDismissed.clear();
  }

  /** 仅移除当前浮层（若玩家已勾选不再显示则顺带落盘） */
  dismiss(): void {
    if (this.bubbleEl && this.activeId && this.activeTracker) {
      const cb = this.bubbleEl.querySelector<HTMLInputElement>('.ttip-checkbox');
      if (cb?.checked) this.activeTracker.suppressTip(this.activeId);
    }
    this.bubbleEl?.remove();
    this.bubbleEl = null;
    this.activeId = null;
    this.activeTracker = null;
  }

  private closeByUser(): void {
    const id = this.activeId;
    const tracker = this.activeTracker;
    const cb = this.bubbleEl?.querySelector<HTMLInputElement>('.ttip-checkbox');
    if (id && tracker && cb?.checked) {
      tracker.suppressTip(id);
    }
    if (id) {
      this.sessionDismissed.add(id);
    }
    this.bubbleEl?.remove();
    this.bubbleEl = null;
    this.activeId = null;
    this.activeTracker = null;
  }

  private showTip(host: HTMLElement, def: TutorialTipDef, tracker: TipTracker): void {
    const anchor = host.querySelector<HTMLElement>(def.anchorSelector);
    if (!anchor) return;
    if (!tracker.shouldShowTip(def.id) || this.sessionDismissed.has(def.id)) return;

    this.dismiss();
    document.body.querySelectorAll('.tutorial-tip-bubble').forEach((el) => el.remove());
    const bubble = document.createElement('div');
    bubble.className = 'tutorial-tip-bubble';
    bubble.dataset.testid = 'tutorial-tip-bubble';
    bubble.dataset.tipId = def.id;
    bubble.setAttribute('role', 'status');
    bubble.innerHTML = `
      <div class="ttip-head">
        <span class="ttip-badge">${escapeHtml(def.badge)}</span>
        <button type="button" class="ttip-x" aria-label="关闭提示">✕</button>
      </div>
      <div class="ttip-title">${escapeHtml(def.title)}</div>
      <div class="ttip-body">${escapeHtml(def.body)}</div>
      <div class="ttip-foot">
        <label class="ttip-dont-show">
          <input type="checkbox" class="ttip-checkbox" data-testid="tutorial-tip-suppress" />
          <span>不再显示</span>
        </label>
        <button type="button" class="ttip-ack" data-testid="tutorial-tip-ack">知道了</button>
      </div>
    `;
    bubble.querySelector('.ttip-x')?.addEventListener('click', () => this.closeByUser());
    bubble.querySelector('.ttip-ack')?.addEventListener('click', () => this.closeByUser());

    getStageHost().appendChild(bubble);
    positionTipBubble(bubble, anchor, def.preferredSide);
    this.bubbleEl = bubble;
    this.activeId = def.id;
    this.activeTracker = tracker;
  }

  evaluateBattle(
    root: HTMLElement,
    state: BattleState,
    opts: { isBusyAnimating: boolean; rehearsalPoints?: number; tracker?: TipTracker },
  ): void {
    const tracker = opts.tracker ?? getSharedTipTracker();
    if (opts.isBusyAnimating || state.phase !== 'setup' || state.pendingChoice || hasBlockingModal(root)) {
      if (opts.isBusyAnimating) this.dismiss();
      return;
    }
    if (!tracker.hasSeenIntroGuide()) return;
    if (this.bubbleEl && this.bubbleEl.isConnected) {
      const def = this.activeId ? TUTORIAL_TIP_DEFS[this.activeId] : null;
      const anchor = def ? root.querySelector<HTMLElement>(def.anchorSelector) : null;
      if (def && anchor) positionTipBubble(this.bubbleEl, anchor, def.preferredSide);
      return;
    }

    const candidates: TutorialTipId[] = [];
    if ((state.overtimeTurnsUsed ?? 0) > 0 || Boolean(state.lastOvertimeEvent)) candidates.push('stamina_overtime');
    if (state.backstage.some((c) => c.color === 'purple')) candidates.push('purple_bottom');
    if (state.backstage.length >= 1) candidates.push('backstage_stack');
    if (state.turnCounters.actualCardsPlayed >= 1) candidates.push('score_perform');
    if ((opts.rehearsalPoints ?? 0) > 0) candidates.push('rehearsal_star');
    candidates.push('stage_swap');

    for (const id of candidates) {
      if (tracker.shouldShowTip(id) && !this.sessionDismissed.has(id)) {
        const def = TUTORIAL_TIP_DEFS[id];
        if (root.querySelector(def.anchorSelector)) {
          this.showTip(root, def, tracker);
          return;
        }
      }
    }
  }

  evaluateRunHud(root: HTMLElement, state: RunState, tracker = getSharedTipTracker()): void {
    if (state.phase === 'battle' || hasBlockingModal(root)) return;
    if (this.bubbleEl && this.bubbleEl.isConnected) return;

    const candidates: TutorialTipId[] = [];
    if ((state.rehearsalPoints ?? 0) > 0) candidates.push('rehearsal_star');
    if (state.stamina < state.maxStamina) candidates.push('stamina_overtime');

    for (const id of candidates) {
      if (tracker.shouldShowTip(id) && !this.sessionDismissed.has(id)) {
        const def = TUTORIAL_TIP_DEFS[id];
        if (root.querySelector(def.anchorSelector)) {
          this.showTip(root, def, tracker);
          return;
        }
      }
    }
  }
}

export class BattleTutorialBridge {
  private readonly tipCtrl = new ContextualTipController();

  dismiss(): void {
    this.tipCtrl.dismiss();
  }

  resetForNewBattle(): void {
    this.tipCtrl.resetSession();
  }

  evaluate(
    root: HTMLElement,
    state: BattleState,
    opts: { isBusyAnimating: boolean; rehearsalPoints?: number },
  ): void {
    this.tipCtrl.evaluateBattle(root, state, { ...opts, tracker: getSharedTipTracker() });
  }

  onIntroFinished(
    root: HTMLElement,
    getState: () => BattleState,
    getOpts: () => { isBusyAnimating: boolean; rehearsalPoints?: number },
  ): void {
    const tracker = getSharedTipTracker();
    if (!tracker.hasSeenIntroGuide()) {
      this.tipCtrl.dismiss();
      openTutorialGuideModal(root, {
        tracker,
        markSeenOnClose: true,
        onClosed: () => {
          if (root.isConnected) this.evaluate(root, getState(), getOpts());
        },
      });
      return;
    }
    this.evaluate(root, getState(), getOpts());
  }

  openGuide(
    root: HTMLElement,
    getState: () => BattleState,
    getOpts: () => { isBusyAnimating: boolean; rehearsalPoints?: number },
  ): void {
    this.tipCtrl.dismiss();
    openTutorialGuideModal(root, {
      tracker: getSharedTipTracker(),
      markSeenOnClose: true,
      onClosed: () => {
        if (root.isConnected) this.evaluate(root, getState(), getOpts());
      },
    });
  }
}
