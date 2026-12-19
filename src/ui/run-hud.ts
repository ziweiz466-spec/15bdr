/**
 * 局内持久顶部 HUD（金币 / 排练点 / 幕数层数 / 遗物栏 / 查看卡组）与统一 5 要素查看卡组弹窗
 */
import { BLESSING_BY_ID, CARD_BY_ID, MEMBER_BY_ID, RELIC_BY_ID } from '../content/catalog';
import type { CardColor, CardDef } from '../content/types';
import type { CardInstance } from '../game/battle-types';
import { RUN_PHASE_LABELS } from '../game/run-state';
import type { RunCardInstance, RunState } from '../game/run-types';
import {
  bindUnifiedCardTooltips,
  hideSharedCardTooltip,
  renderUnifiedCardHtml,
  toReadonlyCardInstance,
  type UnifiedCardInput,
} from './card-renderer';
import { renderBatteryStaminaHtml } from './roster-modal';
import { getRelicRunCounter } from './relic-visuals';
import { escapeHtml } from './tooltip';

export interface DeckCardGroup {
  card: CardDef;
  sample: CardInstance;
  count: number;
}

export interface DeckCardItem {
  card: CardDef;
  sample: CardInstance;
}

export interface DeckSummary {
  total: number;
  byColor: Record<'red' | 'blue' | 'yellow' | 'other', number>;
  groups: DeckCardGroup[];
  items: DeckCardItem[];
}

export interface RunHudCallbacks {
  onReturnTitle: () => void;
  onOpenDeck?: () => void;
  onOpenMap?: () => void;
  onOpenRoster?: () => void;
  onOpenRehearsal?: () => void;
  onOpenSettings?: () => void;
}

const COLOR_ORDER: Record<CardColor, number> = {
  red: 0,
  blue: 1,
  yellow: 2,
  prism: 3,
  white: 4,
  green: 5,
  purple: 6,
  black: 7,
};

function buildInstanceSignature(sample: CardInstance, def: CardDef): string {
  const permRetain = Boolean(sample.retain && !def.retain);
  const permScore = sample.permBonusScore ?? 0;
  const craft = sample.craft ?? '';
  return `${def.id}::${permRetain ? 'R' : ''}::${permScore}::${craft}`;
}

/** 统计并按颜色 → 名称稳定排序主牌组（items 逐张一一列出，不合并收纳） */
export function summarizeRunDeck(deck: readonly UnifiedCardInput[]): DeckSummary {
  const grouped = new Map<string, DeckCardGroup>();
  const items: DeckCardItem[] = [];
  const byColor = { red: 0, blue: 0, yellow: 0, other: 0 };

  for (const entry of deck) {
    const sample = toReadonlyCardInstance(entry);
    if (!sample) continue;
    const def = CARD_BY_ID.get(sample.defId);
    if (!def) continue;

    if (def.color === 'red' || def.color === 'blue' || def.color === 'yellow') {
      byColor[def.color] += 1;
    } else {
      byColor.other += 1;
    }

    items.push({ card: def, sample });

    const sig = buildInstanceSignature(sample, def);
    const existing = grouped.get(sig);
    if (existing) {
      existing.count += 1;
    } else {
      grouped.set(sig, { card: def, sample, count: 1 });
    }
  }

  const sortByColorName = (a: { card: CardDef }, b: { card: CardDef }) => {
    const cDiff = COLOR_ORDER[a.card.color] - COLOR_ORDER[b.card.color];
    if (cDiff !== 0) return cDiff;
    return a.card.name.localeCompare(b.card.name, 'zh-Hans-CN');
  };

  items.sort(sortByColorName);
  const groups = [...grouped.values()].sort(sortByColorName);

  return { total: deck.length, byColor, groups, items };
}

function formatFloorLabel(state: RunState): string {
  if (state.floor <= 0 && state.phase === 'depart') return `第 ${state.act} 幕 · 出发整备`;
  return `第 ${state.act} 幕 · 第 ${state.floor} / 10 层`;
}

