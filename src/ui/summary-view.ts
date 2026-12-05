/**
 * 局末战绩结算页视图（P2-1h / P2-4 历程日志升级）
 * 展示胜负结局、核心指标、最终 5 人站位与 LV、收集的遗物、完整逐层历程时间线（支持分类筛选与复制战绩）。
 */
import {
  buildRunSummaryReport,
  formatSummaryReportAsText,
  type SummaryHistoryCategory,
  type SummaryHistoryRow,
} from '../game/summary';
import type { RunState } from '../game/run-types';

export interface SummaryViewCallbacks {
  onViewDeck: () => void;
  onPlayAgain: () => void;
  onReturnTitle: () => void;
}

type HistoryFilter = 'all' | SummaryHistoryCategory;

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderHistoryItemsHtml(rows: readonly SummaryHistoryRow[], filter: HistoryFilter): string {
  const filtered = filter === 'all' ? rows : rows.filter((r) => r.category === filter);
  if (filtered.length === 0) {
    return '<p class="summary-empty-hint">该分类下暂无节点记录。</p>';
  }

  return filtered
    .map((row) => {
      const chipsHtml =
        row.chips.length > 0
          ? `<div class="summary-log-chips">${row.chips
              .map(
                (chip) =>
                  `<span class="summary-delta-chip is-${chip.kind} is-${chip.tone}">${escapeHtml(chip.label)}</span>`,
              )
              .join('')}</div>`
          : '';
      const notesHtml =
        row.notes.length > 0
          ? `<ul class="summary-log-notes">${row.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>`
          : '';
      const snapHtml =
        typeof row.endGold === 'number' && typeof row.endDeckSize === 'number'
          ? `<span class="summary-log-snap">层末：${row.endGold} 金 · ${row.endDeckSize} 张牌</span>`
          : '';
      const outcomeCls = row.outcome === 'defeat' ? ' is-defeat-row' : row.outcome === 'victory' ? ' is-win-row' : '';
      return `
        <article class="summary-log-item is-cat-${row.category}${outcomeCls}" data-testid="summary-log-row">
          <div class="summary-log-rail">
            <span class="summary-floor-badge">F${row.floor}</span>
            <span class="summary-kind-tag is-kind-${row.nodeKind}">${row.fromQuestionMark ? '?→' : ''}${escapeHtml(row.nodeLabel)}</span>
          </div>
          <div class="summary-log-body">
            <div class="summary-log-head">
              <strong>${escapeHtml(row.title)}</strong>
              ${snapHtml}
            </div>
            ${row.subtitle ? `<p class="summary-log-sub">${escapeHtml(row.subtitle)}</p>` : ''}
            ${chipsHtml}
            ${notesHtml}
          </div>
        </article>
      `;
    })
    .join('');
}

