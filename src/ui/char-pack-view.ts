/**
 * V5.0 通用角色招募包交互组件（覆盖出发新手包 / 战利品 / 排练室 / 商店 / 突发事件）
 * - 未拆封态：新版珠光/铝箔卡包封面；
 * - 展开态：与开包一致的新版磁带塑料盒角色卡 + 倾斜滑出绑定招牌卡 + 悬停 Tooltip + 极简「招募」按钮。
 */
import {
  CARD_BY_ID,
  getMemberBaseScore,
  getMemberBoundCardId,
  MEMBER_BY_ID,
} from '../content/catalog';
import {
  CHAR_PACK_TIER_META,
  getCharPackAbandonGold,
  getRequiredPointsForNextStar,
} from '../game/char-pack';
import type { CharPackPayload, CharPackPityState, RunMemberState } from '../game/run-types';
import { getBandDisplayName } from '../game/starter-pack';
import { getMemberThemeColor } from './battle-art';
import {
  bindUnifiedCardTooltips,
  getSharedCardTooltip,
  renderUnifiedCardHtml,
  toReadonlyCardInstance,
} from './card-renderer';
import { closeCharReplaceModal, openCharReplaceModal } from './char-replace-modal';
import { buildMemberTooltipData } from './glossary';
import { bindCassetteGlare, renderMemberCassetteInnerHtml } from './member-card-renderer';
import { bindPackTearEvents, type PackCoverTier, renderPackCoverHtml } from './pack-cover-renderer';
import { escapeHtml } from './tooltip';

export interface CharPackViewCallbacks {
  onOpenPack?: () => void;
  onPickMember: (memberDefId: string, replaceSlotIndex?: number) => void;
  onRerollPack?: () => void;
  onAbandonPack?: () => void;
}

function resolveCoverTier(pack: CharPackPayload): PackCoverTier {
  if (pack.tier === 'starter') return 'starter';
  if (pack.tier === 'high') return 'blackgold';
  return 'character';
}

