/**
 * D-2.6A（P2-6b-3）中心舞台聚光灯特写与蓝/红双域贴脸气泡模块
 * - 后台牌：176px 完整卡面飞入舞台中央聚光位 → 弹蓝/红双域贴脸气泡 → 演完后按规则退场分流
 * - 遗物：136×148px 方卡飞入舞台中央聚光位 → 弹贴脸气泡 → 缩回顶栏原图标
 * - 贴脸气泡：蓝域（基本分 +N / 角色能力乘算 ×N）、红域（倍率 +N / ×N）、敌方干扰/慢热锁
 */
import type { RelicDef } from '../content/types';
import type { BattleState, CardInstance, ScoreStep } from '../game/battle-types';
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import { renderUnifiedCardHtml } from './card-renderer';
import { getOrCreatePerformFxLayer, retriggerPerformClass } from './perform-finale-fx';
import { escapeHtml } from './tooltip';

export type SpotlightBubbleTone = 'chips_add' | 'chips_mul' | 'mult_add' | 'mult_mul' | 'enemy_lock';
export type SpotlightExitMode = 'return_slot' | 'discard' | 'exhaust' | 'destroy';

export interface SpotlightDurations {
  enterMs: number;
  holdMs: number;
  exitMs: number;
  bubbleMs: number;
}

export interface SpotlightBubbleSpec {
  text: string;
  tone: SpotlightBubbleTone;
}

export interface SpotlightHandle {
  /** 中心舞台聚光容器元素（可作为光束发射锚点） */
  readonly el: HTMLElement;
  /** 在特写卡上方弹出蓝/红双域贴脸气泡，并触发卡面击打律动 */
  popBubble(text: string, tone: SpotlightBubbleTone, durationMs?: number): void;
  /** 演出完毕后执行退场分流（归位 / 飞弃牌堆 / 飞消耗堆 / 销毁消散） */
  dismiss(exitMode?: SpotlightExitMode): Promise<void>;
}

export interface BackstageSpotlightOptions {
  battleState?: BattleState | null;
  speed: SpeedMode;
  accelFactor?: number;
  isSkipped?: () => boolean;
}

export interface RelicSpotlightOptions {
  speed: SpeedMode;
  accelFactor?: number;
  isSkipped?: () => boolean;
}

export interface DomainBubbleOptions {
  durationMs?: number;
  offsetY?: number;
  tiltDir?: -1 | 0 | 1;
}

const activeSpotlightNodes = new Set<HTMLElement>();
let bubbleTiltToggle = 1;

/** 根据倍速与全因果阶梯加速系数计算聚光特写各段时长 */
export function calcSpotlightDurations(speed: SpeedMode, accelFactor = 1): SpotlightDurations {
  const f = Math.max(0.42, Math.min(1, accelFactor));
  if (speed >= 5) return { enterMs: 0, holdMs: 40, exitMs: 0, bubbleMs: 180 };
  if (speed === 2) {
    return { enterMs: Math.round(115 * f), holdMs: Math.round(135 * f), exitMs: Math.round(135 * f), bubbleMs: Math.round(460 * f) };
  }
  return { enterMs: Math.round(190 * f), holdMs: Math.round(230 * f), exitMs: Math.round(230 * f), bubbleMs: Math.round(720 * f) };
}

/** 判定后台牌在聚光特写演完后的退场分流模式（纯函数） */
export function resolveBackstageExitMode(
  card: Pick<CardInstance, 'backstagePerform' | 'exhaust' | 'destroyOnLeaveBackstage' | 'color' | 'stacks' | 'initialCountdown' | 'countdown'>,
): SpotlightExitMode {
  if (typeof card.initialCountdown === 'number' && card.countdown === 0) {
    if (card.destroyOnLeaveBackstage) return 'destroy';
    return card.exhaust ? 'exhaust' : 'discard';
  }
  if (card.color === 'purple' && card.stacks <= 1) return 'destroy';
  if (card.color === 'green' || card.color === 'purple') return 'return_slot';
  if (card.backstagePerform) {
    if (card.destroyOnLeaveBackstage) return 'destroy';
    return card.exhaust ? 'exhaust' : 'discard';
  }
  return 'return_slot';
}

