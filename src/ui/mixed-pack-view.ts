/**
 * V5.2/UI-3 1+3 混搭包 & 商店角色卡包开包舞台视图
 * - 阶段 1：新版铝箔/珠光封包（按住虚线往右划或点击虚线撕开 + 锯齿帽飞离爆光）；
 * - 阶段 2：卡背逐张 3D 翻开（角色磁带背/普通黑胶背）+ 角色绑定招牌卡倾斜滑出 + 单向回收；
 * - 满 5 人新角色自动拉起独立顶层替换弹窗。
 */
import {
  CARD_BY_ID,
  getMemberBaseScore,
  getMemberBoundCardId,
  getMemberPassive,
  MEMBER_BY_ID,
} from '../content/catalog';
import { MIXED_PACK_TIER_META, previewMixedPack } from '../game/mixed-pack';
import type { CharPackPityState, MixedPackPayload, MixedPackTier, RunMemberState } from '../game/run-types';
import { renderMemberStarsText } from './battle-art';
import {
  bindUnifiedCardTooltips,
  getSharedCardTooltip,
  hideSharedCardTooltip,
  toReadonlyCardInstance,
} from './card-renderer';
import { closeCharReplaceModal, openCharReplaceModal } from './char-replace-modal';
import { bindCassetteGlare } from './member-card-renderer';
import { type PackGrade, playPackCardFlipSfx, playPackClaimSfx, playPackTearSfx } from './pack-audio';
import { bindPackTearEvents, type PackCoverTier, renderPackCoverHtml } from './pack-cover-renderer';
import {
  formatMixedConfirmLabel,
  type PackRevealLocalState,
  renderRevealSlotHtml,
} from './pack-reveal-cards';
import { escapeHtml } from './tooltip';

export interface MixedPackStageCallbacks {
  onOpenPack?: () => void;
  onRecycleSlot: (slotIndex: number) => void;
  onConfirmPack: (replaceSlotIndex?: number) => void;
  onAbandonPack?: () => void;
  onClose?: () => void;
}

const pendingMixedRevealKeys = new Set<string>();
const packFlipStates = new Map<string, PackRevealLocalState>();

function getRevealKey(pack: MixedPackPayload, prefix: string): string {
  const sig = pack.slots.map((s) => (s.kind === 'member' ? `m:${s.memberDefId}` : `c:${s.cardId}`)).join(',');
  return `mixed:${prefix}:${pack.tier}:${sig}`;
}

export function markMixedPackPendingReveal(pack: MixedPackPayload, prefix: string): void {
  const key = getRevealKey(pack, prefix);
  pendingMixedRevealKeys.add(key);
  packFlipStates.delete(key);
}

function getOrInitFlipState(pack: MixedPackPayload, revealKey: string): PackRevealLocalState {
  const existing = packFlipStates.get(revealKey);
  if (existing) return existing;
  const fresh = pendingMixedRevealKeys.has(revealKey);
  const state: PackRevealLocalState = {
    flipped: fresh ? new Set<number>() : new Set(pack.slots.map((s) => s.slotIndex)),
    exclusiveOut: fresh
      ? new Set<number>()
      : new Set(pack.slots.filter((s) => s.kind === 'member').map((s) => s.slotIndex)),
    dealtOnce: !fresh,
  };
  packFlipStates.set(revealKey, state);
  return state;
}

function mapToCoverTier(tier: MixedPackTier): PackCoverTier {
  if (tier === 'select') return 'gold';
  if (tier === 'master') return 'blackgold';
  if (tier === 'character') return 'character';
  return 'silver';
}

function resolveGrade(pack: MixedPackPayload): PackGrade {
  if (pack.tier === 'master') return 'super';
  if (pack.slots.some((s) => s.kind === 'member' && (s.rarity === 'SSR' || s.rarity === 'UR'))) return 'super';
  if (pack.tier === 'select' || pack.tier === 'character' || pack.slots.some((s) => s.kind === 'member' && s.rarity === 'SR')) return 'high';
  return 'normal';
}

