/**
 * V5.0 独立全屏覆盖层「满编替换成员」弹窗（挂载于 document.body，位于开包模态 z-8600 之上、悬浮提示 z-9500 之下）
 * 展示即将入队的新成员摘要，并排清晰呈现当前 5 位队友的立绘、能力值、完整被动技能与绑定招牌/工具卡。
 */
import {
  CARD_BY_ID,
  getMemberBaseScore,
  getMemberBoundCardId,
  getMemberPassive,
  MEMBER_BY_ID,
} from '../content/catalog';
import type { MemberSlot } from '../game/battle-types';
import { getMemberRecycleGold } from '../game/char-pack';
import { getMemberCraftBaseBonus, MEMBER_CRAFT_META } from '../game/crafts';
import { getMemberRunPermScoreBonus } from '../game/member-roster';
import type { RunMemberState } from '../game/run-types';
import { getMemberPortraitUrl, getMemberThemeColor, renderMemberPortraitHtml, renderMemberStarsText } from './battle-art';
import { getSharedCardTooltip, hideSharedCardTooltip, toReadonlyCardInstance } from './card-renderer';
import { buildCardTooltipData, buildMemberTooltipData } from './glossary';
import { escapeHtml } from './tooltip';

export interface CharReplaceModalOptions {
  incomingMemberId: string;
  currentMembers: readonly RunMemberState[];
  testPrefix?: string;
  onConfirmReplace: (slotIndex: number) => void;
  onCancel?: () => void;
}

let activeOverlay: HTMLElement | null = null;
let activeKeyHandler: ((e: KeyboardEvent) => void) | null = null;

export function closeCharReplaceModal(): void {
  hideSharedCardTooltip();
  if (activeKeyHandler) {
    window.removeEventListener('keydown', activeKeyHandler);
    activeKeyHandler = null;
  }
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
  }
}

function toPreviewMemberSlot(m: RunMemberState): MemberSlot | null {
  const def = MEMBER_BY_ID.get(m.defId);
  if (!def) return null;
  const baseScore = getMemberBaseScore(def, m.star) + getMemberCraftBaseBonus(m.craft);
  return {
    defId: def.id,
    name: def.name,
    rarity: def.rarity,
    star: m.star,
    level: m.star,
    slotIndex: m.slotIndex,
    baseScore,
    permBonus: getMemberRunPermScoreBonus(m),
    tempBonus: 0,
    locked: false,
    craft: m.craft,
  };
}