function renderRelicStrip(state: RunState): string {
  const relicIds = state.relicIds;
  const blessingDef = state.blessingId ? BLESSING_BY_ID.get(state.blessingId) : undefined;
  if (relicIds.length === 0 && !blessingDef) {
    return `
      <div class="hud-relic-strip is-empty" data-testid="hud-relics" title="击败精英战或开启第 6 层赞助宝箱可获得遗物">
        <span class="hud-relic-label">🏅 遗物</span>
        <span class="hud-relic-empty">暂无遗物</span>
      </div>
    `;
  }
  const blessingChip = blessingDef
    ? (() => {
        const counter = getRelicRunCounter(state, blessingDef.id);
        const tip = `启程祝福 · ${blessingDef.name}：${blessingDef.text}${counter.detail ? `\n${counter.detail}` : ''}`;
        const countHtml = counter.badge ? `<span class="hud-relic-count" data-testid="hud-relic-counter">${escapeHtml(counter.badge)}</span>` : '';
        return `<span class="hud-relic-chip is-blessing rarity-${blessingDef.rarity}" data-relic-id="${escapeHtml(blessingDef.id)}" data-testid="hud-blessing-chip" title="${escapeHtml(tip)}">${escapeHtml(`${blessingDef.icon ?? '✨'} ${blessingDef.name}`)}${countHtml}</span>`;
      })()
    : '';
  const chips = relicIds
    .map((id) => {
      const def = RELIC_BY_ID.get(id);
      const label = def ? `${def.icon ?? '🏅'} ${def.name}` : id;
      const counter = getRelicRunCounter(state, id);
      const tip = def
        ? `${def.name}：${def.text}${counter.detail ? `\n${counter.detail}` : ''}`
        : id;
      const rarityCls = def ? `rarity-${def.rarity}` : 'rarity-common';
      const countHtml = counter.badge
        ? `<span class="hud-relic-count" data-testid="hud-relic-counter">${escapeHtml(counter.badge)}</span>`
        : '';
      return `<span class="hud-relic-chip ${rarityCls}" data-relic-id="${escapeHtml(id)}" title="${escapeHtml(tip)}">${escapeHtml(label)}${countHtml}</span>`;
    })
    .join('');
  return `
    <div class="hud-relic-strip" data-testid="hud-relics" title="当前持有 ${relicIds.length} 件遗物${blessingDef ? ' + 1 启程祝福' : ''}">
      <span class="hud-relic-label">🏅 遗物 ${relicIds.length}</span>
      <div class="hud-relic-list">${blessingChip}${chips}</div>
    </div>
  `;
}

/** 渲染局内持久顶部 HUD HTML */
export function renderRunHudHtml(state: RunState): string {
  const coreCount = state.members.filter((m) => MEMBER_BY_ID.get(m.defId)?.rarity !== 'N').length;
  const totalStars = state.members.reduce(
    (s, m) => s + (MEMBER_BY_ID.get(m.defId)?.rarity === 'N' ? 0 : m.star),
    0,
  );
  const pts = state.rehearsalPoints ?? 0;
  const rosterTitle =
    pts > 0
      ? `点击查看阵容详情并分配 ${pts} 点排练点（1★/2★ +2，3★双倍 +4）`
      : '点击查看当前 5 名乐队成员详情、能力值与绑定招牌卡';

  const mapLabel = state.map ? `🗺 地图` : `★ 阵容`;
  const mapTitle = state.map
    ? pts > 0
      ? `打开巡演地图与阵容卡带（有 ${pts} 点排练点可分配）`
      : '随时查看本幕路线图、5 名乐队成员与专属卡'
    : rosterTitle;

  return `
    <header class="run-hud" data-testid="run-hud">
      <div class="run-hud-main">
        <div class="run-hud-group">
          <span class="hud-pill hud-floor" data-testid="hud-floor">${formatFloorLabel(state)}</span>
          <span class="hud-pill hud-phase" data-testid="run-phase">${RUN_PHASE_LABELS[state.phase]}</span>
        </div>

        <div class="run-hud-stats">
          ${renderBatteryStaminaHtml(state.stamina, state.maxStamina)}
          <div class="hud-stat hud-gold" data-testid="hud-gold" title="当前持有金币，可用于乐器行购买卡包、遗物与删牌">
            <span class="hud-stat-icon">💰</span>
            <span class="hud-stat-label">金币</span>
            <strong class="hud-stat-val">${state.gold}</strong>
          </div>
          <button type="button" class="hud-deck-btn" id="btn-hud-deck" data-testid="btn-hud-deck" title="查看当前完整主牌组">
            <span>🃏 卡组</span>
            <strong class="hud-deck-count">${state.deck.length}</strong>
          </button>
        </div>

        <div class="run-hud-right">
          <button
            type="button"
            class="hud-deck-btn ${pts > 0 ? 'has-rehearsal-pts' : ''}"
            id="${state.map ? 'btn-hud-map' : 'btn-hud-roster'}"
            data-testid="${state.map ? 'btn-hud-map' : 'hud-roster-stars'}"
            title="${escapeHtml(mapTitle)}"
          >
            <span>${mapLabel}</span>
            <strong class="hud-stat-val">${coreCount}核·${totalStars}★</strong>
            ${pts > 0 ? `<span class="hud-pts-badge" data-testid="hud-rehearsal-badge">⚡+${pts}</span>` : ''}
          </button>
          <button type="button" class="hud-deck-btn" id="btn-hud-settings" data-testid="btn-hud-settings" title="演出设置与重看新手教程"><span>⚙ 设置</span></button>
          <span class="hud-seed" title="本局随机种子">🌱 ${escapeHtml(state.seed)}</span>
          <button type="button" class="shell-btn shell-btn-ghost hud-back-btn" id="btn-return-title">返回主界面</button>
        </div>
      </div>

      <div class="run-hud-sub">
        ${renderRelicStrip(state)}
      </div>
    </header>
  `;
}

