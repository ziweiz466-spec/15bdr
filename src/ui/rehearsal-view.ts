/**
 * 排练室房间视图（P2-1f）
 * - 主休整二选一：+2 排练点 vs 永久移除 1 张主牌组卡牌
 * - 排练点分配面板：支持为 1-5 号位成员升级 LV0→LV1→LV2→LV3，含 LV2 专属 4 抽 3 三选一
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import {
  allocateRehearsalUpgrade,
  claimRehearsalPoints,
  ensureRehearsalRoom,
  getMemberLv2ExclusiveCards,
  leaveRehearsalRoom,
  MIN_DECK_SIZE_FOR_REMOVE,
  pickLv2ExclusiveCard,
  REHEARSAL_GAIN_POINTS,
  removeCardAtRehearsal,
  skipLv2ExclusiveCard,
} from '../game/rehearsal';
import { MEMBER_UPGRADE_COSTS, type RunController } from '../game/run-state';
import type { RehearsalLv2Choice, RehearsalPayload, RunMemberState, RunState } from '../game/run-types';
import {
  CARD_COLOR_LABELS,
  CARD_RARITY_LABELS,
  escapeHtml,
  openRemoveCardModal,
  renderCardTagsHtml,
} from './card-meta';

export interface RehearsalViewCallbacks {
  onGainPoints: () => void;
  onRemoveCard: (deckIndex: number) => void;
  onUpgradeMember: (memberDefId: string) => void;
  onPickLv2Card: (cardId: string) => void;
  onSkipLv2Card: () => void;
  onLeave: () => void;
}

function renderMemberCard(
  member: RunMemberState,
  availablePoints: number,
  lockedByChoice: boolean,
): string {
  const def = MEMBER_BY_ID.get(member.defId);
  if (!def) return '';
  const starter = CARD_BY_ID.get(def.starterCardId);
  const nextCost = member.level < 3 ? MEMBER_UPGRADE_COSTS[member.level as 0 | 1 | 2] : null;
  const canUpgrade = nextCost !== null && availablePoints >= nextCost && !lockedByChoice;
  const lv2Count = getMemberLv2ExclusiveCards(member.defId).length;

  const tiers = [
    {
      lv: 1,
      cost: 1,
      title: `LV1 · ${def.lv1Title ?? '基础被动'} + 初始卡「${starter?.name ?? def.starterCardId}」×2`,
      desc: def.lv1Desc,
    },
    {
      lv: 2,
      cost: 2,
      title: 'LV2 · 专属卡池解锁（战后第 3 槽 + 当场三选一）',
      desc:
        lv2Count > 0
          ? `升至 LV2 将解锁 ${def.name} 专属池，并当场从 LV2 专属卡中三选一加入卡组。`
          : `解锁 ${def.name} 的 LV2 专属掉落资格（当前通用基础包暂未投放其独立专属卡）。`,
    },
    {
      lv: 3,
      cost: 3,
      title: `LV3 · ${def.lv3Title ?? '质变被动'} + 稀有专属池`,
      desc: def.lv3Desc,
    },
  ];

  const btnText =
    nextCost === null
      ? '✓ 已达满级 LV3'
      : availablePoints >= nextCost
        ? `升至 LV${member.level + 1}（消耗 ${nextCost} 排练点）`
        : `排练点不足（需 ${nextCost} 点）`;

  return `
    <article class="rehearsal-member-card lv-${member.level}" data-testid="rehearsal-member-${escapeHtml(def.id)}">
      <div class="rehearsal-member-head">
        <div>
          <span class="rehearsal-slot-tag">${member.slotIndex + 1} 号位</span>
          <strong>${escapeHtml(def.name)}</strong>
        </div>
        <span class="rehearsal-lv-badge">LV${member.level}</span>
      </div>
      <div class="rehearsal-member-stats">基础能力值 ${def.baseScore} · 签约费 ${def.cost} 块</div>

      <ul class="rehearsal-tier-list">
        ${tiers
          .map((t) => {
            const unlocked = member.level >= t.lv;
            const isNext = member.level + 1 === t.lv;
            const cls = unlocked ? 'is-unlocked' : isNext ? 'is-next' : 'is-locked';
            return `
              <li class="rehearsal-tier-item ${cls}">
                <div class="rehearsal-tier-title">
                  <span>${unlocked ? '✓' : isNext ? '▶' : '○'} ${escapeHtml(t.title)}</span>
                  <em>${t.cost} 点</em>
                </div>
                <p>${escapeHtml(t.desc)}</p>
              </li>
            `;
          })
          .join('')}
      </ul>

      <button
        type="button"
        class="shell-btn ${canUpgrade ? 'shell-btn-primary' : 'shell-btn-ghost'} rehearsal-upgrade-btn"
        data-upgrade-member="${escapeHtml(def.id)}"
        data-testid="btn-upgrade-${escapeHtml(def.id)}"
        ${canUpgrade ? '' : 'disabled'}
      >${btnText}</button>
    </article>
  `;
}

function renderLv2ChoiceModal(choice: RehearsalLv2Choice): string {
  const memberName = MEMBER_BY_ID.get(choice.memberDefId)?.name ?? choice.memberDefId;
  const cardsHtml = choice.candidateCardIds
    .map((id) => {
      const card = CARD_BY_ID.get(id);
      if (!card) return '';
      return `
        <button
          type="button"
          class="reward-card-btn color-${card.color} rarity-${card.rarity}"
          data-lv2-pick="${escapeHtml(card.id)}"
          data-testid="lv2-pick-${escapeHtml(card.id)}"
        >
          <div class="reward-card-head">
            <strong>${escapeHtml(card.name)}</strong>
            <span class="reward-rarity-tag rarity-${card.rarity}">${CARD_RARITY_LABELS[card.rarity]}</span>
          </div>
          <div class="reward-card-color">${CARD_COLOR_LABELS[card.color]}</div>
          <p class="reward-card-text">${escapeHtml(card.text)}</p>
          ${renderCardTagsHtml(card)}
          <div class="reward-card-cta">选择加入主牌组</div>
        </button>
      `;
    })
    .join('');

  return `
    <div class="modal-overlay" data-testid="lv2-choice-modal">
      <div class="modal-card wide rehearsal-lv2-modal" role="dialog" aria-modal="true">
        <div class="modal-head">
          <div>
            <h3>🌟 ${escapeHtml(memberName)} 升至 LV2！专属卡牌三选一</h3>
            <p class="remove-modal-sub">从以下专属卡牌中挑选 1 张立即加入主牌组。</p>
          </div>
          <button type="button" class="shell-btn shell-btn-ghost" id="btn-lv2-skip" data-testid="btn-lv2-skip">跳过选卡</button>
        </div>
        <div class="reward-cards-grid">${cardsHtml}</div>
      </div>
    </div>
  `;
}

export function renderRehearsalView(
  mount: HTMLElement,
  state: RunState,
  room: RehearsalPayload,
  callbacks: RehearsalViewCallbacks,
): void {
  const primaryDone = room.primaryAction !== null;
  const canRemove = !primaryDone && state.deckCardIds.length > MIN_DECK_SIZE_FOR_REMOVE;
  const removedName = room.removedCardId ? (CARD_BY_ID.get(room.removedCardId)?.name ?? room.removedCardId) : '';
  const orderedMembers = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);

  mount.innerHTML = `
    <section class="rehearsal-view" data-testid="rehearsal-view">
      <header class="rehearsal-header">
        <div>
          <div class="rehearsal-eyebrow">REHEARSAL STUDIO · 排练室休整</div>
          <h2 class="rehearsal-title">🎵 排练室</h2>
          <p class="rehearsal-subtitle">每次进入排练室可从「+2 排练点」或「永久删 1 张牌」中二选一，并可随时分配排练点提升成员等级。</p>
        </div>
        <div class="rehearsal-points-pill" data-testid="rehearsal-points-pill">
          <span>当前可用排练点</span>
          <strong>${state.rehearsalPoints}</strong>
        </div>
      </header>

      <section class="rehearsal-primary-grid" data-testid="rehearsal-primary-grid">
        <article class="rehearsal-action-card ${room.primaryAction === 'gain_points' ? 'is-chosen' : primaryDone ? 'is-dimmed' : ''}">
          <div class="rehearsal-action-icon">🎼</div>
          <div class="rehearsal-action-body">
            <h3>集中排练（+${REHEARSAL_GAIN_POINTS} 排练点）</h3>
            <p>立即获得 ${REHEARSAL_GAIN_POINTS} 点排练点，可用于升级乐队成员解锁被动、初始卡与专属卡池。</p>
          </div>
          <button
            type="button"
            class="shell-btn ${primaryDone ? 'shell-btn-ghost' : 'shell-btn-primary'}"
            id="btn-rehearsal-gain"
            data-testid="btn-rehearsal-gain"
            ${primaryDone ? 'disabled' : ''}
          >${room.primaryAction === 'gain_points' ? `✓ 已获得 +${room.pointsGained} 排练点` : `选择：+${REHEARSAL_GAIN_POINTS} 排练点`}</button>
        </article>

        <article class="rehearsal-action-card ${room.primaryAction === 'remove_card' ? 'is-chosen' : primaryDone ? 'is-dimmed' : ''}">
          <div class="rehearsal-action-icon">✂️</div>
          <div class="rehearsal-action-body">
            <h3>整理曲谱（免费永久删 1 张牌）</h3>
            <p>从主牌组中永久移除 1 张不需要的卡牌，精简循环且不提高乐器行删牌价格。</p>
          </div>
          <button
            type="button"
            class="shell-btn ${canRemove ? 'shell-btn-secondary' : 'shell-btn-ghost'}"
            id="btn-rehearsal-remove"
            data-testid="btn-rehearsal-remove"
            ${canRemove ? '' : 'disabled'}
          >${
            room.primaryAction === 'remove_card'
              ? `✓ 已移除「${escapeHtml(removedName)}」`
              : state.deckCardIds.length <= MIN_DECK_SIZE_FOR_REMOVE
                ? '牌组已达下限'
                : '选择：移除 1 张卡牌'
          }</button>
        </article>
      </section>

      <section class="rehearsal-members-section">
        <div class="rehearsal-section-head">
          <h3>🎸 排练点分配（1–2–3 阶梯成长）</h3>
          <span>LV0→1 需 1 点（解锁被动+初始卡） · LV1→2 需 2 点 · LV2→3 需 3 点</span>
        </div>
        <div class="rehearsal-members-grid">
          ${orderedMembers.map((m) => renderMemberCard(m, state.rehearsalPoints, Boolean(room.pendingLv2Choice))).join('')}
        </div>
      </section>

      <footer class="rehearsal-footer">
        <span class="reward-footer-tip">
          ${primaryDone ? '休整行动已完成，确认分配完排练点后即可继续巡演。' : '提示：尚未执行本排练室主二选一（+2 排练点 或 删 1 张牌）。'}
        </span>
        <button
          type="button"
          class="shell-btn ${primaryDone ? 'shell-btn-primary' : 'shell-btn-ghost'}"
          id="btn-rehearsal-leave"
          data-testid="btn-rehearsal-leave"
        >离开排练室 → 返回巡演路线图</button>
      </footer>

      ${room.pendingLv2Choice ? renderLv2ChoiceModal(room.pendingLv2Choice) : ''}
    </section>
  `;

  mount.querySelector('#btn-rehearsal-gain')?.addEventListener('click', () => callbacks.onGainPoints());
  mount.querySelector('#btn-rehearsal-remove')?.addEventListener('click', () => {
    openRemoveCardModal(mount, state.deckCardIds, {
      title: '✂️ 整理曲谱：选择 1 张永久移除的卡牌',
      subtitle: `当前主牌组共 ${state.deckCardIds.length} 张；排练室删牌免费且不影响乐器行递增价。`,
      actionLabel: '永久移除此卡',
      onPickIndex: (idx) => callbacks.onRemoveCard(idx),
    });
  });

  mount.querySelectorAll<HTMLButtonElement>('[data-upgrade-member]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.upgradeMember;
      if (id) callbacks.onUpgradeMember(id);
    });
  });

  mount.querySelectorAll<HTMLButtonElement>('[data-lv2-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cardId = btn.dataset.lv2Pick;
      if (cardId) callbacks.onPickLv2Card(cardId);
    });
  });
  mount.querySelector('#btn-lv2-skip')?.addEventListener('click', () => callbacks.onSkipLv2Card());
  mount.querySelector('#btn-rehearsal-leave')?.addEventListener('click', () => callbacks.onLeave());
}

/** 绑定 RunController 到排练室视图 */
export function mountRehearsalRoom(
  mount: HTMLElement,
  run: RunController,
  onChange: (toastMsg: string, clearRecovered?: boolean) => void,
): void {
  const room = ensureRehearsalRoom(run);
  if (!room) return;

  renderRehearsalView(mount, run.state, room, {
    onGainPoints: () => {
      const res = claimRehearsalPoints(run);
      onChange(res.ok ? `集中排练完成！获得 +${res.points} 排练点并自动存档` : (res.reason ?? '操作失败'));
    },
    onRemoveCard: (deckIndex) => {
      const res = removeCardAtRehearsal(run, deckIndex);
      const name = res.removedCardId ? (CARD_BY_ID.get(res.removedCardId)?.name ?? res.removedCardId) : '';
      onChange(res.ok ? `已从主牌组永久移除「${name}」并自动存档` : (res.reason ?? '删牌失败'));
    },
    onUpgradeMember: (memberDefId) => {
      const res = allocateRehearsalUpgrade(run, memberDefId);
      const memberName = MEMBER_BY_ID.get(memberDefId)?.name ?? memberDefId;
      if (!res.ok) {
        onChange(res.reason ?? '升级失败');
        return;
      }
      if (res.addedStarterCardId) {
        const cardName = CARD_BY_ID.get(res.addedStarterCardId)?.name ?? res.addedStarterCardId;
        const copies = res.addedStarterCardCount ?? 2;
        onChange(`${memberName} 升至 LV1！解锁被动并将初始卡「${cardName}」×${copies} 加入牌组`);
      } else {
        onChange(`${memberName} 升至 LV${res.newLevel}！`);
      }
    },
    onPickLv2Card: (cardId) => {
      const res = pickLv2ExclusiveCard(run, cardId);
      const name = CARD_BY_ID.get(cardId)?.name ?? cardId;
      onChange(res.ok ? `已将 LV2 专属卡「${name}」加入主牌组` : (res.reason ?? '选卡失败'));
    },
    onSkipLv2Card: () => {
      const res = skipLv2ExclusiveCard(run);
      onChange(res.ok ? '已跳过 LV2 专属选卡' : (res.reason ?? '跳过失败'));
    },
    onLeave: () => {
      leaveRehearsalRoom(run);
      onChange('已离开排练室，返回巡演路线图', true);
    },
  });
}
