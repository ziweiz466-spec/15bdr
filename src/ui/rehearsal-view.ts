/**
 * V2 排练室视图（1:1 还原 public/美术参考/v2/排练室场景.html）
 * 按用户要求：获得排练点后不再弹出独立加点弹窗，统一在地图界面左侧卡带收纳板加点！
 */
import {
  chooseRehearsalGainPoint, chooseRehearsalRestStamina, ensureRehearsalRoom, leaveRehearsalRoom,
  REHEARSAL_GAIN_POINTS, REHEARSAL_REST_STAMINA,
} from '../game/rehearsal';
import type { RunController } from '../game/run-state';
import type { RehearsalPayload, RunState } from '../game/run-types';

export interface RehearsalViewCallbacks {
  onRestStamina: () => void;
  onGainPoint: () => void;
  onLeave: () => void;
}

const TAPE_SVG = `
  <svg class="v2-practice-tape-svg" viewBox="0 0 268 152" fill="none" aria-hidden="true">
    <rect x="6" y="6" width="256" height="140" rx="10" fill="#1E2028" stroke="#09090B" stroke-width="4"/>
    <circle cx="20" cy="20" r="3.5" fill="#71717A"/><circle cx="248" cy="20" r="3.5" fill="#71717A"/>
    <circle cx="20" cy="132" r="3.5" fill="#71717A"/><circle cx="248" cy="132" r="3.5" fill="#71717A"/>
    <rect x="24" y="18" width="220" height="86" rx="4" fill="#F5F2E9" stroke="#09090B" stroke-width="3"/>
    <rect x="24" y="18" width="220" height="20" fill="#DDF916" stroke="#09090B" stroke-width="2.5"/>
    <text x="134" y="32" text-anchor="middle" font-size="10.5" font-weight="900" fill="#111114" letter-spacing="1.6">SIDE B // DRILL SESSION</text>
    <rect x="52" y="47" width="164" height="46" rx="6" fill="#121318" stroke="#09090B" stroke-width="2.5"/>
    <g class="v2-tape-reel"><circle cx="90" cy="70" r="16" fill="#F5F2E9" stroke="#09090B" stroke-width="2.5"/><path d="M90 55v30M75 70h30M79 59l22 22M101 59L79 81" stroke="#111114" stroke-width="2.2"/><circle cx="90" cy="70" r="6" fill="#1E2028"/></g>
    <g class="v2-tape-reel"><circle cx="178" cy="70" r="16" fill="#F5F2E9" stroke="#09090B" stroke-width="2.5"/><path d="M178 55v30M163 70h30M167 59l22 22M189 59l-22 22" stroke="#111114" stroke-width="2.2"/><circle cx="178" cy="70" r="6" fill="#1E2028"/></g>
    <rect x="114" y="61" width="40" height="18" fill="#FF2A6D" opacity="0.28"/>
    <path d="M62 146L76 118H192L206 146Z" fill="#101116" stroke="#09090B" stroke-width="3"/>
    <circle cx="98" cy="134" r="5" fill="#27272A"/><circle cx="170" cy="134" r="5" fill="#27272A"/>
  </svg>
`;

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

  const batteryCells = Array.from({ length: Math.max(3, state.maxStamina) }, (_, i) => {
    const charged = i < state.stamina;
    const isPreview = !charged && i === state.stamina && canRest;
    return `<div class="v2-big-cell ${charged ? 'charged' : isPreview ? 'preview-slot' : ''}">${isPreview ? '+1' : ''}</div>`;
  }).join('');

  mount.innerHTML = `
    <section class="v2-studio-stage" data-testid="rehearsal-view">
      <div class="v2-studio-console">
        <span class="v2-screw tl"></span><span class="v2-screw tr"></span>
        <span class="v2-screw bl"></span><span class="v2-screw br"></span>

        <header class="v2-console-topbar">
          <div class="v2-topbar-left">
            <div class="v2-speaker-grille" aria-hidden="true"></div>
            <div class="v2-console-title-group">
              <h2 class="v2-console-title">排练室</h2>
              <span class="v2-free-badge">免费二选一</span>
            </div>
            <div class="v2-vu-meter" aria-hidden="true"><span class="v2-vu-bar"></span><span class="v2-vu-bar"></span><span class="v2-vu-bar"></span><span class="v2-vu-bar"></span><span class="v2-vu-bar"></span></div>
          </div>
          <button type="button" class="v2-reh-leave-btn ${done ? 'is-next' : ''}" id="btn-rehearsal-leave" data-testid="btn-rehearsal-leave">
            ${done ? '继续巡演 →' : '跳过离开 →'}
          </button>
        </header>

        <div class="v2-console-bays" data-testid="rehearsal-primary-grid">
          <article class="v2-hardware-module v2-mod-rest ${choseRest ? 'is-chosen locked' : done ? 'is-dismissed locked' : !canRest ? 'disabled' : ''}" data-testid="rehearsal-opt-rest">
            <span class="v2-done-stamp">CHARGED</span>
            <div class="v2-mod-head">
              <div class="v2-mod-head-left"><span class="v2-mod-side-tag">OPT-A</span><span class="v2-mod-title">休息回体</span></div>
              <span class="v2-mod-gain-pill cyan">+${REHEARSAL_REST_STAMINA} 电量</span>
            </div>
            <div class="v2-recessed-bay" data-testid="rehearsal-battery">
              <span class="v2-bay-led"><span class="v2-led-dot"></span>CHG</span>
              <div class="v2-big-battery-pack"><div class="v2-big-battery-shell">${batteryCells}</div><div class="v2-big-battery-nub"></div></div>
              <div class="v2-bay-readout">${
                choseRest ? `已恢复 <em>+${room.staminaRestored ?? 0}</em> 格` : isFullStamina ? `CURRENT: <em>${state.stamina}/${state.maxStamina}</em> FULL` : `CHARGE: ${state.stamina}/${state.maxStamina} → <em>${Math.min(state.maxStamina, state.stamina + REHEARSAL_REST_STAMINA)}/${state.maxStamina}</em>`
              }</div>
            </div>
            <div class="v2-mod-desc">${isFullStamina && !choseRest ? '电池已满无需充电，推荐右侧专项排练' : '超时演出可消耗 1 格电池续打 1 回合'}</div>
            <button type="button" class="v2-mech-key-btn" id="btn-rehearsal-rest" data-testid="btn-rehearsal-rest" ${canRest ? '' : 'disabled'}>
              ${choseRest ? `✓ 已恢复 +${room.staminaRestored ?? 0} 格体力` : isFullStamina ? '电池已满（3/3）' : '⚡ 休息回体（+1 格）'}
            </button>
          </article>

          <article class="v2-hardware-module v2-mod-train ${chosePoint ? 'is-chosen locked' : done ? 'is-dismissed locked' : ''}" data-testid="rehearsal-opt-point">
            <span class="v2-done-stamp">RECORDED</span>
            <div class="v2-mod-head">
              <div class="v2-mod-head-left"><span class="v2-mod-side-tag">OPT-B</span><span class="v2-mod-title">专项排练</span></div>
              <span class="v2-mod-gain-pill acid">+${REHEARSAL_GAIN_POINTS} 排练点</span>
            </div>
            <div class="v2-recessed-bay">
              <span class="v2-bay-led"><span class="v2-led-dot"></span>REC</span>
              ${TAPE_SVG}
              <div class="v2-train-spec-row">
                <span class="v2-spec-chip">1★/2★ <strong>推进升星</strong></span>
                <span class="v2-spec-chip">3★满星 <strong>双倍强化</strong></span>
                <span class="v2-spec-chip">待分配 <strong>${pts}</strong></span>
              </div>
            </div>
            <div class="v2-mod-desc">领取后可随时打开顶部「🗺 地图」在左侧卡带收纳板加点</div>
            <button type="button" class="v2-mech-key-btn" id="btn-rehearsal-point" data-testid="btn-rehearsal-point" ${done ? 'disabled' : ''}>
              ${chosePoint ? `✓ 已获得 +${room.pointsGained} 排练点` : '♪ 专项排练（+1 排练点）'}
            </button>
          </article>
        </div>
      </div>
    </section>
  `;

  mount.querySelector('#btn-rehearsal-rest')?.addEventListener('click', () => callbacks.onRestStamina());
  mount.querySelector('#btn-rehearsal-point')?.addEventListener('click', () => callbacks.onGainPoint());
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
      onChange(res.ok ? `🔋 休息回体：电池体力 +${res.restored}（${res.stamina}/${res.maxStamina}）` : (res.reason ?? '回体失败'));
    },
    onGainPoint: () => {
      const res = chooseRehearsalGainPoint(run);
      if (!res.ok) { onChange(res.reason ?? '排练失败'); return; }
      onChange(`🎸 获得 +${res.pointsGained} 排练点（共 ${res.totalRehearsalPoints} 点），请在「🗺 地图」左侧加点！`);
    },
    onLeave: () => {
      const { bonusGold } = leaveRehearsalRoom(run);
      onChange(bonusGold > 0 ? `🔋 共享充电宝：满体力离开排练室，获得 +${bonusGold} 金币！` : '', true);
    },
  });
}