export function renderMixedPackStageHtml(
  pack: MixedPackPayload,
  currentMembers: readonly RunMemberState[],
  ownedRelics: readonly string[],
  opts?: { testPrefix?: string; pity?: CharPackPityState; title?: string; closeLabel?: string },
): string {
  const prefix = opts?.testPrefix ?? 'mixed-pack';
  const meta = MIXED_PACK_TIER_META[pack.tier];
  const revealKey = getRevealKey(pack, prefix);
  const freshReveal = pack.opened && !pack.resolved && pendingMixedRevealKeys.has(revealKey);
  const preview = previewMixedPack({ members: [...currentMembers], relicIds: [...ownedRelics] }, pack);
  const isSingleCharPack = pack.tier === 'character' && pack.slots.length === 1;

  const sealedHtml = `
    <div class="pack-stage-sealed-wrap">
      ${renderPackCoverHtml({
        tier: mapToCoverTier(pack.tier),
        openAttr: 'data-mp-open',
        testId: `${prefix}-open-btn`,
        countText: `0${pack.slots.length} ${pack.tier === 'character' ? 'UNIT' : 'CARDS'}`,
      })}
      <p class="mp-sealed-tip">按住顶部虚线往右划（或点击卡包）撕开 · ${escapeHtml(meta.desc)}</p>
    </div>
  `;

  const flipState = getOrInitFlipState(pack, revealKey);
  const flippedCount = pack.slots.filter((s) => flipState.flipped.has(s.slotIndex)).length;
  const allFlipped = flippedCount >= pack.slots.length;
  const pityHint = opts?.pity
    ? `<span class="mp-pity-chip">SR+ 保底 ${Math.min(5, opts.pity.packsSinceSrPlus)}/5 · SSR 软保底 ${opts.pity.packsSinceSsrPlus >= 6 ? `+${(opts.pity.packsSinceSsrPlus - 5) * 8}%` : `${opts.pity.packsSinceSsrPlus}/6`}</span>`
    : '';
  const confirmLabel = formatMixedConfirmLabel(preview);

  const openedHtml = `
    <div class="pack-stage-body mp-stage-body ${freshReveal ? 'is-fresh-reveal' : ''}">
      <div class="mp-top-meta">
        <span class="d031-tag is-acid" data-mp-flip-status>点击卡背逐张翻开（${flippedCount}/${pack.slots.length}）· 默认全收，可单向回收</span>
        <div class="mp-top-actions">
          ${pityHint}
          ${!allFlipped ? `<button type="button" class="shell-btn shell-btn-secondary mp-flip-all-btn" data-mp-flip-all>✨ 一键全部翻开</button>` : ''}
        </div>
      </div>
      <div class="mp-slots-grid slots-${pack.slots.length}" data-testid="${prefix}-slots-grid">
        ${pack.slots.map((slot, idx) => renderRevealSlotHtml(slot, idx, pack, currentMembers, ownedRelics, prefix, flipState)).join('')}
      </div>
      <div class="mp-footer">
        ${
          allFlipped
            ? `<button type="button" class="shell-btn shell-btn-primary mp-confirm-btn" data-mp-confirm data-testid="${prefix}-confirm-btn">${escapeHtml(confirmLabel)}</button>`
            : `<button type="button" class="shell-btn shell-btn-primary mp-confirm-btn" data-mp-flip-all data-testid="${prefix}-confirm-btn">✨ 全部翻开 (${flippedCount}/${pack.slots.length})</button>`
        }
        ${
          !preview.allRecycled
            ? `<button type="button" class="shell-btn shell-btn-ghost" data-mp-abandon data-testid="${prefix}-abandon-btn">一键全回收</button>`
            : ''
        }
      </div>
    </div>
  `;

  return `
    <div class="pack-stage-overlay" data-testid="${prefix}-stage-modal">
      <div class="pack-stage-shell mp-stage-shell ${!pack.opened ? 'is-sealed-mode' : isSingleCharPack ? 'is-char-single' : ''}" data-pack-stage-key="${escapeHtml(revealKey)}">
        <div class="pack-stage-head">
          <h3 class="pack-stage-title">${pack.tier === 'character' ? '🎤' : '🎁'} ${escapeHtml(opts?.title ?? meta.name)}</h3>
          ${opts?.closeLabel ? `<button type="button" class="shell-btn shell-btn-ghost" data-pack-stage-close>${escapeHtml(opts.closeLabel)}</button>` : ''}
        </div>
        ${pack.opened ? openedHtml : sealedHtml}
      </div>
    </div>
  `;
}

