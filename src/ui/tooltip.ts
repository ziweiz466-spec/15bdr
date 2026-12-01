/**
 * 全局防遮挡悬浮提示窗（拖拽时立即隐藏，自动避开屏幕边缘）
 */
import type { GlossaryEntry } from './glossary';

export interface TooltipPayload {
  title: string;
  subtitle?: string;
  body: string;
  entries?: GlossaryEntry[];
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

  show(payload: TooltipPayload, anchorX: number, anchorY: number): void {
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

    const pad = 16;
    const rect = this.el.getBoundingClientRect();
    let left = anchorX + 18;
    let top = anchorY - rect.height - 14;
    if (left + rect.width + pad > window.innerWidth) {
      left = Math.max(pad, anchorX - rect.width - 18);
    }
    if (top < pad) {
      top = Math.min(window.innerHeight - rect.height - pad, anchorY + 22);
    }
    this.el.style.left = `${Math.round(left)}px`;
    this.el.style.top = `${Math.round(top)}px`;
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
