/**
 * 战斗设置弹窗（收拢倍速、音效、沙盒调试切换与返回主界面等低频项）
 */
import { ACT_STAGE_THEMES } from '../game/battle-scaling';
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
import { escapeHtml } from './tooltip';

export interface SettingsModalOptions {
  seed: string;
  speed: SpeedMode;
  runMode: boolean;
  enemyId: string;
  preset: DeckPreset;
  onChangeSpeed: (s: SpeedMode) => void;
  onToggleMute: () => void;
  onChangeEnemy: (id: string) => void;
  onChangePreset: (p: DeckPreset) => void;
  onRestart: () => void;
  onReturnTitle?: () => void;
}

export function openBattleSettingsModal(host: HTMLElement, opts: SettingsModalOptions): void {
  host.querySelector('.battle-settings-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay battle-settings-overlay';
  overlay.dataset.testid = 'battle-settings-modal';

  const close = () => {
    window.removeEventListener('keydown', onKey);
    overlay.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };

  const renderInner = () => {
    const enemyOpts = ([1, 2, 3] as const)
      .map((act) => {
        const list = PHASE1_ENEMIES.filter((e) => e.act === act);
        const optionsHtml = list
          .map(
            (e) =>
              `<option value="${escapeHtml(e.id)}" ${e.id === opts.enemyId ? 'selected' : ''}>${escapeHtml(e.name)} (${
                e.tier === 'normal' ? (e.pool === 'hard' ? '困难' : '普通') : e.tier === 'elite' ? '精英' : 'Boss'
              })</option>`,
          )
          .join('');
        return `<optgroup label="第 ${act} 幕 · ${ACT_STAGE_THEMES[act]} (${list.length})">${optionsHtml}</optgroup>`;
      })
      .join('');

    const showcaseCount = buildPresetDeck('showcase').deck.length;
    const starterCount = buildPresetDeck('starter_lv1').deck.length;
    const lv3Count = buildPresetDeck('lv3_high').deck.length;

    const sandboxBlock = opts.runMode
      ? ''
      : `
        <div class="sm-row">
          <span>测试对手</span>
          <select class="sm-select" id="sm-enemy-picker">${enemyOpts}</select>
        </div>
        <div class="sm-row">
          <span>测试卡组</span>
          <select class="sm-select" id="sm-preset-picker">
            <option value="showcase" ${opts.preset === 'showcase' ? 'selected' : ''}>切片体验 (LV1·${showcaseCount}张)</option>
            <option value="starter_lv1" ${opts.preset === 'starter_lv1' ? 'selected' : ''}>标准开局 (LV1·${starterCount}张)</option>
            <option value="lv3_high" ${opts.preset === 'lv3_high' ? 'selected' : ''}>LV3 高燃测试 (${lv3Count}张)</option>
          </select>
        </div>
        <div class="sm-row">
          <span>沙盒重置</span>
          <button type="button" class="sm-btn" id="sm-restart-btn">重开本场</button>
        </div>
      `;

    overlay.innerHTML = `
      <div class="settings-modal" role="dialog" aria-modal="true" aria-label="演出设置">
        <div class="sm-row">
          <span style="font-size:15px">⚙ 演出设置</span>
          <button type="button" class="sm-btn" id="sm-close">✕</button>
        </div>
        <div class="sm-row">
          <span>演出倍速</span>
          <div style="display:flex;gap:5px">
            <button type="button" class="sm-btn ${opts.speed === 1 ? 'on' : ''}" data-sm-speed="1">1x</button>
            <button type="button" class="sm-btn ${opts.speed === 2 ? 'on' : ''}" data-sm-speed="2">2x</button>
            <button type="button" class="sm-btn ${opts.speed === 5 ? 'on' : ''}" data-sm-speed="5">极速</button>
          </div>
        </div>
        <div class="sm-row">
          <span>舞台音效</span>
          <button type="button" class="sm-btn ${sound.muted ? '' : 'on'}" id="sm-mute-btn">
            ${sound.muted ? '🔇 已静音' : '🔊 已开启'}
          </button>
        </div>
        <div class="sm-row">
          <span>随机种子</span>
          <span style="font-family:Consolas,monospace;font-size:12px;color:#475569">${escapeHtml(opts.seed)}</span>
        </div>
        ${sandboxBlock}
        ${
          opts.onReturnTitle
            ? `<div class="sm-row"><span>退出当前页面</span><button type="button" class="sm-btn danger" id="sm-return-title">返回主界面</button></div>`
            : ''
        }
      </div>
    `;

    overlay.querySelector('#sm-close')?.addEventListener('click', close);
    overlay.querySelectorAll<HTMLButtonElement>('[data-sm-speed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = Number(btn.dataset.smSpeed) as SpeedMode;
        opts.speed = s;
        opts.onChangeSpeed(s);
        renderInner();
      });
    });
    overlay.querySelector('#sm-mute-btn')?.addEventListener('click', () => {
      opts.onToggleMute();
      renderInner();
    });
    overlay.querySelector<HTMLSelectElement>('#sm-enemy-picker')?.addEventListener('change', (e) => {
      close();
      opts.onChangeEnemy((e.target as HTMLSelectElement).value);
    });
    overlay.querySelector<HTMLSelectElement>('#sm-preset-picker')?.addEventListener('change', (e) => {
      close();
      opts.onChangePreset((e.target as HTMLSelectElement).value as DeckPreset);
    });
    overlay.querySelector('#sm-restart-btn')?.addEventListener('click', () => {
      close();
      opts.onRestart();
    });
    overlay.querySelector('#sm-return-title')?.addEventListener('click', () => {
      close();
      opts.onReturnTitle?.();
    });
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  window.addEventListener('keydown', onKey);
  renderInner();
  host.appendChild(overlay);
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

export function bindBattleCancelShortcuts(root: HTMLElement, onCancel: () => void): void {
  root.addEventListener('contextmenu', (e) => {
    if ((e.target as HTMLElement | null)?.closest('textarea, input, select')) return;
    e.preventDefault();
    onCancel();
  });
  const onKeyDown = (e: KeyboardEvent) => {
    if (!root.isConnected) {
      window.removeEventListener('keydown', onKeyDown);
      return;
    }
    if (e.key === 'Escape' && !root.querySelector('.battle-settings-overlay')) {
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
