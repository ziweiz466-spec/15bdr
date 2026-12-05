/**
 * 全局防遮挡悬浮提示窗（P2-5d：锚点矩形避让 + 保护区避让 + 拖拽自动隐藏）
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
  '.skill-dialog.open',
  '#toast-banner:not(.hidden)',
];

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

  constructor(host: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'floating-tooltip hidden';
    this.el.setAttribute('role', 'tooltip');
    host.appendChild(this.el);
  }

  setSuppressed(flag: boolean): void {
    this.suppressed = flag;
    if (flag) this.hide();
  }

  show(payload: TooltipPayload, anchorX: number, anchorY: number, opts?: TooltipShowOptions): void {
    if (this.suppressed) return;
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
    this.el.classList.add('hidden');
  }
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
