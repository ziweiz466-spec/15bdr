/**
 * 战斗设置弹窗（收拢倍速、音效、沙盒调试切换与返回主界面等低频项）
 */
import { PHASE1_ENEMIES, PHASE1_MEMBERS } from '../content/catalog';
import { BattleSession } from '../game/battle';
import type { BattleState, CardInstance } from '../game/battle-types';
import type { GameEngine } from '../game/engine';
import { computeBattleMvp } from '../game/scoring';
import { sound } from './audio';
import { buildPresetDeck, type DeckPreset, type SpeedMode } from './battle-hud';
import { type PileViewKind, renderBattleOverlay } from './choice-overlay';
import { renderDevPanel } from './dev-panel';
import type { BattleRunConfig } from './run-battle-bridge';
import { openUnifiedSettingsModal } from './settings-modal';
import { escapeHtml } from './tooltip';

export interface SettingsModalOptions {
  seed: string;
  speed: SpeedMode;
  runMode: boolean;
  devMode: boolean;
  enemyId: string;
  preset: DeckPreset;
  onChangeSpeed: (s: SpeedMode) => void;
  onToggleMute: () => void;
  onToggleDevMode: () => boolean;
  onChangeEnemy: (id: string) => void;
  onChangePreset: (p: DeckPreset) => void;
  onRestart: () => void;
  onReturnTitle?: () => void;
  onRewatchTutorial?: () => void;
}

export function openBattleSettingsModal(host: HTMLElement, opts: SettingsModalOptions): void {
  openUnifiedSettingsModal(host, {
    ...opts,
    inBattle: true,
    showcaseCount: buildPresetDeck('showcase').deck.length,
    starterCount: buildPresetDeck('starter_lv1').deck.length,
    lv3Count: buildPresetDeck('lv3_high').deck.length,
  });
}

export function renderBattleDevPanel(
  container: HTMLElement,
  opts: {
    getEngine: () => GameEngine;
    getSession: () => BattleSession;
    runConfig?: BattleRunConfig;
    onSwitchEnemy: (enemyId: string) => void;
    onRender: () => void;
    onToast: (msg: string) => void;
  },
): void {
  renderDevPanel(container, {
    getEngine: opts.getEngine,
    getSession: opts.getSession,
    runConfig: opts.runConfig,
    onSwitchEnemy: opts.onSwitchEnemy,
    onForceWin: () => {
      const s = opts.getSession().state;
      s.totalScore = Math.max(s.totalScore, s.targetScore);
      s.phase = 'victory';
      opts.onRender();
    },
    onForceLose: () => {
      opts.getSession().state.phase = 'defeat';
      opts.onRender();
    },
    onStateMutated: (msg) => {
      opts.onToast(msg);
      opts.onRender();
    },
  });
}

export function createBattleSessionForView(opts: {
  enemyId: string;
  presetDeck: { deck: BattleRunConfig['deck']; levels: BattleRunConfig['memberLevels'] } | null;
  runConfig?: BattleRunConfig;
  engine: GameEngine;
}): BattleSession {
  return new BattleSession({
    enemy: opts.runConfig?.enemy ?? PHASE1_ENEMIES.find((e) => e.id === opts.enemyId) ?? PHASE1_ENEMIES[0]!,
    runFloor: opts.runConfig?.runFloor,
    specialAffix: opts.runConfig?.specialAffix,
    members: opts.runConfig?.members ?? PHASE1_MEMBERS,
    memberLevels: opts.runConfig?.memberLevels ?? opts.presetDeck!.levels,
    memberStars: opts.runConfig?.memberStars,
    memberPermBonuses: opts.runConfig?.memberPermBonuses,
    relicIds: opts.runConfig?.relicIds,
    blessingId: opts.runConfig?.blessingId ?? null,
    relicCounters: opts.runConfig?.relicCounters,
    initialNervousStacks: opts.runConfig?.initialNervousStacks,
    initialLockedMemberIds: opts.runConfig?.initialLockedMemberIds,
    initialBackstageCardIds: opts.runConfig?.initialBackstageCardIds,
    initialBlankPrepCount: opts.runConfig?.initialBlankPrepCount,
    initialGold: opts.runConfig?.initialGold,
    onGoldDelta: opts.runConfig?.onGoldDelta,
    initialStamina: opts.runConfig?.initialStamina,
    onConsumeStamina: opts.runConfig?.onConsumeStamina,
    deck: opts.runConfig?.deck ?? opts.presetDeck!.deck,
    runDeck: opts.runConfig?.runDeck,
    rng: opts.engine.rng,
    replay: opts.engine.replay,
  });
}

export function getSandboxDeckIdsFromState(s: BattleState): string[] {
  return [...s.drawPile, ...s.hand, ...s.discardPile, ...s.backstage]
    .filter((c) => c.rarity !== 'status')
    .map((c) => c.defId);
}

