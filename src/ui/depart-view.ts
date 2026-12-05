/**
 * 极简出发整备页（MyGO!!!!! 5 人固定阵容 + 15 块预算总览 + AI 经纪人占位 + 站位预调）
 * 遵循 D-013：P2-1 先以 MyGO 5 人出发确认页跑通第一幕闭环，并预留 Phase 3 分段明选与一键随机组队入口。
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import type { CardDef, MemberDef } from '../content/types';
import type { RunMemberState, RunState } from '../game/run-types';
import { escapeHtml } from './tooltip';

export const BAND_BUDGET_LIMIT = 15;

export interface DepartRosterMember {
  state: RunMemberState;
  def: MemberDef;
  starterCard: CardDef | null;
}

export interface DepartRosterSummary {
  members: DepartRosterMember[];
  totalCost: number;
  budgetLimit: number;
  totalBaseScore: number;
}

export interface DepartViewCallbacks {
  onConfirmDepart: () => void;
  onPreviewDeck: () => void;
  onSwapSlots: (indexA: number, indexB: number) => void;
}

/** 按 1–5 号位顺序汇总出发阵容、总预算与基础能力总分 */
export function buildDepartRosterSummary(members: readonly RunMemberState[]): DepartRosterSummary {
  const ordered = [...members].sort((a, b) => a.slotIndex - b.slotIndex);
  const resolved: DepartRosterMember[] = [];
  let totalCost = 0;
  let totalBaseScore = 0;

  for (const m of ordered) {
    const def = MEMBER_BY_ID.get(m.defId);
    if (!def) continue;
    totalCost += def.cost;
    totalBaseScore += def.baseScore;
    resolved.push({
      state: m,
      def,
      starterCard: CARD_BY_ID.get(def.starterCardId) ?? null,
    });
  }

  return {
    members: resolved,
    totalCost,
    budgetLimit: BAND_BUDGET_LIMIT,
    totalBaseScore,
  };
}

/** 交换两名出发成员的站位索引（就地更新数组顺序与 slotIndex） */
export function swapDepartSlots(
  members: RunMemberState[],
  slotA: number,
  slotB: number,
): boolean {
  if (slotA === slotB) return false;
  const memberA = members.find((m) => m.slotIndex === slotA);
  const memberB = members.find((m) => m.slotIndex === slotB);
  if (!memberA || !memberB) return false;

  memberA.slotIndex = slotB;
  memberB.slotIndex = slotA;
  members.sort((a, b) => a.slotIndex - b.slotIndex);
  return true;
}

