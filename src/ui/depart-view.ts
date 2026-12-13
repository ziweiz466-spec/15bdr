/**
 * P3-8d 两步式开幕整备视图（D-031 极致减负：Step 1 居中拆新手招募包 → Step 2 全画幅 5 人舞台换位 + ▶ 出发巡演）
 */
import {
  CARD_BY_ID,
  getMemberBaseScore,
  getMemberBoundCardId,
  MEMBER_BY_ID,
} from '../content/catalog';
import type { CardDef, MemberDef } from '../content/types';
import { getMemberRunPermScoreBonus } from '../game/member-roster';
import type { RunMemberState, RunState } from '../game/run-types';
import { getMemberThemeColor } from './battle-art';
import { bindStarterBlessingEvents, renderStarterBlessingStepHtml } from './blessing-view';
import { getSharedCardTooltip, hideSharedCardTooltip } from './card-renderer';
import { buildMemberTooltipData } from './glossary';
import { bindCassetteGlare, renderMemberCassetteInnerHtml } from './member-card-renderer';
import { bindCharPackStageEvents, renderCharPackStageHtml } from './pack-stage-modal';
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
  onPickStarterBlessing?: (blessingId: string) => void;
  onOpenStarterPack?: () => void;
  onRerollStarterPack?: () => void;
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
    totalBaseScore += getMemberBaseScore(def, m.star) + getMemberRunPermScoreBonus(m);
    resolved.push({
      state: m,
      def,
      starterCard: CARD_BY_ID.get(getMemberBoundCardId(def, m.star)) ?? null,
    });
  }

  return { members: resolved, totalCost, budgetLimit: BAND_BUDGET_LIMIT, totalBaseScore };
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

