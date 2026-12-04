/**
 * 局内持久顶部 HUD（金币 / 排练点 / 幕数层数 / 遗物栏 / 查看卡组）与查看卡组弹窗
 * 供 AppShell 在所有局内阶段顶部常驻渲染，并支持 P2-1e 遗物系统无缝接入。
 */
import { CARD_BY_ID, RELIC_BY_ID } from '../content/catalog';
import type { CardColor, CardDef, CardRarity } from '../content/types';
import { RUN_PHASE_LABELS } from '../game/run-state';
import type { RunState } from '../game/run-types';

export interface DeckCardGroup {
  card: CardDef;
  count: number;
}

export interface DeckSummary {
  total: number;
  byColor: Record<'red' | 'blue' | 'yellow' | 'other', number>;
  groups: DeckCardGroup[];
}

export interface RunHudCallbacks {
  onReturnTitle: () => void;
  onOpenDeck?: () => void;
  onOpenMap?: () => void;
}

const COLOR_ORDER: Record<CardColor, number> = {
  red: 0,
  blue: 1,
  yellow: 2,
  prism: 3,
  white: 4,
  green: 5,
  purple: 6,
  gray: 7,
  black: 8,
};

const COLOR_LABELS: Record<CardColor, string> = {
  red: '红 · 表现',
  blue: '蓝 · 调度',
  yellow: '黄 · 演出',
  green: '绿 · 增益状态',
  purple: '紫 · 负面状态',
  black: '黑 · 诅咒',
  gray: '灰 · 杂音',
  white: '白 · 中立',
  prism: '彩 · 全色',
};

