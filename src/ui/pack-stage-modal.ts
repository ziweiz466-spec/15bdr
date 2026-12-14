/**
 * P3-8d 全局统一模态开包舞台（开幕 / 战利品 / 商店 / 排练室 / 事件全复用）
 * 统一驱动撕封聚能爆光动画、逐张 3D 翻卡、稀有度光柱与 WebAudio 分层撕包音效。
 */
import { CARD_BY_ID } from '../content/catalog';
import { PACK_TIER_META } from '../game/card-pack';
import { CHAR_PACK_TIER_META } from '../game/char-pack';
import type { RunController } from '../game/run-state';
import type { CardPackPayload, CharPackPayload, CharPackPityState, RunMemberState } from '../game/run-types';
import { bindCardPackEvents, type CardPackViewCallbacks, renderCardPackHtml } from './card-pack-view';
import { bindCharPackEvents, type CharPackViewCallbacks, renderCharPackHtml } from './char-pack-view';
import { closeCharReplaceModal } from './char-replace-modal';
import { hideSharedCardTooltip } from './card-renderer';
import { type PackGrade, playPackCardFlipSfx, playPackClaimSfx, playPackTearSfx } from './pack-audio';
import { openRunRosterModal } from './roster-modal';
import { openDeckViewerModal } from './run-hud';
import { escapeHtml } from './tooltip';

export interface PackStageInspectActions {
  onOpenDeck?: () => void;
  onOpenRoster?: () => void;
  deckCount?: number;
}

/** 生成全屏开包舞台右上角「查看阵容 / 查看卡组 / 返回关闭」顶层操作栏 */
export function renderPackStageHeadActionsHtml(opts?: {
  closeLabel?: string;
  hasDeckAction?: boolean;
  hasRosterAction?: boolean;
  deckCount?: number;
}): string {
  const btns: string[] = [];
  if (opts?.hasRosterAction) {
    btns.push(
      '<button type="button" class="shell-btn shell-btn-ghost pack-stage-util-btn" data-pack-open-roster data-testid="pack-stage-roster-btn">★ 查看阵容</button>',
    );
  }
  if (opts?.hasDeckAction) {
    const countText = typeof opts.deckCount === 'number' ? ` (${opts.deckCount})` : '';
    btns.push(
      `<button type="button" class="shell-btn shell-btn-ghost pack-stage-util-btn" data-pack-open-deck data-testid="pack-stage-deck-btn">🃏 查看卡组${countText}</button>`,
    );
  }
  if (opts?.closeLabel) {
    btns.push(
      `<button type="button" class="shell-btn shell-btn-ghost pack-stage-util-btn" data-pack-stage-close>${escapeHtml(opts.closeLabel)}</button>`,
    );
  }
  return btns.length > 0 ? `<div class="pack-stage-head-actions">${btns.join('')}</div>` : '';
}

/** 绑定开包舞台顶层「查看阵容 / 查看卡组 / 关闭」按钮事件 */
export function bindPackStageHeadActions(
  host: HTMLElement,
  actions?: { onOpenDeck?: () => void; onOpenRoster?: () => void; onClose?: () => void },
): void {
  host.querySelector('[data-pack-open-deck]')?.addEventListener('click', () => {
    hideSharedCardTooltip();
    actions?.onOpenDeck?.();
  });
  host.querySelector('[data-pack-open-roster]')?.addEventListener('click', () => {
    hideSharedCardTooltip();
    actions?.onOpenRoster?.();
  });
  host.querySelector('[data-pack-stage-close]')?.addEventListener('click', () => {
    closeCharReplaceModal();
    hideSharedCardTooltip();
    actions?.onClose?.();
  });
}

/** 为 RunController 房间构建标准全屏开包舞台查看卡组/阵容回调 */
export function createRunPackStageInspectActions(
  run: RunController,
  onAfterAllocate?: () => void,
): PackStageInspectActions {
  return {
    deckCount: run.state.deck.length,
    onOpenDeck: () => openDeckViewerModal(document.body, run.state.deck),
    onOpenRoster: () => openRunRosterModal(run, { onAllocated: () => onAfterAllocate?.() }),
  };
}

/** 记录刚撕开待播首次翻卡入场动画的 packKey，防止点选按钮重绘时反复重播翻卡 */
const pendingRevealKeys = new Set<string>();

function getCardPackRevealKey(pack: CardPackPayload, prefix: string): string {
  return `card:${prefix}:${pack.tier}:${pack.cards.map((c) => c.cardId).join(',')}`;
}

