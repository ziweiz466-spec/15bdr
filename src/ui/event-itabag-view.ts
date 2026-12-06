/**
 * V5.0《痛包 4×4 网格 / 搜打撤》交互式 UI 组件（P3-6）
 * 支持点选周边、按钮/R 键/右键旋转、实时绿/红落点预览、废纸盒清理、强塞爆包溢出与拉链撤离。
 */
import { canPlaceItabagRect, getItemDimensions, type ItabagState } from '../game/event-itabag';
import type { ItabagItemPlacement } from '../game/run-types';
import { escapeHtml } from './card-meta';

export interface ItabagViewCallbacks {
  onClearObstacle: () => void;
  onPlaceItem: (itemId: string, row: number, col: number, rotated: boolean, forceOverflow: boolean) => void;
  onZipLeave: () => void;
}

const ITEM_STYLE: Readonly<Record<ItabagItemPlacement['kind'], { icon: string; cls: string }>> = {
  cardboard_box: { icon: '📦', cls: 'kind-box' },
  ticket: { icon: '🎫', cls: 'kind-ticket' },
  sticker_pack: { icon: '🃏', cls: 'kind-sticker' },
  glitter_badge: { icon: '✨', cls: 'kind-badge' },
  standee: { icon: '🎤', cls: 'kind-standee' },
};

function renderMiniShape(w: number, h: number): string {
  const cells = Array.from({ length: w * h }, () => '<i></i>').join('');
  return `<span class="itabag-mini-shape" style="grid-template-columns:repeat(${w},8px);grid-template-rows:repeat(${h},8px)">${cells}</span>`;
}

export function renderItabagHtml(mg: ItabagState, resolved: boolean): string {
  const lootPlaced = mg.placed.filter((p) => p.kind !== 'cardboard_box');
  const hasObstacle = mg.placed.some((p) => p.kind === 'cardboard_box');
  const locked = resolved || mg.zipped;

  const gridCells = Array.from({ length: 16 }, (_, i) => {
    const r = Math.floor(i / 4);
    const c = i % 4;
    return `<button type="button" class="itabag-cell" data-ib-row="${r}" data-ib-col="${c}" data-testid="itabag-cell-${r}-${c}" ${locked ? 'disabled' : ''}></button>`;
  }).join('');

  const placedOverlays = mg.placed
    .map((p) => {
      const st = ITEM_STYLE[p.kind];
      return `
        <div class="itabag-placed-piece ${st.cls}" style="grid-row:${p.row + 1} / span ${p.h}; grid-column:${p.col + 1} / span ${p.w}">
          <span class="itabag-piece-icon">${st.icon}</span>
          <strong>${escapeHtml(p.name)}</strong>
        </div>
      `;
    })
    .join('');

  const queueHtml =
    mg.queue.length > 0
      ? mg.queue
          .map((item, idx) => {
            const st = ITEM_STYLE[item.kind];
            return `
              <button
                type="button"
                class="itabag-queue-item ${st.cls} ${idx === 0 && !locked ? 'is-selected' : ''}"
                data-ib-item="${escapeHtml(item.itemId)}"
                data-testid="itabag-item-${escapeHtml(item.itemId)}"
                ${locked ? 'disabled' : ''}
              >
                <div class="itabag-q-top">
                  <span class="itabag-q-icon">${st.icon}</span>
                  <strong>${escapeHtml(item.name)}</strong>
                  ${renderMiniShape(item.w, item.h)}
                </div>
                <div class="itabag-q-desc">${escapeHtml(item.rewardDesc)}</div>
              </button>
            `;
          })
          .join('')
      : '<div class="itabag-queue-empty">所有摊位周边都已装进痛包！快拉上拉链撤离吧！</div>';

  return `
    <div class="itabag-panel ${mg.overflowed ? 'is-overflowed' : ''}" data-testid="mg-itabag-panel">
      <div class="itabag-top-bar">
        <div class="itabag-badge-row">
          <span class="cp-pity-pill">🎒 已装入 <strong>${lootPlaced.length}</strong> 件战利品</span>
          <span class="cp-pity-pill">🧹 废纸盒清理：<strong>${mg.clearsLeft}</strong> 次</span>
          ${mg.overflowed ? `<span class="cp-dup-badge is-gold">💥 爆包溢出${mg.evictedItemName ? ` · 丢失【${escapeHtml(mg.evictedItemName)}】` : ''}</span>` : ''}
        </div>
        ${
          !locked
            ? `
          <div class="itabag-controls">
            <button type="button" class="shell-btn shell-btn-secondary" id="btn-ib-rotate" data-testid="btn-ib-rotate">↻ 旋转 (R)</button>
            ${
              hasObstacle && mg.clearsLeft > 0
                ? `<button type="button" class="shell-btn shell-btn-secondary" id="btn-ib-clear" data-testid="btn-ib-clear">🧹 清理废纸盒</button>`
                : ''
            }
          </div>
        `
            : ''
        }
      </div>

      <div class="itabag-workspace">
        <div class="itabag-bag-shell">
          <div class="itabag-zipper-bar">
            <span>ITABAG // 4×4 WINDOW</span>
            <span id="ib-orientation-hint">${locked ? (mg.overflowed ? 'ZIPPER BUSTED!' : 'ZIPPED ✓') : '点击格子放入 · 右键/R 旋转'}</span>
          </div>
          <div class="itabag-grid-stage" id="itabag-grid-stage">
            <div class="itabag-grid-base">${gridCells}</div>
            <div class="itabag-grid-pieces">${placedOverlays}</div>
            <div class="itabag-grid-preview" id="itabag-grid-preview"></div>
          </div>
        </div>

        <div class="itabag-queue-col">
          <div class="itabag-queue-title">摊位待装谷子（点选后放进左侧 4×4 痛包）</div>
          <div class="itabag-queue-list">${queueHtml}</div>
          ${
            !locked
              ? `
            <div class="itabag-footer-actions">
              <button type="button" class="shell-btn shell-btn-primary itabag-zip-btn" id="btn-ib-zip" data-testid="btn-ib-zip">
                🎒 拉上拉链撤离（带走 ${lootPlaced.length} 件）
              </button>
              <div class="itabag-warn-tip">⚠ 红色冲突格若强行点击，将触发「爆包溢出」挤掉 1 件最高价值物并强制结束！</div>
            </div>
          `
              : ''
          }
        </div>
      </div>
    </div>
  `;
}