export function renderSummaryView(
  container: HTMLElement,
  state: RunState,
  callbacks: SummaryViewCallbacks,
): void {
  const report = buildRunSummaryReport(state);
  const isWin = report.outcome === 'victory';
  let activeFilter: HistoryFilter = 'all';

  const statItems = [
    { label: '抵达进度', value: `第 ${report.act} 幕 · ${report.floorReached} / 10 层` },
    { label: '累计演出总分', value: report.stats.totalScore.toLocaleString('zh-CN') },
    {
      label: '胜场统计',
      value: `${report.stats.battlesWon} 胜（精英 ${report.stats.elitesWon} / Boss ${report.stats.bossesWon}）`,
    },
    { label: '累计演出回合', value: `${report.stats.turnsUsed} 回合` },
    {
      label: '金币收支',
      value: `+${report.stats.goldEarned} / -${report.totals.goldSpent}（余 ${report.goldRemaining}）`,
    },
    {
      label: '排练点与升级',
      value: `+${report.totals.rehearsalPointsEarned} / 升级 ${report.totals.upgradesCount} 次（余 ${report.rehearsalPointsRemaining}）`,
    },
    {
      label: '卡组构筑变动',
      value: `${report.deckSize} 张（+${report.stats.cardsAdded} / -${report.stats.cardsRemoved}）`,
    },
    {
      label: '巡演足迹',
      value: `${report.totals.nodesVisited} 节点（事件 ${report.totals.eventsVisited} / 商店 ${report.totals.shopsVisited} / 排练 ${report.totals.rehearsalsVisited}）`,
    },
  ];

  const memberHtml = report.members
    .map(
      (m) => `
      <div class="summary-member-card ${m.level >= 2 ? 'is-high-lv' : ''}">
        <div class="summary-member-top">
          <span class="summary-slot-tag">${m.slotIndex + 1}号位</span>
          <span class="summary-lv-tag lv-${m.level}">LV${m.level}</span>
        </div>
        <strong class="summary-member-name">${escapeHtml(m.name)}</strong>
        <span class="summary-member-role">${escapeHtml(m.role)} · 基础分 ${m.baseScore}</span>
      </div>
    `,
    )
    .join('');

  const relicHtml =
    report.relics.length > 0
      ? report.relics
          .map(
            (r) => `
          <div class="summary-relic-chip" title="${escapeHtml(r.effect)}">
            <strong>${escapeHtml(r.name)}</strong>
            <span>${escapeHtml(r.effect)}</span>
          </div>
        `,
          )
          .join('')
      : '<p class="summary-empty-hint">本局未获得赞助遗物。</p>';

  const filters: { id: HistoryFilter; label: string }[] = [
    { id: 'all', label: `全部 (${report.history.length})` },
    { id: 'battle', label: `战斗 (${report.history.filter((r) => r.category === 'battle').length})` },
    { id: 'event', label: `事件 (${report.history.filter((r) => r.category === 'event').length})` },
    { id: 'growth', label: `排练/商店/宝箱 (${report.history.filter((r) => r.category === 'growth').length})` },
  ];

  container.innerHTML = `
    <section class="summary-panel ${isWin ? 'is-victory' : 'is-defeat'}" data-testid="summary-view">
      <header class="summary-hero">
        <div class="summary-badge">${escapeHtml(report.ratingBadge)}</div>
        <h2>${escapeHtml(report.headline)}</h2>
        <p class="summary-subline">${escapeHtml(report.subline)}</p>
        <div class="summary-seed-pill">本局种子：<code>${escapeHtml(report.seed)}</code></div>
      </header>

      <div class="summary-stats-grid">
        ${statItems
          .map(
            (item) => `
          <div class="summary-stat-card">
            <span>${escapeHtml(item.label)}</span>
            <strong>${escapeHtml(item.value)}</strong>
          </div>
        `,
          )
          .join('')}
      </div>

      <section class="summary-section">
        <div class="summary-section-head">
          <h3>最终舞台站位与成长（1 → 5 号位）</h3>
          <span>剩余排练点：${report.rehearsalPointsRemaining}</span>
        </div>
        <div class="summary-members-grid">${memberHtml}</div>
      </section>

      <section class="summary-section">
        <div class="summary-section-head">
          <h3>已收集遗物（${report.relicCount} 件）</h3>
          <button type="button" class="shell-btn shell-btn-ghost" id="btn-summary-deck">查看最终卡组（${report.deckSize} 张）</button>
        </div>
        <div class="summary-relics-list">${relicHtml}</div>
      </section>

      <section class="summary-section" data-testid="summary-history-section">
        <div class="summary-section-head">
          <h3>巡演完整历程日志（共 ${report.history.length} 个节点）</h3>
          <div class="summary-filter-bar" role="tablist">
            ${filters
              .map(
                (f) =>
                  `<button type="button" class="summary-filter-btn ${f.id === activeFilter ? 'is-active' : ''}" data-filter="${f.id}">${escapeHtml(f.label)}</button>`,
              )
              .join('')}
          </div>
        </div>
        <div class="summary-log-list" id="summary-log-list">
          ${renderHistoryItemsHtml(report.history, activeFilter)}
        </div>
      </section>

      <footer class="summary-actions">
        <button type="button" class="shell-btn shell-btn-primary" id="btn-summary-again">再开一局</button>
        <button type="button" class="shell-btn shell-btn-ghost" id="btn-summary-copy">复制战绩日志</button>
        <button type="button" class="shell-btn shell-btn-ghost" id="btn-summary-title">返回主界面</button>
      </footer>
    </section>
  `;

  const logList = container.querySelector<HTMLElement>('#summary-log-list');
  const filterBtns = container.querySelectorAll<HTMLButtonElement>('.summary-filter-btn');
  filterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = (btn.dataset.filter as HistoryFilter) ?? 'all';
      filterBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
      if (logList) logList.innerHTML = renderHistoryItemsHtml(report.history, activeFilter);
    });
  });

  const copyBtn = container.querySelector<HTMLButtonElement>('#btn-summary-copy');
  copyBtn?.addEventListener('click', () => {
    const text = formatSummaryReportAsText(report);
    const done = () => {
      if (!copyBtn) return;
      copyBtn.textContent = '已复制战绩日志';
      window.setTimeout(() => {
        copyBtn.textContent = '复制战绩日志';
      }, 1800);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(done);
    } else {
      done();
    }
  });

  container.querySelector('#btn-summary-deck')?.addEventListener('click', callbacks.onViewDeck);
  container.querySelector('#btn-summary-again')?.addEventListener('click', callbacks.onPlayAgain);
  container.querySelector('#btn-summary-title')?.addEventListener('click', callbacks.onReturnTitle);
}
