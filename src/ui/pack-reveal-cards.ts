/**
 * UI-3 开包翻卡背面（磁带角色卡背 / 黑胶单曲卡背）与正面（新版磁带角色卡 + 绑定招牌卡滑出 / 通用卡）渲染器
 */
import {
  CARD_BY_ID,
  getMemberBaseScore,
  getMemberBoundCardId,
  MEMBER_BY_ID,
} from '../content/catalog';
import { getRequiredPointsForNextStar } from '../game/member-roster';
import { getSlotRecycleGold, inspectMixedPackSlot, type MixedPackPreview } from '../game/mixed-pack';
import type { MixedPackPayload, MixedPackSlot, RunMemberState } from '../game/run-types';
import { getMemberThemeColor, renderMemberStarsText } from './battle-art';
import { renderUnifiedCardHtml } from './card-renderer';
import { renderMemberCassetteInnerHtml } from './member-card-renderer';
import { escapeHtml } from './tooltip';

export interface PackRevealLocalState {
  flipped: Set<number>;
  exclusiveOut: Set<number>;
  dealtOnce: boolean;
}

export function formatMixedConfirmLabel(preview: MixedPackPreview): string {
  const totalGoldPreview = preview.slotRecycleGold + preview.abandonBonusGold;
  const keptTotal = preview.keptCardCount + (preview.keptMemberDefId ? 1 : 0);
  if (preview.needsReplacement) {
    return totalGoldPreview > 0
      ? `选择替换队友并领取（回收 +${totalGoldPreview} 金）`
      : '选择替换队友并领取';
  }
  if (preview.allRecycled) {
    return `确认结算（回收 +${totalGoldPreview} 金）`;
  }
  return totalGoldPreview > 0
    ? `确认领取（收 ${keptTotal} 项 · 回收 +${totalGoldPreview} 金）`
    : '确认全部领取';
}

export function renderMixedCardBackHtml(slot: MixedPackSlot): string {
  if (slot.kind === 'member') {
    const accent = getMemberThemeColor(slot.memberDefId);
    return `
      <div class="mp-back-shell is-char-back" style="--accent:${accent}">
        <div class="mp-char-back-inner">
          <div class="mp-char-back-cassette">
            <div class="mp-char-back-head">
              <span>CHARACTER</span>
              <span class="mp-side-tag">SIDE A</span>
            </div>
            <div class="mp-char-back-window">
              <div class="mp-char-reel"></div>
              <div class="mp-char-reel"></div>
            </div>
            <div class="mp-char-back-stripe"></div>
          </div>
          <div class="mp-char-back-trapezoid"></div>
        </div>
      </div>
    `;
  }
  return `
    <div class="mp-back-shell is-card-back">
      <div class="mp-vinyl-back-inner">
        <div class="mp-vinyl-disc">
          <div class="mp-vinyl-mid">
            <div class="mp-vinyl-dot"></div>
          </div>
        </div>
        <div class="mp-vinyl-label">MIXTAPE // CARD</div>
      </div>
    </div>
  `;
}