/** 根据结算步骤解析贴脸气泡的文案与蓝/红双域色系（纯函数） */
export function resolveSpotlightBubbleSpec(step: ScoreStep, blockedBySlowStart = false): SpotlightBubbleSpec {
  if (blockedBySlowStart) return { text: '🔒 慢热锁定', tone: 'enemy_lock' };
  if (step.block === 'enemy') {
    if (step.deltaScore !== undefined && step.deltaScore !== 0) {
      return { text: `${step.deltaScore > 0 ? '+' : ''}${step.deltaScore}`, tone: 'enemy_lock' };
    }
    return { text: '⚠ 干扰', tone: 'enemy_lock' };
  }
  if (step.indepMult !== undefined && step.indepMult !== 1) return { text: `×${step.indepMult}`, tone: 'mult_mul' };
  if (step.deltaBaseMult !== undefined && step.deltaBaseMult !== 0) {
    return { text: `${step.deltaBaseMult > 0 ? '+' : ''}${step.deltaBaseMult} 倍`, tone: step.deltaBaseMult < 0 ? 'enemy_lock' : 'mult_add' };
  }
  if (step.deltaScore !== undefined) {
    return { text: `${step.deltaScore >= 0 ? '+' : ''}${step.deltaScore}`, tone: step.deltaScore < 0 ? 'enemy_lock' : 'chips_add' };
  }
  return { text: step.note, tone: 'chips_add' };
}

/** 计算中心舞台聚光位坐标（位于计分板下方、角色区正中偏上） */
export function computeSpotlightCenter(root: HTMLElement): { x: number; y: number } {
  const stage = root.querySelector<HTMLElement>('#stage-members') ?? root.querySelector<HTMLElement>('.center-stage-col');
  if (stage) {
    const r = stage.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.42 };
  }
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
  return { x: vw * 0.5, y: vh * 0.44 };
}

/** 在任意目标元素贴脸上方弹出蓝/红双域气泡（挂载于 #battle-fx-layer 防裁切） */
export function spawnDomainBubble(
  anchorEl: HTMLElement | null,
  text: string,
  tone: SpotlightBubbleTone,
  opts?: DomainBubbleOptions,
): HTMLElement | null {
  if (!anchorEl || !text) return null;
  const r = anchorEl.getBoundingClientRect();
  const x = r.width > 0 ? r.left + r.width * 0.5 : window.innerWidth * 0.5;
  const y = r.height > 0 ? r.top + (opts?.offsetY ?? -10) : window.innerHeight * 0.36;
  const dir = opts?.tiltDir ?? (bubbleTiltToggle > 0 ? 1 : -1);
  bubbleTiltToggle = -bubbleTiltToggle;

  const el = document.createElement('div');
  el.className = `fx-domain-bubble is-${tone}`;
  el.dataset.bubbleTone = tone;
  el.textContent = text;
  el.style.left = `${Math.round(x)}px`;
  el.style.top = `${Math.round(y)}px`;
  el.style.setProperty('--bubble-tilt', `${dir * 3.5}deg`);
  const dur = Math.max(160, opts?.durationMs ?? 680);
  el.style.setProperty('--bubble-dur', `${dur}ms`);

  getOrCreatePerformFxLayer().appendChild(el);
  activeSpotlightNodes.add(el);
  window.setTimeout(() => { activeSpotlightNodes.delete(el); el.remove(); }, dur + 40);
  return el;
}

