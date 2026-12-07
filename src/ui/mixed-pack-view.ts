/**
 * V5.1 5 选 1 混搭卡包舞台视图（统一模态拆封、乐手框 + 卡牌框同屏互斥点选、0 回收金与独立顶层换人窗）
 */
import {
  CARD_BY_ID,
  getMemberBaseScore,
  getMemberBoundCardId,
  getMemberPassive,
  MEMBER_BY_ID,
} from '../content/catalog';
import { getRequiredPointsForNextStar } from '../game/member-roster';
import { inspectMixedPackSlot, MIXED_PACK_TIER_META } from '../game/mixed-pack';
import { getRelicPackAbandonBonusGold } from '../game/relic-helpers';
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
  onPickSlot: (slotIndex: number, replaceSlotIndex?: number) => void;
  onAbandonPack: () => void;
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
  if (pack.tier === 'select' || pack.slots.some((s) => s.kind === 'member' && s.rarity === 'SR')) return 'high';
  return 'normal';
}

function renderMixedMemberSlot(
  slot: Extract<MixedPackSlot, { kind: 'member' }>,
  currentMembers: readonly RunMemberState[],
  pack: MixedPackPayload,
  prefix: string,
): string {
  const def = MEMBER_BY_ID.get(slot.memberDefId);
  if (!def) return '';
  const check = inspectMixedPackSlot({ members: [...currentMembers] }, pack, slot.slotIndex);
  const existing = currentMembers.find((m) => m.defId === slot.memberDefId);
  const color = getMemberThemeColor(def.id);
  const starShown = existing?.star ?? 1;
  const baseScore = getMemberBaseScore(def, starShown);

  let badge = '<span class="mp-slot-pill is-new">新乐手</span>';
  let cta = currentMembers.length < 5 ? '招募入队' : '替换入队';
  if (existing && def.rarity !== 'N') {
    if (existing.star >= 3) {
      badge = '<span class="mp-slot-pill is-promote">3★ 同名 · 永久 +4</span>';
      cta = '强化 +4 能力值';
    } else {
      const need = getRequiredPointsForNextStar(existing.star);
      const willPromote = existing.starPoints + 1 >= need;
      badge = willPromote
        ? `<span class="mp-slot-pill is-promote">同名突破 ${existing.star + 1}★!</span>`
        : `<span class="mp-slot-pill is-star">同名 +1 (${existing.starPoints + 1}/${need})</span>`;
      cta = willPromote ? `升至 ${existing.star + 1}★` : '升星点 +1';
    }
  } else if (existing && def.rarity === 'N') {
    badge = '<span class="mp-slot-pill is-locked">已在队 (N锁1★)</span>';
    cta = '不可升星';
  }

  return `
    <article class="mp-slot mp-slot-member rarity-${def.rarity} ${check.ok ? '' : 'is-disabled'}"
      data-mp-slot="${slot.slotIndex}" data-mp-member-tip="${escapeHtml(def.id)}"
      data-testid="${prefix}-slot-${slot.slotIndex}" style="--m-color:${color}">
      <div class="mp-kind-head">
        <span class="mp-kind-tag is-member">🎤 乐手</span>
        <span class="cp-rarity-tag rarity-${def.rarity}" style="position:static">${def.rarity} ${renderMemberStarsText(starShown, def.rarity)}</span>
      </div>
      <div class="mp-member-portrait">
        ${renderMemberPortraitHtml(def.id, def.name)}
        <span class="mp-member-score">${baseScore}</span>
      </div>
      <div class="mp-member-info">
        <strong>${escapeHtml(def.name)}</strong>
        ${badge}
      </div>
      <button type="button" class="shell-btn ${check.ok ? 'shell-btn-primary' : 'shell-btn-ghost'} mp-pick-btn"
        data-mp-pick="${slot.slotIndex}" data-testid="${prefix}-pick-${slot.slotIndex}" ${check.ok ? '' : 'disabled'}>
        ${escapeHtml(cta)}
      </button>
    </article>
  `;
}

