/**
 * P3-11c 战斗开局进场演出引擎
 * 编排顺序：全屏暗化遮罩 + 居中特写敌人效果 → 滑入左侧敌人栏落位 → 后台挂袋展开 + 5 名角色从右向左依次滑入 → 衔接起手发牌。
 * 支持 1x/2x/5x 倍速缩放、单击/空格即时跳过与重开/离战安全中止。
 */
import { getSpecialBattleAffix } from '../game/battle-affixes';
import type { BattleState } from '../game/battle-types';
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';

export interface BattleIntroTimings {
  enemyEnterMs: number;
  enemyHoldMs: number;
  enemyDockMs: number;
  stageOverlapMs: number;
  backstageUnfoldMs: number;
  memberSlideMs: number;
  memberStaggerMs: number;
  totalApproxMs: number;
}

export interface BattleIntroHandle {
  done: Promise<void>;
  skip: () => void;
  cancel: () => void;
}

export function computeBattleIntroTimings(speed: SpeedMode): BattleIntroTimings {
  const scale = speed >= 5 ? 0.24 : speed === 2 ? 0.56 : 1;
  const ms = (base: number, min: number) => Math.max(min, Math.round(base * scale));

  const enemyEnterMs = ms(240, 60);
  const enemyHoldMs = ms(900, 140);
  const enemyDockMs = ms(360, 100);
  const stageOverlapMs = ms(120, 35);
  const backstageUnfoldMs = ms(360, 100);
  const memberSlideMs = ms(360, 100);
  const memberStaggerMs = ms(72, 18);

  const stageSpan = Math.max(backstageUnfoldMs, memberSlideMs + memberStaggerMs * 4);
  const totalApproxMs = enemyEnterMs + enemyHoldMs + enemyDockMs - stageOverlapMs + stageSpan;

  return {
    enemyEnterMs,
    enemyHoldMs,
    enemyDockMs,
    stageOverlapMs,
    backstageUnfoldMs,
    memberSlideMs,
    memberStaggerMs,
    totalApproxMs,
  };
}

function getTierIntroBanner(tier: BattleState['enemy']['tier']): { label: string; cls: string } {
  if (tier === 'boss') return { label: 'BOSS SHOWDOWN', cls: 'is-tier-boss' };
  if (tier === 'elite') return { label: 'ELITE STAGE', cls: 'is-tier-elite' };
  return { label: 'NEXT OPPONENT', cls: 'is-tier-normal' };
}

function buildEnemyShowcaseClone(enemyPanel: HTMLElement, state: BattleState): HTMLElement {
  const clone = document.createElement('div');
  const tierMeta = getTierIntroBanner(state.enemy.tier);
  clone.className = `battle-intro-enemy-clone ${tierMeta.cls}`;
  clone.setAttribute('data-testid', 'battle-intro-enemy-showcase');

  const inner = enemyPanel.cloneNode(true) as HTMLElement;
  inner.removeAttribute('id');
  inner.classList.remove('is-intro-hidden', 'is-intro-docked');
  inner.querySelectorAll('.ep-tip').forEach((n) => n.remove());

  const affix = getSpecialBattleAffix(state.specialAffix);
  const affixHtml = affix
    ? `<div class="battle-intro-affix-tag" data-testid="battle-intro-affix">⚔ ${affix.title} · ${affix.desc}</div>`
    : '';

  clone.innerHTML = `
    <div class="battle-intro-vs-tag">${tierMeta.label}</div>
    ${affixHtml}
    <div class="battle-intro-enemy-body">${inner.innerHTML}</div>
  `;
  return clone;
}