const RARITY_LABELS: Record<CardRarity, string> = {
  starter: '初始',
  common: '普通',
  uncommon: '进阶',
  rare: '稀有',
  status: '状态',
  token: '衍生',
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 聚合统计主牌组，按颜色 → 稀有度 → 名称稳定排序，便于查看构筑结构 */
export function summarizeRunDeck(deckCardIds: readonly string[]): DeckSummary {
  const counts = new Map<string, number>();
  const byColor = { red: 0, blue: 0, yellow: 0, other: 0 };

  for (const id of deckCardIds) {
    const card = CARD_BY_ID.get(id);
    if (!card) continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
    if (card.color === 'red' || card.color === 'blue' || card.color === 'yellow') {
      byColor[card.color] += 1;
    } else {
      byColor.other += 1;
    }
  }

  const groups: DeckCardGroup[] = [];
  for (const [id, count] of counts.entries()) {
    const card = CARD_BY_ID.get(id);
    if (card) groups.push({ card, count });
  }

  groups.sort((a, b) => {
    const cDiff = COLOR_ORDER[a.card.color] - COLOR_ORDER[b.card.color];
    if (cDiff !== 0) return cDiff;
    return a.card.name.localeCompare(b.card.name, 'zh-Hans-CN');
  });

  return { total: deckCardIds.length, byColor, groups };
}

function formatFloorLabel(state: RunState): string {
  if (state.floor <= 0 && state.phase === 'depart') return `第 ${state.act} 幕 · 出发整备`;
  return `第 ${state.act} 幕 · 第 ${state.floor} / 10 层`;
}

function renderRelicStrip(relicIds: readonly string[]): string {
  if (relicIds.length === 0) {
    return `
      <div class="hud-relic-strip is-empty" data-testid="hud-relics" title="击败精英战或开启第 6 层赞助宝箱可获得遗物">
        <span class="hud-relic-label">🏅 遗物</span>
        <span class="hud-relic-empty">暂无遗物</span>
      </div>
    `;
  }
  const chips = relicIds
    .map((id) => {
      const def = RELIC_BY_ID.get(id);
      const label = def ? `${def.icon ?? '🏅'} ${def.name}` : id;
      const tip = def ? `${def.name}：${def.text}` : id;
      const rarityCls = def ? `rarity-${def.rarity}` : 'rarity-common';
      return `<span class="hud-relic-chip ${rarityCls}" data-relic-id="${escapeHtml(id)}" title="${escapeHtml(tip)}">${escapeHtml(label)}</span>`;
    })
    .join('');
  return `
    <div class="hud-relic-strip" data-testid="hud-relics" title="当前持有 ${relicIds.length} 件遗物">
      <span class="hud-relic-label">🏅 遗物 ${relicIds.length}</span>
      <div class="hud-relic-list">${chips}</div>
    </div>
  `;
}

/** 渲染局内持久顶部 HUD HTML */
export function renderRunHudHtml(state: RunState): string {
  return `
    <header class="run-hud" data-testid="run-hud">
      <div class="run-hud-main">
        <div class="run-hud-group">
          <span class="hud-pill hud-floor" data-testid="hud-floor">${formatFloorLabel(state)}</span>
          <span class="hud-pill hud-phase" data-testid="run-phase">${RUN_PHASE_LABELS[state.phase]}</span>
        </div>

        <div class="run-hud-stats">
          <div class="hud-stat hud-gold" data-testid="hud-gold" title="当前持有金币，可用于乐器行购买卡牌、遗物或移除多余卡牌">
            <span class="hud-stat-icon">💰</span>
            <span class="hud-stat-label">金币</span>
            <strong class="hud-stat-val">${state.gold}</strong>
          </div>
          <div class="hud-stat hud-rehearsal" data-testid="hud-rehearsal" title="排练点用于升级角色等级：LV0→1 需 1 点，LV1→2 需 2 点，LV2→3 需 3 点">
            <span class="hud-stat-icon">🎵</span>
            <span class="hud-stat-label">排练点</span>
            <strong class="hud-stat-val">${state.rehearsalPoints}</strong>
          </div>
          <button type="button" class="hud-deck-btn" id="btn-hud-deck" data-testid="btn-hud-deck" title="查看当前完整主牌组">
            <span>🃏 卡组</span>
            <strong class="hud-deck-count">${state.deckCardIds.length}</strong>
          </button>
        </div>

        <div class="run-hud-right">
          ${state.map ? `<button type="button" class="hud-deck-btn" id="btn-hud-map" data-testid="btn-hud-map" title="随时查看本幕路线图"><span>🗺 地图</span></button>` : ''}
          <span class="hud-seed" title="本局随机种子">🌱 ${escapeHtml(state.seed)}</span>
          <span class="hud-save-tag" title="每次进入房间自动写入主/备双槽存档">💾 自动存档</span>
          <button type="button" class="shell-btn shell-btn-ghost hud-back-btn" id="btn-return-title">返回主界面</button>
        </div>
      </div>

      <div class="run-hud-sub">
        ${renderRelicStrip(state.relicIds)}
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
  container.querySelector('#btn-return-title')?.addEventListener('click', () => {
    callbacks.onReturnTitle();
  });

  container.querySelector('#btn-hud-deck')?.addEventListener('click', () => {
    if (callbacks.onOpenDeck) {
      callbacks.onOpenDeck();
    } else {
      openDeckViewerModal(container, state.deckCardIds);
    }
  });

  container.querySelector('#btn-hud-map')?.addEventListener('click', () => {
    callbacks.onOpenMap?.();
  });
}

type DeckFilter = 'all' | 'red' | 'blue' | 'yellow' | 'other';

function matchesFilter(color: CardColor, filter: DeckFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'other') return color !== 'red' && color !== 'blue' && color !== 'yellow';
  return color === filter;
}

function renderCardTags(card: CardDef): string {
  const tags: string[] = [];
  if (card.retain) tags.push('保留');
  if (card.exhaust) tags.push('消耗');
  if (card.backstageSupport) tags.push('后台支援');
  if (card.backstagePerform) tags.push('后台演出');
  if (tags.length === 0) return '';
  return `<div class="deck-card-tags">${tags.map((t) => `<span>${t}</span>`).join('')}</div>`;
}

/** 打开局内查看卡组弹窗（支持颜色筛选与 ESC/遮罩关闭） */
export function openDeckViewerModal(hostRoot: HTMLElement, deckCardIds: readonly string[]): void {
  hostRoot.querySelector('.deck-viewer-overlay')?.remove();

  const summary = summarizeRunDeck(deckCardIds);
  let activeFilter: DeckFilter = 'all';

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay deck-viewer-overlay';
  overlay.dataset.testid = 'deck-viewer-modal';

  const close = () => {
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };

  const renderBody = () => {
    const visible = summary.groups.filter((g) => matchesFilter(g.card.color, activeFilter));
    const cardsHtml =
      visible.length > 0
        ? visible
            .map(
              ({ card, count }) => `
                <article class="deck-card-item color-${card.color}" data-card-id="${escapeHtml(card.id)}">
                  <div class="deck-card-head">
                    <strong>${escapeHtml(card.name)}</strong>
                    ${count > 1 ? `<span class="deck-card-qty">×${count}</span>` : ''}
                  </div>
                  <div class="deck-card-meta">
                    <span>${COLOR_LABELS[card.color]}</span>
                    <span>${RARITY_LABELS[card.rarity]}</span>
                  </div>
                  <p class="deck-card-text">${escapeHtml(card.text)}</p>
                  ${renderCardTags(card)}
                </article>
              `,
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

        <div class="deck-card-grid">${cardsHtml}</div>
      </div>
    `;

    overlay.querySelector('#btn-close-deck')?.addEventListener('click', close);
    overlay.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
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