function getCharPackRevealKey(pack: CharPackPayload, prefix: string): string {
  return `char:${prefix}:${pack.tier}:${pack.options.map((o) => o.memberDefId).join(',')}`;
}

function resolveCardPackGrade(pack: CardPackPayload): PackGrade {
  if (pack.tier === 'master') return 'super';
  const hasRareOrCraft = pack.cards.some(
    (c) => CARD_BY_ID.get(c.cardId)?.rarity === 'rare' || Boolean(c.craft),
  );
  return hasRareOrCraft || pack.tier === 'select' ? 'high' : 'normal';
}

function resolveCharPackGrade(pack: CharPackPayload): PackGrade {
  if (pack.options.some((o) => o.rarity === 'SSR' || o.rarity === 'UR')) return 'super';
  if (pack.tier === 'high' || pack.options.some((o) => o.rarity === 'SR')) return 'high';
  return 'normal';
}

function runTearTransition(host: HTMLElement, grade: PackGrade, revealKey: string, onProceed: () => void): void {
  const wrap = host.querySelector<HTMLElement>('.pack-stage-sealed-wrap');
  pendingRevealKeys.add(revealKey);
  playPackTearSfx(grade);
  if (!wrap) {
    onProceed();
    return;
  }
  if (wrap.classList.contains('is-tearing')) return;
  wrap.classList.add('is-tearing');
  window.setTimeout(() => {
    onProceed();
  }, 320);
}

/** 渲染全局统一模态卡牌包舞台 HTML（也可传 inline=true 嵌入式呈现） */
export function renderCardPackStageHtml(
  pack: CardPackPayload,
  opts?: {
    testPrefix?: string;
    title?: string;
    closeLabel?: string;
    inline?: boolean;
    hasDeckAction?: boolean;
    hasRosterAction?: boolean;
    deckCount?: number;
  },
): string {
  const prefix = opts?.testPrefix ?? 'pack';
  const meta = PACK_TIER_META[pack.tier];
  const revealKey = getCardPackRevealKey(pack, prefix);
  const freshReveal = pack.opened && !pack.confirmed && pendingRevealKeys.has(revealKey);
  const inner = renderCardPackHtml(pack, { testPrefix: prefix });

  const content = !pack.opened
    ? `<div class="pack-stage-sealed-wrap"><div class="pack-stage-burst" aria-hidden="true"></div>${inner}</div>`
    : `<div class="pack-stage-body ${freshReveal ? 'is-fresh-reveal' : ''}">${inner}</div>`;

  if (opts?.inline) {
    return `<div class="pack-stage-inline" data-pack-stage-key="${escapeHtml(revealKey)}">${content}</div>`;
  }

  return `
    <div class="pack-stage-overlay" data-testid="${prefix}-stage-modal">
      <div class="pack-stage-shell ${!pack.opened ? 'is-sealed-mode' : ''}" data-pack-stage-key="${escapeHtml(revealKey)}">
        <div class="pack-stage-head">
          <h3 class="pack-stage-title">🃏 ${escapeHtml(opts?.title ?? meta.name)}</h3>
          ${renderPackStageHeadActionsHtml(opts)}
        </div>
        ${content}
      </div>
    </div>
  `;
}

/** 绑定全局统一卡牌包舞台交互（含撕封动画、翻卡音效与稀有光柱标注） */
export function bindCardPackStageEvents(
  host: HTMLElement,
  pack: CardPackPayload,
  cb: CardPackViewCallbacks & { onClose?: () => void; onOpenDeck?: () => void; onOpenRoster?: () => void },
  opts?: { testPrefix?: string },
): void {
  const prefix = opts?.testPrefix ?? 'pack';
  const revealKey = getCardPackRevealKey(pack, prefix);

  // 为稀有或带工艺的槽位挂载光柱 class
  if (pack.opened && !pack.confirmed) {
    pack.cards.forEach((opt) => {
      const isRare = CARD_BY_ID.get(opt.cardId)?.rarity === 'rare';
      if (isRare || opt.craft) {
        host.querySelector(`[data-testid="${prefix}-slot-${opt.slotIndex}"]`)?.classList.add('has-rare-beam');
      }
    });
    if (pendingRevealKeys.has(revealKey)) {
      pendingRevealKeys.delete(revealKey);
      pack.cards.forEach((opt, i) => {
        const isRare = CARD_BY_ID.get(opt.cardId)?.rarity === 'rare';
        const hl = isRare && opt.craft ? 'super' : isRare || opt.craft ? 'high' : 'none';
        playPackCardFlipSfx(i, hl, 0.04 + i * 0.13);
      });
    }
  }

  bindCardPackEvents(host, {
    onOpenPack: () => {
      runTearTransition(host, resolveCardPackGrade(pack), revealKey, () => cb.onOpenPack?.());
    },
    onDecideCard: cb.onDecideCard,
    onRecycleAll: cb.onRecycleAll,
    onConfirm: () => {
      playPackClaimSfx();
      cb.onConfirm();
    },
  });

  bindPackStageHeadActions(host, cb);
}

