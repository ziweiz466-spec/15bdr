/**
 * 局末战绩结算页视图（P2-1h）
 * 展示本局胜负结局、核心战绩指标、最终 5 人站位与 LV、收集的遗物与卡组查看入口。
 */
import { buildRunSummaryReport } from '../game/summary';
import type { RunState } from '../game/run-types';

export interface SummaryViewCallbacks {
  onViewDeck: () => void;
  onPlayAgain: () => void;
  onReturnTitle: () => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderSummaryView(
  container: HTMLElement,
  state: RunState,
  callbacks: SummaryViewCallbacks,
): void {
  const report = buildRunSummaryReport(state);
  const isWin = report.outcome === 'victory';

  const statItems = [
    { label: '抵达进度', value: `第 ${report.act} 幕 · ${report.floorReached} / 10 层` },
    { label: '累计演出总分', value: report.stats.totalScore.toLocaleString('zh-CN') },
    {
      label: '胜场统计',
      value: `${report.stats.battlesWon} 胜（精英 ${report.stats.elitesWon} / Boss ${report.stats.bossesWon}）`,
    },
    { label: '累计演出回合', value: `${report.stats.turnsUsed} 回合` },
    { label: '累计获得金币', value: `${report.stats.goldEarned} 金（余 ${report.goldRemaining}）` },
    {
      label: '卡组构筑变动',
      value: `${report.deckSize} 张（+${report.stats.cardsAdded} / -${report.stats.cardsRemoved}）`,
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

      <footer class="summary-actions">
        <button type="button" class="shell-btn shell-btn-primary" id="btn-summary-again">再开一局</button>
        <button type="button" class="shell-btn shell-btn-ghost" id="btn-summary-title">返回主界面</button>
      </footer>
    </section>
  `;

  container.querySelector('#btn-summary-deck')?.addEventListener('click', callbacks.onViewDeck);
  container.querySelector('#btn-summary-again')?.addEventListener('click', callbacks.onPlayAgain);
  container.querySelector('#btn-summary-title')?.addEventListener('click', callbacks.onReturnTitle);
}
