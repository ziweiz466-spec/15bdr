/**
 * 主界面渲染与交互（继续演出 / 开启新演出 / 战斗试玩场 / DEV 存档调试）
 */
import { RUN_PHASE_LABELS } from '../game/run-state';
import type { RunSaveSummary } from '../game/run-types';
import { escapeHtml } from './tooltip';

export interface TitleScreenOptions {
  summary: RunSaveSummary | null;
  toastMsg: string | null;
  devMode: boolean;
  onResume: () => void;
  onStartNew: () => void;
  onOpenSandbox: () => void;
  onOpenSettings: () => void;
  onDevClear: () => void;
  onDevCorrupt: () => void;
}

function formatSavedTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function renderResumeCard(summary: RunSaveSummary): string {
  return `
    <div class="resume-summary-card" data-testid="resume-summary">
      <div class="resume-row">
        <strong>当前可续玩存档</strong>
        <span class="resume-pill">第 ${summary.act} 幕 · 第 ${summary.floor} 层 · ${RUN_PHASE_LABELS[summary.phase]}</span>
      </div>
      <div class="resume-meta">
        <span>种子：<code>${escapeHtml(summary.seed)}</code></span>
        <span>金币：<b>${summary.gold}</b></span>
        <span>遗物：<b>${summary.relicCount}</b> 件</span>
        <span>卡组：<b>${summary.deckSize}</b> 张</span>
        <span>保存于：${formatSavedTime(summary.updatedAt)}</span>
      </div>
      ${summary.recoveredFromBackup ? '<div class="resume-warn">⚠ 主存档已损坏，点击【继续演出】将从防坏档备份恢复</div>' : ''}
    </div>
  `;
}

export function renderTitleScreen(root: HTMLElement, opts: TitleScreenOptions): void {
  const { summary, toastMsg, devMode } = opts;
  root.innerHTML = `
    <div class="title-screen">
      <div class="title-card">
        <div class="title-badge">V5.0 ROGUELIKE DECKBUILDER</div>
        <h1 class="title-heading">《15块组乐队》</h1>
        <p class="title-subtitle">角色招募升星 × 6 格透明磁带后台 × 蓝×红双域小丑牌计分</p>

        ${toastMsg ? `<div class="shell-notice">${escapeHtml(toastMsg)}</div>` : ''}
        ${summary ? renderResumeCard(summary) : ''}

        <div class="title-actions">
          ${summary ? '<button type="button" class="shell-btn shell-btn-primary" id="btn-resume-run">▶ 继续演出</button>' : ''}
          <button type="button" class="shell-btn ${summary ? 'shell-btn-secondary' : 'shell-btn-primary'}" id="btn-new-run">
            ${summary ? '开启新演出（覆盖当前存档）' : '🎸 开始新演出（第一幕）'}
          </button>
          <button type="button" class="shell-btn shell-btn-ghost" id="btn-open-sandbox">
            🎛️ 战斗试玩场（Phase 1 独立沙盒）
          </button>
          <button type="button" class="shell-btn shell-btn-ghost" id="btn-title-settings" data-testid="btn-title-settings">
            ⚙ 设置与新手教程
          </button>
        </div>

        ${devMode ? `
          <div class="title-dev-bar">
            <span>DEV 调试：</span>
            <button type="button" class="shell-btn shell-btn-danger" id="btn-dev-clear">清除本地存档</button>
            ${summary ? '<button type="button" class="shell-btn shell-btn-ghost" id="btn-dev-corrupt">模拟主档损坏（测备份恢复）</button>' : ''}
          </div>
        ` : ''}
      </div>
    </div>
  `;

  root.querySelector('#btn-resume-run')?.addEventListener('click', opts.onResume);
  root.querySelector('#btn-new-run')?.addEventListener('click', opts.onStartNew);
  root.querySelector('#btn-open-sandbox')?.addEventListener('click', opts.onOpenSandbox);
  root.querySelector('#btn-title-settings')?.addEventListener('click', opts.onOpenSettings);
  root.querySelector('#btn-dev-clear')?.addEventListener('click', opts.onDevClear);
  root.querySelector('#btn-dev-corrupt')?.addEventListener('click', opts.onDevCorrupt);
}
