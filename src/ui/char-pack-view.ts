/**
 * V5.0 通用角色招募包交互组件（覆盖出发新手包 / 战利品 / 排练室 / 商店 / 突发事件）
 * UI-2 更新：未拆封态使用新版珠光/铝箔卡包封面；候选角色卡使用新版磁带塑料盒角色卡（保留原位置与三选一/换批逻辑）。
 */
import {
  CARD_BY_ID,
  getMemberBaseScore,
  getMemberBoundCardId,
  getMemberPassive,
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
import { getSharedCardTooltip, toReadonlyCardInstance } from './card-renderer';
import { closeCharReplaceModal, openCharReplaceModal } from './char-replace-modal';
import { buildCardTooltipData } from './glossary';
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
        <p class="cp-sealed-sub">${escapeHtml(meta.desc)}</p>
        ${pityHint}
      </div>
    `;
  }

  if (pack.resolved) {
    return `
      <div class="char-pack-done" data-testid="${prefix}-done">
        <strong>✓ ${escapeHtml(meta.name)}已完成招募</strong>
        <span>${escapeHtml(pack.resultSummary ?? '已处理完毕')}</span>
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
      const passive = getMemberPassive(def, previewStar);
      const boundCard = CARD_BY_ID.get(getMemberBoundCardId(def, previewStar));
      const score = getMemberBaseScore(def, previewStar);

      let ctaText = '✨ 招募入队';
      let badgeHtml = '';
      if (isMaxStarDup) {
        ctaText = '✨ 3★ 同名强化 +4';
        badgeHtml = `<span class="cp-dup-badge is-gold">已满 3★ · 永久能力值 +4</span>`;
      } else if (isNonNDup) {
        const curPts = existing!.starPoints;
        const needPts = getRequiredPointsForNextStar(existing!.star);
        ctaText = curPts + 1 >= needPts ? `⬆ 突破至 ${nextStar}★` : `⬆ 升星点 +1 (${curPts + 1}/${needPts})`;
        badgeHtml = `<span class="cp-dup-badge is-star">队内同名 · 升星进度 +1</span>`;
      } else if (currentMembers.length < 5) {
        ctaText = '✨ 招募入 3 号 C 位';
      } else if (isSameNDup) {
        ctaText = '队内已有该 N 卡';
      } else {
        ctaText = '🔄 招募并替换队友';
      }

      const cassetteHtml = renderMemberCassetteInnerHtml({
        memberDefId: def.id,
        name: def.name,
        rarity: def.rarity,
        star: previewStar,
        score,
        baseScore: score,
      });

      return `
        <article class="cp-candidate-card rarity-${def.rarity}" style="--m-color:${getMemberThemeColor(def.id)}" data-testid="${prefix}-opt-${escapeHtml(def.id)}">
          <div class="cp-candidate-top-meta">
            <span class="cp-band-chip">${escapeHtml(getBandDisplayName(def.bandId))}</span>
            ${badgeHtml}
          </div>
          <div class="cp-cassette-stage">
            <div class="album-card cp-cassette-card" data-rarity="${escapeHtml(def.rarity)}" data-stars="${previewStar}" style="--m-color:${getMemberThemeColor(def.id)}">
              ${cassetteHtml}
            </div>
          </div>
          <div class="cp-card-info">
            <div class="cp-passive-title">【${escapeHtml(passive.title)}】</div>
            <p class="cp-passive-desc">${escapeHtml(passive.desc)}</p>
            ${
              boundCard
                ? `<div class="cp-sig-chip" data-cp-card-tip="${escapeHtml(boundCard.id)}">${def.rarity === 'N' ? '🛠 工具牌' : '✨ 招牌卡'}：《${escapeHtml(boundCard.name)}》</div>`
                : ''
            }
          </div>
          <button
            type="button"
            class="shell-btn shell-btn-primary cp-pick-btn"
            data-cp-pick="${escapeHtml(def.id)}"
            data-cp-needs-replace="${!isNonNDup && currentMembers.length >= 5 ? '1' : '0'}"
            data-testid="${prefix}-pick-${escapeHtml(def.id)}"
            ${isSameNDup ? 'disabled' : ''}
          >${ctaText}</button>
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
              ? `<button type="button" class="shell-btn shell-btn-secondary cp-reroll-btn" data-cp-reroll data-testid="${prefix}-reroll-btn">🔄 免费换一批（剩余 ${rerollsLeft} 次）</button>`
              : `<span class="cp-reroll-used" data-testid="${prefix}-reroll-used">✓ 免费换批重随已使用</span>`
          }
        </div>
      `
      : `
        <div class="cp-opened-footer">
          <button type="button" class="shell-btn shell-btn-ghost cp-abandon-btn" data-cp-abandon data-testid="${prefix}-abandon-btn">
            💰 全部放弃并回收 +${abandonGold} 金币
          </button>
        </div>
      `;

  return `
    <div class="char-pack-opened tier-${pack.tier}" data-testid="${prefix}-opened">
      <div class="cp-opened-head">
        <div>
          <h4>${escapeHtml(meta.name)} · ${pack.tier === 'starter' ? 'SR 3 选 1' : '3 选 1 招募'}</h4>
          <p>${pack.tier === 'starter' ? '3 名 SR 候选严格来自 3 支不同乐队，选定后直入 3 号 C 位（含 1 次免费换批重随）。' : '选 1 名招募（同名自动升星），或全部放弃回收换金。'}</p>
        </div>
        ${pityHint}
      </div>
      <div class="cp-candidates-grid">${cardsHtml}</div>
      ${footerHtml}
    </div>
  `;
}

/** 绑定角色卡包交互事件（满编替换时弹出独立全屏覆盖层弹窗） */
export function bindCharPackEvents(
  host: HTMLElement,
  _pack: CharPackPayload,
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

  host.querySelectorAll<HTMLElement>('[data-cp-card-tip]').forEach((chip) => {
    const id = chip.dataset.cpCardTip;
    const inst = id ? toReadonlyCardInstance(id) : null;
    if (!inst) return;
    const tipData = buildCardTooltipData(null, inst, inst.text, {});
    chip.addEventListener('pointerenter', (e) => {
      tooltip.show(tipData, e.clientX, e.clientY, { anchorEl: chip, preferSide: 'top', padAnchorX: 8 });
    });
    chip.addEventListener('pointerleave', () => tooltip.hide());
  });

  host.querySelectorAll<HTMLButtonElement>('[data-cp-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.cpPick;
      if (!id) return;
      tooltip.hide();
      const needsReplace = btn.dataset.cpNeedsReplace === '1';
      if (needsReplace) {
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