export function bindItabagEvents(
  mount: HTMLElement,
  mg: ItabagState,
  resolved: boolean,
  cb: ItabagViewCallbacks,
): void {
  if (resolved || mg.zipped) return;

  let selectedId: string | null = mg.queue[0]?.itemId ?? null;
  let rotated = false;
  let hoverPos: { r: number; c: number } | null = null;

  const previewEl = mount.querySelector<HTMLElement>('#itabag-grid-preview');
  const hintEl = mount.querySelector<HTMLElement>('#ib-orientation-hint');

  const updatePreview = () => {
    if (!previewEl) return;
    if (!selectedId || !hoverPos) {
      previewEl.innerHTML = '';
      return;
    }
    const item = mg.queue.find((q) => q.itemId === selectedId);
    if (!item) {
      previewEl.innerHTML = '';
      return;
    }
    const { w, h } = getItemDimensions(item, rotated);
    const fits = canPlaceItabagRect(mg.placed, mg.gridSize, hoverPos.r, hoverPos.c, w, h);
    const clampW = Math.min(w, mg.gridSize - hoverPos.c);
    const clampH = Math.min(h, mg.gridSize - hoverPos.r);
    previewEl.innerHTML = `
      <div class="itabag-preview-box ${fits ? 'is-valid' : 'is-conflict'}"
        style="grid-row:${hoverPos.r + 1} / span ${Math.max(1, clampH)}; grid-column:${hoverPos.c + 1} / span ${Math.max(1, clampW)}">
        <span>${fits ? `${w}×${h} 可放` : '💥 冲突/爆包'}</span>
      </div>
    `;
  };

  const toggleRotate = () => {
    rotated = !rotated;
    if (hintEl) hintEl.textContent = rotated ? '已旋转 90° · 点击格子放入' : '标准朝向 · 点击格子放入';
    updatePreview();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!mount.isConnected) {
      window.removeEventListener('keydown', onKeyDown);
      return;
    }
    if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      toggleRotate();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  mount.querySelector('#btn-ib-rotate')?.addEventListener('click', toggleRotate);
  mount.querySelector('#btn-ib-clear')?.addEventListener('click', () => {
    window.removeEventListener('keydown', onKeyDown);
    cb.onClearObstacle();
  });
  mount.querySelector('#btn-ib-zip')?.addEventListener('click', () => {
    window.removeEventListener('keydown', onKeyDown);
    cb.onZipLeave();
  });

  mount.querySelectorAll<HTMLButtonElement>('[data-ib-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedId = btn.dataset.ibItem ?? null;
      rotated = false;
      mount.querySelectorAll('.itabag-queue-item').forEach((n) => n.classList.remove('is-selected'));
      btn.classList.add('is-selected');
      updatePreview();
    });
  });

  const stage = mount.querySelector<HTMLElement>('#itabag-grid-stage');
  stage?.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    toggleRotate();
  });
  stage?.addEventListener('pointerleave', () => {
    hoverPos = null;
    updatePreview();
  });

  mount.querySelectorAll<HTMLButtonElement>('[data-ib-row]').forEach((cell) => {
    const r = Number(cell.dataset.ibRow);
    const c = Number(cell.dataset.ibCol);
    cell.addEventListener('pointerenter', () => {
      hoverPos = { r, c };
      updatePreview();
    });
    cell.addEventListener('click', () => {
      if (!selectedId) return;
      const item = mg.queue.find((q) => q.itemId === selectedId);
      if (!item) return;
      const { w, h } = getItemDimensions(item, rotated);
      const fits = canPlaceItabagRect(mg.placed, mg.gridSize, r, c, w, h);
      window.removeEventListener('keydown', onKeyDown);
      cb.onPlaceItem(selectedId, r, c, rotated, !fits);
    });
  });
}
