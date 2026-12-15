import { getStageHost } from './stage';
/**
 * V6.2 Layer 2 独立互动小游戏弹窗宿主组件（音游快闪 / 刮刮乐 / 俄式轮盘 / 器材箱 4×4）
 * 挂载于 document.body（z-index: 8550，低于开包舞台 8600），支持暂收查看背景与 SL 断线恢复。
 */
import type { EventDef } from '../content/types';
import {
  cashOutFlipMinigame,
  clearItabagObstacle,
  flipMinigameTile,
  placeItabagItem,
  resolveRhythmMinigame,
  stopKnobMinigame,
  turnKnobMinigame,
  unplaceItabagItem,
  zipItabagAndSettle,
} from '../game/event-interactive';
import {
  cashOutScratchMinigame,
  pullRouletteTrigger,
  scratchMinigameTile,
  stopRouletteMinigame,
} from '../game/event-minigames-l2';
import type { RunController } from '../game/run-state';
import type { EventMinigameState, EventPayload } from '../game/run-types';
import { escapeHtml } from './card-meta';
import { bindItabagEvents, renderItabagHtml } from './event-itabag-view';
import { bindMinigameEvents, renderMinigameHtml } from './event-minigame-view';
import { bindRhythmModalEvents, renderRhythmModalBodyHtml } from './minigame-rhythm-view';
import { bindRouletteModalEvents, renderRouletteModalBodyHtml } from './minigame-roulette-view';
import { bindScratchModalEvents, renderScratchModalBodyHtml } from './minigame-scratch-view';

let activeOverlay: HTMLElement | null = null;
let activeCleanup: (() => void) | null = null;
let minimizedEventKey: string | null = null;

function getEventKey(run: RunController, payload: EventPayload): string {
  return `${run.state.act}:${run.state.floor}:${payload.eventId}`;
}

export function isMinigameFinished(mg: EventMinigameState | undefined): boolean {
  if (!mg) return true;
  if (mg.kind === 'rhythm') return mg.completed;
  if (mg.kind === 'scratch') return mg.busted || mg.cashedOut;
  if (mg.kind === 'roulette') return mg.exploded || mg.stopped;
  if (mg.kind === 'itabag') return mg.zipped;
  if (mg.kind === 'flip') return mg.busted || mg.cashedOut;
  if (mg.kind === 'knob') return mg.exploded || mg.stopped;
  return true;
}

export function closeMinigameModal(): void {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
  }
}

export function resetMinigameModalState(): void {
  minimizedEventKey = null;
  closeMinigameModal();
}

function getKindSubtitle(mg: EventMinigameState): string {
  if (mg.kind === 'rhythm') return '街头快闪路演 · 3 拍脉冲音游 QTE';
  if (mg.kind === 'scratch') return '便利店柜台 · 3×3 唱片银漆刮刮乐';
  if (mg.kind === 'roulette') return '地下酒吧 · 六发左轮俄式轮盘';
  if (mg.kind === 'itabag') return '发车前整理 · 4×4 器材箱网格';
  return '互动小游戏';
}

function renderModalBody(mg: EventMinigameState, payload: EventPayload): string {
  if (mg.kind === 'rhythm') return renderRhythmModalBodyHtml(mg, payload.resolved);
  if (mg.kind === 'scratch') return renderScratchModalBodyHtml(mg, payload.resolved);
  if (mg.kind === 'roulette') return renderRouletteModalBodyHtml(mg, payload.resolved);
  if (mg.kind === 'itabag') return renderItabagHtml(mg, payload.resolved);
  return renderMinigameHtml(payload);
}

