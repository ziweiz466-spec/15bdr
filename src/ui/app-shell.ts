/**
 * 应用顶层导航外壳（主界面【继续演出】/【开始新演出】/【战斗试玩场】 + 全局 RunState 房间流转）
 * P2-1a 负责打通主界面、RunState 状态机与房间级自动存档/SL；
 * 后续 P2-1b ~ P2-1h 将依次把各阶段占位卡替换为地图/出发/奖励/排练室/商店/事件/结算视图。
 */
import { clearRoomSnapshots, type StorageAdapter } from '../core/save';
import { allocateRehearsalPointInRun } from '../game/member-roster';
import { getActiveReward } from '../game/reward';
import { inspectSavedRun, RUN_PHASE_LABELS, RunController } from '../game/run-state';
import type { RunPhase } from '../game/run-types';
import { BattleApp } from './battle-view';
import { corruptPrimarySaveForDev } from './browser-storage';
import { liveSynth } from './live-audio';
import { mountChestRoom } from './chest-view';
import { renderDepartView, swapDepartSlots } from './depart-view';
import { mountEventRoom } from './event-view';
import { resetMinigameModalState } from './minigame-modal';
import { NODE_KIND_META, openMapViewerModal, renderActMapView } from './map-view';
import { mountRehearsalRoom } from './rehearsal-view';
import { captureBattleStageBackdrop, clearBattleStageBackdrop, mountRewardStageBackdrop } from './reward-stage-backdrop';
import { mountRewardRoom, resetRewardOverlayUiState } from './reward-view';
import { openRunRosterModal } from './roster-modal';
import { mountRunBattleRoom } from './run-battle-bridge';
import { bindRunHudEvents, openDeckViewerModal, renderRunHudHtml } from './run-hud';
import { openUnifiedSettingsModal } from './settings-modal';
import { mountShopRoom } from './shop-view';
import { renderSummaryView } from './summary-view';
import { renderTitleScreen } from './title-screen';
import { escapeHtml, hideAllTooltips } from './tooltip';
import { ContextualTipController } from './tutorial-tips';
import { clearGlobalDevBar, mountGlobalDevBar } from './v2-dev-bar';

type AppScreen = 'title' | 'run' | 'sandbox';

export interface AppBootOptions {
  seed?: string;
  devMode: boolean;
  startSandbox?: boolean;
}

export class AppShell {
  private readonly root: HTMLElement;
  private readonly storage: StorageAdapter;
  private readonly options: AppBootOptions;