export function renderCharPackHtml(
  pack: CharPackPayload,
  currentMembers: readonly RunMemberState[],
  opts?: {
    testPrefix?: string;
    pity?: CharPackPityState;
  },
): string {
  const prefix = opts?.testPrefix ?? 'char-pack';
  const meta = CHAR_PACK_TIER_META[pack.tier];
  const abandonGold = getCharPackAbandonGold(pack);
  const pityHint =
    meta.usesSharedPity && opts?.pity
      ? `<span class="cp-pity-pill">SR+ 保底 ${Math.min(3, opts.pity.packsSinceSrPlus + 1)}/3 · SSR+ 保底 ${Math.min(6, opts.pity.packsSinceSsrPlus + 1)}/6</span>`
      : '';

  if (!pack.opened) {
    const coverHtml = renderPackCoverHtml({
      tier: resolveCoverTier(pack),
      openAttr: 'data-cp-open',
      testId: `${prefix}-open-btn`,
      cnSpec: pack.tier === 'starter' ? '新手首发 // SR 3选1' : meta.name,
      enSpec: pack.isBossPack ? 'BOSS SR+ GUARANTEE' : meta.english,
    });
    return `
      <div class="cp-sealed-stage" data-testid="${prefix}-sealed">
        ${coverHtml}
        ${pityHint}
      </div>
    `;
  }

  if (pack.resolved) {
    return `
      <div class="char-pack-done" data-testid="${prefix}-done">
        <strong>✓ ${escapeHtml(meta.name)}已完成</strong>
        <span>${escapeHtml(pack.resultSummary ?? '已处理')}</span>
      </div>
    `;
  }

  const cardsHtml = pack.options
    .map((opt) => {
      const def = MEMBER_BY_ID.get(opt.memberDefId);
      if (!def) return '';
      const existing = currentMembers.find((m) => m.defId === def.id);
      const isNonNDup = Boolean(existing && def.rarity !== 'N');
      const isSameNDup = Boolean(existing && def.rarity === 'N');
      const isMaxStarDup = Boolean(isNonNDup && existing!.star >= 3);
      const nextStar = isNonNDup && !isMaxStarDup ? Math.min(3, existing!.star + 1) : 1;
      const previewStar = (isNonNDup ? existing!.star : 1) as 1 | 2 | 3;
      const boundCard = CARD_BY_ID.get(getMemberBoundCardId(def, previewStar));
      const score = getMemberBaseScore(def, previewStar);

      let ctaText = '招募';
      let badgeHtml = '';
      if (isMaxStarDup) {
        ctaText = '强化 +4';
        badgeHtml = `<span class="cp-dup-badge is-gold">3★ 满星 +4</span>`;
      } else if (isNonNDup) {
        const curPts = existing!.starPoints;
        const needPts = getRequiredPointsForNextStar(existing!.star);
        ctaText = curPts + 1 >= needPts ? `突破 ${nextStar}★` : `升星 +1`;
        badgeHtml = `<span class="cp-dup-badge is-star">升星 ${curPts + 1}/${needPts}</span>`;
      } else if (isSameNDup) {
        ctaText = '已在队';
      }

      const cassetteHtml = renderMemberCassetteInnerHtml({
        memberDefId: def.id,
        name: def.name,
        rarity: def.rarity,
        star: previewStar,
        score,
        baseScore: score,
      });

      const exclusiveHtml = boundCard
        ? `
          <div class="exclusive-attachment">
            ${renderUnifiedCardHtml(
              { uid: `cp_bound_${def.id}_${boundCard.id}`, defId: boundCard.id },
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

      return `
        <article class="cp-candidate-slot is-exclusive-out rarity-${def.rarity}" style="--m-color:${getMemberThemeColor(def.id)}" data-testid="${prefix}-opt-${escapeHtml(def.id)}">
          <div class="cp-candidate-top-meta">
            <span class="cp-band-chip">${escapeHtml(getBandDisplayName(def.bandId))}</span>
            ${badgeHtml}
          </div>
          <div class="bundle-wrap cp-bundle-wrap">
            ${exclusiveHtml}
            <div class="album-card cp-cassette-card" data-cp-member-tip="${escapeHtml(def.id)}" data-rarity="${escapeHtml(def.rarity)}" data-stars="${previewStar}" style="--m-color:${getMemberThemeColor(def.id)}">
              ${cassetteHtml}
            </div>
          </div>
          <div class="cp-action-bar">
            <button
              type="button"
              class="shell-btn shell-btn-primary cp-pick-btn"
              data-cp-pick="${escapeHtml(def.id)}"
              data-cp-needs-replace="${!isNonNDup && currentMembers.length >= 5 ? '1' : '0'}"
              data-testid="${prefix}-pick-${escapeHtml(def.id)}"
              ${isSameNDup ? 'disabled' : ''}
            >${ctaText}</button>
          </div>
        </article>
      `;
    })
    .join('');

  const rerollsLeft = pack.rerollsRemaining ?? 0;
  const footerHtml =
    pack.tier === 'starter'
      ? `
        <div class="cp-opened-footer">
          ${
            rerollsLeft > 0
              ? `<button type="button" class="shell-btn shell-btn-secondary cp-reroll-btn" data-cp-reroll data-testid="${prefix}-reroll-btn">🔄 免费换一批（${rerollsLeft}）</button>`
              : `<span class="cp-reroll-used" data-testid="${prefix}-reroll-used">已换批</span>`
          }
        </div>
      `
      : `
        <div class="cp-opened-footer">
          <button type="button" class="shell-btn shell-btn-ghost cp-abandon-btn" data-cp-abandon data-testid="${prefix}-abandon-btn">
            💰 全部放弃 +${abandonGold} 金
          </button>
        </div>
      `;

  return `
    <div class="char-pack-opened tier-${pack.tier}" data-testid="${prefix}-opened">
      ${pityHint ? `<div class="cp-opened-head">${pityHint}</div>` : ''}
      <div class="cp-candidates-grid">${cardsHtml}</div>
      ${footerHtml}
    </div>
  `;
}

/** 绑定角色卡包交互事件（含角色卡与绑定招牌卡悬停 Tooltip、满编独立替换弹窗） */
export function bindCharPackEvents(
  host: HTMLElement,
  pack: CharPackPayload,
  currentMembers: readonly RunMemberState[],
  callbacks: CharPackViewCallbacks,
  opts?: { testPrefix?: string; pity?: CharPackPityState },
): void {
  const tooltip = getSharedCardTooltip();

  bindCassetteGlare(host, '.cp-cassette-card');
  bindPackTearEvents(host, () => {
    closeCharReplaceModal();
    callbacks.onOpenPack?.();
  });

  bindUnifiedCardTooltips(host, (el) => {
    const id = el.dataset.cardId;
    return id ? toReadonlyCardInstance(id) : null;
  });

  host.querySelectorAll<HTMLElement>('[data-cp-member-tip]').forEach((cardEl) => {
    const id = cardEl.dataset.cpMemberTip ?? '';
    const def = MEMBER_BY_ID.get(id);
    if (!def) return;
    const existing = currentMembers.find((m) => m.defId === def.id);
    const star = (existing && def.rarity !== 'N' ? existing.star : 1) as 1 | 2 | 3;
    const tipPayload = buildMemberTooltipData(
      {
        defId: def.id,
        name: def.name,
        slotIndex: 2,
        level: star,
        star,
        rarity: def.rarity,
        baseScore: getMemberBaseScore(def, star),
        permBonus: 0,
        tempBonus: 0,
        absent: false,
        locked: false,
      },
      def,
    );
    cardEl.addEventListener('pointerenter', (e) => {
      tooltip.show(tipPayload, e.clientX, e.clientY, {
        anchorEl: cardEl,
        preferSide: 'top',
        padAnchorX: 8,
      });
    });
    cardEl.addEventListener('pointerleave', () => tooltip.hide());
  });

  host.querySelectorAll<HTMLButtonElement>('[data-cp-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.cpPick;
      if (!id) return;
      tooltip.hide();
      const needsReplace = btn.dataset.cpNeedsReplace === '1';
      if (needsReplace && pack.tier !== 'starter') {
        openCharReplaceModal({
          incomingMemberId: id,
          currentMembers,
          testPrefix: opts?.testPrefix,
          onConfirmReplace: (slot) => callbacks.onPickMember(id, slot),
        });
        return;
      }
      closeCharReplaceModal();
      callbacks.onPickMember(id);
    });
  });

  host.querySelector('[data-cp-reroll]')?.addEventListener('click', () => {
    tooltip.hide();
    closeCharReplaceModal();
    callbacks.onRerollPack?.();
  });

  host.querySelector('[data-cp-abandon]')?.addEventListener('click', () => {
    closeCharReplaceModal();
    callbacks.onAbandonPack?.();
  });
}