/** 渲染全局统一模态角色招募包舞台 HTML（也可传 inline=true 用于开幕整备 Step 1） */
export function renderCharPackStageHtml(
  pack: CharPackPayload,
  currentMembers: readonly RunMemberState[],
  opts?: {
    testPrefix?: string;
    pity?: CharPackPityState;
    title?: string;
    closeLabel?: string;
    inline?: boolean;
    hasDeckAction?: boolean;
    hasRosterAction?: boolean;
    deckCount?: number;
  },
): string {
  const prefix = opts?.testPrefix ?? 'char-pack';
  const meta = CHAR_PACK_TIER_META[pack.tier];
  const revealKey = getCharPackRevealKey(pack, prefix);
  const freshReveal = pack.opened && !pack.resolved && pendingRevealKeys.has(revealKey);
  const inner = renderCharPackHtml(pack, currentMembers, { testPrefix: prefix, pity: opts?.pity });

  const content = !pack.opened
    ? `<div class="pack-stage-sealed-wrap"><div class="pack-stage-burst" aria-hidden="true"></div>${inner}</div>`
    : `<div class="pack-stage-body ${freshReveal ? 'is-fresh-reveal' : ''}">${inner}</div>`;

  if (opts?.inline) {
    return `<div class="pack-stage-inline" data-pack-stage-key="${escapeHtml(revealKey)}">${content}</div>`;
  }

  return `
    <div class="pack-stage-overlay" data-testid="${prefix}-stage-modal">
      <div class="pack-stage-shell ${!pack.opened ? 'is-sealed-mode' : ''}" data-pack-stage-key="${escapeHtml(revealKey)}">
        <div class="pack-stage-head">
          <h3 class="pack-stage-title">🎤 ${escapeHtml(opts?.title ?? meta.name)}</h3>
          ${renderPackStageHeadActionsHtml(opts)}
        </div>
        ${content}
      </div>
    </div>
  `;
}

/** 绑定全局统一角色包舞台交互（含撕封动画、SSR/SR 逐张翻卡闪音与招募确认音效） */
export function bindCharPackStageEvents(
  host: HTMLElement,
  pack: CharPackPayload,
  currentMembers: readonly RunMemberState[],
  cb: CharPackViewCallbacks & { onClose?: () => void; onOpenDeck?: () => void; onOpenRoster?: () => void },
  opts?: { testPrefix?: string; pity?: CharPackPityState },
): void {
  const prefix = opts?.testPrefix ?? 'char-pack';
  const revealKey = getCharPackRevealKey(pack, prefix);

  if (pack.opened && !pack.resolved && pendingRevealKeys.has(revealKey)) {
    pendingRevealKeys.delete(revealKey);
    pack.options.forEach((opt, i) => {
      const hl = opt.rarity === 'SSR' || opt.rarity === 'UR' ? 'super' : opt.rarity === 'SR' ? 'high' : 'none';
      playPackCardFlipSfx(i, hl, 0.04 + i * 0.13);
    });
  }

  bindCharPackEvents(
    host,
    pack,
    currentMembers,
    {
      onOpenPack: () => {
        runTearTransition(host, resolveCharPackGrade(pack), revealKey, () => cb.onOpenPack?.());
      },
      onPickMember: (memberDefId, slot) => {
        playPackClaimSfx();
        cb.onPickMember(memberDefId, slot);
      },
      onRerollPack: () => {
        playPackTearSfx('high');
        cb.onRerollPack?.();
      },
      onAbandonPack: () => {
        playPackClaimSfx();
        cb.onAbandonPack?.();
      },
    },
    opts,
  );

  bindPackStageHeadActions(host, cb);
}

/** 标记外部（如商店买完包直接打开）即将在下次渲染时播首次翻卡动效 */
export function markPackPendingReveal(kind: 'card' | 'char', pack: CardPackPayload | CharPackPayload, prefix: string): void {
  const key =
    kind === 'card'
      ? getCardPackRevealKey(pack as CardPackPayload, prefix)
      : getCharPackRevealKey(pack as CharPackPayload, prefix);
  pendingRevealKeys.add(key);
}
