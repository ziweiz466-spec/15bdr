/**
 * 全局通用 5 要素卡面渲染组件（P2-3d）
 * 统一手牌、卡组查看、抽/弃/消耗堆、检视牌堆顶、删牌、乐器行商店、战后三选一与 LV2 专属三选一的卡面规范。
 */
import { CARD_BY_ID } from '../content/catalog';
import type { CardDef } from '../content/types';
import type { BattleState, CardInstance } from '../game/battle-types';
import { type DynamicTextToken, getCardDisplayInfo } from '../game/card-preview';
import { getCardCraftMeta } from '../game/crafts';
import type { RunCardInstance } from '../game/run-types';
import { renderCardArtSvg } from './battle-art';
import { buildCardTooltipData, highlightCardKeywordsHtml } from './glossary';
import { escapeHtml, TooltipController } from './tooltip';

export type UnifiedCardInput = CardInstance | RunCardInstance | CardDef | string;
export type UnifiedCardVariant = 'hand' | 'display';

export interface UnifiedCardRenderOptions {
  variant?: UnifiedCardVariant;
  battleState?: BattleState | null;
  tagName?: 'article' | 'button' | 'div';
  extraClasses?: readonly string[];
  attrs?: Record<string, string | number | boolean | undefined>;
  style?: string;
  disabled?: boolean;
  badgeCount?: number;
  overlayTopHtml?: string;
  footerHtml?: string;
  showInstanceBadges?: boolean;
}

let sharedTooltip: TooltipController | null = null;

export function getSharedCardTooltip(): TooltipController {
  if (!sharedTooltip) {
    sharedTooltip = new TooltipController(document.body);
  }
  return sharedTooltip;
}

export function hideSharedCardTooltip(): void {
  sharedTooltip?.hide();
}

function isBattleCardInstance(input: CardInstance | RunCardInstance | CardDef): input is CardInstance {
  return 'stacks' in input && 'name' in input && 'color' in input;
}

function isRunCardInstance(input: CardInstance | RunCardInstance | CardDef): input is RunCardInstance {
  return 'defId' in input && 'uid' in input && !('stacks' in input);
}

/** 将 CardDef / RunCardInstance / defId / CardInstance 统一转换为可渲染的 CardInstance */
export function toReadonlyCardInstance(input: UnifiedCardInput): CardInstance | null {
  if (typeof input === 'string') {
    const def = CARD_BY_ID.get(input);
    return def ? toReadonlyCardInstance(def) : null;
  }
  if (isBattleCardInstance(input)) {
    return input;
  }
  if (isRunCardInstance(input)) {
    const def = CARD_BY_ID.get(input.defId);
    if (!def) return null;
    return {
      uid: input.uid,
      defId: def.id,
      name: def.name,
      color: def.color,
      rarity: def.rarity,
      text: def.text,
      tooltip: def.tooltip,
      keywords: [...(def.keywords ?? [])],
      requiresTarget: def.requiresTarget,
      retain: def.retain || Boolean(input.permRetain),
      exhaust: def.exhaust,
      backstageSupport: def.backstageSupport,
      backstagePerform: def.backstagePerform,
      destroyOnLeaveBackstage: def.destroyOnLeaveBackstage,
      playCountValue: def.playCountValue,
      backstageTrigger: def.backstageTrigger,
      costs: def.costs,
      playEffects: def.playEffects,
      onDiscarded: def.onDiscarded,
      performEffects: def.performEffects,
      stacks: 1,
      counter: def.initialCounter,
      runCardUid: input.uid,
      permBonusScore: input.permBonusScore,
      craft: input.craft,
    };
  }
  return {
    uid: input.id,
    defId: input.id,
    name: input.name,
    color: input.color,
    rarity: input.rarity,
    text: input.text,
    tooltip: input.tooltip,
    keywords: [...(input.keywords ?? [])],
    requiresTarget: input.requiresTarget,
    retain: input.retain,
    exhaust: input.exhaust,
    backstageSupport: input.backstageSupport,
    backstagePerform: input.backstagePerform,
    destroyOnLeaveBackstage: input.destroyOnLeaveBackstage,
    playCountValue: input.playCountValue,
    backstageTrigger: input.backstageTrigger,
    costs: input.costs,
    playEffects: input.playEffects,
    onDiscarded: input.onDiscarded,
    performEffects: input.performEffects,
    stacks: 1,
    counter: input.initialCounter,
  };
}

export function renderDynamicTokensHtml(tokens: readonly DynamicTextToken[]): string {
  return tokens
    .map((t) => {
      const safe = escapeHtml(t.text);
      if (t.tone === 'buff') return `<span class="dyn-num is-buff">${safe}</span>`;
      if (t.tone === 'nerf') return `<span class="dyn-num is-nerf">${safe}</span>`;
      return highlightCardKeywordsHtml(safe);
    })
    .join('');
}