/** 渲染极简出发页视图 */
export function renderDepartView(
  mount: HTMLElement,
  state: RunState,
  callbacks: DepartViewCallbacks,
): void {
  let selectedSlot: number | null = null;

  const render = () => {
    const summary = buildDepartRosterSummary(state.members);
    const remainingBudget = summary.budgetLimit - summary.totalCost;

    const memberCardsHtml = summary.members
      .map(({ state: m, def, starterCard }) => {
        const isCenter = m.slotIndex === 2;
        const isPicked = selectedSlot === m.slotIndex;
        const slotLabel = isCenter ? '3号位 · C位' : `${m.slotIndex + 1}号位`;

        return `
          <article
            class="depart-member-card ${isCenter ? 'is-center' : ''} ${isPicked ? 'is-picked' : ''}"
            data-slot="${m.slotIndex}"
            data-member-id="${escapeHtml(def.id)}"
            tabindex="0"
            role="button"
            aria-pressed="${isPicked ? 'true' : 'false'}"
            title="点击可与另一位成员交换开局站位"
          >
            <div class="depart-member-top">
              <span class="depart-slot-tag">${slotLabel}</span>
              <span class="depart-cost-tag">¥${def.cost}</span>
            </div>

            <div class="depart-member-head">
              <strong>${escapeHtml(def.name)}</strong>
              <span class="depart-lv-tag">LV${m.level}</span>
            </div>

            <div class="depart-score-row">
              <span>基础能力值</span>
              <strong>${def.baseScore}</strong>
            </div>

            <div class="depart-unlock-box">
              <div class="depart-unlock-title">LV1 解锁：${escapeHtml(def.lv1Title ?? '专属被动')}</div>
              <p class="depart-unlock-desc">${escapeHtml(def.lv1Desc)}</p>
              ${starterCard ? `<div class="depart-starter-card">初始专属卡：《${escapeHtml(starterCard.name)}》</div>` : ''}
            </div>
          </article>
        `;
      })
      .join('');

    mount.innerHTML = `
      <section class="depart-view" data-testid="depart-view">
        <div class="depart-header">
          <div>
            <div class="depart-eyebrow">ACT ${state.act} · DEPARTURE BRIEFING</div>
            <h2 class="depart-title">出发整备 · MyGO!!!!! 巡演启程</h2>
            <p class="depart-subtitle">全员以 LV0 登台提供基础分，开局自带通用 ${state.deck.length} 张初始卡组与 ${state.rehearsalPoints} 点排练点。</p>
          </div>

          <div class="depart-budget-box" data-testid="depart-budget">
            <div class="budget-metric">
              <span>乐队预算</span>
              <strong>¥${summary.totalCost} / ¥${summary.budgetLimit}</strong>
              <small>结余 ¥${remainingBudget}</small>
            </div>
            <div class="budget-metric">
              <span>队伍基础分</span>
              <strong>${summary.totalBaseScore}</strong>
              <small>5 人合计</small>
            </div>
            <div class="budget-metric">
              <span>初始卡组</span>
              <strong>${state.deck.length} 张</strong>
              <small>通用基础盘</small>
            </div>
          </div>
        </div>

        <aside class="ai-manager-card" data-testid="ai-manager-card">
          <div class="ai-manager-avatar" aria-hidden="true">🎧</div>
          <div class="ai-manager-body">
            <div class="ai-manager-head">
              <strong>AI 经纪人 · 巡演统筹</strong>
              <span class="ai-manager-badge">Phase 2 固定乐队模式 · Phase 3 开放自由选人</span>
            </div>
            <p class="ai-manager-quote">
              “${
                remainingBudget === 0
                  ? `这支 MyGO!!!!! 五人组刚好花满 ${summary.totalCost} 块预算，性价比拉满！`
                  : `这支 MyGO!!!!! 五人组花了 ${summary.totalCost} 块预算（结余 ${remainingBudget} 块），性价比刚刚好！`
              }开局手里有 ${state.rehearsalPoints} 点排练点，建议先打完第 1 层热身演出，再根据路线图里的第 10 层 Boss 决定把谁先升到 LV1 解锁专属初始卡。出发前也可以直接点击下方角色卡微调 1–5 号位站位。”
            </p>
            <div class="ai-manager-footer">
              <button type="button" class="shell-btn shell-btn-ghost depart-placeholder-btn" disabled title="Phase 3 扩充至 4 支乐队后开放分段明选与一键随机组队">
                🎲 一键随机组队（Phase 3 开放）
              </button>
              <span class="depart-swap-hint">
                ${selectedSlot !== null ? `已选中 ${selectedSlot + 1} 号位，再点击另一位成员即可换位` : '提示：点击任意两位成员可交换开局站位'}
              </span>
            </div>
          </div>
        </aside>

        <div class="depart-roster-grid" data-testid="depart-roster">
          ${memberCardsHtml}
        </div>

        <div class="depart-actions">
          <button type="button" class="shell-btn shell-btn-secondary" id="btn-depart-preview-deck">
            🃏 预览初始卡组（${state.deck.length} 张）
          </button>
          <button type="button" class="shell-btn shell-btn-primary depart-confirm-btn" id="btn-confirm-depart" data-testid="btn-confirm-depart">
            🎸 确认阵容，开启第 ${state.act} 幕巡演 →
          </button>
        </div>
      </section>
    `;

    mount.querySelector('#btn-confirm-depart')?.addEventListener('click', () => {
      callbacks.onConfirmDepart();
    });

    mount.querySelector('#btn-depart-preview-deck')?.addEventListener('click', () => {
      callbacks.onPreviewDeck();
    });

    const cards = mount.querySelectorAll<HTMLElement>('.depart-member-card');
    cards.forEach((card) => {
      const handlePick = () => {
        const slot = Number(card.dataset.slot);
        if (Number.isNaN(slot)) return;
        if (selectedSlot === null) {
          selectedSlot = slot;
          render();
          return;
        }
        if (selectedSlot === slot) {
          selectedSlot = null;
          render();
          return;
        }
        const fromSlot = selectedSlot;
        selectedSlot = null;
        callbacks.onSwapSlots(fromSlot, slot);
      };

      card.addEventListener('click', handlePick);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handlePick();
        }
      });
    });
  };

  render();
}