export function getSandboxDeckCardsFromState(s: BattleState): CardInstance[] {
  return [...s.drawPile, ...s.hand, ...s.discardPile, ...s.backstage]
    .filter((c) => c.rarity !== 'status');
}

const BLANK_CANCEL_IGNORE = '.play-card, .album-card, .pocket-slot, .step-action-banner, button, a, input, select, .modal-overlay, .sts-topbar, .battle-relic-bar, .tape-pile, .draw-deck-btn, .enemy-heavy-card, .dev-panel, .arch-swap-bar';

export function bindBattleCancelShortcuts(
  root: HTMLElement,
  onCancel: () => void,
  canCancelBlank?: (target: HTMLElement) => boolean,
): void {
  root.addEventListener('contextmenu', (e) => {
    if ((e.target as HTMLElement | null)?.closest('textarea, input, select')) return;
    e.preventDefault();
    onCancel();
  });
  root.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target || !canCancelBlank?.(target)) return;
    if (target.id === 'in-place-backdrop' || !target.closest(BLANK_CANCEL_IGNORE)) {
      onCancel();
    }
  });
  const onKeyDown = (e: KeyboardEvent) => {
    if (!root.isConnected) {
      window.removeEventListener('keydown', onKeyDown);
      return;
    }
    if (e.key === 'Escape' && !root.querySelector('.battle-settings-overlay') && !document.querySelector('.roster-modal-overlay')) {
      onCancel();
    }
  };
  window.addEventListener('keydown', onKeyDown);
}

export function showBattleToast(root: HTMLElement, msg: string, isError: boolean, prevTimer: number | null): number | null {
  const el = root.querySelector<HTMLElement>('#toast-banner');
  if (!el) return prevTimer;
  if (prevTimer) window.clearTimeout(prevTimer);
  const fadePrev = Number(el.dataset.fadeTimer ?? 0);
  if (fadePrev) window.clearTimeout(fadePrev);

  const durationMs = isError ? 3000 : 2500;
  const fadeMs = 220;
  el.setAttribute('role', isError ? 'alert' : 'status');
  el.setAttribute('aria-live', isError ? 'assertive' : 'polite');
  el.style.setProperty('--toast-ms', `${durationMs}ms`);
  el.innerHTML = `<span class="toast-icon" aria-hidden="true">${isError ? '!' : '✦'}</span><span>${escapeHtml(msg)}</span>`;
  el.className = 'toast-banner hidden';
  void el.offsetWidth;
  el.className = `toast-banner ${isError ? 'is-error' : ''}`;

  const fadeTimer = window.setTimeout(() => {
    if (el.isConnected) el.classList.add('is-leaving');
  }, Math.max(200, durationMs - fadeMs));
  el.dataset.fadeTimer = String(fadeTimer);

  return window.setTimeout(() => {
    if (el.isConnected) {
      el.classList.remove('is-leaving');
      el.classList.add('hidden');
    }
    delete el.dataset.fadeTimer;
  }, durationMs);
}

export function syncBattleOverlayModal(
  overlay: HTMLElement,
  opts: {
    session: BattleSession;
    pileView: PileViewKind | null;
    isAnimatingPerform: boolean;
    runConfig?: BattleRunConfig;
    enemyId: string;
    preset: DeckPreset;
    onClosePile: () => void;
    onRestartBattle: (enemyId: string, preset: DeckPreset) => void;
    onToast: (msg: string, isErr?: boolean) => void;
    onRender: () => void;
  },
): void {
  const state = opts.session.state;
  renderBattleOverlay(overlay, state, {
    pileView: opts.pileView,
    isAnimatingPerform: opts.isAnimatingPerform,
    runMode: Boolean(opts.runConfig),
    onResolvePending: (input) => {
      const res = opts.session.resolvePendingChoice(input);
      if (!res.ok) opts.onToast(res.reason, true);
      else sound.play('play_blue');
      opts.onRender();
    },
    onClosePile: () => {
      opts.onClosePile();
      syncBattleOverlayModal(overlay, { ...opts, pileView: null });
    },
    onRestart: () => {
      if (opts.runConfig && state.phase === 'defeat') {
        opts.runConfig.onBattleLose(
          state.turn,
          state.totalScore,
          state.members.map((m) => m.defId),
        );
        return;
      }
      opts.onRestartBattle(opts.enemyId, opts.preset);
    },
    onNextEnemy: () => {
      if (opts.runConfig && state.phase === 'victory') {
        opts.runConfig.onBattleWin(
          state.turn,
          state.maxTurns,
          state.totalScore,
          state.members.map((m) => m.defId),
          computeBattleMvp(state),
        );
        return;
      }
      const idx = PHASE1_ENEMIES.findIndex((e) => e.id === opts.enemyId);
      opts.onRestartBattle(PHASE1_ENEMIES[(idx + 1) % PHASE1_ENEMIES.length]!.id, opts.preset);
    },
  });
}
