/**
 * 统一设置弹窗（倍速 / 音效 / 重看新手教程 / 重置教程提示 / 战斗调试）
 * 可在主界面、局内非战斗界面与战斗内共同呼出。
 */
import { ACT_STAGE_THEMES } from '../game/battle-scaling';
import { PHASE1_ENEMIES } from '../content/catalog';
import { sound } from './audio';
import type { DeckPreset, SpeedMode } from './battle-hud';
import { escapeHtml } from './tooltip';
import { openTutorialGuideModal } from './tutorial-guide-modal';
import { getSharedTipTracker } from './tutorial-tips';
import { loadUserPrefs, saveUserPrefs } from './user-prefs';

export interface UnifiedSettingsOptions {
  speed?: SpeedMode;
  inBattle?: boolean;
  seed?: string;
  runMode?: boolean;
  enemyId?: string;
  preset?: DeckPreset;
  showcaseCount?: number;
  starterCount?: number;
  lv3Count?: number;
  onChangeSpeed?: (s: SpeedMode) => void;
  onToggleMute?: () => void;
  onChangeEnemy?: (id: string) => void;
  onChangePreset?: (p: DeckPreset) => void;
  onRestart?: () => void;
  onReturnTitle?: () => void;
  onRewatchTutorial?: () => void;
  onResetTutorialTips?: () => void;
}

export function openUnifiedSettingsModal(host: HTMLElement, opts: UnifiedSettingsOptions): void {
  host.querySelector('.battle-settings-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay battle-settings-overlay';
  overlay.dataset.testid = 'battle-settings-modal';

  const tracker = getSharedTipTracker();
  let speed: SpeedMode = opts.speed ?? loadUserPrefs().speed;
  let resetDoneMsg = '';

  const close = () => {
    window.removeEventListener('keydown', onKey);
    overlay.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };

  const renderInner = () => {
    const enemyOpts =
      opts.inBattle && !opts.runMode
        ? ([1, 2, 3] as const)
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
            .join('')
        : '';

    const sandboxBlock =
      opts.inBattle && !opts.runMode
        ? `
        <div class="sm-row">
          <span>测试对手</span>
          <select class="sm-select" id="sm-enemy-picker">${enemyOpts}</select>
        </div>
        <div class="sm-row">
          <span>测试卡组</span>
          <select class="sm-select" id="sm-preset-picker">
            <option value="showcase" ${opts.preset === 'showcase' ? 'selected' : ''}>切片体验 (LV1·${opts.showcaseCount ?? 0}张)</option>
            <option value="starter_lv1" ${opts.preset === 'starter_lv1' ? 'selected' : ''}>标准开局 (LV1·${opts.starterCount ?? 0}张)</option>
            <option value="lv3_high" ${opts.preset === 'lv3_high' ? 'selected' : ''}>LV3 高燃测试 (${opts.lv3Count ?? 0}张)</option>
          </select>
        </div>
        <div class="sm-row">
          <span>沙盒重置</span>
          <button type="button" class="sm-btn" id="sm-restart-btn">重开本场</button>
        </div>
      `
        : '';

    const seenCount = tracker.getSeenCount();
    const totalCount = tracker.getTotalTipCount();

    overlay.innerHTML = `
      <div class="settings-modal" role="dialog" aria-modal="true" aria-label="演出设置">
        <div class="sm-row">
          <span style="font-size:15px">⚙ ${opts.inBattle ? '演出设置' : '游戏设置'}</span>
          <button type="button" class="sm-btn" id="sm-close">✕</button>
        </div>
        <div class="sm-row">
          <span>演出倍速</span>
          <div style="display:flex;gap:5px">
            <button type="button" class="sm-btn ${speed === 1 ? 'on' : ''}" data-sm-speed="1">1x</button>
            <button type="button" class="sm-btn ${speed === 2 ? 'on' : ''}" data-sm-speed="2">2x</button>
            <button type="button" class="sm-btn ${speed === 5 ? 'on' : ''}" data-sm-speed="5">极速</button>
          </div>
        </div>
        <div class="sm-row">
          <span>舞台音效</span>
          <button type="button" class="sm-btn ${sound.muted ? '' : 'on'}" id="sm-mute-btn">
            ${sound.muted ? '🔇 已静音' : '🔊 已开启'}
          </button>
        </div>
        <div class="sm-row">
          <span>新手教程 <small style="color:#64748b;font-weight:700">(${seenCount}/${totalCount})</small></span>
          <div class="sm-tutorial-actions">
            <button type="button" class="sm-btn on" id="sm-rewatch-tutorial" data-testid="sm-rewatch-tutorial">📖 重看新手教程</button>
            <button type="button" class="sm-btn" id="sm-reset-tips" data-testid="sm-reset-tips">↺ 重置提示</button>
          </div>
        </div>
        ${resetDoneMsg ? `<div style="font-size:11.5px;font-weight:800;color:#15803d;text-align:right">${escapeHtml(resetDoneMsg)}</div>` : ''}
        ${
          opts.seed
            ? `<div class="sm-row"><span>随机种子</span><span style="font-family:Consolas,monospace;font-size:12px;color:#475569">${escapeHtml(opts.seed)}</span></div>`
            : ''
        }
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
        speed = Number(btn.dataset.smSpeed) as SpeedMode;
        saveUserPrefs({ speed });
        opts.onChangeSpeed?.(speed);
        renderInner();
      });
    });
    overlay.querySelector('#sm-mute-btn')?.addEventListener('click', () => {
      if (opts.onToggleMute) opts.onToggleMute();
      else sound.muted = !sound.muted;
      renderInner();
    });
    overlay.querySelector('#sm-rewatch-tutorial')?.addEventListener('click', () => {
      close();
      if (opts.onRewatchTutorial) {
        opts.onRewatchTutorial();
      } else {
        openTutorialGuideModal(host, { tracker, markSeenOnClose: true });
      }
    });
    overlay.querySelector('#sm-reset-tips')?.addEventListener('click', () => {
      tracker.resetAll();
      resetDoneMsg = '已重置全部新手图解与 6 条情境提示';
      opts.onResetTutorialTips?.();
      renderInner();
    });
    overlay.querySelector<HTMLSelectElement>('#sm-enemy-picker')?.addEventListener('change', (e) => {
      close();
      opts.onChangeEnemy?.((e.target as HTMLSelectElement).value);
    });
    overlay.querySelector<HTMLSelectElement>('#sm-preset-picker')?.addEventListener('change', (e) => {
      close();
      opts.onChangePreset?.((e.target as HTMLSelectElement).value as DeckPreset);
    });
    overlay.querySelector('#sm-restart-btn')?.addEventListener('click', () => {
      close();
      opts.onRestart?.();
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
