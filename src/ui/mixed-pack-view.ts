/**
 * V5.2 1+3 混搭包 & 商店角色卡包开包舞台视图（D-037 #1/#2 & D-038 #3/#4）
 * - 适配 1+3（含盲盒指南 1+4）与 1 枚角色卡包，拆包后全部默认收入；
 * - 每张下方单枚「♻ 回收 +X金」按钮：点击即刻灰化、盖「已回收」斜章、移除按钮且绝无反悔；
 * - 3★ 同名角色高亮「3★ 重复：永久能力 +4」；满 5 人新角色自动拉起独立顶层替换弹窗。
 */
import {
  CARD_BY_ID,
  getMemberBaseScore,
  getMemberBoundCardId,
  getMemberPassive,
  MEMBER_BY_ID,
} from '../content/catalog';
import { getRequiredPointsForNextStar } from '../game/member-roster';
import {
  getSlotRecycleGold,
  inspectMixedPackSlot,
  MIXED_PACK_TIER_META,
  previewMixedPack,
} from '../game/mixed-pack';
import type { CharPackPityState, MixedPackPayload, MixedPackSlot, RunMemberState } from '../game/run-types';
import { getMemberThemeColor, renderMemberPortraitHtml, renderMemberStarsText } from './battle-art';
import {
  bindUnifiedCardTooltips,
  getSharedCardTooltip,
  hideSharedCardTooltip,
  renderUnifiedCardHtml,
  toReadonlyCardInstance,
} from './card-renderer';
import { closeCharReplaceModal, openCharReplaceModal } from './char-replace-modal';
import { type PackGrade, playPackCardFlipSfx, playPackClaimSfx, playPackTearSfx } from './pack-audio';
import { escapeHtml } from './tooltip';

export interface MixedPackStageCallbacks {
  onOpenPack?: () => void;
  onRecycleSlot: (slotIndex: number) => void;
  onConfirmPack: (replaceSlotIndex?: number) => void;
  onAbandonPack?: () => void;
  onClose?: () => void;
}

const pendingMixedRevealKeys = new Set<string>();

function getRevealKey(pack: MixedPackPayload, prefix: string): string {
  const sig = pack.slots.map((s) => (s.kind === 'member' ? `m:${s.memberDefId}` : `c:${s.cardId}`)).join(',');
  return `mixed:${prefix}:${pack.tier}:${sig}`;
}

export function markMixedPackPendingReveal(pack: MixedPackPayload, prefix: string): void {
  pendingMixedRevealKeys.add(getRevealKey(pack, prefix));
}

function resolveGrade(pack: MixedPackPayload): PackGrade {
  if (pack.tier === 'master') return 'super';
  if (pack.slots.some((s) => s.kind === 'member' && (s.rarity === 'SSR' || s.rarity === 'UR'))) return 'super';
  if (pack.tier === 'select' || pack.tier === 'character' || pack.slots.some((s) => s.kind === 'member' && s.rarity === 'SR')) return 'high';
  return 'normal';
}

function renderMixedMemberSlot(
  slot: Extract<MixedPackSlot, { kind: 'member' }>,
  currentMembers: readonly RunMemberState[],
  ownedRelics: readonly string[],
  pack: MixedPackPayload,
  prefix: string,
): string {
  const def = MEMBER_BY_ID.get(slot.memberDefId);
  if (!def) return '';
  const check = inspectMixedPackSlot({ members: [...currentMembers], relicIds: [...ownedRelics] }, pack, slot.slotIndex);
  const recycled = check.state === 'recycled';
  const recycleGold = getSlotRecycleGold(slot, ownedRelics);
  const existing = currentMembers.find((m) => m.defId === slot.memberDefId);
  const color = getMemberThemeColor(def.id);
  const starShown = existing?.star ?? 1;
  const baseScore = getMemberBaseScore(def, 1);
  const isMaxStarDup = !recycled && Boolean(existing && def.rarity !== 'N' && existing.star >= 3);

  let badge = '<span class="mp-slot-pill is-kept">✓ 默认收入</span>';
  if (recycled) {
    badge = '<span class="mp-slot-pill is-locked">已回收</span>';
  } else if (isMaxStarDup) {
    badge = '<span class="mp-slot-pill is-max-star">⚡ 3★ 重复：永久能力 +4</span>';
  } else if (existing && def.rarity !== 'N') {
    const need = getRequiredPointsForNextStar(existing.star);
    badge =
      existing.starPoints + 1 >= need
        ? `<span class="mp-slot-pill is-promote">同名突破 ${existing.star + 1}★!</span>`
        : `<span class="mp-slot-pill is-star">同名升星 +1 (${existing.starPoints + 1}/${need})</span>`;
  } else if (existing && def.rarity === 'N') {
    badge = `<span class="mp-slot-pill is-locked">已在队 · 回收 +${recycleGold}金</span>`;
  } else if (currentMembers.length >= 5) {
    badge = '<span class="mp-slot-pill is-star">✓ 收入 · 确认时替换队友</span>';
  }

  return `
    <article class="mp-slot mp-slot-member rarity-${def.rarity} ${recycled ? 'is-recycled' : 'is-kept'} ${isMaxStarDup ? 'is-max-star-dup' : ''}"
      data-mp-slot="${slot.slotIndex}" data-mp-member-tip="${escapeHtml(def.id)}"
      data-testid="${prefix}-slot-${slot.slotIndex}" style="--m-color:${color}">
      <div class="mp-kind-head">
        <span class="mp-kind-tag is-member">🎤 乐手</span>
        <span class="cp-rarity-tag rarity-${def.rarity}" style="position:static">${def.rarity}${def.rarity === 'N' ? '' : ` ${renderMemberStarsText(starShown, def.rarity)}`}</span>
      </div>
      <div class="mp-member-portrait">
        ${renderMemberPortraitHtml(def.id, def.name)}
        <span class="mp-member-score">${baseScore}</span>
      </div>
      <div class="mp-member-info">
        <strong>${escapeHtml(def.name)}</strong>
        ${badge}
      </div>
      ${
        recycled
          ? `<span class="sold-stamp mp-recycled-stamp">已回收</span><div class="mp-recycled-foot">♻ 已回收 +${recycleGold} 金</div>`
          : `<button type="button" class="shell-btn shell-btn-ghost mp-recycle-btn" data-mp-recycle="${slot.slotIndex}" data-testid="${prefix}-recycle-${slot.slotIndex}">♻ 回收 +${recycleGold}金</button>`
      }
    </article>
  `;
}

