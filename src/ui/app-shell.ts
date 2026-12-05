/**
 * 应用顶层导航外壳（主界面【继续演出】/【开始新演出】/【战斗试玩场】 + 全局 RunState 房间流转）
 * P2-1a 负责打通主界面、RunState 状态机与房间级自动存档/SL；
 * 后续 P2-1b ~ P2-1h 将依次把各阶段占位卡替换为地图/出发/奖励/排练室/商店/事件/结算视图。
 */
import { MEMBER_BY_ID } from '../content/catalog';
import { clearRoomSnapshots, type StorageAdapter } from '../core/save';
import { getActiveReward } from '../game/reward';
import { inspectSavedRun, RUN_PHASE_LABELS, RunController } from '../game/run-state';
import type { RunPhase } from '../game/run-types';
import { BattleApp } from './battle-view';
import { corruptPrimarySaveForDev } from './browser-storage';
import { liveSynth } from './live-audio';
import { mountChestRoom } from './chest-view';
import { renderDepartView, swapDepartSlots } from './depart-view';
import { mountEventRoom } from './event-view';
import { NODE_KIND_META, openMapViewerModal, renderActMapView } from './map-view';
import { mountRehearsalRoom } from './rehearsal-view';
import { mountRewardRoom } from './reward-view';
import { mountRunBattleRoom } from './run-battle-bridge';
import { bindRunHudEvents, openDeckViewerModal, renderRunHudHtml } from './run-hud';
import { mountShopRoom } from './shop-view';
import { renderSummaryView } from './summary-view';
import { renderTitleScreen } from './title-screen';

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

  private render(): void {
    if (this.screen === 'sandbox') return;
    if (this.screen === 'title') {
      this.renderTitleScreen();
    } else {
      this.renderRunScreen();
    }
  }

  private renderTitleScreen(): void {
    liveSynth.stopBattleBacking(260);
    renderTitleScreen(this.root, {
      summary: inspectSavedRun(this.storage),
      toastMsg: this.toastMsg,
      devMode: this.options.devMode,
      onResume: () => this.resumeSavedRun(),
      onStartNew: () => this.startNewRun(),
      onOpenSandbox: () => this.enterSandbox(),
      onDevClear: () => {
        clearRoomSnapshots(this.storage);
        this.toastMsg = '已清除主/备存档';
        this.render();
      },
      onDevCorrupt: () => {
        corruptPrimarySaveForDev(this.storage);
        this.toastMsg = '已人为损坏主存档槽；点击【继续演出】将测试防坏档备份恢复';
        this.render();
      },
    });
  }

  private renderRunBody(s: RunController['state']): string {
    const notices = `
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

    const memberHtml = s.members
      .map((m) => {
        const def = MEMBER_BY_ID.get(m.defId);
        return `<div class="run-member-chip"><span>${m.slotIndex + 1}号位</span><strong>${escapeHtml(def?.name ?? m.defId)}</strong><em>LV${m.level}</em></div>`;
      })
      .join('');

    return `
      <main class="run-stage-card">
        ${notices}
        <h2>${RUN_PHASE_LABELS[s.phase]}${s.currentRoom?.nodeKind ? ` · ${NODE_KIND_META[s.currentRoom.nodeKind].label}` : ''}</h2>
        <p class="run-desc">房间状态初始化中…</p>
        <div class="run-members-row">${memberHtml}</div>
      </main>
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

    const isBattle = s.phase === 'battle';
    if (!isBattle) liveSynth.stopBattleBacking(260);
    this.root.innerHTML = isBattle
      ? `<div class="run-shell is-battle">${this.renderRunBody(s)}</div>`
      : `
        <div class="run-shell">
          <div id="run-hud-slot">${renderRunHudHtml(s)}</div>
          ${this.renderRunBody(s)}
        </div>
      `;

    const bindHud = () => {
      bindRunHudEvents(this.root, s, {
        onReturnTitle: () => {
          this.screen = 'title';
          this.toastMsg = null;
          this.render();
        },
        onOpenDeck: () => {
          openDeckViewerModal(this.root, s.deck);
        },
        onOpenMap: () => {
          if (s.map) openMapViewerModal(this.root, s.map);
        },
      });
    };
    if (!isBattle) bindHud();

    const refreshHudOnly = () => {
      const slot = this.root.querySelector<HTMLElement>('#run-hud-slot');
      if (slot) {
        slot.innerHTML = renderRunHudHtml(s);
        bindHud();
      }
    };

    const onRoomChange = (msg: string, clearRecovered?: boolean) => {
      if (clearRecovered) this.recoveredNotice = false;
      this.toastMsg = msg;
      this.render();
    };

    if (s.phase === 'depart') {
      const departMount = this.root.querySelector<HTMLElement>('#depart-view-mount');
      if (departMount) {
        renderDepartView(departMount, s, {
          onConfirmDepart: () => {
            run.transitionTo('map');
            onRoomChange(`已进入「${RUN_PHASE_LABELS.map}」，房间存档已自动更新`, true);
          },
          onPreviewDeck: () => {
            openDeckViewerModal(this.root, s.deck);
          },
          onSwapSlots: (slotA, slotB) => {
            if (swapDepartSlots(s.members, slotA, slotB)) {
              run.saveCheckpoint('DEPART_REORDER');
              onRoomChange(`已交换 ${slotA + 1} 号位与 ${slotB + 1} 号位站位`);
            }
          },
        });
      }
      return;
    }

    if (s.phase === 'map' && s.map) {
      const mapMount = this.root.querySelector<HTMLElement>('#act-map-mount');
      if (mapMount) {
        renderActMapView(mapMount, s.map, (nodeId) => {
          const node = run.enterMapNode(nodeId);
          const roomLabel = NODE_KIND_META[s.currentRoom?.nodeKind ?? node.kind].label;
          const prefix = s.currentRoom?.fromQuestionMark ? '❓ 突发事件触发了：' : `已进入第 ${node.floor} 层`;
          onRoomChange(`${prefix}「${roomLabel}」，房间存档已自动更新`, true);
        });
      }
      return;
    }

    if (s.phase === 'battle') {
      const mount = this.root.querySelector<HTMLElement>('#run-battle-mount');
      if (mount) {
        mountRunBattleRoom(mount, run, onRoomChange, refreshHudOnly, {
          onOpenDeck: () => openDeckViewerModal(this.root, s.deck),
          onOpenMap: () => {
            if (s.map) openMapViewerModal(this.root, s.map);
          },
          onReturnTitle: () => {
            this.screen = 'title';
            this.toastMsg = null;
            this.render();
          },
        });
      }
      return;
    }
    if (s.phase === 'reward' && getActiveReward(s)) {
      const mount = this.root.querySelector<HTMLElement>('#reward-view-mount');
      if (mount) mountRewardRoom(mount, run, onRoomChange);
      return;
    }
    if (s.phase === 'chest') {
      const mount = this.root.querySelector<HTMLElement>('#chest-view-mount');
      if (mount) mountChestRoom(mount, run, onRoomChange);
      return;
    }
    if (s.phase === 'rehearsal') {
      const mount = this.root.querySelector<HTMLElement>('#rehearsal-view-mount');
      if (mount) mountRehearsalRoom(mount, run, onRoomChange);
      return;
    }
    if (s.phase === 'shop') {
      const mount = this.root.querySelector<HTMLElement>('#shop-view-mount');
      if (mount) mountShopRoom(mount, run, onRoomChange);
      return;
    }
    if (s.phase === 'event') {
      const mount = this.root.querySelector<HTMLElement>('#event-view-mount');
      if (mount) mountEventRoom(mount, run, onRoomChange);
      return;
    }
    if (s.phase === 'summary') {
      const mount = this.root.querySelector<HTMLElement>('#summary-view-mount');
      if (mount) {
        renderSummaryView(mount, s, {
          onViewDeck: () => openDeckViewerModal(this.root, s.deck),
          onPlayAgain: () => {
            run.clearSavedRun();
            this.startNewRun();
          },
          onReturnTitle: () => {
            run.clearSavedRun();
            this.run = null;
            this.screen = 'title';
            this.toastMsg = '本局巡演已结束，存档已归档清理';
            this.render();
          },
        });
      }
      return;
    }
  }
}
