/**
 * V5.2 排练室视图（D-037 #5 & D-038 #2：100vh 免费互斥二选一大卡）
 * - 左卡【🔋 休息回体】：恢复 1 格电池体力（满电时明确禁用提示）
 * - 右卡【🎸 专项排练】：获得 1 点排练点，领取后立即自动拉起独立阵容/排练点分配弹窗
 */
import {
  chooseRehearsalGainPoint,
  chooseRehearsalRestStamina,
  ensureRehearsalRoom,
  leaveRehearsalRoom,
  REHEARSAL_GAIN_POINTS,
  REHEARSAL_REST_STAMINA,
} from '../game/rehearsal';
import type { RunController } from '../game/run-state';
import type { RehearsalPayload, RunState } from '../game/run-types';
import { openRunRosterModal, renderBatteryStaminaHtml } from './roster-modal';

export interface RehearsalViewCallbacks {
  onRestStamina: () => void;
  onGainPoint: () => void;
  onOpenRoster: () => void;
  onLeave: () => void;
}

export function renderRehearsalView(
  mount: HTMLElement,
  state: RunState,
  room: RehearsalPayload,
  callbacks: RehearsalViewCallbacks,
): void {
  const done = room.primaryAction !== null;
  const choseRest = room.primaryAction === 'rest_stamina';
  const chosePoint = room.primaryAction === 'gain_rehearsal_point';
  const isFullStamina = state.stamina >= state.maxStamina;
  const canRest = !done && !isFullStamina;
  const pts = state.rehearsalPoints ?? 0;

  mount.innerHTML = `
    <section class="rehearsal-view reh-v52" data-testid="rehearsal-view">
      <header class="rehearsal-header">
        <div class="reh-head-left">
          <h2 class="rehearsal-title">🎵 排练室</h2>
          <span class="d031-tag is-acid">免费二选一</span>
        </div>
        <button type="button" class="shell-btn ${done ? 'shell-btn-primary' : 'shell-btn-ghost'}"
          id="btn-rehearsal-leave" data-testid="btn-rehearsal-leave">
          ${done ? '继续巡演 →' : '跳过离开 →'}
        </button>
      </header>

      <div class="reh-two-grid" data-testid="rehearsal-primary-grid">
        <article class="reh-choice-card is-rest ${choseRest ? 'is-chosen' : done ? 'is-dimmed' : ''}" data-testid="rehearsal-opt-rest">
          <div class="reh-card-badge">OPTION A · 恢复续航</div>
          <div class="reh-card-hero">
            <span class="reh-hero-icon">🔋</span>
            <h3>休息回体</h3>
            <p>免费恢复 <strong>+${REHEARSAL_REST_STAMINA} 格</strong> 电池体力，战斗超时可多续打 1 回合。</p>
          </div>
          <div class="reh-visual-box">
            ${renderBatteryStaminaHtml(state.stamina, state.maxStamina, { size: 'large', testId: 'rehearsal-battery' })}
            <span class="reh-visual-note">
              ${
                choseRest
                  ? `已补充 +${room.staminaRestored ?? 0} 格电量`
                  : isFullStamina
                    ? '当前电量已满（无需回体，推荐右侧专项排练）'
                    : `回体后将恢复至 ${Math.min(state.maxStamina, state.stamina + REHEARSAL_REST_STAMINA)}/${state.maxStamina} 格`
              }
            </span>
          </div>
          <button
            type="button"
            class="shell-btn ${canRest ? 'shell-btn-primary' : 'shell-btn-ghost'} reh-cta-btn"
            id="btn-rehearsal-rest"
            data-testid="btn-rehearsal-rest"
            ${canRest ? '' : 'disabled'}
          >
            ${choseRest ? `✓ 已恢复 +${room.staminaRestored ?? 0} 格体力` : isFullStamina ? '电池已满（3/3）' : '🔋 休息回体（+1 格）'}
          </button>
        </article>

        <article class="reh-choice-card is-train ${chosePoint ? 'is-chosen' : done ? 'is-dimmed' : ''}" data-testid="rehearsal-opt-point">
          <div class="reh-card-badge">OPTION B · 强化能力</div>
          <div class="reh-card-hero">
            <span class="reh-hero-icon">🎸</span>
            <h3>专项排练</h3>
            <p>免费获得 <strong>+${REHEARSAL_GAIN_POINTS} 点排练点</strong>，立即弹出阵容面板自由分配。</p>
          </div>
          <div class="reh-visual-box">
            <div class="reh-gain-pills">
              <span class="d031-tag is-info">1★/2★ +2能力 &amp; +1升星</span>
              <span class="d031-tag is-acid">3★ 满星双倍 +4能力</span>
            </div>
            <div class="reh-pts-counter">
              当前待分配排练点 <strong>${pts}</strong>
            </div>
          </div>
          <div class="reh-btn-stack">
            <button
              type="button"
              class="shell-btn ${!done ? 'shell-btn-primary' : 'shell-btn-ghost'} reh-cta-btn"
              id="btn-rehearsal-point"
              data-testid="btn-rehearsal-point"
              ${done ? 'disabled' : ''}
            >
              ${chosePoint ? `✓ 已获得 +${room.pointsGained} 排练点` : '🎸 专项排练（+1 排练点）'}
            </button>
            ${
              pts > 0
                ? `<button type="button" class="shell-btn shell-btn-secondary reh-sub-btn" id="btn-rehearsal-open-roster" data-testid="btn-rehearsal-open-roster">⚡ 打开阵容分配（剩余 ${pts} 点）</button>`
                : ''
            }
          </div>
        </article>
      </div>
    </section>
  `;

  mount.querySelector('#btn-rehearsal-rest')?.addEventListener('click', () => callbacks.onRestStamina());
  mount.querySelector('#btn-rehearsal-point')?.addEventListener('click', () => callbacks.onGainPoint());
  mount.querySelector('#btn-rehearsal-open-roster')?.addEventListener('click', () => callbacks.onOpenRoster());
  mount.querySelector('#btn-rehearsal-leave')?.addEventListener('click', () => callbacks.onLeave());
}

export function mountRehearsalRoom(
  mount: HTMLElement,
  run: RunController,
  onChange: (toastMsg: string, clearRecovered?: boolean) => void,
): void {
  const room = ensureRehearsalRoom(run);
  if (!room) return;

  const openAllocateModal = (bannerText?: string) => {
    openRunRosterModal(run, {
      bannerText,
      onAllocated: () => onChange(''),
    });
  };

  renderRehearsalView(mount, run.state, room, {
    onRestStamina: () => {
      const res = chooseRehearsalRestStamina(run);
      onChange(
        res.ok
          ? `🔋 休息回体：电池体力 +${res.restored}（${res.stamina}/${res.maxStamina}）`
          : (res.reason ?? '回体失败'),
      );
    },
    onGainPoint: () => {
      const res = chooseRehearsalGainPoint(run);
      if (!res.ok) {
        onChange(res.reason ?? '排练失败');
        return;
      }
      onChange('');
      openAllocateModal(
        `🎸 专项排练完成！获得 +${res.pointsGained} 排练点（当前待分配 ${res.totalRehearsalPoints} 点），可直接分配或关闭后随时点顶部「阵容」分配。`,
      );
    },
    onOpenRoster: () => openAllocateModal(),
    onLeave: () => {
      const { bonusGold } = leaveRehearsalRoom(run);
      onChange(bonusGold > 0 ? `🔋 共享充电宝：满体力离开排练室，获得 +${bonusGold} 金币！` : '', true);
    },
  });
}