  private screen: AppScreen = 'title';
  private run: RunController | null = null;
  private recoveredNotice = false;
  private toastMsg: string | null = null;
  private noticeFadeTimer: number | null = null;
  private noticeClearTimer: number | null = null;
  private readonly tipCtrl = new ContextualTipController();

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
    this.tipCtrl.resetSession();
    this.run = RunController.startNew(this.storage, {
      seed,
      devMode: this.options.devMode,
    });
    this.recoveredNotice = false;
    this.toastMsg = null;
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
    this.tipCtrl.resetSession();
    this.run = restored.controller;
    if (this.options.devMode) this.run.state.devMode = true;
    this.recoveredNotice = restored.recoveredFromBackup;
    this.toastMsg = restored.recoveredFromBackup
      ? '主存档校验异常，已自动从防坏档备份恢复！'
      : null;
    this.screen = 'run';
    this.render();
  }

  private enterSandbox(): void {
    hideAllTooltips();
    resetMinigameModalState();
    this.screen = 'sandbox';
    const seed = this.options.seed ?? 'MYGO-PHASE1';
    this.root.innerHTML = `<div id="battle-mount"></div>`;
    const mount = this.root.querySelector<HTMLElement>('#battle-mount');
    if (mount) {
      new BattleApp(mount, seed, this.options.devMode, undefined, () => {
        this.screen = 'title';
        this.toastMsg = null;
        this.render();
      });
    }
  }

  private clearNoticeTimers(): void {
    if (this.noticeFadeTimer !== null) window.clearTimeout(this.noticeFadeTimer);
    if (this.noticeClearTimer !== null) window.clearTimeout(this.noticeClearTimer);
    this.noticeFadeTimer = null;
    this.noticeClearTimer = null;
  }

  private scheduleRunNoticeAutoDismiss(): void {
    this.clearNoticeTimers();
    const noticeEl = this.toastMsg ? this.root.querySelector<HTMLElement>('.run-shell .shell-notice') : null;
    if (!noticeEl) return;
    this.noticeFadeTimer = window.setTimeout(() => { if (noticeEl.isConnected) noticeEl.classList.add('is-leaving'); }, 2800);
    this.noticeClearTimer = window.setTimeout(() => {
      if (noticeEl.isConnected) noticeEl.remove();
      this.toastMsg = null;
      this.noticeFadeTimer = null;
      this.noticeClearTimer = null;
    }, 3050);
  }

  private render(): void {
    hideAllTooltips();
    this.tipCtrl.dismiss();
    this.clearNoticeTimers();
    if (this.screen === 'sandbox') return;
    if (this.screen === 'title') {
      this.renderTitleScreen();
    } else {
      this.renderRunScreen();
    }
  }

  private renderTitleScreen(): void {
    clearGlobalDevBar();
    resetMinigameModalState();
    liveSynth.stopBattleBacking(260);
    renderTitleScreen(this.root, {
      summary: inspectSavedRun(this.storage),
      toastMsg: this.toastMsg,
      devMode: this.options.devMode,
      onResume: () => this.resumeSavedRun(),
      onStartNew: () => this.startNewRun(),
      onOpenSettings: () => openUnifiedSettingsModal(this.root, { inBattle: false }),
      onDevClear: () => { clearRoomSnapshots(this.storage); this.toastMsg = '已清除主/备存档'; this.render(); },
      onDevCorrupt: () => { corruptPrimarySaveForDev(this.storage); this.toastMsg = '已人为损坏主存档槽；点击【继续演出】将测试防坏档备份恢复'; this.render(); },
      onOpenSandbox: () => this.enterSandbox(),
    });
  }

  private renderRunBody(s: RunController['state']): string {
    const notices =
      s.phase === 'battle'
        ? ''
        : `
      ${this.toastMsg ? `<div class="shell-notice">${escapeHtml(this.toastMsg)}</div>` : ''}
      ${this.recoveredNotice ? '<div class="resume-warn">已通过防坏档备份槽恢复本次演出进度。</div>' : ''}
    `;

    const mountedMeta: Partial<Record<RunPhase, { cls: string; mountId: string }>> = {
      depart: { cls: 'run-depart-container', mountId: 'depart-view-mount' },
      map: { cls: 'run-map-container', mountId: 'act-map-mount' },
      battle: { cls: 'run-battle-container', mountId: 'run-battle-mount' },
      reward: { cls: 'run-reward-container', mountId: 'reward-view-mount' },
      chest: { cls: 'run-chest-container', mountId: 'chest-view-mount' },
      rehearsal: { cls: 'run-rehearsal-container', mountId: 'rehearsal-view-mount' },
      shop: { cls: 'run-shop-container', mountId: 'shop-view-mount' },
      event: { cls: 'run-event-container', mountId: 'event-view-mount' },
      summary: { cls: 'run-summary-container', mountId: 'summary-view-mount' },
    };
    const roomMeta =
      (s.phase === 'map' && !s.map) || (s.phase === 'reward' && !getActiveReward(s))
        ? undefined
        : mountedMeta[s.phase];
    if (roomMeta) {
      return `<main class="${roomMeta.cls}">${notices}<div id="${roomMeta.mountId}"></div></main>`;
    }

    return `
      <main class="run-stage-card">
        ${notices}
        <h2>${RUN_PHASE_LABELS[s.phase]}${s.currentRoom?.nodeKind ? ` · ${NODE_KIND_META[s.currentRoom.nodeKind].label}` : ''}</h2>
        <p class="run-desc">房间状态初始化中…</p>
      </main>
    `;
  }

  private renderRunScreen(): void {
    const run = this.run;
    if (!run) { this.screen = 'title'; this.renderTitleScreen(); return; }
    const s = run.state;
    const isBattle = s.phase === 'battle';
    const isRewardStage = s.phase === 'reward' && Boolean(getActiveReward(s));
    if (!isBattle) liveSynth.stopBattleBacking(260);
    if (!isRewardStage) { clearBattleStageBackdrop(); resetRewardOverlayUiState(); }
    if (s.phase !== 'event') resetMinigameModalState();

    const isV2Scene = s.phase === 'map' || s.phase === 'shop' || s.phase === 'event' || s.phase === 'rehearsal' || s.phase === 'chest' || s.phase === 'reward';
    const v2Lamp = isV2Scene ? '<div class="v2-soft-lamp-layer" aria-hidden="true"></div>' : '';
    const v2Cls = isV2Scene ? ' is-v2-scene' : '';

    this.root.innerHTML = isBattle
      ? `<div class="run-shell is-battle">${this.renderRunBody(s)}</div>`
      : isRewardStage
        ? `<div class="run-shell is-reward-stage${v2Cls}"><div class="reward-stage-backdrop" id="reward-stage-backdrop"></div>${v2Lamp}<div id="run-hud-slot">${renderRunHudHtml(s)}</div>${this.renderRunBody(s)}</div>`
        : `<div class="run-shell scene-${s.phase}${v2Cls}">${v2Lamp}<div id="run-hud-slot">${renderRunHudHtml(s)}</div>${this.renderRunBody(s)}</div>`;

    if (isRewardStage) {
      const backdrop = this.root.querySelector<HTMLElement>('#reward-stage-backdrop');
      if (backdrop) mountRewardStageBackdrop(backdrop, s.members);
    }

    const allocMember = (id: string) => {
      const res = allocateRehearsalPointInRun(run, id);
      if (res.ok) { this.toastMsg = `⚡ 排练提升 +${res.gain}（当前 ${res.newStar}★）`; refreshHudOnly(); }
      else { this.toastMsg = res.reason ?? '加点失败'; }
    };
    const swapSlots = (a: number, b: number) => {
      if (swapDepartSlots(s.members, a, b)) { run.saveCheckpoint('MAP_REORDER'); }
    };
    const bindHud = () => {
      bindRunHudEvents(this.root, s, {
        onReturnTitle: () => { clearGlobalDevBar(); this.screen = 'title'; this.toastMsg = null; this.render(); },
        onOpenDeck: () => openDeckViewerModal(this.root, s.deck),
        onOpenMap: () => {
          if (s.map) openMapViewerModal(this.root, s.map, { members: s.members, rehearsalPoints: s.rehearsalPoints, relicIds: s.relicIds, onAllocatePoint: allocMember, onSwapSlots: swapSlots });
        },
        onOpenRoster: () => openRunRosterModal(run, { onAllocated: () => refreshHudOnly() }),
        onOpenSettings: () => openUnifiedSettingsModal(this.root, { inBattle: false, seed: s.seed }),
      });
    };
    if (!isBattle) {
      bindHud();
      mountGlobalDevBar(run, (msg) => onRoomChange(msg), () => this.enterSandbox());
      this.scheduleRunNoticeAutoDismiss();
      window.requestAnimationFrame(() => { if (this.root.isConnected && this.screen === 'run') this.tipCtrl.evaluateRunHud(this.root, s); });
    } else { clearGlobalDevBar(); }

    const refreshHudOnly = () => {
      const slot = this.root.querySelector<HTMLElement>('#run-hud-slot');
      if (slot) {
        slot.innerHTML = renderRunHudHtml(s);
        bindHud();
      }
    };

    const onRoomChange = (msg: string, clearRecovered?: boolean) => {
      if (isBattle && run.state.phase === 'reward') captureBattleStageBackdrop(this.root);
      if (clearRecovered) this.recoveredNotice = false;
      this.toastMsg = msg || null;
      this.render();
    };

    if (s.phase === 'depart') {
      const departMount = this.root.querySelector<HTMLElement>('#depart-view-mount');
      if (departMount) {
        renderDepartView(departMount, s, {
          onConfirmDepart: () => { run.transitionTo('map'); onRoomChange('', true); },
          onPreviewDeck: () => openDeckViewerModal(this.root, s.deck),
          onPickStarterBlessing: (id) => { const res = run.pickStarterBlessing(id); onRoomChange(res.ok ? '' : (res.reason ?? '祝福选择失败')); },
          onOpenStarterPack: () => { if (run.openStarterCharPack()) onRoomChange(''); },
          onRerollStarterPack: () => {
            const res = run.rerollStarterCharPack();
            onRoomChange(res.ok ? '已免费换一批（3 支不同乐队 SR 候选）' : (res.reason ?? '换批失败'));
          },
          onPickStarterMember: (id) => { const res = run.pickStarterMember(id); onRoomChange(res.ok ? '' : (res.reason ?? '招募失败')); },
          onSwapSlots: (a, b) => { if (swapDepartSlots(s.members, a, b)) { run.saveCheckpoint('DEPART_REORDER'); onRoomChange(''); } },
        });
      }
      return;
    }

    if (s.phase === 'map' && s.map) {
      const mapMount = this.root.querySelector<HTMLElement>('#act-map-mount');
      if (mapMount) {
        renderActMapView(mapMount, s.map, (nodeId) => { run.enterMapNode(nodeId); onRoomChange('', true); }, {
          members: s.members, rehearsalPoints: s.rehearsalPoints, relicIds: s.relicIds, act: s.act, floor: s.floor,
          onAllocatePoint: (id) => {
            const res = allocateRehearsalPointInRun(run, id);
            onRoomChange(res.ok ? `⚡ 排练提升 +${res.gain}（当前 ${res.newStar}★）` : (res.reason ?? '加点失败'));
          },
          onSwapSlots: (a, b) => {
            if (swapDepartSlots(s.members, a, b)) { run.saveCheckpoint('MAP_REORDER'); onRoomChange('已调整乐队出场次序'); }
          },
        });
      }
      return;
    }

    if (s.phase === 'battle') {
      const mount = this.root.querySelector<HTMLElement>('#run-battle-mount');
      if (mount) {
        const battleNotice = this.recoveredNotice ? '已通过防坏档备份槽恢复本场战斗进度' : (this.toastMsg ?? undefined);
        this.toastMsg = null; this.recoveredNotice = false;
        mountRunBattleRoom(mount, run, onRoomChange, refreshHudOnly, {
          initialToast: battleNotice, onOpenDeck: () => openDeckViewerModal(this.root, s.deck),
          onOpenMap: () => { if (s.map) openMapViewerModal(this.root, s.map, { members: s.members, rehearsalPoints: s.rehearsalPoints, relicIds: s.relicIds }); },
          onReturnTitle: () => { this.screen = 'title'; this.toastMsg = null; this.render(); },
        });
      }
      return;
    }
    const roomMounts: Partial<Record<RunPhase, { mount: (el: HTMLElement) => void; id: string }>> = {
      reward: getActiveReward(s) ? { id: '#reward-view-mount', mount: (el) => mountRewardRoom(el, run, onRoomChange, refreshHudOnly) } : undefined,
      chest: { id: '#chest-view-mount', mount: (el) => mountChestRoom(el, run, onRoomChange) },
      rehearsal: { id: '#rehearsal-view-mount', mount: (el) => mountRehearsalRoom(el, run, onRoomChange) },
      shop: { id: '#shop-view-mount', mount: (el) => mountShopRoom(el, run, onRoomChange) },
      event: { id: '#event-view-mount', mount: (el) => mountEventRoom(el, run, onRoomChange) },
    };
    const simpleRoom = roomMounts[s.phase];
    if (simpleRoom) {
      const mount = this.root.querySelector<HTMLElement>(simpleRoom.id);
      if (mount) simpleRoom.mount(mount);
      return;
    }
    if (s.phase === 'summary') {
      const mount = this.root.querySelector<HTMLElement>('#summary-view-mount');
      if (!mount) return;
      renderSummaryView(mount, s, {
        onViewDeck: () => openDeckViewerModal(this.root, s.deck),
        onPlayAgain: () => { run.clearSavedRun(); this.startNewRun(); },
        onReturnTitle: () => {
          run.clearSavedRun(); this.run = null; this.screen = 'title';
          this.toastMsg = '本局巡演已结束，存档已归档清理'; this.render();
        },
      });
    }
  }
}