export function openCharReplaceModal(options: CharReplaceModalOptions): void {
  closeCharReplaceModal();

  const prefix = options.testPrefix ?? 'char-pack';
  const incoming = MEMBER_BY_ID.get(options.incomingMemberId);
  if (!incoming) return;

  const incomingPassive = getMemberPassive(incoming, 1);
  const incomingBound = CARD_BY_ID.get(getMemberBoundCardId(incoming, 1));
  const incomingBase = getMemberBaseScore(incoming, 1);
  const ordered = [...options.currentMembers].sort((a, b) => a.slotIndex - b.slotIndex);

  const slotsHtml = ordered
    .map((m) => {
      const def = MEMBER_BY_ID.get(m.defId);
      if (!def) return '';
      const passive = getMemberPassive(def, m.star);
      const boundCard = CARD_BY_ID.get(getMemberBoundCardId(def, m.star));
      const recGold = getMemberRecycleGold(def.rarity);
      const baseVal = getMemberBaseScore(def, m.star) + getMemberRunPermScoreBonus(m) + getMemberCraftBaseBonus(m.craft);
      const craftMeta = m.craft ? MEMBER_CRAFT_META[m.craft] : null;
      const hasPortrait = Boolean(getMemberPortraitUrl(def.id));
      const posLabel = m.slotIndex === 2 ? '3号 · C位' : `${m.slotIndex + 1}号位`;

      return `
        <article
          class="cpr-member-card rarity-${def.rarity} ${m.slotIndex === 2 ? 'is-center-slot' : ''}"
          style="--m-color:${getMemberThemeColor(def.id)}"
          data-cpr-member-slot="${m.slotIndex}"
          data-testid="${prefix}-replace-card-${m.slotIndex}"
        >
          <div class="cpr-card-top">
            <span class="cpr-pos-chip ${m.slotIndex === 2 ? 'is-center' : ''}">${posLabel}</span>
            <span class="cp-rarity-tag rarity-${def.rarity} cpr-rarity-pill">${def.rarity}${def.rarity === 'N' ? '' : ` ${renderMemberStarsText(m.star, def.rarity)}`}</span>
          </div>
          <div class="cpr-portrait-box ${hasPortrait ? 'has-portrait' : ''}">
            ${renderMemberPortraitHtml(def.id, def.name, 'cpr-portrait-img')}
            <span class="cpr-score-badge">能力 ${baseVal}</span>
            ${craftMeta ? `<span class="cpr-craft-badge">${escapeHtml(craftMeta.badge)}</span>` : ''}
            <div class="cpr-name-plate">${escapeHtml(def.name)}</div>
          </div>
          <div class="cpr-ability-box">
            <div class="cpr-passive-title">【${escapeHtml(passive.title)}】</div>
            <p class="cpr-passive-desc">${escapeHtml(passive.desc)}</p>
            ${
              boundCard
                ? `<div class="cpr-sig-chip" data-cpr-card-tip="${escapeHtml(boundCard.id)}">${def.rarity === 'N' ? '🛠' : '✨'} 《${escapeHtml(boundCard.name)}》</div>`
                : ''
            }
          </div>
          <button
            type="button"
            class="shell-btn shell-btn-primary cpr-replace-btn"
            data-cp-replace-slot="${m.slotIndex}"
            data-testid="${prefix}-replace-slot-${m.slotIndex}"
          >
            ${recGold > 0 ? `🔄 替换离队 (+${recGold} 金)` : '🔄 替换离队'}
          </button>
        </article>
      `;
    })
    .join('');

  const overlay = document.createElement('div');
  overlay.className = 'cp-replace-overlay';
  overlay.dataset.testid = `${prefix}-replace-tray`;
  overlay.innerHTML = `
    <div class="cp-replace-dialog" role="dialog" aria-modal="true" aria-label="选择替换离队的队友">
      <header class="cpr-header">
        <div class="cpr-title-group">
          <h3 class="cpr-title">🔄 选择要替换离队的队友</h3>
          <span class="cpr-sub">离队队友按稀有度折现金币，其绑定牌将同步移出卡组</span>
        </div>
        <button type="button" class="shell-btn shell-btn-ghost cpr-back-btn" data-cp-cancel-replace data-testid="${prefix}-replace-cancel">
          ← 返回重选
        </button>
      </header>

      <section class="cpr-incoming-bar" style="--m-color:${getMemberThemeColor(incoming.id)}" data-testid="${prefix}-replace-incoming">
        <div class="cpr-incoming-thumb">
          ${renderMemberPortraitHtml(incoming.id, incoming.name, 'cpr-portrait-img')}
        </div>
        <div class="cpr-incoming-main">
          <div class="cpr-incoming-head">
            <span class="cpr-incoming-label">即将入队</span>
            <span class="cp-rarity-tag rarity-${incoming.rarity} cpr-rarity-pill">${incoming.rarity}</span>
            <strong>${escapeHtml(incoming.name)}</strong>
            <span class="cpr-incoming-score">基础能力 ${incomingBase}</span>
            ${
              incomingBound
                ? `<span class="cpr-sig-chip is-inline" data-cpr-card-tip="${escapeHtml(incomingBound.id)}">${incoming.rarity === 'N' ? '🛠 工具牌' : '✨ 招牌卡'}：《${escapeHtml(incomingBound.name)}》</span>`
                : ''
            }
          </div>
          <p class="cpr-incoming-passive"><strong>【${escapeHtml(incomingPassive.title)}】</strong>${escapeHtml(incomingPassive.desc)}</p>
        </div>
      </section>

      <div class="cpr-roster-grid">${slotsHtml}</div>
    </div>
  `;

  const tooltip = getSharedCardTooltip();

  const handleCancel = () => {
    closeCharReplaceModal();
    options.onCancel?.();
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) handleCancel();
  });
  overlay.querySelector('[data-cp-cancel-replace]')?.addEventListener('click', handleCancel);

  overlay.querySelectorAll<HTMLButtonElement>('[data-cp-replace-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const slot = Number(btn.dataset.cpReplaceSlot);
      if (Number.isNaN(slot)) return;
      closeCharReplaceModal();
      options.onConfirmReplace(slot);
    });
  });

  // 悬停绑定牌胶囊查看完整卡牌描述
  overlay.querySelectorAll<HTMLElement>('[data-cpr-card-tip]').forEach((chip) => {
    const cardId = chip.dataset.cprCardTip;
    const inst = cardId ? toReadonlyCardInstance(cardId) : null;
    if (!inst) return;
    const tipData = buildCardTooltipData(null, inst, inst.text, {});
    chip.addEventListener('pointerenter', (e) => {
      e.stopPropagation();
      tooltip.show(tipData, e.clientX, e.clientY, { anchorEl: chip, preferSide: 'top', padAnchorX: 8 });
    });
    chip.addEventListener('pointerleave', () => tooltip.hide());
  });

  // 悬停队友立绘区查看升星进化与工艺详情
  overlay.querySelectorAll<HTMLElement>('[data-cpr-member-slot]').forEach((cardEl) => {
    const slotIdx = Number(cardEl.dataset.cprMemberSlot);
    const member = ordered.find((m) => m.slotIndex === slotIdx);
    const slot = member ? toPreviewMemberSlot(member) : null;
    const def = member ? MEMBER_BY_ID.get(member.defId) : undefined;
    const portraitBox = cardEl.querySelector<HTMLElement>('.cpr-portrait-box');
    if (!slot || !portraitBox) return;
    const tipData = buildMemberTooltipData(slot, def);
    portraitBox.addEventListener('pointerenter', (e) => {
      tooltip.show(tipData, e.clientX, e.clientY, { anchorEl: portraitBox, preferSide: 'right', padAnchorX: 8 });
    });
    portraitBox.addEventListener('pointerleave', () => tooltip.hide());
  });

  activeKeyHandler = (e: KeyboardEvent) => {
    if (e.key === 'Escape') handleCancel();
  };
  window.addEventListener('keydown', activeKeyHandler);

  document.body.appendChild(overlay);
  activeOverlay = overlay;
}