export function renderMixedMemberFrontAndExclusive(
  slot: Extract<MixedPackSlot, { kind: 'member' }>,
  currentMembers: readonly RunMemberState[],
  ownedRelics: readonly string[],
  pack: MixedPackPayload,
): { frontHtml: string; exclusiveHtml: string; badgeHtml: string; isMaxStarDup: boolean; recycled: boolean } {
  const def = MEMBER_BY_ID.get(slot.memberDefId);
  if (!def) {
    return { frontHtml: '', exclusiveHtml: '', badgeHtml: '', isMaxStarDup: false, recycled: false };
  }
  const check = inspectMixedPackSlot({ members: [...currentMembers], relicIds: [...ownedRelics] }, pack, slot.slotIndex);
  const recycled = check.state === 'recycled';
  const recycleGold = getSlotRecycleGold(slot, ownedRelics);
  const existing = currentMembers.find((m) => m.defId === slot.memberDefId);
  const color = getMemberThemeColor(def.id);
  const starShown = existing?.star ?? 1;
  const baseScore = getMemberBaseScore(def, 1);
  const isMaxStarDup = !recycled && Boolean(existing && def.rarity !== 'N' && existing.star >= 3);

  let badgeHtml = '<span class="mp-slot-pill is-kept">✓ 默认收入</span>';
  if (recycled) {
    badgeHtml = '<span class="mp-slot-pill is-locked">已回收</span>';
  } else if (isMaxStarDup) {
    badgeHtml = '<span class="mp-slot-pill is-max-star">⚡ 3★ 重复 +4</span>';
  } else if (existing && def.rarity !== 'N') {
    const need = getRequiredPointsForNextStar(existing.star);
    badgeHtml =
      existing.starPoints + 1 >= need
        ? `<span class="mp-slot-pill is-promote">突破 ${existing.star + 1}★!</span>`
        : `<span class="mp-slot-pill is-star">升星 +1 (${existing.starPoints + 1}/${need})</span>`;
  } else if (existing && def.rarity === 'N') {
    badgeHtml = `<span class="mp-slot-pill is-locked">已在队 · +${recycleGold}金</span>`;
  } else if (currentMembers.length >= 5) {
    badgeHtml = '<span class="mp-slot-pill is-star">✓ 确认时换人</span>';
  }

  const cassetteHtml = renderMemberCassetteInnerHtml({
    memberDefId: def.id,
    name: def.name,
    rarity: def.rarity,
    star: starShown,
    score: baseScore,
    baseScore,
  });

  const frontHtml = `
    <div class="album-card mp-member-cassette" data-mp-member-tip="${escapeHtml(def.id)}"
      data-rarity="${escapeHtml(def.rarity)}" data-stars="${starShown}"
      title="${escapeHtml(def.name)} (${def.rarity} ${renderMemberStarsText(starShown, def.rarity)})"
      style="--m-color:${color}">
      ${cassetteHtml}
    </div>
  `;

  const boundCardId = getMemberBoundCardId(def, starShown);
  const boundCard = CARD_BY_ID.get(boundCardId);
  const exclusiveHtml = boundCard
    ? `
      <div class="exclusive-attachment" title="绑定${def.rarity === 'N' ? '工具牌' : '招牌卡'}（随角色一同保留或回收）">
        ${renderUnifiedCardHtml(
          { uid: `mp_bound_${slot.slotIndex}_${boundCard.id}`, defId: boundCard.id },
          {
            variant: 'display',
            extraClasses: ['mp-card-face', 'mp-bound-card-face'],
            attrs: { 'data-card-id': boundCard.id },
          },
        )}
      </div>
      <div class="tether-connector">🔗 ${def.rarity === 'N' ? '随行工具牌' : '绑定招牌卡'}</div>
    `
    : '';

  return { frontHtml, exclusiveHtml, badgeHtml, isMaxStarDup, recycled };
}

