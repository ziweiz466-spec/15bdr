/**
 * 任务卡后台达成专属演出与消耗飞行动画（非阻塞叠加层，适配 1x/2x/5x 倍速）
 */
import type { QuestCompletionEvent } from '../game/quest-engine';
import { sound } from './audio';
import type { CapturedUiSnapshot } from './battle-fx-flights';
import type { SpeedMode } from './battle-hud';
import { getFxDuration } from './number-tween';
import { escapeHtml } from './tooltip';

function computeQuestFxDurations(speed: SpeedMode): {
  holdMs: number;
  flyMs: number;
  bannerMs: number;
} {
  if (speed >= 5) return { holdMs: 120, flyMs: 180, bannerMs: 420 };
  if (speed === 2) return { holdMs: 260, flyMs: 340, bannerMs: 820 };
  return { holdMs: 420, flyMs: 480, bannerMs: 1280 };
}

function bounceExhaustPile(root: HTMLElement): void {
  const btn = root.querySelector<HTMLElement>('[data-pile="exhaust"]');
  if (!btn) return;
  btn.classList.remove('fx-pile-bounce', 'fx-quest-exhaust-hit');
  void btn.offsetWidth;
  btn.classList.add('fx-pile-bounce', 'fx-quest-exhaust-hit');
  window.setTimeout(() => {
    if (btn.isConnected) btn.classList.remove('fx-quest-exhaust-hit');
  }, 520);
}

function pulseCompletedQuestPill(root: HTMLElement, questId: string): void {
  const pill = root.querySelector<HTMLElement>(`.quest-hud-pill[data-quest-id="${CSS.escape(questId)}"]`);
  if (!pill) return;
  pill.classList.remove('is-just-completed');
  void pill.offsetWidth;
  pill.classList.add('is-just-completed');
  window.setTimeout(() => {
    if (pill.isConnected) pill.classList.remove('is-just-completed');
  }, 760);
}

function spawnQuestExhaustFlight(
  viewport: HTMLElement,
  root: HTMLElement,
  ev: QuestCompletionEvent,
  fromRect: DOMRect | null,
  holdMs: number,
  flyMs: number,
  delayMs: number,
): void {
  const exhaustBtn = root.querySelector<HTMLElement>('[data-pile="exhaust"]');
  const destRect = exhaustBtn?.getBoundingClientRect() ?? null;
  if (!fromRect || !destRect) return;

  const vpRect = viewport.getBoundingClientRect();
  const clone = document.createElement('div');
  clone.className = `quest-exhaust-clone c-${ev.color}`;
  clone.setAttribute('data-testid', 'quest-exhaust-flight');
  clone.innerHTML = `
    <span class="qec-badge">⚑ 任务达成</span>
    <strong class="qec-name">${escapeHtml(ev.cardName)}</strong>
    <span class="qec-sub">消耗并永久生效</span>
  `;

  const startX = fromRect.left - vpRect.left + fromRect.width / 2;
  const startY = fromRect.top - vpRect.top + fromRect.height / 2;
  const endX = destRect.left - vpRect.left + destRect.width / 2;
  const endY = destRect.top - vpRect.top + destRect.height / 2;
  const popX = Math.max(120, Math.min(vpRect.width - 120, startX - 42));
  const popY = Math.max(96, startY - 26);

  clone.style.left = `${startX}px`;
  clone.style.top = `${startY}px`;
  clone.style.setProperty('--qec-hold-ms', `${holdMs}ms`);
  viewport.appendChild(clone);

  const totalWait = delayMs + holdMs;
  window.setTimeout(() => {
    if (!clone.isConnected) return;
    clone.classList.add('is-charging');
    clone.style.transition = `transform ${Math.round(holdMs * 0.75)}ms cubic-bezier(0.2, 1.35, 0.35, 1)`;
    clone.style.transform = `translate3d(calc(-50% + ${(popX - startX).toFixed(1)}px), calc(-50% + ${(popY - startY).toFixed(1)}px), 0) scale(1.14)`;
  }, Math.max(16, delayMs));

  window.setTimeout(() => {
    if (!clone.isConnected) return;
    clone.classList.remove('is-charging');
    clone.classList.add('is-exhausting');
    clone.style.transition = `transform ${flyMs}ms cubic-bezier(0.45, 0, 0.2, 1), opacity ${flyMs}ms ease-in`;
    clone.style.transform = `translate3d(calc(-50% + ${(endX - startX).toFixed(1)}px), calc(-50% + ${(endY - startY).toFixed(1)}px), 0) scale(0.26) rotate(-18deg)`;
    clone.style.opacity = '0.15';
  }, totalWait);

  window.setTimeout(() => {
    clone.remove();
    if (root.isConnected) bounceExhaustPile(root);
  }, totalWait + flyMs + 30);
}

/** 播放后台任务达成庆祝横幅 + 后台卡蓄能消耗飞入 EXHAUST 动效 */
export function playQuestCompleteFx(
  root: HTMLElement,
  events: readonly QuestCompletionEvent[],
  snap: CapturedUiSnapshot | null,
  speed: SpeedMode,
): void {
  if (events.length === 0) return;
  const viewport = root.querySelector<HTMLElement>('.battle-stage-viewport');
  if (!viewport) return;

  const { holdMs, flyMs, bannerMs } = computeQuestFxDurations(speed);
  const stagger = getFxDuration(speed, 110);

  sound.play('victory');
  sound.playSubBassHit('light');

  events.forEach((ev, idx) => {
    const delayMs = idx * stagger;
    const bsFallback = root.querySelector<HTMLElement>('#backstage-panel')?.getBoundingClientRect() ?? null;
    const fromRect = snap?.bsRects.get(ev.cardUid) ?? snap?.handRects.get(ev.cardUid) ?? bsFallback;

    spawnQuestExhaustFlight(viewport, root, ev, fromRect, holdMs, flyMs, delayMs);

    window.setTimeout(() => {
      if (!viewport.isConnected) return;
      pulseCompletedQuestPill(root, ev.questId);

      const banner = document.createElement('div');
      banner.className = `quest-complete-banner c-${ev.color}`;
      banner.setAttribute('data-testid', 'quest-complete-banner');
      banner.style.setProperty('--qcb-offset-y', `${idx * 74}px`);
      banner.innerHTML = `
        <span class="qcb-burst" aria-hidden="true"></span>
        <div class="qcb-eyebrow">⚑ QUEST COMPLETE · 已消耗</div>
        <div class="qcb-title">${escapeHtml(ev.cardName)}</div>
        <div class="qcb-reward">★ ${escapeHtml(ev.rewardText)}</div>
      `;
      viewport.appendChild(banner);

      window.setTimeout(() => {
        if (banner.isConnected) banner.classList.add('is-leaving');
      }, Math.max(180, bannerMs - 220));
      window.setTimeout(() => {
        banner.remove();
      }, bannerMs + 60);
    }, delayMs);
  });
}
