/**
 * V5.0 出发整备页（拆开新手招募包 3 选 1 R+ 核心 + 4 名 N 卡路人 + 1–5 号位站位预调 + 角色正式立绘）
 */
import {
  CARD_BY_ID,
  getMemberBaseScore,
  getMemberBoundCardId,
  getMemberPassive,
  MEMBER_BY_ID,
} from '../content/catalog';
import type { CardDef, MemberDef } from '../content/types';
import type { RunMemberState, RunState } from '../game/run-types';
import { getMemberThemeColor, renderMemberPortraitHtml, renderMemberStarsText } from './battle-art';
import { bindCharPackEvents, renderCharPackHtml } from './char-pack-view';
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
  onOpenStarterPack?: () => void;
  onPickStarterMember?: (memberDefId: string) => void;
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
    totalBaseScore += getMemberBaseScore(def, m.star) + (m.permBaseScoreBonus ?? 0);
    resolved.push({
      state: m,
      def,
      starterCard: CARD_BY_ID.get(getMemberBoundCardId(def, m.star)) ?? null,
    });
  }

  return {
    members: resolved,
    totalCost,
    budgetLimit: BAND_BUDGET_LIMIT,
    totalBaseScore,
  };
}

/** 交换两名出发成员的站位索引 */
export function swapDepartSlots(members: RunMemberState[], slotA: number, slotB: number): boolean {
  if (slotA === slotB) return false;
  const memberA = members.find((m) => m.slotIndex === slotA);
  const memberB = members.find((m) => m.slotIndex === slotB);
  if (!memberA || !memberB) return false;

  memberA.slotIndex = slotB;
  memberB.slotIndex = slotA;
  members.sort((a, b) => a.slotIndex - b.slotIndex);
  return true;
}

