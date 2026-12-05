/**
 * D-026 排练室房间视图（纯成员向 3 选 1：+2 排练点 / 成员永久基础分 +4 / 已解锁成员专属卡 3 选 1；绝不提供删牌与工艺附魔）
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import { getMemberCraftBaseBonus, MEMBER_CRAFT_META } from '../game/crafts';
import {
  allocateRehearsalUpgrade,
  buffMemberBaseScoreAtRehearsal,
  claimRehearsalPoints,
  ensureRehearsalRoom,
  getUnlockedMemberExclusiveCardsForRehearsal,
  leaveRehearsalRoom,
  pickLv2ExclusiveCard,
  pickRehearsalExclusiveCard,
  REHEARSAL_FALLBACK_GOLD,
  REHEARSAL_GAIN_POINTS,
  REHEARSAL_MEMBER_BASE_BUFF,
  skipLv2ExclusiveCard,
  skipRehearsalExclusiveCard,
  startRehearsalExclusiveChoice,
} from '../game/rehearsal';
import { MEMBER_UPGRADE_COSTS, type RunController } from '../game/run-state';
import type { RehearsalExclusiveChoice, RehearsalLv2Choice, RehearsalPayload, RunMemberState, RunState } from '../game/run-types';
import { escapeHtml } from './card-meta';
import { bindUnifiedCardTooltips, hideSharedCardTooltip, renderUnifiedCardHtml, toReadonlyCardInstance } from './card-renderer';

export interface RehearsalViewCallbacks {
  onGainPoints: () => void;
  onBuffMemberBase: (memberDefId: string) => void;
  onStartExclusive: () => void;
  onPickExclusiveCard: (cardId: string) => void;
  onSkipExclusiveCard: () => void;
  onUpgradeMember: (memberDefId: string) => void;
  onPickLv2Card: (cardId: string) => void;
  onSkipLv2Card: () => void;
  onLeave: () => void;
}

function renderMemberCard(member: RunMemberState, availablePoints: number, lockedByChoice: boolean): string {
  const def = MEMBER_BY_ID.get(member.defId);
  if (!def) return '';
  const starter = CARD_BY_ID.get(def.starterCardId);
  const nextCost = member.level < 3 ? MEMBER_UPGRADE_COSTS[member.level as 0 | 1 | 2] : null;
  const canUpgrade = nextCost !== null && availablePoints >= nextCost && !lockedByChoice;
  const totalBase = def.baseScore + (member.permBaseScoreBonus ?? 0) + getMemberCraftBaseBonus(member.craft);
  const craftTag = member.craft ? ` · ${MEMBER_CRAFT_META[member.craft].badge}` : '';

  const btnText =
    nextCost === null
      ? '✓ 已达满级 LV3'
      : availablePoints >= nextCost
        ? `升至 LV${member.level + 1}（-${nextCost} 点）`
        : `需 ${nextCost} 排练点`;

  return `
    <article class="rehearsal-member-card lv-${member.level}" data-testid="rehearsal-member-${escapeHtml(def.id)}">
      <div class="rehearsal-member-head">
        <div><span class="rehearsal-slot-tag">${member.slotIndex + 1} 号位</span> <strong>${escapeHtml(def.name)}</strong></div>
        <span class="rehearsal-lv-badge">LV${member.level}</span>
      </div>
      <div class="rehearsal-member-stats">基础分 ${totalBase}${member.permBaseScoreBonus ? ` (+${member.permBaseScoreBonus})` : ''}${escapeHtml(craftTag)} · 签约 ${def.cost} 块</div>
      <ul class="rehearsal-tier-list">
        <li class="rehearsal-tier-item ${member.level >= 1 ? 'is-unlocked' : 'is-next'}">
          <div class="rehearsal-tier-title"><span>${member.level >= 1 ? '✓' : '▶'} LV1 · ${escapeHtml(def.lv1Title ?? '被动')} +「${escapeHtml(starter?.name ?? '')}」×2</span><em>1点</em></div>
          <p>${escapeHtml(def.lv1Desc)}</p>
        </li>
        <li class="rehearsal-tier-item ${member.level >= 2 ? 'is-unlocked' : member.level === 1 ? 'is-next' : 'is-locked'}">
          <div class="rehearsal-tier-title"><span>${member.level >= 2 ? '✓' : member.level === 1 ? '▶' : '○'} LV2 · 专属卡池解锁 + 3选1</span><em>2点</em></div>
        </li>
        <li class="rehearsal-tier-item ${member.level >= 3 ? 'is-unlocked' : member.level === 2 ? 'is-next' : 'is-locked'}">
          <div class="rehearsal-tier-title"><span>${member.level >= 3 ? '✓' : member.level === 2 ? '▶' : '○'} LV3 · ${escapeHtml(def.lv3Title ?? '质变')}</span><em>3点</em></div>
          <p>${escapeHtml(def.lv3Desc)}</p>
        </li>
      </ul>
      <button type="button" class="shell-btn ${canUpgrade ? 'shell-btn-primary' : 'shell-btn-ghost'} rehearsal-upgrade-btn"
        data-upgrade-member="${escapeHtml(def.id)}" data-testid="btn-upgrade-${escapeHtml(def.id)}" ${canUpgrade ? '' : 'disabled'}>${btnText}</button>
    </article>
  `;
}

function renderCardPickModal(
  title: string,
  subtitle: string,
  candidateCardIds: readonly string[],
  attrName: string,
  skipId: string,
  testId: string,
): string {
  const cardsHtml = candidateCardIds
    .map((id) => {
      const card = CARD_BY_ID.get(id);
      if (!card) return '';
      return renderUnifiedCardHtml(card, {
        variant: 'display',
        tagName: 'button',
        extraClasses: ['is-interactive'],
        attrs: { [attrName]: card.id, 'data-testid': `${testId}-${card.id}` },
        footerHtml: '<div class="pc-card-footer"><span>选择加入主牌组</span><span>＋</span></div>',
      });
    })
    .join('');

  return `
    <div class="modal-overlay" data-testid="${testId}">
      <div class="modal-card wide rehearsal-lv2-modal" role="dialog" aria-modal="true">
        <div class="modal-head">
          <div><h3>${escapeHtml(title)}</h3><p class="remove-modal-sub">${escapeHtml(subtitle)}</p></div>
          <button type="button" class="shell-btn shell-btn-ghost" id="${skipId}" data-testid="${skipId}">跳过</button>
        </div>
        <div class="reward-cards-grid is-unified-grid">${cardsHtml}</div>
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
  const orderedMembers = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const hasUnlocked = getUnlockedMemberExclusiveCardsForRehearsal(state).length > 0;
  const buffedName = room.buffedMemberId ? (MEMBER_BY_ID.get(room.buffedMemberId)?.name ?? room.buffedMemberId) : '';
  const lockedByChoice = Boolean(room.pendingLv2Choice || room.pendingExclusiveChoice);

  const memberBuffPickerHtml =
    !primaryDone
      ? `<div class="rehearsal-buff-picker" data-testid="rehearsal-buff-picker">
          ${orderedMembers
            .map((m) => {
              const def = MEMBER_BY_ID.get(m.defId);
              if (!def) return '';
              return `<button type="button" class="shell-btn shell-btn-secondary rehearsal-buff-btn" data-buff-member="${escapeHtml(def.id)}" data-testid="btn-rehearsal-buff-${escapeHtml(def.id)}">${escapeHtml(def.name)} +${REHEARSAL_MEMBER_BASE_BUFF}</button>`;
            })
            .join('')}
        </div>`
      : '';

  const lv2Modal = room.pendingLv2Choice
    ? renderCardPickModal(
        `🌟 ${MEMBER_BY_ID.get(room.pendingLv2Choice.memberDefId)?.name ?? ''} 升至 LV2！专属卡牌三选一`,
        '挑选 1 张专属卡立即加入主牌组。',
        room.pendingLv2Choice.candidateCardIds,
        'data-lv2-pick',
        'btn-lv2-skip',
        'lv2-choice-modal',
      )
    : '';

  const excModal =
    !lv2Modal && room.pendingExclusiveChoice
      ? renderCardPickModal(
          '🎼 专属曲目排练 · 三选一',
          '从已解锁成员的专属卡池中挑选 1 张直接加入主牌组。',
          room.pendingExclusiveChoice.candidateCardIds,
          'data-exc-pick',
          'btn-exc-skip',
          'exclusive-choice-modal',
        )
      : '';

  mount.innerHTML = `
    <section class="rehearsal-view" data-testid="rehearsal-view">
      <header class="rehearsal-header">
        <div>
          <div class="rehearsal-eyebrow">REHEARSAL STUDIO · 成员特训排练室</div>
          <h2 class="rehearsal-title">🎵 排练室</h2>
          <p class="rehearsal-subtitle">专注乐队成员成长：从下方 3 项特训中择一执行（删牌请前往乐器行或特定事件）。</p>
        </div>
        <div class="rehearsal-points-pill" data-testid="rehearsal-points-pill">
          <span>当前可用排练点</span>
          <strong>${state.rehearsalPoints}</strong>
        </div>
      </header>

      <section class="rehearsal-primary-grid is-three-col" data-testid="rehearsal-primary-grid">
        <article class="rehearsal-action-card ${room.primaryAction === 'gain_points' ? 'is-chosen' : primaryDone ? 'is-dimmed' : ''}">
          <div class="rehearsal-action-icon">🎼</div>
          <div class="rehearsal-action-body">
            <h3>高强度合奏（+${REHEARSAL_GAIN_POINTS} 排练点）</h3>
            <p>立刻获得 ${REHEARSAL_GAIN_POINTS} 排练点，加速主力冲刺 LV2 / LV3 质变。</p>
          </div>
          <button type="button" class="shell-btn ${primaryDone ? 'shell-btn-ghost' : 'shell-btn-primary'}"
            id="btn-rehearsal-gain" data-testid="btn-rehearsal-gain" ${primaryDone ? 'disabled' : ''}>
            ${room.primaryAction === 'gain_points' ? `✓ 已获得 +${room.pointsGained} 排练点` : `选择：+${REHEARSAL_GAIN_POINTS} 排练点`}
          </button>
        </article>

        <article class="rehearsal-action-card ${room.primaryAction === 'member_base_buff' ? 'is-chosen' : primaryDone ? 'is-dimmed' : ''}">
          <div class="rehearsal-action-icon">💪</div>
          <div class="rehearsal-action-body">
            <h3>基本功打磨（成员永久基础分 +${REHEARSAL_MEMBER_BASE_BUFF}）</h3>
            <p>${room.primaryAction === 'member_base_buff' ? `✓ 已为【${escapeHtml(buffedName)}】永久基础分 +${REHEARSAL_MEMBER_BASE_BUFF}` : '选择 1 名乐队成员，本局所有战斗基础能力值永久 +4。'}</p>
          </div>
          ${memberBuffPickerHtml}
        </article>

        <article class="rehearsal-action-card ${room.primaryAction === 'exclusive_card' ? 'is-chosen' : primaryDone ? 'is-dimmed' : ''}">
          <div class="rehearsal-action-icon">⭐</div>
          <div class="rehearsal-action-body">
            <h3>专属曲目排练（3 选 1 专属卡）</h3>
            <p>${hasUnlocked ? '从当前已解锁 LV1+ 成员的专属卡池中 3 选 1 直接入库。' : `全员尚为 LV0：改为获得 +1 排练点 + ${REHEARSAL_FALLBACK_GOLD} 金币。`}</p>
          </div>
          <button type="button" class="shell-btn ${primaryDone ? 'shell-btn-ghost' : 'shell-btn-primary'}"
            id="btn-rehearsal-exclusive" data-testid="btn-rehearsal-exclusive" ${primaryDone ? 'disabled' : ''}>
            ${room.primaryAction === 'exclusive_card' ? '✓ 已完成专属曲目排练' : hasUnlocked ? '选择：3 选 1 获取专属卡' : `热身保底：+1 点 + ${REHEARSAL_FALLBACK_GOLD} 金`}
          </button>
        </article>
      </section>

      <section class="rehearsal-members-section">
        <div class="rehearsal-section-head">
          <h3>🎸 排练点分配（1–2–3 阶梯成长 · 非战斗时顶栏也可随时点开）</h3>
          <span>LV0→1 需 1 点 · LV1→2 需 2 点 · LV2→3 需 3 点</span>
        </div>
        <div class="rehearsal-members-grid">
          ${orderedMembers.map((m) => renderMemberCard(m, state.rehearsalPoints, lockedByChoice)).join('')}
        </div>
      </section>

      <footer class="rehearsal-footer">
        <span class="reward-footer-tip">
          ${primaryDone ? '特训已完成，随时可分配排练点或继续巡演。' : '提示：请从上方 3 项成员特训中选择 1 项执行。'}
        </span>
        <button type="button" class="shell-btn ${primaryDone ? 'shell-btn-primary' : 'shell-btn-ghost'}"
          id="btn-rehearsal-leave" data-testid="btn-rehearsal-leave">离开排练室 → 返回巡演路线图</button>
      </footer>

      ${lv2Modal}${excModal}
    </section>
  `;

  mount.querySelector('#btn-rehearsal-gain')?.addEventListener('click', () => callbacks.onGainPoints());
  mount.querySelector('#btn-rehearsal-exclusive')?.addEventListener('click', () => callbacks.onStartExclusive());
  mount.querySelectorAll<HTMLButtonElement>('[data-buff-member]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.buffMember;
      if (id) callbacks.onBuffMemberBase(id);
    });
  });

  bindUnifiedCardTooltips(mount, (el) => toReadonlyCardInstance(el.dataset.lv2Pick ?? el.dataset.excPick ?? ''));

  mount.querySelectorAll<HTMLButtonElement>('[data-upgrade-member]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.upgradeMember;
      if (id) callbacks.onUpgradeMember(id);
    });
  });
  mount.querySelectorAll<HTMLButtonElement>('[data-lv2-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hideSharedCardTooltip();
      const cid = btn.dataset.lv2Pick;
      if (cid) callbacks.onPickLv2Card(cid);
    });
  });
  mount.querySelector('#btn-lv2-skip')?.addEventListener('click', () => { hideSharedCardTooltip(); callbacks.onSkipLv2Card(); });
  mount.querySelectorAll<HTMLButtonElement>('[data-exc-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hideSharedCardTooltip();
      const cid = btn.dataset.excPick;
      if (cid) callbacks.onPickExclusiveCard(cid);
    });
  });
  mount.querySelector('#btn-exc-skip')?.addEventListener('click', () => { hideSharedCardTooltip(); callbacks.onSkipExclusiveCard(); });
  mount.querySelector('#btn-rehearsal-leave')?.addEventListener('click', () => { hideSharedCardTooltip(); callbacks.onLeave(); });
}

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
      onChange(res.ok ? `高强度合奏完成！获得 +${res.points} 排练点` : (res.reason ?? '操作失败'));
    },
    onBuffMemberBase: (memberDefId) => {
      const res = buffMemberBaseScoreAtRehearsal(run, memberDefId);
      onChange(res.ok ? `${res.memberName} 基本功打磨完成，本局永久基础分 +${res.bonus}！` : (res.reason ?? '操作失败'));
    },
    onStartExclusive: () => {
      const res = startRehearsalExclusiveChoice(run);
      onChange(res.ok ? (res.fallbackGranted ? `热身合奏完成：+1 排练点 + ${REHEARSAL_FALLBACK_GOLD} 金币` : '请从 3 张专属曲目中挑选 1 张') : (res.reason ?? '操作失败'));
    },
    onPickExclusiveCard: (cardId) => {
      const res = pickRehearsalExclusiveCard(run, cardId);
      const name = CARD_BY_ID.get(cardId)?.name ?? cardId;
      onChange(res.ok ? `已将专属卡【${name}】加入主牌组` : (res.reason ?? '选卡失败'));
    },
    onSkipExclusiveCard: () => {
      skipRehearsalExclusiveCard(run);
      onChange('已跳过专属曲目选卡');
    },
    onUpgradeMember: (memberDefId) => {
      const res = allocateRehearsalUpgrade(run, memberDefId);
      const memberName = MEMBER_BY_ID.get(memberDefId)?.name ?? memberDefId;
      if (!res.ok) { onChange(res.reason ?? '升级失败'); return; }
      onChange(`${memberName} 升至 LV${res.newLevel}！`);
    },
    onPickLv2Card: (cardId) => {
      const res = pickLv2ExclusiveCard(run, cardId);
      const name = CARD_BY_ID.get(cardId)?.name ?? cardId;
      onChange(res.ok ? `已将 LV2 专属卡【${name}】加入主牌组` : (res.reason ?? '选卡失败'));
    },
    onSkipLv2Card: () => {
      skipLv2ExclusiveCard(run);
      onChange('已跳过 LV2 专属选卡');
    },
    onLeave: () => {
      leaveRehearsalRoom(run);
      onChange('已离开排练室，返回巡演路线图', true);
    },
  });
}