/** 绑定顶部 HUD 交互事件（返回主界面 + 查看卡组弹窗） */
export function bindRunHudEvents(
  container: HTMLElement,
  state: RunState,
  callbacks: RunHudCallbacks,
): void {
  container.querySelector('#btn-return-title')?.addEventListener('click', () => callbacks.onReturnTitle());
  container.querySelector('#btn-hud-deck')?.addEventListener('click', () => {
    if (callbacks.onOpenDeck) callbacks.onOpenDeck();
    else openDeckViewerModal(container, state.deck);
  });
  container.querySelector('#btn-hud-map')?.addEventListener('click', () => callbacks.onOpenMap?.());
  container.querySelector('#btn-hud-roster')?.addEventListener('click', () => callbacks.onOpenRoster?.());
  container.querySelector('#btn-hud-rehearsal')?.addEventListener('click', () => callbacks.onOpenRehearsal?.());
  container.querySelector('#btn-hud-settings')?.addEventListener('click', () => callbacks.onOpenSettings?.());
}

type DeckFilter = 'all' | 'red' | 'blue' | 'yellow' | 'other';

function matchesFilter(color: CardColor, filter: DeckFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'other') return color !== 'red' && color !== 'blue' && color !== 'yellow';
  return color === filter;
}

/** 打开局内查看卡组弹窗（支持颜色筛选、统一 5 要素卡面与 ESC/遮罩关闭） */
export function openDeckViewerModal(
  hostRoot: HTMLElement,
  deck: readonly (RunCardInstance | CardInstance | string)[],
): void {
  hostRoot.querySelector('.deck-viewer-overlay')?.remove();

  const summary = summarizeRunDeck(deck);
  let activeFilter: DeckFilter = 'all';

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay deck-viewer-overlay';
  overlay.dataset.testid = 'deck-viewer-modal';

  const close = () => {
    hideSharedCardTooltip();
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };

  const renderBody = () => {
    const visible = summary.items.filter((item) => matchesFilter(item.card.color, activeFilter));
    const cardsHtml =
      visible.length > 0
        ? visible
            .map((item, idx) =>
              renderUnifiedCardHtml(item.sample, {
                variant: 'display',
                attrs: {
                  'data-card-id': item.card.id,
                  'data-card-uid': item.sample.uid,
                  'data-item-idx': idx,
                },
              }),
            )
            .join('')
        : '<div class="deck-empty-tip">当前筛选条件下没有卡牌。</div>';

    const filters: { id: DeckFilter; label: string; count: number }[] = [
      { id: 'all', label: '全部', count: summary.total },
      { id: 'red', label: '红', count: summary.byColor.red },
      { id: 'blue', label: '蓝', count: summary.byColor.blue },
      { id: 'yellow', label: '黄', count: summary.byColor.yellow },
      { id: 'other', label: '其他', count: summary.byColor.other },
    ];

    overlay.innerHTML = `
      <div class="modal-card wide deck-viewer-card" role="dialog" aria-modal="true" aria-label="查看当前卡组">
        <div class="modal-head">
          <h3>🃏 当前主牌组（共 ${summary.total} 张）</h3>
          <button type="button" class="shell-btn shell-btn-ghost deck-close-btn" id="btn-close-deck">关闭</button>
        </div>

        <div class="deck-filter-bar">
          ${filters
            .map(
              (f) => `
                <button
                  type="button"
                  class="deck-filter-btn ${activeFilter === f.id ? 'is-active' : ''}"
                  data-filter="${f.id}"
                >${f.label} (${f.count})</button>
              `,
            )
            .join('')}
        </div>

        <div class="deck-card-grid is-unified-grid">${cardsHtml}</div>
      </div>
    `;

    bindUnifiedCardTooltips(overlay, (el) => {
      const idx = Number(el.dataset.itemIdx);
      return Number.isNaN(idx) ? null : visible[idx]?.sample ?? null;
    });

    overlay.querySelector('#btn-close-deck')?.addEventListener('click', close);
    overlay.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        hideSharedCardTooltip();
        activeFilter = (btn.dataset.filter as DeckFilter) ?? 'all';
        renderBody();
      });
    });
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  window.addEventListener('keydown', onKeyDown);
  renderBody();
  hostRoot.appendChild(overlay);
}
