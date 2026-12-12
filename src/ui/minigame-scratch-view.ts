/**
 * V6.2 独立互动小游戏 2：便利店唱片刮刮乐（3×3 银漆刮卡弹窗视图）
 * 支持点击单格或按住鼠标扫过涂层刮开；刮出第 2 个盗版噪点整张作废。
 */
import type { EventMinigameState, ScratchTileKind } from '../game/run-types';
import { escapeHtml } from './card-meta';
import { playMinigameSfx } from './minigame-audio';

export type ScratchMgState = Extract<EventMinigameState, { kind: 'scratch' }>;

const SCRATCH_META: Readonly<Record<ScratchTileKind, { icon: string; label: string; cls: string }>> = {
  gold_20: { icon: '🪙', label: '+20 金币', cls: 'is-good' },
  gold_30: { icon: '💎', label: '+30 金币', cls: 'is-good' },
  craft_foil: { icon: '✨', label: '闪膜工艺', cls: 'is-good is-rare' },
  pack_common: { icon: '📦', label: '普通混搭包', cls: 'is-good' },
  pack_select: { icon: '🌟', label: '精选混搭包', cls: 'is-good is-rare' },
  noise: { icon: '📻', label: '盗版噪点', cls: 'is-noise' },
};

export function renderScratchModalBodyHtml(mg: ScratchMgState, resolved: boolean): string {
  const goodCount = mg.tiles.filter((t, i) => mg.scratched[i] && t !== 'noise').length;
  const locked = resolved || mg.busted || mg.cashedOut;

  const cellsHtml = mg.tiles
    .map((tile, idx) => {
      const open = Boolean(mg.scratched[idx]);
      const meta = SCRATCH_META[tile] ?? SCRATCH_META.noise;
      return `
        <button
          type="button"
          class="mg-scratch-cell ${open ? `is-revealed ${meta.cls}` : 'is-foil'}"
          data-scratch-idx="${idx}"
          data-testid="mg-scratch-cell-${idx}"
          ${open || locked ? 'disabled' : ''}
        >
          ${
            open
              ? `<span class="mg-scratch-icon">${meta.icon}</span><strong>${escapeHtml(meta.label)}</strong>`
              : `<span class="mg-scratch-mark">💿</span><strong>刮开银漆</strong>`
          }
        </button>
      `;
    })
    .join('');

  return `
    <div class="mg-panel mg-scratch-ticket" data-testid="mg-scratch-panel">
      <div class="mg-ticket-receipt-head">
        <span>CONVENIENCE STORE // VINYL SCRATCH #774</span>
        <span>点击或按住划过刮开涂层</span>
      </div>
      <div class="mg-status-row">
        <span>已刮出奖品：<strong>${goodCount} / 6</strong></span>
        <span class="${mg.noiseHits > 0 ? 'is-warn' : ''}">盗版噪点：<strong>${mg.noiseHits} / 2</strong>（第 2 个作废）</span>
      </div>
      <div class="mg-scratch-grid" id="mg-scratch-grid">${cellsHtml}</div>
      ${
        !locked
          ? `<div class="mg-actions">
               <button type="button" class="shell-btn shell-btn-primary mg-cta-lg" id="btn-mg-scratch-cashout" data-testid="btn-mg-scratch-cashout">
                 ${goodCount > 0 ? `🎟️ 见好就收 · 兑奖带走 ${goodCount} 份战利品` : '不刮了 · 离开柜台（+0 金）'}
               </button>
             </div>`
          : ''
      }
    </div>
  `;
}

export function bindScratchModalEvents(
  mount: HTMLElement,
  mg: ScratchMgState,
  onScratchTile: (index: number) => void,
  onCashOut: () => void,
): () => void {
  let dragging = false;
  const triggerScratch = (idx: number) => {
    if (Number.isNaN(idx) || mg.scratched[idx]) return;
    const tile = mg.tiles[idx];
    if (tile === 'noise') {
      playMinigameSfx(mg.noiseHits + 1 >= 2 ? 'scratch_bust' : 'rhythm_miss');
    } else {
      playMinigameSfx('scratch_good');
    }
    onScratchTile(idx);
  };

  const onPointerUp = () => { dragging = false; };
  window.addEventListener('pointerup', onPointerUp);

  mount.querySelectorAll<HTMLButtonElement>('[data-scratch-idx]').forEach((btn) => {
    const idx = Number(btn.dataset.scratchIdx);
    btn.addEventListener('pointerdown', () => {
      dragging = true;
      playMinigameSfx('scratch_foil');
    });
    btn.addEventListener('pointerenter', () => {
      if (dragging && !btn.disabled) triggerScratch(idx);
    });
    btn.addEventListener('click', () => triggerScratch(idx));
  });

  mount.querySelector('#btn-mg-scratch-cashout')?.addEventListener('click', () => onCashOut());
  return () => window.removeEventListener('pointerup', onPointerUp);
}
