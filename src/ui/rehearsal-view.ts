/**
 * V5.2 排练室视图（D-037 #5：免费互斥二选一：休息回体 +1 vs 专项排练 +1 排练点）
 * 支持在获得排练点后即时给队内非 N 成员分配排练点（1★/2★ +2，3★ 双倍 +4）。
 */
import { getMemberBaseScore, MEMBER_BY_ID } from '../content/catalog';
import {
  allocateRehearsalPointInRun,
  getMemberRunPermScoreBonus,
  getRehearsalPointGain,
} from '../game/member-roster';
import {
  chooseRehearsalGainPoint,
  chooseRehearsalRestStamina,
  ensureRehearsalRoom,
  leaveRehearsalRoom,
  REHEARSAL_GAIN_POINTS,
  REHEARSAL_REST_STAMINA,
} from '../game/rehearsal';
import type { RunController } from '../game/run-state';
import type { RehearsalPayload, RunMemberState, RunState } from '../game/run-types';
import { renderMemberStarsText } from './battle-art';
import { escapeHtml } from './card-meta';

export interface RehearsalViewCallbacks {
  onRestStamina: () => void;
  onGainPoint: () => void;
  onAllocatePoint: (memberDefId: string) => void;
  onLeave: () => void;
}

function renderAllocateRow(member: RunMemberState, state: RunState): string {
  const def = MEMBER_BY_ID.get(member.defId);
  if (!def) return '';
  const isN = def.rarity === 'N';
  const gain = getRehearsalPointGain(member.star, state.relicIds);
  const canSpend = !isN && state.rehearsalPoints > 0;
  const curBase = getMemberBaseScore(def, 1) + getMemberRunPermScoreBonus(member);
  const spent = member.rehearsalPointsSpent ?? 0;

  return `
    <div class="reh-member-row ${isN ? 'is-muted' : ''}" data-testid="rehearsal-member-${escapeHtml(def.id)}">
      <div class="reh-member-info">
        <span class="cp-rarity-tag rarity-${def.rarity}" style="position:static">${def.rarity}</span>
        <strong>${escapeHtml(def.name)}</strong>
        <small>${renderMemberStarsText(member.star, def.rarity)} · 能力 ${curBase} · 已排练 ${spent} 点</small>
      </div>
      <button type="button" class="shell-btn ${canSpend ? 'shell-btn-primary' : 'shell-btn-ghost'} reh-mini-btn"
        data-allocate-member="${escapeHtml(def.id)}" data-testid="btn-allocate-${escapeHtml(def.id)}" ${canSpend ? '' : 'disabled'}>
        ${isN ? 'N 卡不可分配' : `排练 +${gain}`}
      </button>
    </div>
  `;
}

