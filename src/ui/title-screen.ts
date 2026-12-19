/**
 * 主界面渲染与交互（继续演出 / 开启新演出 / 设置 / DEV 存档调试）
 */
import { RUN_PHASE_LABELS } from '../game/run-state';
import type { RunSaveSummary } from '../game/run-types';
import { renderMenuBackdrop } from './menu-backdrop';
import { bindMenuButtons } from './menu-sfx';
import { escapeHtml } from './tooltip';

export interface TitleScreenOptions {
  summary: RunSaveSummary | null;
  toastMsg: string | null;
  devMode: boolean;
  onResume: () => void;
  onStartNew: () => void;
  onOpenSettings: () => void;
  onDevClear: () => void;
  onDevCorrupt: () => void;
  onOpenSandbox?: () => void;
}

function formatSavedTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function renderResumeLine(summary: RunSaveSummary): string {
  return `
    <div class="tm-resume" data-testid="resume-summary">
      <span class="tm-resume-pill">第 ${summary.act} 幕 · 第 ${summary.floor} 层 · ${RUN_PHASE_LABELS[summary.phase]}</span>
      <span>金币 <b>${summary.gold}</b></span>
      <span>卡组 <b>${summary.deckSize}</b></span>
      <span class="tm-resume-time">${formatSavedTime(summary.updatedAt)}</span>
      ${summary.recoveredFromBackup ? '<span class="tm-resume-warn">⚠ 将从备份恢复</span>' : ''}
    </div>
  `;
}

export function renderTitleScreen(root: HTMLElement, opts: TitleScreenOptions): void {
  const { summary, toastMsg, devMode } = opts;
  root.innerHTML = `
    <div class="title-screen tm-screen">
      ${renderMenuBackdrop()}
      <div class="tm-stage">
        <div class="tm-logo">
          <div class="tm-kicker">ROGUELIKE · DECKBUILDER</div>
          <h1 class="tm-title" data-text="15块组乐队"><span class="tm-title-num">15</span>块组乐队</h1>
          <div class="tm-tagline">组好阵容，打响每一场演出</div>
        </div>

        ${toastMsg ? `<div class="shell-notice tm-notice">${escapeHtml(toastMsg)}</div>` : ''}
        ${summary ? renderResumeLine(summary) : ''}

        <div class="tm-menu">
          ${summary ? '<button type="button" class="menu-btn menu-btn-primary" id="btn-resume-run"><span class="mb-ico">▶</span>继续演出</button>' : ''}
          <button type="button" class="menu-btn ${summary ? '' : 'menu-btn-primary'}" id="btn-new-run">
            <span class="mb-ico">♪</span>${summary ? '新的演出' : '开始演出'}
          </button>
          <button type="button" class="menu-btn menu-btn-ghost" id="btn-title-settings" data-testid="btn-title-settings">
            <span class="mb-ico">⚙</span>设置
          </button>
        </div>

        ${devMode ? `
          <div class="title-dev-bar tm-dev">
            <span>DEV</span>
            <button type="button" class="menu-btn menu-btn-sm" id="btn-dev-clear">清除存档</button>
            ${summary ? '<button type="button" class="menu-btn menu-btn-sm" id="btn-dev-corrupt">模拟损坏</button>' : ''}
            <button type="button" class="menu-btn menu-btn-sm" id="btn-dev-sandbox">战斗沙盒</button>
          </div>
        ` : ''}
      </div>
    </div>
  `;

  bindMenuButtons(root);
  root.querySelector('#btn-resume-run')?.addEventListener('click', opts.onResume);
  root.querySelector('#btn-new-run')?.addEventListener('click', opts.onStartNew);
  root.querySelector('#btn-title-settings')?.addEventListener('click', opts.onOpenSettings);
  root.querySelector('#btn-dev-clear')?.addEventListener('click', opts.onDevClear);
  root.querySelector('#btn-dev-corrupt')?.addEventListener('click', opts.onDevCorrupt);
  root.querySelector('#btn-dev-sandbox')?.addEventListener('click', () => opts.onOpenSandbox?.());
}