export function bindMixedPackStageEvents(
  host: HTMLElement,
  pack: MixedPackPayload,
  currentMembers: readonly RunMemberState[],
  cb: MixedPackStageCallbacks,
  opts?: { testPrefix?: string },
): void {
  const prefix = opts?.testPrefix ?? 'mixed-pack';
  const revealKey = getRevealKey(pack, prefix);
  const flipState = getOrInitFlipState(pack, revealKey);

  if (pack.opened && !pack.resolved) {
    pendingMixedRevealKeys.delete(revealKey);
    flipState.dealtOnce = true;
  }

  bindPackTearEvents(host, () => {
    markMixedPackPendingReveal(pack, prefix);
    playPackTearSfx(resolveGrade(pack));
    window.setTimeout(() => cb.onOpenPack?.(), 520);
  });

  bindCassetteGlare(host, '.mp-member-cassette');
  const tooltip = getSharedCardTooltip();
  bindUnifiedCardTooltips(host, (el) => {
    const id = el.dataset.cardId;
    return id ? toReadonlyCardInstance({ uid: `mp_${id}`, defId: id, craft: el.dataset.cardCraft }) : null;
  });

  host.querySelectorAll<HTMLElement>('[data-mp-member-tip]').forEach((el) => {
    const def = MEMBER_BY_ID.get(el.dataset.mpMemberTip ?? '');
    if (!def) return;
    const star = currentMembers.find((m) => m.defId === def.id)?.star ?? 1;
    const passive = getMemberPassive(def, star);
    const sig = CARD_BY_ID.get(getMemberBoundCardId(def, star));
    el.addEventListener('pointerenter', (e) => {
      tooltip.show(
        {
          title: `${def.name} (${def.rarity} · ${renderMemberStarsText(star, def.rarity)})`,
          subtitle: `基础能力 ${getMemberBaseScore(def, 1)} · ${passive.title}`,
          body: `${passive.desc}${sig ? `\n绑定牌：《${sig.name}》${sig.text}` : ''}`,
        },
        e.clientX,
        e.clientY,
        { anchorEl: el, preferSide: 'top', padAnchorX: 8 },
      );
    });
    el.addEventListener('pointerleave', () => tooltip.hide());
  });

  const handleConfirm = () => {
    hideSharedCardTooltip();
    const preview = previewMixedPack({ members: [...currentMembers] }, pack);
    if (preview.needsReplacement && preview.pendingMemberDefId) {
      openCharReplaceModal({
        incomingMemberId: preview.pendingMemberDefId,
        currentMembers,
        testPrefix: prefix,
        onConfirmReplace: (replaceSlot) => {
          playPackClaimSfx();
          packFlipStates.delete(revealKey);
          cb.onConfirmPack(replaceSlot);
        },
      });
      return;
    }
    playPackClaimSfx();
    packFlipStates.delete(revealKey);
    cb.onConfirmPack();
  };

  const syncAfterFlip = () => {
    const flippedCount = pack.slots.filter((s) => flipState.flipped.has(s.slotIndex)).length;
    const statusEl = host.querySelector('[data-mp-flip-status]');
    if (statusEl) statusEl.textContent = `点击卡背逐张翻开（${flippedCount}/${pack.slots.length}）· 默认全收，可单向回收`;
    if (flippedCount >= pack.slots.length) {
      const confirmLabel = formatMixedConfirmLabel(previewMixedPack({ members: [...currentMembers] }, pack));
      const footerBtn = host.querySelector<HTMLButtonElement>('.mp-confirm-btn');
      if (footerBtn && footerBtn.hasAttribute('data-mp-flip-all')) {
        footerBtn.removeAttribute('data-mp-flip-all');
        footerBtn.setAttribute('data-mp-confirm', '');
        footerBtn.textContent = confirmLabel;
        footerBtn.addEventListener('click', handleConfirm);
      }
      host.querySelector('.mp-flip-all-btn')?.remove();
    }
  };

  const flipSlot = (slotIndex: number, delaySec = 0) => {
    if (flipState.flipped.has(slotIndex)) return;
    flipState.flipped.add(slotIndex);
    const slot = pack.slots.find((s) => s.slotIndex === slotIndex);
    host.querySelector<HTMLElement>(`[data-mp-slot="${slotIndex}"]`)?.classList.add('is-flipped');
    const hl =
      slot?.kind === 'member'
        ? slot.rarity === 'SSR' || slot.rarity === 'UR' ? 'super' : slot.rarity === 'SR' ? 'high' : 'none'
        : slot && (CARD_BY_ID.get(slot.cardId)?.rarity === 'rare' || slot.craft) ? 'high' : 'none';
    playPackCardFlipSfx(slotIndex, hl, delaySec);
    if (slot?.kind === 'member') {
      window.setTimeout(() => {
        flipState.exclusiveOut.add(slotIndex);
        host.querySelector(`[data-mp-slot="${slotIndex}"]`)?.classList.add('is-exclusive-out');
      }, 420);
    }
    syncAfterFlip();
  };

  host.querySelectorAll<HTMLElement>('[data-mp-flip]').forEach((box) => {
    box.addEventListener('click', () => {
      const idx = Number(box.dataset.mpFlip);
      if (!Number.isNaN(idx)) flipSlot(idx);
    });
  });

  host.querySelectorAll<HTMLButtonElement>('[data-mp-flip-all]').forEach((btn) => {
    btn.addEventListener('click', () => {
      pack.slots.forEach((slot, i) => {
        if (!flipState.flipped.has(slot.slotIndex)) {
          window.setTimeout(() => flipSlot(slot.slotIndex, 0.02), i * 110);
        }
      });
    });
  });

  host.querySelectorAll<HTMLButtonElement>('[data-mp-recycle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hideSharedCardTooltip();
      const idx = Number(btn.dataset.mpRecycle);
      if (!Number.isNaN(idx)) cb.onRecycleSlot(idx);
    });
  });

  host.querySelector('[data-mp-confirm]')?.addEventListener('click', handleConfirm);
  host.querySelector('[data-mp-abandon]')?.addEventListener('click', () => {
    closeCharReplaceModal();
    hideSharedCardTooltip();
    playPackClaimSfx();
    packFlipStates.delete(revealKey);
    cb.onAbandonPack?.();
  });
  host.querySelector('[data-pack-stage-close]')?.addEventListener('click', () => {
    closeCharReplaceModal();
    hideSharedCardTooltip();
    cb.onClose?.();
  });
}
