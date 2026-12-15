import { getStageHost } from './stage';
/**
 * 全局防遮挡悬浮提示窗（P2-5d 避让 + P3-11c 全局单例/断连自愈与切屏自动清理）
 */
import type { GlossaryEntry } from './glossary';
import { computeTooltipPosition, makeRect, type RectLike, type TooltipSide } from './layout-math';

export interface TooltipPayload {
  title: string;
  subtitle?: string;
  body: string;
  entries?: GlossaryEntry[];
}

export interface TooltipShowOptions {
  anchorEl?: HTMLElement | null;
  anchorRect?: RectLike;
  preferSide?: TooltipSide;
  padAnchorX?: number;
  padAnchorTop?: number;
}

const AVOID_SELECTORS = [
  '#step-action-banner:not(.hidden)',
  '[data-testid="step-cancel-btn"]',
  '[data-testid="in-place-confirm"]',
  '#toast-banner:not(.hidden)',
];

const activeTooltips = new Set<TooltipController>();
let sharedGlobalTooltip: TooltipController | null = null;

function collectVisibleAvoidRects(): RectLike[] {
  const rects: RectLike[] = [];
  for (const sel of AVOID_SELECTORS) {
    document.querySelectorAll<HTMLElement>(sel).forEach((node) => {
      const r = node.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) {
        rects.push({
          left: r.left - 4,
          top: r.top - 4,
          right: r.right + 4,
          bottom: r.bottom + 4,
          width: r.width + 8,
          height: r.height + 8,
        });
      }
    });
  }
  return rects;
}

function resolveAnchorRect(anchorX: number, anchorY: number, opts?: TooltipShowOptions): RectLike {
  if (opts?.anchorRect) return opts.anchorRect;
  if (opts?.anchorEl && opts.anchorEl.isConnected) {
    const r = opts.anchorEl.getBoundingClientRect();
    if (r.width > 1 && r.height > 1) {
      const px = opts.padAnchorX ?? 0;
      const pt = opts.padAnchorTop ?? 0;
      const left = r.left - px;
      const top = r.top - pt;
      const right = r.right + px;
      const bottom = r.bottom;
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    }
  }
  return makeRect(anchorX - 10, anchorY - 10, 20, 20);
}

export class TooltipController {
  private readonly el: HTMLElement;
  private suppressed = false;
  private visible = false;
  private anchorEl: HTMLElement | null = null;
  private watchTimer: number | null = null;
  private guardsAttached = false;

  constructor(host: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'floating-tooltip hidden';
    this.el.setAttribute('role', 'tooltip');
    host.appendChild(this.el);
    activeTooltips.add(this);
  }

  private readonly onWindowPointerMove = (ev: PointerEvent): void => {
    if (!this.visible) return;
    if (!this.anchorEl) return;
    if (!this.anchorEl.isConnected) {
      this.hide();
      return;
    }
    const target = ev.target;
    if (target instanceof Node && !this.anchorEl.contains(target)) {
      this.hide();
    }
  };

  private readonly onWindowDismiss = (): void => {
    if (this.visible) this.hide();
  };

  private readonly onWindowKeyDown = (ev: KeyboardEvent): void => {
    if (!this.visible) return;
    if (ev.key === 'Escape' || ev.key === ' ' || (this.anchorEl && !this.anchorEl.isConnected)) {
      this.hide();
    }
  };

  private attachGuards(): void {
    if (this.guardsAttached) return;
    this.guardsAttached = true;
    window.addEventListener('pointermove', this.onWindowPointerMove, true);
    window.addEventListener('pointerdown', this.onWindowDismiss, true);
    window.addEventListener('wheel', this.onWindowDismiss, true);
    window.addEventListener('blur', this.onWindowDismiss);
    window.addEventListener('keydown', this.onWindowKeyDown, true);
    this.watchTimer = window.setInterval(() => {
      if (!this.visible) return;
      if (this.anchorEl && (!this.anchorEl.isConnected || this.anchorEl.getClientRects().length === 0)) {
        this.hide();
      }
    }, 120);
  }

  private detachGuards(): void {
    if (!this.guardsAttached) return;
    this.guardsAttached = false;
    window.removeEventListener('pointermove', this.onWindowPointerMove, true);
    window.removeEventListener('pointerdown', this.onWindowDismiss, true);
    window.removeEventListener('wheel', this.onWindowDismiss, true);
    window.removeEventListener('blur', this.onWindowDismiss);
    window.removeEventListener('keydown', this.onWindowKeyDown, true);
    if (this.watchTimer !== null) {
      window.clearInterval(this.watchTimer);
      this.watchTimer = null;
    }
  }

  setSuppressed(flag: boolean): void {
    this.suppressed = flag;
    if (flag) this.hide();
  }

  show(payload: TooltipPayload, anchorX: number, anchorY: number, opts?: TooltipShowOptions): void {
    if (this.suppressed) return;
    if (opts?.anchorEl && !opts.anchorEl.isConnected) {
      this.hide();
      return;
    }
    const entriesHtml = (payload.entries ?? [])
      .map(
        (e) => `
        <div class="tt-entry">
          <div class="tt-term">${escapeHtml(e.term)}</div>
          <div class="tt-desc">${escapeHtml(e.desc)}</div>
        </div>`,
      )
      .join('');

    this.el.innerHTML = `
      <div class="tt-head">
        <strong>${escapeHtml(payload.title)}</strong>
        ${payload.subtitle ? `<span class="tt-sub">${escapeHtml(payload.subtitle)}</span>` : ''}
      </div>
      <div class="tt-body">${escapeHtml(payload.body)}</div>
      ${entriesHtml ? `<div class="tt-entries">${entriesHtml}</div>` : ''}
    `;
    this.el.classList.remove('hidden');
    this.visible = true;
    this.anchorEl = opts?.anchorEl ?? null;
    this.attachGuards();

    const rect = this.el.getBoundingClientRect();
    const anchorRect = resolveAnchorRect(anchorX, anchorY, opts);
    const avoidRects = collectVisibleAvoidRects();
    const pos = computeTooltipPosition({
      tipWidth: rect.width,
      tipHeight: rect.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      anchorRect,
      avoidRects,
      preferSide: opts?.preferSide ?? 'right',
    });

    this.el.dataset.side = pos.side;
    this.el.style.left = `${pos.left}px`;
    this.el.style.top = `${pos.top}px`;
  }

  hide(): void {
    this.visible = false;
    this.anchorEl = null;
    this.detachGuards();
    this.el.classList.add('hidden');
  }

  destroy(): void {
    this.hide();
    activeTooltips.delete(this);
    if (sharedGlobalTooltip === this) sharedGlobalTooltip = null;
    this.el.remove();
  }
}

/** 全局唯一共享悬浮窗实例（防止多场战斗在 document.body 堆积僵尸节点） */
export function getSharedTooltip(): TooltipController {
  if (!sharedGlobalTooltip || !document.body.contains(sharedGlobalTooltip['el'])) {
    sharedGlobalTooltip?.destroy();
    sharedGlobalTooltip = new TooltipController(getStageHost());
  }
  return sharedGlobalTooltip;
}

/** 强制隐藏并复位所有活跃悬浮窗（切屏、进入奖励、退回主界面时兜底调用） */
export function hideAllTooltips(): void {
  for (const tip of activeTooltips) {
    tip.setSuppressed(false);
    tip.hide();
  }
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