function getElCenter(el: HTMLElement | null, fallback: { x: number; y: number }): { x: number; y: number } {
  if (!el) return fallback;
  const r = el.getBoundingClientRect();
  return r.width <= 0 && r.height <= 0 ? fallback : { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
}

function runAnim(el: HTMLElement, frames: Keyframe[], durationMs: number, easing: string): Promise<void> {
  if (durationMs <= 0 || typeof el.animate !== 'function') {
    const last = frames[frames.length - 1];
    if (last?.transform) el.style.transform = String(last.transform);
    if (last?.opacity !== undefined) el.style.opacity = String(last.opacity);
    return Promise.resolve();
  }
  const anim = el.animate(frames, { duration: durationMs, easing, fill: 'forwards' });
  return new Promise<void>((resolve) => {
    anim.onfinish = () => resolve();
    anim.oncancel = () => resolve();
  });
}

async function mountSpotlightWrap(
  center: { x: number; y: number },
  from: { x: number; y: number },
  enterMs: number,
  skipped: boolean,
  startScale: number,
  cls: string,
  innerHtml: string,
  attrs: Record<string, string>,
): Promise<HTMLElement> {
  const wrap = document.createElement('div');
  wrap.className = `fx-spotlight-wrap ${cls}`;
  for (const [k, v] of Object.entries(attrs)) wrap.dataset[k] = v;
  wrap.style.left = `${Math.round(center.x)}px`;
  wrap.style.top = `${Math.round(center.y)}px`;
  wrap.innerHTML = innerHtml;
  getOrCreatePerformFxLayer().appendChild(wrap);
  activeSpotlightNodes.add(wrap);

  if (skipped) {
    wrap.style.transform = 'translate(-50%, -50%) scale(1)';
  } else {
    const dx = from.x - center.x;
    const dy = from.y - center.y;
    await runAnim(
      wrap,
      [
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(${startScale}) rotate(-7deg)`, opacity: 0.72 },
        { transform: 'translate(-50%, -50%) scale(1.07) rotate(1.6deg)', opacity: 1, offset: 0.76 },
        { transform: 'translate(-50%, -50%) scale(1) rotate(0deg)', opacity: 1 },
      ],
      enterMs,
      'cubic-bezier(0.22, 1.3, 0.36, 1)',
    );
  }
  return wrap;
}

function buildRelicCardHtml(relic: RelicDef): string {
  const tag = relic.rarity === 'rare' ? 'RARE' : relic.rarity === 'uncommon' ? 'UNCOMMON' : relic.rarity === 'boss' ? 'BOSS' : 'COMMON';
  return `
    <article class="fx-relic-card rarity-${escapeHtml(relic.rarity)}" data-spotlight-relic="${escapeHtml(relic.id)}">
      <header class="fx-relic-head">
        <span class="fx-relic-tag">${tag}</span>
        <span class="fx-relic-name">${escapeHtml(relic.name)}</span>
      </header>
      <div class="fx-relic-emblem" aria-hidden="true">${escapeHtml(relic.icon ?? '🏅')}</div>
      <p class="fx-relic-desc">${escapeHtml(relic.text)}</p>
    </article>
  `;
}

/** 打开后台牌中心舞台聚光特写（176px 完整卡面飞入，演完再按 exitMode 退场分流） */
export async function openBackstageSpotlight(
  root: HTMLElement,
  card: CardInstance,
  opts: BackstageSpotlightOptions,
): Promise<SpotlightHandle> {
  const durs = calcSpotlightDurations(opts.speed, opts.accelFactor);
  const slotEl = root.querySelector<HTMLElement>(`#backstage-panel .pocket-slot[data-bs-uid="${CSS.escape(card.uid)}"]`);
  const slotCardEl = slotEl?.querySelector<HTMLElement>('.pocket-card') ?? slotEl;
  const center = computeSpotlightCenter(root);
  const from = getElCenter(slotCardEl, { x: center.x + 240, y: center.y });
  slotEl?.classList.add('is-spotlight-lifted');

  const cardHtml = renderUnifiedCardHtml(card, {
    variant: 'display', battleState: opts.battleState ?? null, showInstanceBadges: true, extraClasses: ['fx-spotlight-card'],
  });
  const wrap = await mountSpotlightWrap(
    center, from, durs.enterMs, Boolean(opts.isSkipped?.()), 0.46, 'is-card',
    `<div class="fx-spotlight-aura" aria-hidden="true"></div><div class="fx-spotlight-stage">${cardHtml}</div>`,
    { spotlightKind: 'backstage', spotlightUid: card.uid },
  );

  let dismissed = false;
  return {
    el: wrap,
    popBubble(text, tone, durationMs) {
      if (dismissed || opts.isSkipped?.()) return;
      retriggerPerformClass(wrap.querySelector<HTMLElement>('.fx-spotlight-stage'), 'is-spotlight-pulse');
      spawnDomainBubble(wrap, text, tone, { durationMs: durationMs ?? durs.bubbleMs, offsetY: -12 });
    },
    async dismiss(exitMode = resolveBackstageExitMode(card)) {
      if (dismissed) return;
      dismissed = true;
      const skipped = Boolean(opts.isSkipped?.());
      if (exitMode === 'return_slot') {
        if (!skipped && durs.exitMs > 0) {
          const back = getElCenter(slotCardEl, from);
          await runAnim(wrap, [
            { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
            { transform: `translate(calc(-50% + ${back.x - center.x}px), calc(-50% + ${back.y - center.y}px)) scale(0.42)`, opacity: 0.15 },
          ], durs.exitMs, 'cubic-bezier(0.4, 0, 0.2, 1)');
        }
        slotEl?.classList.remove('is-spotlight-lifted');
      } else if (exitMode === 'destroy') {
        slotEl?.classList.remove('is-spotlight-lifted');
        slotEl?.classList.add('is-bs-ejected');
        if (!skipped && durs.exitMs > 0) {
          await runAnim(wrap, [
            { transform: 'translate(-50%, -50%) scale(1) rotate(0deg)', opacity: 1, filter: 'brightness(1)' },
            { transform: 'translate(-50%, -58%) scale(1.16) rotate(8deg)', opacity: 0.78, filter: 'brightness(1.8)', offset: 0.45 },
            { transform: 'translate(-50%, -66%) scale(0.55) rotate(-14deg)', opacity: 0, filter: 'brightness(2.2)' },
          ], durs.exitMs, 'cubic-bezier(0.2, 0.85, 0.3, 1)');
        }
      } else {
        slotEl?.classList.remove('is-spotlight-lifted');
        slotEl?.classList.add('is-bs-ejected');
        const pileEl =
          root.querySelector<HTMLElement>(exitMode === 'exhaust' ? '[data-pile="exhaust"]' : '[data-pile="discard"]') ??
          root.querySelector<HTMLElement>('[data-pile="discard"]');
        if (!skipped && durs.exitMs > 0) {
          sound.playBackstageMove(false);
          const to = getElCenter(pileEl, { x: center.x + 320, y: center.y + 180 });
          const ex = to.x - center.x, ey = to.y - center.y;
          await runAnim(wrap, [
            { transform: 'translate(-50%, -50%) scale(1) rotate(0deg)', opacity: 1 },
            { transform: `translate(calc(-50% + ${ex * 0.38}px), calc(-50% + ${Math.min(-64, ey * 0.2 - 58)}px)) scale(0.84) rotate(-9deg)`, opacity: 0.96, offset: 0.38 },
            { transform: `translate(calc(-50% + ${ex}px), calc(-50% + ${ey}px)) scale(0.24) rotate(18deg)`, opacity: 0.1 },
          ], durs.exitMs, 'cubic-bezier(0.22, 0.85, 0.32, 1)');
          retriggerPerformClass(pileEl, 'fx-pile-bounce');
        }
      }
      activeSpotlightNodes.delete(wrap);
      wrap.remove();
    },
  };
}

/** 打开遗物中心舞台聚光特写（136×148px 方卡飞入，演完缩回顶栏图标） */
export async function openRelicSpotlight(
  root: HTMLElement,
  relic: RelicDef,
  opts: RelicSpotlightOptions,
): Promise<SpotlightHandle> {
  const durs = calcSpotlightDurations(opts.speed, opts.accelFactor);
  const iconEl = root.querySelector<HTMLElement>(`#battle-relic-bar [data-relic-id="${CSS.escape(relic.id)}"]`);
  const center = computeSpotlightCenter(root);
  const from = getElCenter(iconEl, { x: center.x, y: Math.max(44, center.y - 220) });
  iconEl?.classList.add('is-spotlight-lifted');
  retriggerPerformClass(iconEl, 'is-triggered');

  const wrap = await mountSpotlightWrap(
    center, from, durs.enterMs, Boolean(opts.isSkipped?.()), 0.32, 'is-relic',
    `<div class="fx-spotlight-aura is-relic" aria-hidden="true"></div><div class="fx-spotlight-stage">${buildRelicCardHtml(relic)}</div>`,
    { spotlightKind: 'relic', spotlightRelicId: relic.id },
  );

  let dismissed = false;
  return {
    el: wrap,
    popBubble(text, tone, durationMs) {
      if (dismissed || opts.isSkipped?.()) return;
      retriggerPerformClass(wrap.querySelector<HTMLElement>('.fx-spotlight-stage'), 'is-spotlight-pulse');
      spawnDomainBubble(wrap, text, tone, { durationMs: durationMs ?? durs.bubbleMs, offsetY: -12 });
    },
    async dismiss() {
      if (dismissed) return;
      dismissed = true;
      if (!opts.isSkipped?.() && durs.exitMs > 0) {
        const back = getElCenter(iconEl, from);
        await runAnim(wrap, [
          { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
          { transform: `translate(calc(-50% + ${back.x - center.x}px), calc(-50% + ${back.y - center.y}px)) scale(0.26)`, opacity: 0.12 },
        ], durs.exitMs, 'cubic-bezier(0.4, 0, 0.2, 1)');
      }
      iconEl?.classList.remove('is-spotlight-lifted');
      activeSpotlightNodes.delete(wrap);
      wrap.remove();
    },
  };
}

/** 兜底清场：移除全部未回收的聚光特写与贴脸气泡，并恢复原槽位样式 */
export function clearAllSpotlightFx(root?: HTMLElement): void {
  for (const node of activeSpotlightNodes) node.remove();
  activeSpotlightNodes.clear();
  root?.querySelectorAll<HTMLElement>('.is-spotlight-lifted').forEach((el) => el.classList.remove('is-spotlight-lifted'));
}
