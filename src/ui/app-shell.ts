/**
 * 应用顶层导航外壳（主界面【继续演出】/【开始新演出】/【战斗试玩场】 + 全局 RunState 房间流转）
 * P2-1a 负责打通主界面、RunState 状态机与房间级自动存档/SL；
 * 后续 P2-1b ~ P2-1h 将依次把各阶段占位卡替换为地图/出发/奖励/排练室/商店/事件/结算视图。
 */
import { MEMBER_BY_ID } from '../content/catalog';
import { clearRoomSnapshots, type StorageAdapter } from '../core/save';
import {
  inspectSavedRun,
  RUN_PHASE_LABELS,
  RunController,
} from '../game/run-state';
import type { RunPhase, RunSaveSummary } from '../game/run-types';
import { BattleApp } from './battle-view';
import { corruptPrimarySaveForDev } from './browser-storage';
import { NODE_KIND_META, renderActMapView } from './map-view';

type AppScreen = 'title' | 'run' | 'sandbox';

export interface AppBootOptions {
  seed?: string;
  devMode: boolean;
  startSandbox?: boolean;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatSavedTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export class AppShell {
  private readonly root: HTMLElement;
  private readonly storage: StorageAdapter;
  private readonly options: AppBootOptions;

  private screen: AppScreen = 'title';
  private run: RunController | null = null;
  private recoveredNotice = false;
  private toastMsg: string | null = null;

  constructor(root: HTMLElement, storage: StorageAdapter, options: AppBootOptions) {
    this.root = root;
    this.storage = storage;
    this.options = options;

    if (options.startSandbox) {
      this.enterSandbox();
    } else {
      this.render();
    }
  }

  private generateSeed(): string {
    if (this.options.seed) return this.options.seed;
    const stamp = Date.now().toString(36).toUpperCase().slice(-5);
    return `ACT1-${stamp}`;
  }

  private startNewRun(): void {
    const seed = this.generateSeed();
    this.run = RunController.startNew(this.storage, {
      seed,
      devMode: this.options.devMode,
    });
    this.recoveredNotice = false;
    this.toastMsg = `已开启新演出（种子 ${seed}），房间存档已自动写入`;
    this.screen = 'run';
    this.render();
  }

  private resumeSavedRun(): void {
    const restored = RunController.resume(this.storage);
    if (!restored) {
      this.toastMsg = '未找到可恢复的有效存档';
      this.render();
      return;
    }
    this.run = restored.controller;
    this.recoveredNotice = restored.recoveredFromBackup;
    this.toastMsg = restored.recoveredFromBackup
      ? '主存档校验异常，已自动从防坏档备份恢复！'
      : `已从房间存档恢复：${RUN_PHASE_LABELS[this.run.state.phase]}`;
    this.screen = 'run';
    this.render();
  }

  private enterSandbox(): void {
    this.screen = 'sandbox';
    const seed = this.options.seed ?? 'MYGO-PHASE1';
    this.root.innerHTML = `
      <div class="sandbox-wrapper">
        <div class="sandbox-return-bar">
          <span>Phase 1 战斗试玩场（独立沙盒，不影响局内自动存档）</span>
          <button type="button" class="shell-btn shell-btn-ghost" id="btn-back-title">返回主界面</button>
        </div>
        <div id="battle-mount"></div>
      </div>
    `;
    const mount = this.root.querySelector<HTMLElement>('#battle-mount');
    if (mount) {
      new BattleApp(mount, seed, this.options.devMode);
    }
    this.root.querySelector('#btn-back-title')?.addEventListener('click', () => {
      this.screen = 'title';
      this.toastMsg = null;
      this.render();
    });
  }

  private render(): void {
    if (this.screen === 'sandbox') return;
    if (this.screen === 'title') {
      this.renderTitleScreen();
    } else {
      this.renderRunScreen();
    }
  }

  private renderTitleScreen(): void {
    const summary = inspectSavedRun(this.storage);
    this.root.innerHTML = `
      <div class="title-screen">
        <div class="title-card">
          <div class="title-badge">V4 ROGUELIKE DECKBUILDER</div>
          <h1 class="title-heading">《15块组乐队》</h1>
          <p class="title-subtitle">角色区站位交互 × 6 格后台堆栈 × 小丑牌式演出计分</p>

          ${this.toastMsg ? `<div class="shell-notice">${escapeHtml(this.toastMsg)}</div>` : ''}
          ${summary ? this.renderResumeCard(summary) : ''}

          <div class="title-actions">
            ${summary ? '<button type="button" class="shell-btn shell-btn-primary" id="btn-resume-run">▶ 继续演出</button>' : ''}
            <button type="button" class="shell-btn ${summary ? 'shell-btn-secondary' : 'shell-btn-primary'}" id="btn-new-run">
              ${summary ? '开启新演出（覆盖当前存档）' : '🎸 开始新演出（第一幕）'}
            </button>
            <button type="button" class="shell-btn shell-btn-ghost" id="btn-open-sandbox">
              🎛️ 战斗试玩场（Phase 1 独立沙盒）
            </button>
          </div>

          ${this.options.devMode ? `
            <div class="title-dev-bar">
              <span>DEV 调试：</span>
              <button type="button" class="shell-btn shell-btn-danger" id="btn-dev-clear">清除本地存档</button>
              ${summary ? '<button type="button" class="shell-btn shell-btn-ghost" id="btn-dev-corrupt">模拟主档损坏（测备份恢复）</button>' : ''}
            </div>
          ` : ''}
        </div>
      </div>
    `;

    this.root.querySelector('#btn-resume-run')?.addEventListener('click', () => this.resumeSavedRun());
    this.root.querySelector('#btn-new-run')?.addEventListener('click', () => this.startNewRun());
    this.root.querySelector('#btn-open-sandbox')?.addEventListener('click', () => this.enterSandbox());
    this.root.querySelector('#btn-dev-clear')?.addEventListener('click', () => {
      clearRoomSnapshots(this.storage);
      this.toastMsg = '已清除主/备存档';
      this.render();
    });
    this.root.querySelector('#btn-dev-corrupt')?.addEventListener('click', () => {
      corruptPrimarySaveForDev(this.storage);
      this.toastMsg = '已人为损坏主存档槽；点击【继续演出】将测试防坏档备份恢复';
      this.render();
    });
  }

  private renderResumeCard(summary: RunSaveSummary): string {
    return `
      <div class="resume-summary-card" data-testid="resume-summary">
        <div class="resume-row">
          <strong>当前可续玩存档</strong>
          <span class="resume-pill">第 ${summary.act} 幕 · 第 ${summary.floor} 层 · ${RUN_PHASE_LABELS[summary.phase]}</span>
        </div>
        <div class="resume-meta">
          <span>种子：<code>${escapeHtml(summary.seed)}</code></span>
          <span>金币：<b>${summary.gold}</b></span>
          <span>排练点：<b>${summary.rehearsalPoints}</b></span>
          <span>卡组：<b>${summary.deckSize}</b> 张</span>
          <span>保存于：${formatSavedTime(summary.updatedAt)}</span>
        </div>
        ${summary.recoveredFromBackup ? '<div class="resume-warn">⚠ 主存档已损坏，点击【继续演出】将从防坏档备份恢复</div>' : ''}
      </div>
    `;
  }

  private renderRunScreen(): void {
    const run = this.run;
    if (!run) {
      this.screen = 'title';
      this.renderTitleScreen();
      return;
    }
    const s = run.state;
    const memberHtml = s.members
      .map((m) => {
        const def = MEMBER_BY_ID.get(m.defId);
        return `<div class="run-member-chip"><span>${m.slotIndex + 1}号位</span><strong>${escapeHtml(def?.name ?? m.defId)}</strong><em>LV${m.level}</em></div>`;
      })
      .join('');

    this.root.innerHTML = `
      <div class="run-shell">
        <header class="run-topbar">
          <div class="run-topbar-left">
            <span class="run-act-badge">第 ${s.act} 幕 · 第 ${s.floor} 层</span>
            <span class="run-phase-badge" data-testid="run-phase">${RUN_PHASE_LABELS[s.phase]}</span>
            <span class="run-stat">💰 金币 ${s.gold}</span>
            <span class="run-stat">🎵 排练点 ${s.rehearsalPoints}</span>
            <span class="run-stat">🃏 卡组 ${s.deckCardIds.length} 张</span>
            <span class="run-stat">🌱 ${escapeHtml(s.seed)}</span>
          </div>
          <div class="run-topbar-right">
            <span class="save-indicator">💾 房间级自动存档已就绪</span>
            <button type="button" class="shell-btn shell-btn-ghost" id="btn-return-title">返回主界面</button>
          </div>
        </header>

        ${s.phase === 'map' && s.map
          ? `<main class="run-map-container">
              ${this.toastMsg ? `<div class="shell-notice">${escapeHtml(this.toastMsg)}</div>` : ''}
              ${this.recoveredNotice ? '<div class="resume-warn">已通过防坏档备份槽恢复本次演出进度。</div>' : ''}
              <div id="act-map-mount"></div>
            </main>`
          : `<main class="run-stage-card">
              ${this.toastMsg ? `<div class="shell-notice">${escapeHtml(this.toastMsg)}</div>` : ''}
              ${this.recoveredNotice ? '<div class="resume-warn">已通过防坏档备份槽恢复本次演出进度。</div>' : ''}

              <h2>${RUN_PHASE_LABELS[s.phase]}${s.currentRoom?.nodeKind ? ` · ${NODE_KIND_META[s.currentRoom.nodeKind].label}` : ''}</h2>
              <p class="run-desc">每次切换房间均会自动落盘主/备双槽存档；刷新页面后可在主界面点击【继续演出】无损回到当前房间入口。</p>

              <div class="run-members-row">${memberHtml}</div>

              <div class="run-actions-row" id="run-phase-actions">
                ${this.renderPhaseActions(s.phase)}
              </div>
            </main>`}
      </div>
    `;

    this.root.querySelector('#btn-return-title')?.addEventListener('click', () => {
      this.screen = 'title';
      this.toastMsg = null;
      this.render();
    });

    if (s.phase === 'map' && s.map) {
      const mapMount = this.root.querySelector<HTMLElement>('#act-map-mount');
      if (mapMount) {
        renderActMapView(mapMount, s.map, (nodeId) => {
          const node = run.enterMapNode(nodeId);
          const meta = NODE_KIND_META[node.kind];
          this.recoveredNotice = false;
          this.toastMsg = `已进入第 ${node.floor} 层「${meta.label}」，房间存档已自动更新`;
          this.render();
        });
      }
      return;
    }

    this.bindPhaseActions(run);
  }

  private renderPhaseActions(phase: RunPhase): string {
    switch (phase) {
      case 'depart':
        return `<button type="button" class="shell-btn shell-btn-primary" data-next="map">确认出发 → 进入第 1 幕路线图</button>`;
      case 'map':
        return '';
      case 'battle':
        return `
          <button type="button" class="shell-btn shell-btn-primary" data-next="reward">✨ 演出达标胜利 → 进入战后奖励</button>
          <button type="button" class="shell-btn shell-btn-danger" data-next="summary">演出失败 → 战绩结算</button>
        `;
      case 'reward':
        return `<button type="button" class="shell-btn shell-btn-primary" data-next="map">领取奖励（+30 金币）→ 返回路线图</button>`;
      case 'rehearsal':
        return `<button type="button" class="shell-btn shell-btn-primary" data-next="map">完成排练（+2 排练点）→ 返回路线图</button>`;
      case 'shop':
      case 'event':
      case 'chest':
        return `<button type="button" class="shell-btn shell-btn-primary" data-next="map">离开当前房间 → 返回路线图</button>`;
      case 'summary':
        return `<button type="button" class="shell-btn shell-btn-primary" id="btn-finish-summary">结束本局并返回主界面</button>`;
    }
  }

  private bindPhaseActions(run: RunController): void {
    const buttons = this.root.querySelectorAll<HTMLButtonElement>('[data-next]');
    for (const btn of buttons) {
      btn.addEventListener('click', () => {
        const next = btn.dataset.next as RunPhase;
        const from = run.state.phase;
        const advanceFloor = from === 'map' ? Math.min(10, run.state.floor + 1) : run.state.floor;

        run.transitionTo(next, {
          floor: advanceFloor,
          room: next === 'battle' ? { enemyId: 'enemy_cold_crowd', nodeKind: 'battle_easy' } : null,
          mutate: (state) => {
            if (from === 'reward' && next === 'map') {
              run.addGold(30);
            }
            if (from === 'rehearsal' && next === 'map') {
              state.rehearsalPoints += 2;
            }
            if (from === 'battle' && next === 'reward') {
              state.stats.battlesWon += 1;
            }
          },
        });
        this.recoveredNotice = false;
        this.toastMsg = `已进入「${RUN_PHASE_LABELS[next]}」，房间存档已自动更新`;
        this.render();
      });
    }

    this.root.querySelector('#btn-finish-summary')?.addEventListener('click', () => {
      run.clearSavedRun();
      this.run = null;
      this.screen = 'title';
      this.toastMsg = '本局巡演已结束，存档已归档清理';
      this.render();
    });
  }
}
