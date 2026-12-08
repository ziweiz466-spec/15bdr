/**
 * P3-8d 全局统一模态开包舞台（开幕 / 战利品 / 商店 / 排练室 / 事件全复用）
 * 统一驱动撕封聚能爆光动画、逐张 3D 翻卡、稀有度光柱与 WebAudio 分层撕包音效。
 */
import { CARD_BY_ID } from '../content/catalog';
import { PACK_TIER_META } from '../game/card-pack';
import { CHAR_PACK_TIER_META } from '../game/char-pack';
import type { CardPackPayload, CharPackPayload, CharPackPityState, RunMemberState } from '../game/run-types';
import { bindCardPackEvents, type CardPackViewCallbacks, renderCardPackHtml } from './card-pack-view';
import { bindCharPackEvents, type CharPackViewCallbacks, renderCharPackHtml } from './char-pack-view';
import { closeCharReplaceModal } from './char-replace-modal';
import { hideSharedCardTooltip } from './card-renderer';
import { type PackGrade, playPackCardFlipSfx, playPackClaimSfx, playPackTearSfx } from './pack-audio';
import { escapeHtml } from './tooltip';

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
  opts?: { testPrefix?: string; title?: string; closeLabel?: string; inline?: boolean },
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
          ${
            opts?.closeLabel
              ? `<button type="button" class="shell-btn shell-btn-ghost" data-pack-stage-close>${escapeHtml(opts.closeLabel)}</button>`
              : ''
          }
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
  cb: CardPackViewCallbacks & { onClose?: () => void },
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

  host.querySelector('[data-pack-stage-close]')?.addEventListener('click', () => {
    closeCharReplaceModal();
    hideSharedCardTooltip();
    cb.onClose?.();
  });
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
          ${
            opts?.closeLabel
              ? `<button type="button" class="shell-btn shell-btn-ghost" data-pack-stage-close>${escapeHtml(opts.closeLabel)}</button>`
              : ''
          }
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
  cb: CharPackViewCallbacks & { onClose?: () => void },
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

  host.querySelector('[data-pack-stage-close]')?.addEventListener('click', () => {
    closeCharReplaceModal();
    hideSharedCardTooltip();
    cb.onClose?.();
  });
}

/** 标记外部（如商店买完包直接打开）即将在下次渲染时播首次翻卡动效 */
export function markPackPendingReveal(kind: 'card' | 'char', pack: CardPackPayload | CharPackPayload, prefix: string): void {
  const key =
    kind === 'card'
      ? getCardPackRevealKey(pack as CardPackPayload, prefix)
      : getCharPackRevealKey(pack as CharPackPayload, prefix);
  pendingRevealKeys.add(key);
}
