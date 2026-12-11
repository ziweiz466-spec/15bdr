/**
 * 全局通用磁带塑料盒卡面渲染组件（对齐 public/美术参考/卡牌设计.html）
 * 统一手牌、卡组查看、牌堆、删牌、商店、开包、战利品与中心舞台聚光特写的卡面规范。
 */
import { CARD_BY_ID } from '../content/catalog';
import type { CardDef } from '../content/types';
import type { BattleState, CardInstance } from '../game/battle-types';
import { type DynamicTextToken, getCardDisplayInfo } from '../game/card-preview';
import { buildStaticCardTokens } from '../game/card-preview-text';
import { getCardCraftMeta } from '../game/crafts';
import type { RunCardInstance } from '../game/run-types';
import { getCardCassetteMeta, renderLowPolyCardArtSvg } from './card-art-svg';
import { buildCardTooltipData, highlightCardKeywordsHtml } from './glossary';
import { bindCassetteGlare } from './member-card-renderer';
import { escapeHtml, getSharedTooltip, hideAllTooltips, type TooltipController } from './tooltip';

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

export function getSharedCardTooltip(): TooltipController {
  return getSharedTooltip();
}

export function hideSharedCardTooltip(): void {
  hideAllTooltips();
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
      retain: def.retain || Boolean(input.permRetain) || input.craft === 'emboss',
      nativeRetain: Boolean(def.retain),
      exhaust: def.exhaust,
      backstageSupport: def.backstageSupport,
      backstagePerform: def.backstagePerform,
      destroyOnLeaveBackstage: def.destroyOnLeaveBackstage,
      autoPlayOnDraw: def.autoPlayOnDraw,
      negativeQuest: def.negativeQuest,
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
    autoPlayOnDraw: input.autoPlayOnDraw,
    negativeQuest: input.negativeQuest,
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
      if (t.tone === 'granted') return `<strong class="kw-ref is-granted">${safe}</strong>`;
      return highlightCardKeywordsHtml(safe);
    })
    .join('');
}

function renderInstanceBadgesHtml(card: CardInstance): string {
  const pills: string[] = [];
  if (card.stacks > 1) {
    pills.push(`<span class="pc-inst-pill is-stacks">×${card.stacks}层</span>`);
  }
  if (typeof card.counter === 'number') {
    pills.push(`<span class="pc-inst-pill is-counter">计数 ${card.counter}</span>`);
  }
  if (typeof card.countdown === 'number') {
    pills.push(`<span class="pc-inst-pill is-counter">倒计时 ${card.countdown}</span>`);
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

/** 渲染新版磁带塑料盒统一卡面 HTML（复用 .play-card.c-* 外观） */
export function renderUnifiedCardHtml(
  input: UnifiedCardInput,
  opts: UnifiedCardRenderOptions = {},
): string {
  const card = toReadonlyCardInstance(input);
  if (!card) return '';

  const variant = opts.variant ?? 'display';
  const tag = opts.tagName ?? 'article';
  const info = opts.battleState ? getCardDisplayInfo(opts.battleState, card) : null;
  const textHtml = renderDynamicTokensHtml(info ? info.dynamicTokens : buildStaticCardTokens(card));
  const meta = getCardCassetteMeta(card);

  const craftMeta = getCardCraftMeta(card.craft);
  const enemyBadge = variant === 'hand' ? info?.enemyBadge : undefined;
  const classes = [
    'play-card',
    `c-${card.color}`,
    craftMeta ? `craft-${craftMeta.id}` : '',
    variant === 'display' ? 'is-display-card' : '',
    info?.conditionActive ? 'has-condition-glow' : '',
    enemyBadge ? `has-enemy-${enemyBadge.tone}` : '',
    ...(opts.extraClasses ?? []),
  ]
    .filter(Boolean)
    .join(' ');
  const enemyBadgeHtml = enemyBadge
    ? `<div class="pc-enemy-badge tone-${enemyBadge.tone}" data-testid="card-enemy-badge">${
        enemyBadge.colorTag ? `<span class="pc-enemy-dot c-${enemyBadge.colorTag}" aria-hidden="true"></span>` : ''
      }<span>${escapeHtml(enemyBadge.text)}</span></div>`
    : '';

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
    <${tag}${typeAttr} class="${classes}" data-rarity="${escapeHtml(card.rarity)}" data-rarity-tier="${meta.rarityTier}"${disabledAttr}${styleAttr}${extraAttrs}>
      ${opts.overlayTopHtml ?? ''}
      <div class="pc-sleeve">
        <div class="pc-inner-lip"></div>
        <div class="pc-glare"></div>
        <div class="pc-paper">
          <div class="pc-left-spine">
            <span class="pc-spine-type">${meta.typeTag}</span>
            <span class="pc-spine-code">${meta.serial}</span>
          </div>
          <div class="pc-rarity-sticker">
            <div class="pc-sticker-ribbon">${meta.rarityLabel}</div>
          </div>
          <div class="pc-band">
            <span class="pc-title">${escapeHtml(card.name)}</span>
            ${qtyHtml}
          </div>
          <div class="pc-art">
            <div class="pc-art-pattern"></div>
            <div class="pc-art-watermark">${meta.watermark}</div>
            ${renderLowPolyCardArtSvg(meta.artKind)}
            ${enemyBadgeHtml}
          </div>
          <svg class="pc-art-slash" viewBox="0 0 200 22" preserveAspectRatio="none" aria-hidden="true">
            <line x1="0" y1="20" x2="200" y2="1" stroke="#14151a" stroke-width="2.6"/>
          </svg>
          <div class="pc-body">
            <div class="pc-text-wrap"><p class="pc-text">${textHtml}</p></div>
            ${badgeHtml}
            ${opts.footerHtml ?? ''}
            <div class="pc-footer-micro" aria-hidden="true">
              <svg class="pc-micro-barcode" viewBox="0 0 36 10">
                <rect x="0" y="0" width="2" height="10"/><rect x="3" y="0" width="1" height="10"/>
                <rect x="6" y="0" width="3" height="10"/><rect x="11" y="0" width="1" height="10"/>
                <rect x="14" y="0" width="2" height="10"/><rect x="18" y="0" width="4" height="10"/>
                <rect x="24" y="0" width="1" height="10"/><rect x="27" y="0" width="2" height="10"/>
                <rect x="31" y="0" width="3" height="10"/>
              </svg>
              <span>MIXTAPE // ${meta.rarityLabel}</span>
            </div>
          </div>
        </div>
      </div>
    </${tag}>
  `;
}

/** 为容器内的 .play-card 统一绑定防遮挡词条 Tooltip 与塑料高光随动 */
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

  bindCassetteGlare(container, selector);

  container.querySelectorAll<HTMLElement>(selector).forEach((el) => {
    const card = resolveCard(el);
    if (!card) return;
    const dynamicText = battleState
      ? getCardDisplayInfo(battleState, card).dynamicText
      : buildStaticCardTokens(card).map((t) => t.text).join('');
    const modifierNotes = battleState ? getCardDisplayInfo(battleState, card).modifierNotes : undefined;
    const payload = buildCardTooltipData(battleState, card, dynamicText, { modifierNotes });

    el.addEventListener('pointerenter', (e) =>
      tooltip.show(payload, e.clientX, e.clientY, { anchorEl: el, preferSide: 'right', padAnchorX: 6 }),
    );
    el.addEventListener('pointerleave', () => tooltip.hide());
  });
}
