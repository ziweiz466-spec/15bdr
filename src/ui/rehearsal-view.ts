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

  const cassetteSvg = `
    <svg class="v2-cassette-svg" viewBox="0 0 260 160" fill="none" aria-hidden="true">
      <rect x="6" y="6" width="248" height="148" rx="10" fill="#18181B" stroke="#09090B" stroke-width="4"/>
      <circle cx="20" cy="20" r="4" fill="#71717A"/><circle cx="240" cy="20" r="4" fill="#71717A"/>
      <circle cx="20" cy="140" r="4" fill="#71717A"/><circle cx="240" cy="140" r="4" fill="#71717A"/>
      <rect x="26" y="20" width="208" height="84" rx="4" fill="#F5F2E9" stroke="#09090B" stroke-width="3"/>
      <rect x="26" y="20" width="208" height="18" fill="#DDF916" stroke="#09090B" stroke-width="2"/>
      <text x="130" y="33" text-anchor="middle" font-size="10" font-weight="900" fill="#111114">SIDE A · REHEARSAL MIX</text>
      <rect x="54" y="48" width="152" height="44" rx="6" fill="#23242B" stroke="#09090B" stroke-width="2.5"/>
      <g class="v2-reel"><circle cx="88" cy="70" r="16" fill="#F5F2E9" stroke="#09090B" stroke-width="2.5"/><path d="M88 56v28M74 70h28M78 60l20 20M98 60L78 80" stroke="#111114" stroke-width="2.2"/><circle cx="88" cy="70" r="6" fill="#23242B"/></g>
      <g class="v2-reel"><circle cx="172" cy="70" r="16" fill="#F5F2E9" stroke="#09090B" stroke-width="2.5"/><path d="M172 56v28M158 70h28M162 60l20 20M182 60l-20 20" stroke="#111114" stroke-width="2.2"/><circle cx="172" cy="70" r="6" fill="#23242B"/></g>
      <rect x="112" y="61" width="36" height="18" fill="#DDF916" opacity="0.22"/>
      <path d="M62 154L74 126H186L198 154Z" fill="#0F1014" stroke="#09090B" stroke-width="3"/>
      <circle cx="96" cy="142" r="5" fill="#27272A"/><circle cx="164" cy="142" r="5" fill="#27272A"/>
    </svg>
  `;

  mount.innerHTML = `
    <section class="v2-reh-stage" data-testid="rehearsal-view">
      <div class="v2-reh-console">
        <header class="v2-reh-top-bar">
          <div class="v2-reh-brand">
            <span class="v2-reh-led"></span>
            <div>
              <h2 class="v2-reh-title">🎵 排练室控制台</h2>
              <span class="v2-reh-serial">4-TRACK CASSETTE // FREE CHOICE 1 OF 2</span>
            </div>
          </div>
          <button type="button" class="shell-btn ${done ? 'shell-btn-primary' : 'shell-btn-ghost'}"
            id="btn-rehearsal-leave" data-testid="btn-rehearsal-leave">
            ${done ? '继续巡演 →' : '跳过离开 →'}
          </button>
        </header>

        <div class="v2-reh-bays" data-testid="rehearsal-primary-grid">
          <article class="v2-reh-bay ${choseRest ? 'is-chosen' : done ? 'is-dimmed' : ''}" data-testid="rehearsal-opt-rest">
            <div class="v2-bay-head">
              <span class="v2-bay-code">OPTION A</span>
              <span class="v2-bay-label">FAST CHARGE BAY</span>
            </div>
            <div class="v2-bay-hero">
              <h3>🔋 休息回体</h3>
              <p>免费恢复 <strong>+${REHEARSAL_REST_STAMINA} 格</strong> 电池体力，战斗超时可多续打 1 回合。</p>
            </div>
            <div class="v2-bay-well">
              ${renderBatteryStaminaHtml(state.stamina, state.maxStamina, { size: 'large', testId: 'rehearsal-battery' })}
              <span class="v2-bay-note">${
                choseRest
                  ? `已补充 +${room.staminaRestored ?? 0} 格电量`
                  : isFullStamina
                    ? '当前电量已满（推荐右侧专项排练）'
                    : `回体后恢复至 ${Math.min(state.maxStamina, state.stamina + REHEARSAL_REST_STAMINA)}/${state.maxStamina} 格`
              }</span>
            </div>
            <div class="v2-bay-actions">
              <button type="button" class="shell-btn ${canRest ? 'shell-btn-primary' : 'shell-btn-ghost'} v2-bay-cta"
                id="btn-rehearsal-rest" data-testid="btn-rehearsal-rest" ${canRest ? '' : 'disabled'}>
                ${choseRest ? `✓ 已恢复 +${room.staminaRestored ?? 0} 格体力` : isFullStamina ? '电池已满（3/3）' : '🔋 休息回体（+1 格）'}
              </button>
            </div>
          </article>

          <article class="v2-reh-bay ${chosePoint ? 'is-chosen' : done ? 'is-dimmed' : ''}" data-testid="rehearsal-opt-point">
            <div class="v2-bay-head">
              <span class="v2-bay-code">OPTION B</span>
              <span class="v2-bay-label">TAPE TRAINING DECK</span>
            </div>
            <div class="v2-bay-hero">
              <h3>🎸 专项排练</h3>
              <p>免费获得 <strong>+${REHEARSAL_GAIN_POINTS} 点排练点</strong>，立即弹出阵容面板自由分配。</p>
            </div>
            <div class="v2-bay-well">
              ${cassetteSvg}
              <div class="v2-reh-pills">
                <span class="d031-tag is-info">1★/2★ +2能力 &amp; +1升星</span>
                <span class="d031-tag is-acid">3★ 双倍 +4能力</span>
              </div>
              <div class="v2-reh-pts">待分配排练点 <strong>${pts}</strong></div>
            </div>
            <div class="v2-bay-actions">
              <button type="button" class="shell-btn ${!done ? 'shell-btn-primary' : 'shell-btn-ghost'} v2-bay-cta"
                id="btn-rehearsal-point" data-testid="btn-rehearsal-point" ${done ? 'disabled' : ''}>
                ${chosePoint ? `✓ 已获得 +${room.pointsGained} 排练点` : '🎸 专项排练（+1 排练点）'}
              </button>
              ${pts > 0 ? `<button type="button" class="shell-btn shell-btn-secondary" id="btn-rehearsal-open-roster" data-testid="btn-rehearsal-open-roster">⚡ 打开阵容分配（剩余 ${pts} 点）</button>` : ''}
            </div>
          </article>
        </div>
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
