/**
 * 后台 6 格双端堆栈组件（顶部投入/解放/取回 · 底部埋入 · 满格顶出预览）
 */
import { isStatusCard } from '../game/backstage';
import type { BattleState, CardInstance } from '../game/battle-types';
import { type EvictionPreview, getBackstageTriggerPreview } from '../game/card-preview';
import { buildCardTooltipData } from './glossary';
import { escapeHtml, type TooltipController } from './tooltip';

export interface BackstageRenderOptions {
  evictionPreview: EvictionPreview | null;
  activeStepCardUid?: string;
  activeStepText?: string;
}

function getBackstageRoleTag(card: CardInstance): { label: string; cls: string } {
  if (isStatusCard(card)) {
    return card.color === 'purple'
      ? { label: `负面 ×${card.stacks}`, cls: 'tag-nervous' }
      : { label: `状态 ×${card.stacks}`, cls: 'tag-status' };
  }
  if (card.backstageSupport) {
    const label = card.counter !== undefined ? `后台支援 · 计数 ${card.counter}` : '后台支援 · 常驻';
    return { label, cls: 'tag-support' };
  }
  if (card.backstagePerform) return { label: '后台演出 · 演后回弃', cls: 'tag-perform' };
  return { label: '待命资源', cls: 'tag-idle' };
}

export function renderBackstagePanel(
  container: HTMLElement,
  state: BattleState,
  opts: BackstageRenderOptions,
  tooltip: TooltipController,
): void {
  const cap = state.backstageCapacity;
  const count = state.backstage.length;
  const evictedUid = opts.evictionPreview?.evicted.uid;

  const slotsHtml = Array.from({ length: cap }, (_, idx) => {
    const card = state.backstage[idx];
    const isTop = idx === 0;
    const isBottom = idx === cap - 1;
    const endLabel = isTop ? 'TOP 顶' : isBottom ? 'BOT 底' : `#${idx + 1}`;

    if (!card) {
      return `
        <div class="bs-slot is-empty" data-bs-index="${idx}">
          <span class="bs-idx">${endLabel}</span>
          <span class="bs-empty-text">空位</span>
        </div>
      `;
    }

    const tag = getBackstageRoleTag(card);
    const trigger = getBackstageTriggerPreview(state, card);
    const isEvicted = card.uid === evictedUid;
    const isPop = opts.activeStepCardUid === card.uid;

    return `
      <div
        class="bs-slot is-filled color-${card.color} ${trigger.willTrigger ? 'has-condition-glow' : ''} ${isEvicted ? 'is-evict-warning' : ''} ${isPop ? 'is-performing-pop' : ''}"
        data-bs-index="${idx}"
        data-bs-uid="${escapeHtml(card.uid)}"
      >
        <div class="bs-slot-row">
          <span class="bs-idx">${endLabel}</span>
          <strong class="bs-name">${escapeHtml(card.name)}</strong>
          <span class="bs-tag ${tag.cls}">${escapeHtml(tag.label)}</span>
        </div>
        ${isEvicted ? `<div class="bs-evict-banner">⚠ 将被顶出 → ${opts.evictionPreview?.destroysStatus ? '销毁' : '弃牌堆'}</div>` : ''}
        ${isPop && opts.activeStepText ? `<div class="step-float-pop">${escapeHtml(opts.activeStepText)}</div>` : ''}
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <div class="panel-header">
      <div>
        <h3>后台堆栈区</h3>
        <span class="panel-sub">顶部投入 / 解放 / 取回 · 底部埋入</span>
      </div>
      <div class="cap-pill ${count >= cap ? 'is-full' : ''}">${count} / ${cap} 格</div>
    </div>
    <div class="bs-direction-hint">▲ 顶部（优先解放 / 取回 · 先结算）</div>
    <div class="bs-stack">${slotsHtml}</div>
    <div class="bs-direction-hint">▼ 底部（默认 ${cap} 格硬上限 · 满格需先清理栈顶）</div>
  `;

  container.querySelectorAll<HTMLElement>('.bs-slot.is-filled').forEach((el) => {
    const uid = el.dataset.bsUid;
    const card = state.backstage.find((c) => c.uid === uid);
    if (!card) return;
    const payload = buildCardTooltipData(state, card, card.text, {
      eviction: card.uid === evictedUid ? opts.evictionPreview : null,
    });
    el.addEventListener('pointerenter', (e) => tooltip.show(payload, e.clientX, e.clientY));
    el.addEventListener('pointermove', (e) => tooltip.show(payload, e.clientX, e.clientY));
    el.addEventListener('pointerleave', () => tooltip.hide());
  });
}