export function renderMixedCardFrontHtml(slot: Extract<MixedPackSlot, { kind: 'card' }>): {
  frontHtml: string;
  rarityLabel: string;
  rarityClass: string;
  hasBeam: boolean;
  recycled: boolean;
} {
  const def = CARD_BY_ID.get(slot.cardId);
  if (!def) {
    return { frontHtml: '', rarityLabel: '普通', rarityClass: 'common', hasBeam: false, recycled: false };
  }
  const recycled = (slot.state ?? 'kept') === 'recycled';
  const hasBeam = !recycled && (def.rarity === 'rare' || Boolean(slot.craft));
  const frontHtml = renderUnifiedCardHtml(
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
  const rarityLabel = def.rarity === 'rare' ? '稀有' : def.rarity === 'uncommon' ? '进阶' : '普通';
  return { frontHtml, rarityLabel, rarityClass: def.rarity, hasBeam, recycled };
}

export function renderRevealSlotHtml(
  slot: MixedPackSlot,
  idx: number,
  pack: MixedPackPayload,
  currentMembers: readonly RunMemberState[],
  ownedRelics: readonly string[],
  prefix: string,
  flipState: PackRevealLocalState,
): string {
  const isFlipped = flipState.flipped.has(slot.slotIndex);
  const isExOut = flipState.exclusiveOut.has(slot.slotIndex);
  const recycleGold = getSlotRecycleGold(slot, ownedRelics);
  const backHtml = renderMixedCardBackHtml(slot);

  if (slot.kind === 'member') {
    const { frontHtml, exclusiveHtml, badgeHtml, isMaxStarDup, recycled } =
      renderMixedMemberFrontAndExclusive(slot, currentMembers, ownedRelics, pack);
    return `
      <div class="mp-reveal-slot is-member-slot ${isFlipped ? 'is-flipped' : ''} ${isExOut ? 'is-exclusive-out' : ''} ${recycled ? 'is-recycled' : ''} ${flipState.dealtOnce ? 'is-settled' : ''} ${isMaxStarDup ? 'is-max-star-dup' : ''}"
        data-mp-slot="${slot.slotIndex}" data-mp-kind="member" data-testid="${prefix}-slot-${slot.slotIndex}"
        style="animation-delay: ${idx * 0.08}s">
        <div class="mp-slot-head-mini">${badgeHtml}</div>
        <div class="bundle-wrap">
          <div class="recycled-stamp">RECYCLED</div>
          ${exclusiveHtml}
          <div class="flipper-box" data-mp-flip="${slot.slotIndex}">
            <span class="flip-prompt">点击翻开</span>
            <div class="flipper-inner">
              <div class="card-side">${frontHtml}</div>
              <div class="card-side card-back-side">${backHtml}</div>
            </div>
          </div>
        </div>
        <div class="slot-action-bar" data-mp-action-bar="${slot.slotIndex}">
          ${
            recycled
              ? `<span class="mp-recycled-foot">♻ 已回收 +${recycleGold} 金</span>`
              : `<button type="button" class="shell-btn shell-btn-ghost mp-recycle-btn" data-mp-recycle="${slot.slotIndex}" data-testid="${prefix}-recycle-${slot.slotIndex}">♻ 回收 +${recycleGold}金</button>`
          }
        </div>
      </div>
    `;
  }

  const { frontHtml, rarityLabel, rarityClass, hasBeam, recycled } = renderMixedCardFrontHtml(slot);
  return `
    <div class="mp-reveal-slot is-card-slot ${hasBeam ? 'has-rare-beam' : ''} ${isFlipped ? 'is-flipped' : ''} ${recycled ? 'is-recycled' : ''} ${flipState.dealtOnce ? 'is-settled' : ''}"
      data-mp-slot="${slot.slotIndex}" data-mp-kind="card" data-testid="${prefix}-slot-${slot.slotIndex}"
      style="animation-delay: ${idx * 0.08}s">
      <div class="mp-slot-head-mini">
        <span class="mp-rarity-chip r-${rarityClass}">${rarityLabel}</span>
      </div>
      <div class="bundle-wrap">
        <div class="recycled-stamp">RECYCLED</div>
        <div class="flipper-box" data-mp-flip="${slot.slotIndex}">
          <span class="flip-prompt">点击翻开</span>
          <div class="flipper-inner">
            <div class="card-side">${frontHtml}</div>
            <div class="card-side card-back-side">${backHtml}</div>
          </div>
        </div>
      </div>
      <div class="slot-action-bar" data-mp-action-bar="${slot.slotIndex}">
        ${
          recycled
            ? `<span class="mp-recycled-foot">♻ 已回收 +${recycleGold} 金</span>`
            : `<button type="button" class="shell-btn shell-btn-ghost mp-recycle-btn" data-mp-recycle="${slot.slotIndex}" data-testid="${prefix}-recycle-${slot.slotIndex}">♻ 回收 +${recycleGold}金</button>`
        }
      </div>
    </div>
  `;
}