/** 渲染 V5.0 出发整备页 */
export function renderDepartView(
  mount: HTMLElement,
  state: RunState,
  callbacks: DepartViewCallbacks,
): void {
  let selectedSlot: number | null = null;

  const render = () => {
    const summary = buildDepartRosterSummary(state.members);
    const starterPack = state.starterCharPack ?? null;
    const needStarterPick = Boolean(starterPack && !starterPack.resolved && state.members.length < 5);

    const bySlot = new Map(summary.members.map((entry) => [entry.state.slotIndex, entry]));
    const memberCardsHtml = [0, 1, 2, 3, 4]
      .map((slotIdx) => {
        const entry = bySlot.get(slotIdx);
        const isCenter = slotIdx === 2;
        const slotLabel = isCenter ? '3号位 · C位' : `${slotIdx + 1}号位`;
        if (!entry) {
          return `
            <article class="depart-member-card is-center is-empty-c-slot" data-slot="${slotIdx}" data-testid="depart-empty-c-slot">
              <span class="depart-slot-tag">${slotLabel}</span>
              <strong style="font-size:15px">✨ 待招募 R+ 核心</strong>
              <p class="depart-unlock-desc">请先拆开上方新手招募包，挑选 1 位核心乐手镇守 C 位！</p>
            </article>
          `;
        }
        const { state: m, def, starterCard } = entry;
        const isPicked = selectedSlot === m.slotIndex;
        const passive = getMemberPassive(def, m.star);
        const score = getMemberBaseScore(def, m.star) + (m.permBaseScoreBonus ?? 0);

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
              <span class="cp-rarity-tag rarity-${def.rarity}" style="position:static">${def.rarity} ${renderMemberStarsText(m.star, def.rarity)}</span>
            </div>

            <div class="depart-member-thumb" style="--m-color:${getMemberThemeColor(def.id)}">
              ${renderMemberPortraitHtml(def.id, def.name)}
            </div>

            <div class="depart-member-head">
              <strong>${escapeHtml(def.name)}</strong>
              <span class="depart-lv-tag">分 ${score}</span>
            </div>

            <div class="depart-unlock-box">
              <div class="depart-unlock-title">【${escapeHtml(passive.title)}】</div>
              <p class="depart-unlock-desc">${escapeHtml(passive.desc)}</p>
              ${
                starterCard
                  ? `<div class="depart-starter-card">${def.rarity === 'N' ? '🛠 工具牌' : '✨ 招牌卡'}：《${escapeHtml(starterCard.name)}》</div>`
                  : ''
              }
            </div>
          </article>
        `;
      })
      .join('');

    const starterPackSection = starterPack
      ? `<section class="depart-starter-pack-box" data-testid="depart-starter-pack">${renderCharPackHtml(starterPack, state.members, { testPrefix: 'starter-pack' })}</section>`
      : '';

    mount.innerHTML = `
      <section class="depart-view" data-testid="depart-view">
        <div class="depart-header">
          <div>
            <div class="depart-eyebrow">ACT ${state.act} · V5.0 DEBUT SCOUT & BRIEFING</div>
            <h2 class="depart-title">出发整备 · 组建你的 15 块巡演乐队</h2>
            <p class="depart-subtitle">开局自带 4 名 N 卡路人 + 12 张通用初始卡组；拆开新手招募包迎来首位 R+ 核心，后续靠角色卡包换人升星！</p>
          </div>

          <div class="depart-budget-box" data-testid="depart-budget">
            <div class="budget-metric">
              <span>当前阵容</span>
              <strong>${summary.members.length} / 5 人</strong>
              <small>${needStarterPick ? '待拆新手招募包' : '全员就绪'}</small>
            </div>
            <div class="budget-metric">
              <span>队伍基础分</span>
              <strong>${summary.totalBaseScore}</strong>
              <small>含星级面板</small>
            </div>
            <div class="budget-metric">
              <span>初始卡组</span>
              <strong>${state.deck.length} 张</strong>
              <small>12 通用 + 绑定牌</small>
            </div>
          </div>
        </div>

        ${starterPackSection}

        <div class="depart-swap-bar">
          <span class="depart-swap-hint">
            ${selectedSlot !== null ? `已选中 ${selectedSlot + 1} 号位，再点击另一位已上阵成员即可换位` : '提示：点击任意两位已上阵成员可自由交换 1–5 号位开局站位'}
          </span>
        </div>

        <div class="depart-roster-grid" data-testid="depart-roster">
          ${memberCardsHtml}
        </div>

        <div class="depart-actions">
          <button type="button" class="shell-btn shell-btn-secondary" id="btn-depart-preview-deck">
            🃏 预览当前卡组（${state.deck.length} 张）
          </button>
          <button
            type="button"
            class="shell-btn shell-btn-primary depart-confirm-btn"
            id="btn-confirm-depart"
            data-testid="btn-confirm-depart"
            ${needStarterPick ? 'disabled' : ''}
          >
            ${needStarterPick ? '🔒 请先拆包选定 3 号位核心乐手' : `🎸 确认阵容，开启第 ${state.act} 幕巡演 →`}
          </button>
        </div>
      </section>
    `;

    const packHost = mount.querySelector<HTMLElement>('[data-testid="depart-starter-pack"]');
    if (packHost && starterPack) {
      bindCharPackEvents(
        packHost,
        starterPack,
        state.members,
        {
          onOpenPack: () => callbacks.onOpenStarterPack?.(),
          onPickMember: (id) => callbacks.onPickStarterMember?.(id),
        },
        { testPrefix: 'starter-pack' },
      );
    }

    mount.querySelector('#btn-confirm-depart')?.addEventListener('click', () => {
      if (!needStarterPick) callbacks.onConfirmDepart();
    });
    mount.querySelector('#btn-depart-preview-deck')?.addEventListener('click', () => {
      callbacks.onPreviewDeck();
    });

    mount.querySelectorAll<HTMLElement>('.depart-member-card:not(.is-empty-c-slot)').forEach((card) => {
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