export function playBattleIntroSequence(
  root: HTMLElement,
  state: BattleState,
  speed: SpeedMode,
  onFinished?: (wasCancelled: boolean) => void,
): BattleIntroHandle {
  const viewport = root.querySelector<HTMLElement>('.battle-stage-viewport');
  const enemyPanel = root.querySelector<HTMLElement>('#enemy-panel');
  const backstagePanel = root.querySelector<HTMLElement>('#backstage-panel');
  const handPanel = root.querySelector<HTMLElement>('#hand-panel');
  const memberCards = Array.from(root.querySelectorAll<HTMLElement>('#stage-members .album-card'));

  if (!viewport || !enemyPanel || !backstagePanel) {
    onFinished?.(false);
    return { done: Promise.resolve(), skip: () => {}, cancel: () => {} };
  }

  const timings = computeBattleIntroTimings(speed);
  const timers = new Set<number>();
  let settled = false;
  let stageTriggered = false;
  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const schedule = (fn: () => void, delayMs: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (settled || !viewport.isConnected) return;
      fn();
    }, delayMs);
    timers.add(id);
  };

  const clearTimers = (): void => {
    for (const id of timers) window.clearTimeout(id);
    timers.clear();
  };

  // 第 0 帧：先隐身待命（保持布局矩形不变，防止任何穿帮闪烁）
  viewport.classList.add('is-battle-intro-active');
  enemyPanel.classList.remove('is-intro-docked');
  enemyPanel.classList.add('is-intro-hidden');
  backstagePanel.classList.remove('is-intro-unfolding');
  backstagePanel.classList.add('is-intro-folded');
  handPanel?.classList.add('is-intro-hand-hidden');
  memberCards.forEach((card) => {
    card.classList.remove('is-intro-slide-in');
    card.classList.add('is-intro-offstage');
  });

  // 创建暗化遮罩、居中特写卡与跳过提示（均挂载在 viewport 内，离战自动随容器销毁）
  const backdrop = document.createElement('div');
  backdrop.className = 'battle-intro-backdrop';
  backdrop.setAttribute('data-testid', 'battle-intro-backdrop');

  const skipHint = document.createElement('div');
  skipHint.className = 'battle-intro-skip-hint';
  skipHint.textContent = '点击任意处 / 空格 跳过开场';

  const showcase = buildEnemyShowcaseClone(enemyPanel, state);
  showcase.style.setProperty('--intro-enter-ms', `${timings.enemyEnterMs}ms`);

  viewport.appendChild(backdrop);
  viewport.appendChild(showcase);
  viewport.appendChild(skipHint);

  const cleanupVisuals = (instant: boolean): void => {
    backdrop.remove();
    showcase.remove();
    skipHint.remove();
    viewport.classList.remove('is-battle-intro-active');
    enemyPanel.classList.remove('is-intro-hidden');
    backstagePanel.classList.remove('is-intro-folded');
    handPanel?.classList.remove('is-intro-hand-hidden');
    memberCards.forEach((card) => {
      card.classList.remove('is-intro-offstage');
      if (instant) {
        card.classList.remove('is-intro-slide-in');
        card.style.removeProperty('--intro-slide-ms');
        card.style.removeProperty('--intro-slide-delay');
      }
    });
    if (instant) {
      enemyPanel.classList.remove('is-intro-docked');
      backstagePanel.classList.remove('is-intro-unfolding');
      backstagePanel.style.removeProperty('--intro-bs-ms');
      backstagePanel.querySelectorAll<HTMLElement>('.pocket-slot').forEach((slot) => {
        slot.style.removeProperty('--intro-slot-delay');
      });
    }
  };

  const detachSkipListeners = (): void => {
    viewport.removeEventListener('pointerdown', onSkipPointer, true);
    window.removeEventListener('keydown', onSkipKey, true);
  };

  const finish = (cancelled: boolean, instant: boolean): void => {
    if (settled) return;
    settled = true;
    clearTimers();
    detachSkipListeners();
    cleanupVisuals(instant);
    if (!instant) {
      window.setTimeout(() => {
        if (!viewport.isConnected) return;
        enemyPanel.classList.remove('is-intro-docked');
        backstagePanel.classList.remove('is-intro-unfolding');
        backstagePanel.style.removeProperty('--intro-bs-ms');
        memberCards.forEach((card) => {
          card.classList.remove('is-intro-slide-in');
          card.style.removeProperty('--intro-slide-ms');
          card.style.removeProperty('--intro-slide-delay');
        });
      }, 420);
    }
    onFinished?.(cancelled);
    resolveDone();
  };

  const onSkipPointer = (ev: PointerEvent): void => {
    if (ev.button !== 0 && ev.button !== 2) return;
    ev.preventDefault();
    ev.stopPropagation();
    finish(false, true);
  };

  const onSkipKey = (ev: KeyboardEvent): void => {
    if (ev.key === ' ' || ev.code === 'Space' || ev.key === 'Escape' || ev.key === 'Enter') {
      ev.preventDefault();
      ev.stopPropagation();
      finish(false, true);
    }
  };

  viewport.addEventListener('pointerdown', onSkipPointer, true);
  window.addEventListener('keydown', onSkipKey, true);

  // Phase 1：敌人居中特写出现音效
  if (state.enemy.tier === 'boss') {
    sound.playSubBassHit('medium');
  } else if (state.enemy.tier === 'elite') {
    sound.playSubBassHit('light');
  } else {
    sound.play('select');
  }

  const triggerBackstageAndMembers = (): void => {
    if (stageTriggered || settled) return;
    stageTriggered = true;

    // 后台挂袋自顶部下拉展开
    backstagePanel.style.setProperty('--intro-bs-ms', `${timings.backstageUnfoldMs}ms`);
    const slots = backstagePanel.querySelectorAll<HTMLElement>('.pocket-slot');
    const slotStep = Math.max(10, Math.round(timings.backstageUnfoldMs / 10));
    slots.forEach((slot, idx) => {
      slot.style.setProperty('--intro-slot-delay', `${idx * slotStep}ms`);
    });
    backstagePanel.classList.remove('is-intro-folded');
    void backstagePanel.offsetWidth;
    backstagePanel.classList.add('is-intro-unfolding');
    sound.playBackstageMove(true);

    // 5 名角色从右向左依次滑入舞台（1 号位 → 5 号位错峰就位）
    const orderedCards = [...memberCards].sort((a, b) => Number(a.dataset.slot ?? 0) - Number(b.dataset.slot ?? 0));
    orderedCards.forEach((card, idx) => {
      card.style.setProperty('--intro-slide-ms', `${timings.memberSlideMs}ms`);
      card.style.setProperty('--intro-slide-delay', `${idx * timings.memberStaggerMs}ms`);
      card.classList.remove('is-intro-offstage');
      void card.offsetWidth;
      card.classList.add('is-intro-slide-in');
    });
    sound.play('swap');
  };

  // Phase 2：特写停留结束后，精确 FLIP 滑向左侧敌人卡槽 + 遮罩淡出
  const dockStartAt = timings.enemyEnterMs + timings.enemyHoldMs;
  schedule(() => {
    backdrop.classList.add('is-fading');
    skipHint.classList.add('is-fading');

    const srcRect = showcase.getBoundingClientRect();
    const destRect = enemyPanel.getBoundingClientRect();
    if (srcRect.width > 1 && destRect.width > 1) {
      const dx = destRect.left + destRect.width / 2 - (srcRect.left + srcRect.width / 2);
      const dy = destRect.top + destRect.height / 2 - (srcRect.top + srcRect.height / 2);
      const sx = destRect.width / srcRect.width;
      const sy = destRect.height / srcRect.height;
      showcase.classList.add('is-docking');
      showcase.style.transition = `transform ${timings.enemyDockMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${Math.round(timings.enemyDockMs * 0.9)}ms ease`;
      showcase.style.transform = `translate3d(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px), 0) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
    }

    // 滑入后半程提前衔接后台展开 + 角色滑入
    const overlapDelay = Math.max(40, timings.enemyDockMs - timings.stageOverlapMs);
    schedule(triggerBackstageAndMembers, overlapDelay);

    // 敌人滑入精准落位
    schedule(() => {
      showcase.remove();
      backdrop.remove();
      skipHint.remove();
      enemyPanel.classList.remove('is-intro-hidden');
      void enemyPanel.offsetWidth;
      enemyPanel.classList.add('is-intro-docked');
      sound.play('play_blue');
    }, timings.enemyDockMs);

    // Phase 4：全员滑入到位后解锁并衔接发牌
    const stageSpan = Math.max(timings.backstageUnfoldMs, timings.memberSlideMs + timings.memberStaggerMs * Math.max(0, memberCards.length - 1));
    schedule(() => {
      finish(false, false);
    }, overlapDelay + stageSpan + 40);
  }, dockStartAt);

  return {
    done,
    skip: () => finish(false, true),
    cancel: () => finish(true, true),
  };
}