export function openMinigameModal(
  run: RunController,
  def: EventDef,
  payload: EventPayload,
  onRoomChange: (msg: string, clearRecovered?: boolean) => void,
  notifyPackOpened: () => void,
): void {
  const mg = payload.minigame;
  if (!mg || payload.resolved || isMinigameFinished(mg)) {
    closeMinigameModal();
    return;
  }

  minimizedEventKey = null;
  closeMinigameModal();

  const overlay = document.createElement('div');
  overlay.className = 'minigame-modal-overlay';
  overlay.setAttribute('data-testid', 'minigame-modal');
  overlay.setAttribute('data-minigame-kind', mg.kind);
  overlay.innerHTML = `
    <div class="minigame-modal-shell is-kind-${escapeHtml(mg.kind)}">
      <header class="minigame-modal-head">
        <div class="minigame-modal-title-group">
          <span class="minigame-modal-icon">${escapeHtml(def.icon ?? '🎮')}</span>
          <div>
            <h3 class="minigame-modal-title">${escapeHtml(def.title)}</h3>
            <div class="minigame-modal-sub">${escapeHtml(getKindSubtitle(mg))}</div>
          </div>
        </div>
        <button type="button" class="shell-btn shell-btn-ghost minigame-minimize-btn" id="btn-mg-minimize" data-testid="btn-mg-minimize">
          暂收看说明
        </button>
      </header>
      <div class="minigame-modal-body" id="minigame-modal-body">
        ${renderModalBody(mg, payload)}
      </div>
    </div>
  `;

  getStageHost().appendChild(overlay);
  activeOverlay = overlay;

  const body = overlay.querySelector<HTMLElement>('#minigame-modal-body')!;
  const eventKey = getEventKey(run, payload);

  const minimize = () => {
    minimizedEventKey = eventKey;
    closeMinigameModal();
  };
  overlay.querySelector('#btn-mg-minimize')?.addEventListener('click', minimize);

  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && mg.kind !== 'rhythm') {
      minimize();
    }
  };
  window.addEventListener('keydown', onEsc);

  let innerCleanup: () => void = () => {};
  if (mg.kind === 'rhythm') {
    innerCleanup = bindRhythmModalEvents(body, (hits, leaveDirectly) => {
      const r = resolveRhythmMinigame(run, hits, leaveDirectly);
      notifyPackOpened();
      closeMinigameModal();
      onRoomChange(r.ok ? '' : (r.reason ?? '结算失败'), r.ok);
    });
  } else if (mg.kind === 'scratch') {
    innerCleanup = bindScratchModalEvents(
      body,
      mg,
      (idx) => {
        const r = scratchMinigameTile(run, idx);
        notifyPackOpened();
        onRoomChange(r.ok ? (r.busted ? '💥 刮出第 2 个盗版噪点！' : '') : (r.reason ?? '刮卡失败'), r.ok);
      },
      () => {
        const r = cashOutScratchMinigame(run);
        notifyPackOpened();
        closeMinigameModal();
        onRoomChange(r.ok ? '🎟️ 刮刮乐兑奖完成' : (r.reason ?? '兑奖失败'), r.ok);
      },
    );
  } else if (mg.kind === 'roulette') {
    innerCleanup = bindRouletteModalEvents(
      body,
      () => {
        const r = pullRouletteTrigger(run);
        notifyPackOpened();
        onRoomChange(
          r.ok ? (r.fired === 'live' ? '💥 走火！损失 1 点体力' : '🔫 空弹！奖池升级') : (r.reason ?? '操作失败'),
          r.ok,
        );
        return { fired: r.fired };
      },
      () => {
        const r = stopRouletteMinigame(run);
        notifyPackOpened();
        closeMinigameModal();
        onRoomChange(r.ok ? '💼 轮盘收手结算' : (r.reason ?? '收手失败'), r.ok);
      },
    );
  } else if (mg.kind === 'itabag') {
    innerCleanup = bindItabagEvents(body, mg, payload.resolved, {
      onClearObstacle: () => {
        const r = clearItabagObstacle(run);
        onRoomChange(r.ok ? '🧹 清除了防震废纸盒' : (r.reason ?? '清理失败'), r.ok);
      },
      onPlaceItem: (id, row, col, rot, ov) => {
        const res = placeItabagItem(run, id, row, col, rot, ov);
        notifyPackOpened();
        onRoomChange(res.ok ? (res.overflowed ? '💥 爆箱溢出！已结算剩余战利品' : '') : (res.reason ?? '放置失败'), res.ok);
      },
      onUnplaceItem: (id) => {
        const res = unplaceItabagItem(run, id);
        onRoomChange(res.ok ? '' : (res.reason ?? '取出失败'), res.ok);
      },
      onZipLeave: () => {
        const r = zipItabagAndSettle(run);
        notifyPackOpened();
        closeMinigameModal();
        onRoomChange(r.ok ? '🧳 器材箱撤离结算！' : (r.reason ?? '撤离失败'), r.ok);
      },
    });
  } else {
    bindMinigameEvents(body, payload, {
      onFlipTile: (i) => { const r = flipMinigameTile(run, i); onRoomChange(r.ok ? '' : (r.reason ?? '无法翻牌'), r.ok); },
      onCashOutFlip: () => { const r = cashOutFlipMinigame(run); notifyPackOpened(); closeMinigameModal(); onRoomChange(r.ok ? '寻宝收手结算' : (r.reason ?? '收手失败'), r.ok); },
      onResolveRhythm: (h, l) => { const r = resolveRhythmMinigame(run, h, l); notifyPackOpened(); closeMinigameModal(); onRoomChange(r.ok ? '' : (r.reason ?? '结算失败'), r.ok); },
      onTurnKnob: () => { const r = turnKnobMinigame(run); notifyPackOpened(); onRoomChange(r.ok ? '' : (r.reason ?? '操作失败'), r.ok); },
      onStopKnob: () => { const r = stopKnobMinigame(run); notifyPackOpened(); closeMinigameModal(); onRoomChange(r.ok ? '' : (r.reason ?? '操作失败'), r.ok); },
    });
  }

  activeCleanup = () => {
    window.removeEventListener('keydown', onEsc);
    innerCleanup();
  };
}

export function syncMinigameModal(
  run: RunController,
  def: EventDef,
  payload: EventPayload,
  onRoomChange: (msg: string, clearRecovered?: boolean) => void,
  notifyPackOpened: () => void,
): void {
  const mg = payload.minigame;
  if (!mg || payload.resolved || isMinigameFinished(mg)) {
    closeMinigameModal();
    return;
  }
  const key = getEventKey(run, payload);
  if (minimizedEventKey === key) {
    closeMinigameModal();
    return;
  }
  openMinigameModal(run, def, payload, onRoomChange, notifyPackOpened);
}