/** 渲染 D-031 两步聚焦开幕整备页 */
export function renderDepartView(
  mount: HTMLElement,
  state: RunState,
  callbacks: DepartViewCallbacks,
): void {
  let selectedSlot: number | null = null;
  const tooltip = getSharedCardTooltip();

  const render = () => {
    const summary = buildDepartRosterSummary(state.members);
    const blessingOffer = state.starterBlessingOffer ?? null;
    const hasBlessingStep = Boolean(blessingOffer);
    const totalSteps = hasBlessingStep ? 3 : 2;
    if (blessingOffer && !blessingOffer.resolved) {
      mount.innerHTML = renderStarterBlessingStepHtml(blessingOffer, totalSteps, state.devMode);
      bindStarterBlessingEvents(mount, (id) => callbacks.onPickStarterBlessing?.(id));
      return;
    }

    const starterPack = state.starterCharPack ?? null;
    const needStarterPick = Boolean(starterPack && !starterPack.resolved && state.members.length < 5);

    // ===== 招募首发 SR 核心 =====
    if (needStarterPick && starterPack) {
      const packStepNo = hasBlessingStep ? 2 : 1;
      mount.innerHTML = `
        <section class="depart-view is-step-pack" data-testid="depart-view">
          <div class="depart-step-head">
            <span class="d031-tag is-ink">STEP ${packStepNo} / ${totalSteps}</span>
            <h2 class="depart-title">招募首发 SR 核心</h2>
          </div>
          <div class="depart-pack-stage" data-testid="depart-starter-pack">
            ${renderCharPackStageHtml(starterPack, state.members, { testPrefix: 'starter-pack', inline: true })}
          </div>
        </section>
      `;

      const packHost = mount.querySelector<HTMLElement>('[data-testid="depart-starter-pack"]');
      if (packHost) {
        bindCharPackStageEvents(
          packHost,
          starterPack,
          state.members,
          {
            onOpenPack: () => callbacks.onOpenStarterPack?.(),
            onRerollPack: () => callbacks.onRerollStarterPack?.(),
            onPickMember: (id) => callbacks.onPickStarterMember?.(id),
          },
          { testPrefix: 'starter-pack' },
        );
      }
      return;
    }

    // ===== Step 2：1–5 号位战斗同款全画幅舞台换位 + 唯一主推进按钮 =====
    const cardsHtml = summary.members
      .map(({ state: m, def }) => {
        const isCenter = m.slotIndex === 2;
        const isPicked = selectedSlot === m.slotIndex;
        const baseScore = getMemberBaseScore(def, m.star);
        const score = baseScore + getMemberRunPermScoreBonus(m);
        const cassetteHtml = renderMemberCassetteInnerHtml({
          memberDefId: def.id,
          name: def.name,
          rarity: def.rarity,
          star: m.star,
          score,
          baseScore,
        });

        return `
          <div class="depart-stage-col ${isCenter ? 'is-center-col' : ''}" data-slot="${m.slotIndex}">
            <div class="depart-pos-tag ${isCenter ? 'is-center' : ''}">${isCenter ? '3号 · C位' : `${m.slotIndex + 1}号位`}</div>
            <div
              class="album-card depart-album-card ${isPicked ? 'is-swap-origin' : ''}"
              data-slot="${m.slotIndex}"
              data-member-id="${escapeHtml(def.id)}"
              data-rarity="${escapeHtml(def.rarity)}"
              data-stars="${m.star}"
              style="--m-color:${getMemberThemeColor(def.id)}"
              tabindex="0"
              role="button"
              aria-pressed="${isPicked ? 'true' : 'false'}"
            >
              ${cassetteHtml}
            </div>
            <div class="depart-swap-arrows">
              <button type="button" class="swap-mini" data-depart-swap="${m.slotIndex}" data-dir="-1" ${m.slotIndex === 0 ? 'disabled' : ''}>◀</button>
              <button type="button" class="swap-mini" data-depart-swap="${m.slotIndex}" data-dir="1" ${m.slotIndex === 4 ? 'disabled' : ''}>▶</button>
            </div>
          </div>
        `;
      })
      .join('');

    mount.innerHTML = `
      <section class="depart-view is-step-lineup" data-testid="depart-view">
        <div class="depart-step-head">
          <span class="d031-tag is-acid">STEP ${totalSteps} / ${totalSteps}</span>
          <h2 class="depart-title">确认首发站位</h2>
          <span class="depart-mini-tip">悬停看技能 · 点击换位</span>
        </div>

        <div class="depart-stage-row" data-testid="depart-roster">${cardsHtml}</div>

        <div class="depart-actions">
          <button type="button" class="shell-btn shell-btn-primary depart-confirm-btn" id="btn-confirm-depart" data-testid="btn-confirm-depart">
            ▶ 出发巡演
          </button>
        </div>
      </section>
    `;

    mount.querySelector('#btn-confirm-depart')?.addEventListener('click', () => {
      hideSharedCardTooltip();
      callbacks.onConfirmDepart();
    });

    mount.querySelectorAll<HTMLButtonElement>('[data-depart-swap]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        hideSharedCardTooltip();
        const slot = Number(btn.dataset.departSwap);
        const dir = Number(btn.dataset.dir);
        if (!Number.isNaN(slot) && !Number.isNaN(dir)) callbacks.onSwapSlots(slot, slot + dir);
      });
    });

    bindCassetteGlare(mount, '.depart-album-card');
    mount.querySelectorAll<HTMLElement>('.depart-album-card').forEach((cardEl) => {
      const slot = Number(cardEl.dataset.slot);
      const entry = summary.members.find((item) => item.state.slotIndex === slot);
      if (!entry) return;

      const tipPayload = buildMemberTooltipData(
        {
          defId: entry.def.id,
          name: entry.def.name,
          slotIndex: entry.state.slotIndex,
          level: entry.state.star,
          star: entry.state.star,
          rarity: entry.def.rarity,
          baseScore: getMemberBaseScore(entry.def, entry.state.star),
          permBonus: entry.state.permBaseScoreBonus ?? 0,
          tempBonus: 0,
          absent: false,
          locked: false,
        },
        entry.def,
      );

      cardEl.addEventListener('pointerenter', (e) => {
        tooltip.show(tipPayload, e.clientX, e.clientY, {
          anchorEl: cardEl,
          preferSide: slot <= 2 ? 'right' : 'left',
          padAnchorX: 8,
        });
      });
      cardEl.addEventListener('pointerleave', () => tooltip.hide());

      const handlePick = () => {
        tooltip.hide();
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
      cardEl.addEventListener('click', handlePick);
      cardEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handlePick();
        }
      });
    });
  };

  render();
}