export function renderRehearsalView(
  mount: HTMLElement,
  state: RunState,
  room: RehearsalPayload,
  callbacks: RehearsalViewCallbacks,
): void {
  const orderedMembers = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const done = room.primaryAction !== null;
  const choseRest = room.primaryAction === 'rest_stamina';
  const chosePoint = room.primaryAction === 'gain_rehearsal_point';

  mount.innerHTML = `
    <section class="rehearsal-view reh-v51" data-testid="rehearsal-view">
      <header class="rehearsal-header">
        <div>
          <h2 class="rehearsal-title">🎵 排练室 · 免费二选一</h2>
          <p class="rehearsal-subtitle">当前体力 ${state.stamina}/${state.maxStamina} · 待分配排练点 ${state.rehearsalPoints}</p>
        </div>
        <button type="button" class="shell-btn ${done ? 'shell-btn-primary' : 'shell-btn-ghost'}"
          id="btn-rehearsal-leave" data-testid="btn-rehearsal-leave">
          ${done ? '完成排练 → 地图' : '跳过离开 →'}
        </button>
      </header>

      <div class="reh-three-grid" data-testid="rehearsal-primary-grid">
        <article class="rehearsal-action-card ${choseRest ? 'is-chosen' : done ? 'is-dimmed' : ''}" data-testid="rehearsal-opt-rest">
          <div class="reh-opt-head">
            <span class="rehearsal-action-icon">🔋</span>
            <div>
              <h3>选项 A · 休息回体</h3>
              <p>免费恢复 ${REHEARSAL_REST_STAMINA} 点局外体力（不超过上限 ${state.maxStamina}）。</p>
            </div>
          </div>
          <div class="reh-opt-center">
            <div class="reh-deck-badge">当前体力 <strong>${state.stamina}/${state.maxStamina}</strong></div>
            <button type="button" class="shell-btn ${!done ? 'shell-btn-primary' : 'shell-btn-ghost'}"
              id="btn-rehearsal-rest" data-testid="btn-rehearsal-rest" ${done ? 'disabled' : ''}>
              ${choseRest ? `✓ 已恢复 +${room.staminaRestored ?? 0} 体力` : '免费回体 +1'}
            </button>
          </div>
        </article>

        <article class="rehearsal-action-card ${chosePoint ? 'is-chosen' : done ? 'is-dimmed' : ''}" data-testid="rehearsal-opt-point">
          <div class="reh-opt-head">
            <span class="rehearsal-action-icon">⭐</span>
            <div>
              <h3>选项 B · 专项排练</h3>
              <p>免费获得 +${REHEARSAL_GAIN_POINTS} 排练点（1★/2★ 每点 +2 能力值，3★ 双倍 +4）。</p>
            </div>
          </div>
          <div class="reh-opt-center">
            <div class="reh-deck-badge">待分配排练点 <strong>${state.rehearsalPoints}</strong></div>
            <button type="button" class="shell-btn ${!done ? 'shell-btn-primary' : 'shell-btn-ghost'}"
              id="btn-rehearsal-point" data-testid="btn-rehearsal-point" ${done ? 'disabled' : ''}>
              ${chosePoint ? `✓ 已获得 +${room.pointsGained} 排练点` : '获得 +1 排练点'}
            </button>
          </div>
          <div class="reh-member-list">
            ${orderedMembers.map((m) => renderAllocateRow(m, state)).join('')}
          </div>
        </article>
      </div>
    </section>
  `;

  mount.querySelector('#btn-rehearsal-rest')?.addEventListener('click', () => callbacks.onRestStamina());
  mount.querySelector('#btn-rehearsal-point')?.addEventListener('click', () => callbacks.onGainPoint());
  mount.querySelectorAll<HTMLButtonElement>('[data-allocate-member]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.allocateMember) callbacks.onAllocatePoint(btn.dataset.allocateMember);
    });
  });
  mount.querySelector('#btn-rehearsal-leave')?.addEventListener('click', () => callbacks.onLeave());
}

export function mountRehearsalRoom(
  mount: HTMLElement,
  run: RunController,
  onChange: (toastMsg: string, clearRecovered?: boolean) => void,
): void {
  const room = ensureRehearsalRoom(run);
  if (!room) return;

  renderRehearsalView(mount, run.state, room, {
    onRestStamina: () => {
      const res = chooseRehearsalRestStamina(run);
      onChange(
        res.ok
          ? `🔋 休息回体：体力 +${res.restored}（${res.stamina}/${res.maxStamina}）`
          : (res.reason ?? '回体失败'),
      );
    },
    onGainPoint: () => {
      const res = chooseRehearsalGainPoint(run);
      onChange(
        res.ok
          ? `⭐ 专项排练：获得 +${res.pointsGained} 排练点（待分配 ${res.totalRehearsalPoints} 点）`
          : (res.reason ?? '排练失败'),
      );
    },
    onAllocatePoint: (memberDefId) => {
      const res = allocateRehearsalPointInRun(run, memberDefId);
      const name = MEMBER_BY_ID.get(memberDefId)?.name ?? memberDefId;
      onChange(res.ok ? `✨ ${name} 能力值 +${res.gain}！` : (res.reason ?? '分配失败'));
    },
    onLeave: () => {
      leaveRehearsalRoom(run);
      onChange('', true);
    },
  });
}