function renderInstanceBadgesHtml(card: CardInstance): string {
  const pills: string[] = [];
  if (card.stacks > 1) {
    pills.push(`<span class="pc-inst-pill is-stacks">×${card.stacks}层</span>`);
  }
  if (card.retain && !card.text.includes('保留')) {
    pills.push('<span class="pc-inst-pill is-retain">📌 保留</span>');
  }
  if (typeof card.counter === 'number') {
    pills.push(`<span class="pc-inst-pill is-counter">计数 ${card.counter}</span>`);
  }
  if (typeof card.countdown === 'number') {
    pills.push(`<span class="pc-inst-pill is-counter">倒计时 ${card.countdown}</span>`);
  }
  if (typeof card.permBonusScore === 'number' && card.permBonusScore !== 0) {
    const sign = card.permBonusScore > 0 ? `+${card.permBonusScore}` : `${card.permBonusScore}`;
    pills.push(`<span class="pc-inst-pill is-perm">${sign} 持久</span>`);
  }
  const craftMeta = getCardCraftMeta(card.craft);
  if (craftMeta) {
    pills.push(`<span class="pc-inst-pill is-craft-${craftMeta.id}">${escapeHtml(craftMeta.badge)}</span>`);
  }
  if (pills.length === 0) return '';
  return `<div class="pc-inst-pills">${pills.join('')}</div>`;
}

function formatAttrs(attrs: Record<string, string | number | boolean | undefined> | undefined): string {
  if (!attrs) return '';
  const parts: string[] = [];
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (v === true) parts.push(k);
    else parts.push(`${k}="${escapeHtml(String(v))}"`);
  }
  return parts.length > 0 ? ` ${parts.join(' ')}` : '';
}

/** 渲染深炭黑+酸橙斜纹标准卡背 HTML */
export function renderCardBackHtml(options: { extraClasses?: readonly string[]; label?: string } = {}): string {
  const classes = ['card-back', ...(options.extraClasses ?? [])].filter(Boolean).join(' ');
  const label = options.label ?? '15G // LIVE';
  return `
    <span class="${classes}" aria-hidden="true">
      <span class="card-back-stripe"></span>
      <span class="card-back-logo">${escapeHtml(label)}</span>
    </span>
  `;
}

/** 渲染符合 6 件套规范的统一卡面 HTML（复用 .play-card.c-* 外观） */
export function renderUnifiedCardHtml(
  input: UnifiedCardInput,
  opts: UnifiedCardRenderOptions = {},
): string {
  const card = toReadonlyCardInstance(input);
  if (!card) return '';

  const variant = opts.variant ?? 'display';
  const tag = opts.tagName ?? 'article';
  const info = opts.battleState ? getCardDisplayInfo(opts.battleState, card) : null;
  const textHtml = info
    ? renderDynamicTokensHtml(info.dynamicTokens)
    : highlightCardKeywordsHtml(escapeHtml(card.text));

  const craftMeta = getCardCraftMeta(card.craft);
  const classes = [
    'play-card',
    `c-${card.color}`,
    craftMeta ? `craft-${craftMeta.id}` : '',
    variant === 'display' ? 'is-display-card' : '',
    info?.conditionActive ? 'has-condition-glow' : '',
    ...(opts.extraClasses ?? []),
  ]
    .filter(Boolean)
    .join(' ');

  const showBadges = opts.showInstanceBadges ?? variant === 'display';
  const badgeHtml = showBadges ? renderInstanceBadgesHtml(card) : '';
  const qtyHtml =
    typeof opts.badgeCount === 'number' && opts.badgeCount > 1
      ? `<span class="pc-qty-pill">×${opts.badgeCount}</span>`
      : '';

  const typeAttr = tag === 'button' ? ' type="button"' : '';
  const disabledAttr = opts.disabled ? ' disabled' : '';
  const styleAttr = opts.style ? ` style="${escapeHtml(opts.style)}"` : '';
  const extraAttrs = formatAttrs(opts.attrs);

  return `
    <${tag}${typeAttr} class="${classes}"${disabledAttr}${styleAttr}${extraAttrs}>
      ${opts.overlayTopHtml ?? ''}
      <div class="pc-band">
        <span class="pc-title">${escapeHtml(card.name)}</span>
        <span class="pc-band-right">
          ${qtyHtml}
          <span class="rarity-gem ${card.rarity}" aria-label="${escapeHtml(card.rarity)}"></span>
        </span>
      </div>
      <div class="pc-art">${renderCardArtSvg(card.color)}</div>
      <div class="pc-body">
        <p class="pc-text">${textHtml}</p>
        ${badgeHtml}
        ${opts.footerHtml ?? ''}
      </div>
    </${tag}>
  `;
}

/** 为容器内的 .play-card 统一绑定防遮挡词条 Tooltip */
export function bindUnifiedCardTooltips(
  container: HTMLElement,
  resolveCard: (el: HTMLElement) => CardInstance | null,
  options?: {
    tooltip?: TooltipController;
    battleState?: BattleState | null;
    selector?: string;
  },
): void {
  const tooltip = options?.tooltip ?? getSharedCardTooltip();
  const selector = options?.selector ?? '.play-card';
  const battleState = options?.battleState ?? null;

  container.querySelectorAll<HTMLElement>(selector).forEach((el) => {
    const card = resolveCard(el);
    if (!card) return;
    const dynamicText = battleState ? getCardDisplayInfo(battleState, card).dynamicText : card.text;
    const modifierNotes = battleState ? getCardDisplayInfo(battleState, card).modifierNotes : undefined;
    const payload = buildCardTooltipData(battleState, card, dynamicText, { modifierNotes });

    el.addEventListener('pointerenter', (e) =>
      tooltip.show(payload, e.clientX, e.clientY, { anchorEl: el, preferSide: 'right', padAnchorX: 6 }),
    );
    el.addEventListener('pointerleave', () => tooltip.hide());
  });
}
