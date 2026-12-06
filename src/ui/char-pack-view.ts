/**
 * V5.0 通用角色招募包交互组件（覆盖出发新手包 / 战利品 / 排练室 / 商店 / 突发事件）
 * 支持未拆封撕包态、3 选 1 角色立绘展示、同名升星/满星折现、满编 5 格替换选择器与全弃回收换金。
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
  getMemberRecycleGold,
  getRequiredPointsForNextStar,
} from '../game/char-pack';
import type { CharPackPayload, CharPackPityState, RunMemberState } from '../game/run-types';
import { getMemberPortraitUrl, getMemberThemeColor, renderMemberPortraitHtml, renderMemberStarsText } from './battle-art';
import { escapeHtml } from './tooltip';

export interface CharPackViewCallbacks {
  onOpenPack?: () => void;
  onPickMember: (memberDefId: string, replaceSlotIndex?: number) => void;
  onAbandonPack?: () => void;
}

export function renderCharPackHtml(
  pack: CharPackPayload,
  currentMembers: readonly RunMemberState[],
  opts?: {
    testPrefix?: string;
    pity?: CharPackPityState;
    pendingReplaceMemberId?: string | null;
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
    return `
      <div class="char-pack-sealed tier-${pack.tier}" data-testid="${prefix}-sealed">
        <div class="cp-foil-strip">${escapeHtml(meta.english)}${pack.isBossPack ? ' · BOSS SR+' : ''}</div>
        <div class="cp-sealed-body">
          <div class="cp-sealed-icon">${pack.tier === 'high' ? '🌟' : pack.tier === 'starter' ? '🎤' : '🎟️'}</div>
          <div class="cp-sealed-copy">
            <h4>${escapeHtml(meta.name)}</h4>
            <p>${escapeHtml(meta.desc)}</p>
            ${pityHint}
          </div>
          <button type="button" class="shell-btn shell-btn-primary cp-open-btn" data-cp-open data-testid="${prefix}-open-btn">
            ✂ 拆开招募包
          </button>
        </div>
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

  const pendingReplaceId = opts?.pendingReplaceMemberId ?? null;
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
      const hasPortrait = Boolean(getMemberPortraitUrl(def.id));
      const isSelectedForReplace = pendingReplaceId === def.id;

      let ctaText = '✨ 招募入队';
      let badgeHtml = '';
      if (isMaxStarDup) {
        const cash = getMemberRecycleGold(def.rarity);
        ctaText = `💰 满星折现 +${cash} 金`;
        badgeHtml = `<span class="cp-dup-badge is-gold">已满 3★ · 自动折现</span>`;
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
        ctaText = isSelectedForReplace ? '👇 请在下方选替换对象' : '🔄 招募并替换队友';
      }

      return `
        <article class="cp-candidate-card rarity-${def.rarity} ${isSelectedForReplace ? 'is-selecting-replace' : ''}" style="--m-color:${getMemberThemeColor(def.id)}" data-testid="${prefix}-opt-${escapeHtml(def.id)}">
          <div class="cp-portrait-box ${hasPortrait ? 'has-portrait' : ''}">
            <span class="cp-rarity-tag rarity-${def.rarity}">${def.rarity}</span>
            <span class="cp-score-pill">基础分 ${def.starScores.join('/')}</span>
            ${renderMemberPortraitHtml(def.id, def.name, 'cp-portrait-img')}
            <div class="cp-name-plate">${escapeHtml(def.name)}</div>
          </div>
          <div class="cp-card-info">
            ${badgeHtml}
            <div class="cp-passive-title">【${escapeHtml(passive.title)}】</div>
            <p class="cp-passive-desc">${escapeHtml(passive.desc)}</p>
            ${boundCard ? `<div class="cp-sig-chip">${def.rarity === 'N' ? '🛠 工具牌' : '✨ 招牌卡'}：《${escapeHtml(boundCard.name)}》</div>` : ''}
          </div>
          <button
            type="button"
            class="shell-btn ${isSelectedForReplace ? 'shell-btn-secondary' : 'shell-btn-primary'} cp-pick-btn"
            data-cp-pick="${escapeHtml(def.id)}"
            data-cp-needs-replace="${!isNonNDup && currentMembers.length >= 5 ? '1' : '0'}"
            data-testid="${prefix}-pick-${escapeHtml(def.id)}"
            ${isSameNDup ? 'disabled' : ''}
          >${ctaText}</button>
        </article>
      `;
    })
    .join('');

  let replaceTrayHtml = '';
  if (pendingReplaceId) {
    const incoming = MEMBER_BY_ID.get(pendingReplaceId);
    const ordered = [...currentMembers].sort((a, b) => a.slotIndex - b.slotIndex);
    replaceTrayHtml = `
      <div class="cp-replace-tray" data-testid="${prefix}-replace-tray">
        <div class="cp-replace-head">
          <span>🔄 选择要替换离队的成员（迎入 <strong>${escapeHtml(incoming?.name ?? pendingReplaceId)}</strong>；离队成员绑定牌将同步移出）</span>
          <button type="button" class="shell-btn shell-btn-ghost cp-cancel-replace" data-cp-cancel-replace>取消</button>
        </div>
        <div class="cp-replace-grid">
          ${ordered
            .map((m) => {
              const def = MEMBER_BY_ID.get(m.defId);
              if (!def) return '';
              const recGold = getMemberRecycleGold(def.rarity);
              const baseVal = getMemberBaseScore(def, m.star) + (m.permBaseScoreBonus ?? 0);
              return `
                <button
                  type="button"
                  class="cp-replace-slot rarity-${def.rarity}"
                  data-cp-replace-slot="${m.slotIndex}"
                  data-testid="${prefix}-replace-slot-${m.slotIndex}"
                >
                  <div class="cp-replace-thumb" style="--m-color:${getMemberThemeColor(def.id)}">
                    ${renderMemberPortraitHtml(def.id, def.name, 'cp-replace-img')}
                  </div>
                  <div class="cp-replace-meta">
                    <span class="cp-replace-pos">${m.slotIndex === 2 ? '3号 C位' : `${m.slotIndex + 1}号位`} · ${def.rarity} ${renderMemberStarsText(m.star, def.rarity)}</span>
                    <strong>${escapeHtml(def.name)}</strong>
                    <small>基础 ${baseVal} · 离队回收 +${recGold} 金</small>
                  </div>
                </button>
              `;
            })
            .join('')}
        </div>
      </div>
    `;
  }

  return `
    <div class="char-pack-opened tier-${pack.tier}" data-testid="${prefix}-opened">
      <div class="cp-opened-head">
        <div>
          <h4>${escapeHtml(meta.name)} · 3 选 1 招募</h4>
          <p>${pack.tier === 'starter' ? '挑选 1 名 R+ 核心加入 3 号 C 位，开启你的第一幕巡演！' : '选 1 名留下（同名自动升星），或全部放弃按最高稀有度回收换金。'}</p>
        </div>
        ${pityHint}
      </div>
      <div class="cp-candidates-grid">${cardsHtml}</div>
      ${replaceTrayHtml}
      ${
        pack.tier !== 'starter'
          ? `
        <div class="cp-opened-footer">
          <button type="button" class="shell-btn shell-btn-ghost cp-abandon-btn" data-cp-abandon data-testid="${prefix}-abandon-btn">
            💰 全部放弃并回收 +${abandonGold} 金币
          </button>
        </div>
      `
          : ''
      }
    </div>
  `;
}

/** 绑定角色卡包交互事件（内置满编替换二步选人状态管理） */
export function bindCharPackEvents(
  host: HTMLElement,
  pack: CharPackPayload,
  currentMembers: readonly RunMemberState[],
  callbacks: CharPackViewCallbacks,
  opts?: { testPrefix?: string; pity?: CharPackPityState },
): void {
  let pendingReplaceId: string | null = null;

  const rerenderLocal = () => {
    host.innerHTML = renderCharPackHtml(pack, currentMembers, {
      ...opts,
      pendingReplaceMemberId: pendingReplaceId,
    });
    attach();
  };

  const attach = () => {
    host.querySelector('[data-cp-open]')?.addEventListener('click', () => {
      callbacks.onOpenPack?.();
    });
    host.querySelectorAll<HTMLButtonElement>('[data-cp-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.cpPick;
        if (!id) return;
        const needsReplace = btn.dataset.cpNeedsReplace === '1';
        if (needsReplace) {
          pendingReplaceId = pendingReplaceId === id ? null : id;
          rerenderLocal();
          return;
        }
        callbacks.onPickMember(id);
      });
    });
    host.querySelector('[data-cp-cancel-replace]')?.addEventListener('click', () => {
      pendingReplaceId = null;
      rerenderLocal();
    });
    host.querySelectorAll<HTMLButtonElement>('[data-cp-replace-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = Number(btn.dataset.cpReplaceSlot);
        if (pendingReplaceId && !Number.isNaN(slot)) {
          const picked = pendingReplaceId;
          pendingReplaceId = null;
          callbacks.onPickMember(picked, slot);
        }
      });
    });
    host.querySelector('[data-cp-abandon]')?.addEventListener('click', () => {
      callbacks.onAbandonPack?.();
    });
  };

  attach();
}