function renderMixedCardSlot(
  slot: Extract<MixedPackSlot, { kind: 'card' }>,
  prefix: string,
): string {
  const def = CARD_BY_ID.get(slot.cardId);
  if (!def) return '';
  const hasBeam = def.rarity === 'rare' || Boolean(slot.craft);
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
    <article class="mp-slot mp-slot-card ${hasBeam ? 'has-rare-beam' : ''}"
      data-mp-slot="${slot.slotIndex}" data-testid="${prefix}-slot-${slot.slotIndex}">
      <div class="mp-kind-head">
        <span class="mp-kind-tag is-card">🃏 卡牌</span>
        <span class="mp-rarity-chip r-${def.rarity}">${def.rarity === 'rare' ? '稀有' : def.rarity === 'uncommon' ? '进阶' : '普通'}</span>
      </div>
      <div class="mp-card-body">${cardHtml}</div>
      <button type="button" class="shell-btn shell-btn-primary mp-pick-btn"
        data-mp-pick="${slot.slotIndex}" data-testid="${prefix}-pick-${slot.slotIndex}">
        收入卡组
      </button>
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
  const abandonGold = getRelicPackAbandonBonusGold(ownedRelics);

  const sealedHtml = `
    <div class="pack-stage-sealed-wrap">
      <div class="pack-stage-burst" aria-hidden="true"></div>
      <button type="button" class="tcg-pack-sealed tier-${pack.tier} mp-sealed-btn" data-mp-open data-testid="${prefix}-open-btn">
        <span class="tcg-pack-foil-strip">${escapeHtml(meta.english)}</span>
        <span class="tcg-pack-emblem">${pack.tier === 'master' ? '👑' : pack.tier === 'select' ? '⚡' : '🎸'}</span>
        <strong class="tcg-pack-title">${escapeHtml(meta.name)}</strong>
        <span class="tcg-pack-desc">${escapeHtml(meta.desc)}</span>
        <span class="tcg-pack-cta">点击撕开 · ${pack.slots.length} 选 1</span>
      </button>
    </div>
  `;

  const pityHint = opts?.pity
    ? `<span class="mp-pity-chip">SR+ 保底 ${Math.min(5, opts.pity.packsSinceSrPlus)}/5 · SSR 软保底 ${opts.pity.packsSinceSsrPlus >= 6 ? `+${(opts.pity.packsSinceSsrPlus - 5) * 8}%` : `${opts.pity.packsSinceSsrPlus}/6`}</span>`
    : '';

  const openedHtml = `
    <div class="pack-stage-body mp-stage-body ${freshReveal ? 'is-fresh-reveal' : ''}">
      <div class="mp-top-meta">
        <span class="d031-tag is-acid">强互斥 · ${pack.slots.length} 选 1（其余放弃 0 回收）</span>
        ${pityHint}
      </div>
      <div class="mp-slots-grid slots-${pack.slots.length}" data-testid="${prefix}-slots-grid">
        ${pack.slots
          .map((slot) =>
            slot.kind === 'member'
              ? renderMixedMemberSlot(slot, currentMembers, pack, prefix)
              : renderMixedCardSlot(slot, prefix),
          )
          .join('')}
      </div>
      <div class="mp-footer">
        <button type="button" class="shell-btn shell-btn-ghost" data-mp-abandon data-testid="${prefix}-abandon-btn">
          ${abandonGold > 0 ? `放弃整包（盲盒指南 +${abandonGold} 金）` : '放弃整包（0 回收金）'}
        </button>
      </div>
    </div>
  `;

  return `
    <div class="pack-stage-overlay" data-testid="${prefix}-stage-modal">
      <div class="pack-stage-shell mp-stage-shell ${!pack.opened ? 'is-sealed-mode' : ''}" data-pack-stage-key="${escapeHtml(revealKey)}">
        <div class="pack-stage-head">
          <h3 class="pack-stage-title">🎁 ${escapeHtml(opts?.title ?? meta.name)}</h3>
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
          subtitle: `基础分 ${getMemberBaseScore(def, star)} · ${passive.title}`,
          body: `${passive.desc}${sig ? `\n绑定牌：《${sig.name}》${sig.text}` : ''}`,
        },
        e.clientX,
        e.clientY,
        { anchorEl: el, preferSide: 'top', padAnchorX: 8 },
      );
    });
    el.addEventListener('pointerleave', () => tooltip.hide());
  });

  host.querySelectorAll<HTMLButtonElement>('[data-mp-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hideSharedCardTooltip();
      const idx = Number(btn.dataset.mpPick);
      const slot = pack.slots.find((s) => s.slotIndex === idx);
      if (!slot) return;
      const check = inspectMixedPackSlot({ members: [...currentMembers] }, pack, idx);
      if (!check.ok) return;
      if (slot.kind === 'member' && check.mode === 'member_replace') {
        openCharReplaceModal({
          incomingMemberId: slot.memberDefId,
          currentMembers,
          testPrefix: prefix,
          onConfirmReplace: (replaceSlot) => {
            playPackClaimSfx();
            cb.onPickSlot(idx, replaceSlot);
          },
        });
        return;
      }
      playPackClaimSfx();
      cb.onPickSlot(idx);
    });
  });

  host.querySelector('[data-mp-abandon]')?.addEventListener('click', () => {
    closeCharReplaceModal();
    hideSharedCardTooltip();
    playPackClaimSfx();
    cb.onAbandonPack();
  });

  host.querySelector('[data-pack-stage-close]')?.addEventListener('click', () => {
    closeCharReplaceModal();
    hideSharedCardTooltip();
    cb.onClose?.();
  });
}