function renderMixedCardSlot(
  slot: Extract<MixedPackSlot, { kind: 'card' }>,
  ownedRelics: readonly string[],
  prefix: string,
): string {
  const def = CARD_BY_ID.get(slot.cardId);
  if (!def) return '';
  const recycled = (slot.state ?? 'kept') === 'recycled';
  const recycleGold = getSlotRecycleGold(slot, ownedRelics);
  const hasBeam = !recycled && (def.rarity === 'rare' || Boolean(slot.craft));
  const cardHtml = renderUnifiedCardHtml(
    { uid: `mp_${slot.slotIndex}_${def.id}`, defId: def.id, craft: slot.craft },
    {
      variant: 'display',
      extraClasses: ['mp-card-face'],
      attrs: {
        'data-card-id': def.id,
        ...(slot.craft ? { 'data-card-craft': slot.craft } : {}),
      },
    },
  );
  return `
    <article class="mp-slot mp-slot-card ${hasBeam ? 'has-rare-beam' : ''} ${recycled ? 'is-recycled' : 'is-kept'}"
      data-mp-slot="${slot.slotIndex}" data-testid="${prefix}-slot-${slot.slotIndex}">
      <div class="mp-kind-head">
        <span class="mp-kind-tag is-card">${recycled ? '🃏 卡牌' : '✓ 收入'}</span>
        <span class="mp-rarity-chip r-${def.rarity}">${def.rarity === 'rare' ? '稀有' : def.rarity === 'uncommon' ? '进阶' : '普通'}</span>
      </div>
      <div class="mp-card-body">${cardHtml}</div>
      ${
        recycled
          ? `<span class="sold-stamp mp-recycled-stamp">已回收</span><div class="mp-recycled-foot">♻ 已回收 +${recycleGold} 金</div>`
          : `<button type="button" class="shell-btn shell-btn-ghost mp-recycle-btn" data-mp-recycle="${slot.slotIndex}" data-testid="${prefix}-recycle-${slot.slotIndex}">♻ 回收 +${recycleGold}金</button>`
      }
    </article>
  `;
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
      <div class="pack-stage-burst" aria-hidden="true"></div>
      <button type="button" class="tcg-pack-sealed tier-${pack.tier} mp-sealed-btn" data-mp-open data-testid="${prefix}-open-btn">
        <span class="tcg-pack-foil-strip">${escapeHtml(meta.english)}</span>
        <span class="tcg-pack-emblem">${pack.tier === 'master' ? '👑' : pack.tier === 'select' ? '⚡' : pack.tier === 'character' ? '🎤' : '🎸'}</span>
        <strong class="tcg-pack-title">${escapeHtml(meta.name)}</strong>
        <span class="tcg-pack-desc">${escapeHtml(meta.desc)}</span>
        <span class="tcg-pack-cta">点击撕开</span>
      </button>
    </div>
  `;

  const pityHint = opts?.pity
    ? `<span class="mp-pity-chip">SR+ 保底 ${Math.min(5, opts.pity.packsSinceSrPlus)}/5 · SSR 软保底 ${opts.pity.packsSinceSsrPlus >= 6 ? `+${(opts.pity.packsSinceSsrPlus - 5) * 8}%` : `${opts.pity.packsSinceSsrPlus}/6`}</span>`
    : '';

  const totalGoldPreview = preview.slotRecycleGold + preview.abandonBonusGold;
  const keptTotal = preview.keptCardCount + (preview.keptMemberDefId ? 1 : 0);
  const confirmLabel = preview.needsReplacement
    ? totalGoldPreview > 0
      ? `选择替换队友并领取（回收 +${totalGoldPreview} 金）`
      : '选择替换队友并领取'
    : preview.allRecycled
      ? `确认结算（回收 +${totalGoldPreview} 金）`
      : totalGoldPreview > 0
        ? `确认领取（收 ${keptTotal} 项 · 回收 +${totalGoldPreview} 金）`
        : '确认全部领取';

  const openedHtml = `
    <div class="pack-stage-body mp-stage-body ${freshReveal ? 'is-fresh-reveal' : ''}">
      <div class="mp-top-meta">
        <span class="d031-tag is-acid">默认全收 · 点下方按钮单向回收（不可撤销）</span>
        ${pityHint}
      </div>
      <div class="mp-slots-grid slots-${pack.slots.length}" data-testid="${prefix}-slots-grid">
        ${pack.slots
          .map((slot) =>
            slot.kind === 'member'
              ? renderMixedMemberSlot(slot, currentMembers, ownedRelics, pack, prefix)
              : renderMixedCardSlot(slot, ownedRelics, prefix),
          )
          .join('')}
      </div>
      <div class="mp-footer">
        <button type="button" class="shell-btn shell-btn-primary mp-confirm-btn" data-mp-confirm data-testid="${prefix}-confirm-btn">
          ${escapeHtml(confirmLabel)}
        </button>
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
          ${
            opts?.closeLabel
              ? `<button type="button" class="shell-btn shell-btn-ghost" data-pack-stage-close>${escapeHtml(opts.closeLabel)}</button>`
              : ''
          }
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

  if (pack.opened && !pack.resolved && pendingMixedRevealKeys.has(revealKey)) {
    pendingMixedRevealKeys.delete(revealKey);
    pack.slots.forEach((slot, i) => {
      const hl =
        slot.kind === 'member'
          ? slot.rarity === 'SSR' || slot.rarity === 'UR' ? 'super' : slot.rarity === 'SR' ? 'high' : 'none'
          : CARD_BY_ID.get(slot.cardId)?.rarity === 'rare' || slot.craft ? 'high' : 'none';
      playPackCardFlipSfx(i, hl, 0.04 + i * 0.1);
    });
  }

  host.querySelector('[data-mp-open]')?.addEventListener('click', () => {
    const wrap = host.querySelector<HTMLElement>('.pack-stage-sealed-wrap');
    pendingMixedRevealKeys.add(revealKey);
    playPackTearSfx(resolveGrade(pack));
    if (!wrap || wrap.classList.contains('is-tearing')) {
      cb.onOpenPack?.();
      return;
    }
    wrap.classList.add('is-tearing');
    window.setTimeout(() => cb.onOpenPack?.(), 300);
  });

  const tooltip = getSharedCardTooltip();
  bindUnifiedCardTooltips(host, (el) => {
    const id = el.dataset.cardId;
    if (!id) return null;
    return toReadonlyCardInstance({ uid: `mp_${id}`, defId: id, craft: el.dataset.cardCraft });
  });

  host.querySelectorAll<HTMLElement>('[data-mp-member-tip]').forEach((el) => {
    const def = MEMBER_BY_ID.get(el.dataset.mpMemberTip ?? '');
    if (!def) return;
    const existing = currentMembers.find((m) => m.defId === def.id);
    const star = existing?.star ?? 1;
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

  host.querySelectorAll<HTMLButtonElement>('[data-mp-recycle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hideSharedCardTooltip();
      const idx = Number(btn.dataset.mpRecycle);
      if (Number.isNaN(idx)) return;
      cb.onRecycleSlot(idx);
    });
  });

  host.querySelector('[data-mp-confirm]')?.addEventListener('click', () => {
    hideSharedCardTooltip();
    const preview = previewMixedPack({ members: [...currentMembers] }, pack);
    if (preview.needsReplacement && preview.pendingMemberDefId) {
      openCharReplaceModal({
        incomingMemberId: preview.pendingMemberDefId,
        currentMembers,
        testPrefix: prefix,
        onConfirmReplace: (replaceSlot) => {
          playPackClaimSfx();
          cb.onConfirmPack(replaceSlot);
        },
      });
      return;
    }
    playPackClaimSfx();
    cb.onConfirmPack();
  });

  host.querySelector('[data-mp-abandon]')?.addEventListener('click', () => {
    closeCharReplaceModal();
    hideSharedCardTooltip();
    playPackClaimSfx();
    cb.onAbandonPack?.();
  });

  host.querySelector('[data-pack-stage-close]')?.addEventListener('click', () => {
    closeCharReplaceModal();
    hideSharedCardTooltip();
    cb.onClose?.();
  });
}
