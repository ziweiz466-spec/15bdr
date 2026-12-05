/**
 * P2-3b 卡牌动效引擎（抽/弃飞行 · 炉石悬停打牌 · 后台插入/抽出 · 四维生效反馈）
 */
import type { BattleState, CardInstance } from '../game/battle-types';
import type { SpeedMode } from './battle-hud';
import { captureFourDimSnapshot, detectTriggeredVisualEvents, type FourDimSnapshot } from './four-dim-fx';
import { formatCompactNumber } from './num-format';
import { getFxDuration, NumberTweenController, type TweenTargets } from './number-tween';

export { extractMemberScoreMap, type TweenTargets } from './number-tween';

interface CapturedUiSnapshot {
  handRects: Map<string, DOMRect>;
  handClones: Map<string, HTMLElement>;
  bsRects: Map<string, DOMRect>;
  bsClones: Map<string, HTMLElement>;
  bsStacks: Map<string, number>;
  memberRects: Map<string, DOMRect>;
  drawRect: DOMRect | null;
  discardRect: DOMRect | null;
  exhaustRect: DOMRect | null;
  playedCard: CardInstance | null;
  targetSlot?: number;
  fourDim: FourDimSnapshot;
}

function getOrCreateFxLayer(): HTMLElement {
  let layer = document.getElementById('battle-fx-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'battle-fx-layer';
    layer.className = 'battle-fx-layer';
    document.body.appendChild(layer);
  }
  return layer;
}

function spawnFlyingClone(
  clone: HTMLElement,
  from: DOMRect,
  to: DOMRect,
  durationMs: number,
  delayMs = 0,
  opts?: { endScale?: number; endOpacity?: number; rotateDeg?: number; onFinish?: () => void },
): void {
  const layer = getOrCreateFxLayer();
  Object.assign(clone.style, {
    position: 'fixed', left: `${from.left}px`, top: `${from.top}px`,
    width: `${from.width}px`, height: `${from.height}px`,
    margin: '0', transform: 'none', pointerEvents: 'none',
  });
  clone.classList.add('fx-flight-clone');
  layer.appendChild(clone);

  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const endScale = opts?.endScale ?? Math.min(1, to.width / Math.max(1, from.width));
  const endOpacity = opts?.endOpacity ?? 0.2;
  const rot = opts?.rotateDeg ?? 0;

  if (typeof clone.animate === 'function') {
    const anim = clone.animate(
      [
        { transform: 'translate(0px, 0px) scale(0.86) rotate(-4deg)', opacity: 0.92 },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 26}px) scale(1.04) rotate(${rot * 0.5}deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx}px, ${dy}px) scale(${endScale}) rotate(${rot}deg)`, opacity: endOpacity },
      ],
      { duration: durationMs, delay: delayMs, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    );
    anim.onfinish = () => { clone.remove(); opts?.onFinish?.(); };
  } else {
    clone.remove();
    opts?.onFinish?.();
  }
}

function spawnPlayedCardShowcase(
  clone: HTMLElement,
  from: DOMRect,
  destRect: DOMRect,
  durationMs: number,
  destKind: 'backstage' | 'discard' | 'exhaust',
  onArrive?: () => void,
): void {
  const layer = getOrCreateFxLayer();
  Object.assign(clone.style, {
    position: 'fixed', left: `${from.left}px`, top: `${from.top}px`,
    width: `${from.width}px`, height: `${from.height}px`,
    margin: '0', transform: 'none', pointerEvents: 'none',
  });
  clone.classList.add('fx-flight-clone', 'fx-showcase-clone');
  layer.appendChild(clone);

  const cx = window.innerWidth / 2 - (from.left + from.width / 2);
  const cy = window.innerHeight * 0.43 - (from.top + from.height / 2);
  const tx = destRect.left + destRect.width / 2 - (from.left + from.width / 2);
  const ty = destRect.top + destRect.height / 2 - (from.top + from.height / 2);
  const endScale = destKind === 'backstage' ? 0.52 : 0.28;

  if (typeof clone.animate === 'function') {
    const anim = clone.animate(
      [
        { transform: 'translate(0px, 0px) scale(1) rotate(0deg)', opacity: 1 },
        { transform: `translate(${cx}px, ${cy}px) scale(1.18) rotate(0deg)`, opacity: 1, offset: 0.36 },
        { transform: `translate(${cx}px, ${cy - 4}px) scale(1.18) rotate(0deg)`, opacity: 1, offset: 0.62 },
        { transform: `translate(${tx}px, ${ty}px) scale(${endScale}) rotate(${destKind === 'backstage' ? -3 : 10}deg)`, opacity: 0.1 },
      ],
      { duration: durationMs, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    );
    anim.onfinish = () => { clone.remove(); onArrive?.(); };
  } else {
    clone.remove();
    onArrive?.();
  }
}

export class BattleFxCoordinator {
  private readonly tweens = new NumberTweenController();
  private pendingSnapshot: CapturedUiSnapshot | null = null;

  resetForNewBattle(): void {
    this.tweens.reset();
    this.pendingSnapshot = null;
    const layer = document.getElementById('battle-fx-layer');
    if (layer) layer.innerHTML = '';
  }

  clearSnapshot(): void {
    this.pendingSnapshot = null;
  }

  captureBefore(root: HTMLElement, state: BattleState, playedCard: CardInstance | null = null, targetSlot?: number): void {
    const handRects = new Map<string, DOMRect>();
    const handClones = new Map<string, HTMLElement>();
    root.querySelectorAll<HTMLElement>('#hand-panel .play-card[data-card-uid]').forEach((el) => {
      const uid = el.dataset.cardUid;
      if (!uid) return;
      handRects.set(uid, el.getBoundingClientRect());
      const clone = el.cloneNode(true) as HTMLElement;
      clone.classList.remove('is-selected', 'is-aiming', 'is-dragging-source', 'has-condition-glow');
      handClones.set(uid, clone);
    });

    const bsRects = new Map<string, DOMRect>();
    const bsClones = new Map<string, HTMLElement>();
    const bsStacks = new Map<string, number>();
    root.querySelectorAll<HTMLElement>('#backstage-panel .pocket-slot.is-filled[data-bs-uid]').forEach((el) => {
      const uid = el.dataset.bsUid;
      if (!uid) return;
      bsRects.set(uid, el.getBoundingClientRect());
      const cardEl = el.querySelector<HTMLElement>('.pocket-card');
      if (cardEl) bsClones.set(uid, cardEl.cloneNode(true) as HTMLElement);
    });
    for (const c of state.backstage) bsStacks.set(c.uid, c.stacks);

    const memberRects = new Map<string, DOMRect>();
    root.querySelectorAll<HTMLElement>('#stage-members .member-col[data-member-id]').forEach((col) => {
      const id = col.dataset.memberId;
      const card = col.querySelector<HTMLElement>('.album-card');
      if (id && card) memberRects.set(id, card.getBoundingClientRect());
    });

    this.pendingSnapshot = {
      handRects, handClones, bsRects, bsClones, bsStacks, memberRects,
      drawRect: root.querySelector<HTMLElement>('[data-pile="draw"]')?.getBoundingClientRect() ?? null,
      discardRect: root.querySelector<HTMLElement>('[data-pile="discard"]')?.getBoundingClientRect() ?? null,
      exhaustRect: root.querySelector<HTMLElement>('[data-pile="exhaust"]')?.getBoundingClientRect() ?? null,
      playedCard, targetSlot, fourDim: captureFourDimSnapshot(state),
    };
  }

  applyLiveTweens(root: HTMLElement, targets: TweenTargets, speed: SpeedMode): void {
    this.tweens.apply(root, targets, speed);
  }

  playInitialDrawFlight(root: HTMLElement, state: BattleState, speed: SpeedMode): void {
    const drawRect = root.querySelector<HTMLElement>('[data-pile="draw"]')?.getBoundingClientRect();
    if (!drawRect) return;
    const dur = getFxDuration(speed, 260);
    const stepDelay = getFxDuration(speed, 45);
    state.hand.forEach((card, i) => {
      const destEl = root.querySelector<HTMLElement>(`#hand-panel [data-card-uid="${CSS.escape(card.uid)}"]`);
      if (!destEl) return;
      const clone = destEl.cloneNode(true) as HTMLElement;
      destEl.style.opacity = '0';
      spawnFlyingClone(clone, drawRect, destEl.getBoundingClientRect(), dur, i * stepDelay, {
        endScale: 1, endOpacity: 1,
        onFinish: () => { destEl.style.opacity = ''; destEl.classList.add('fx-card-landed'); },
      });
    });
  }

  playPostMutationFx(root: HTMLElement, state: BattleState, speed: SpeedMode): void {
    const snap = this.pendingSnapshot;
    this.pendingSnapshot = null;
    if (!snap) return;

    const drawRect = root.querySelector<HTMLElement>('[data-pile="draw"]')?.getBoundingClientRect() ?? snap.drawRect;
    const discardBtn = root.querySelector<HTMLElement>('[data-pile="discard"]');
    const exhaustBtn = root.querySelector<HTMLElement>('[data-pile="exhaust"]');
    const discardRect = discardBtn?.getBoundingClientRect() ?? snap.discardRect;
    const exhaustRect = exhaustBtn?.getBoundingClientRect() ?? snap.exhaustRect;
    const nextHandIds = new Set(state.hand.map((c) => c.uid));
    const nextBsIds = new Set(state.backstage.map((c) => c.uid));
    const nextExhaustIds = new Set(state.exhaustPile.map((c) => c.uid));

    const bouncePile = (btn: HTMLElement | null) => {
      if (!btn) return;
      btn.classList.remove('fx-pile-bounce');
      void btn.offsetWidth;
      btn.classList.add('fx-pile-bounce');
    };

    const played = snap.playedCard;
    if (played) {
      const fromRect = snap.handRects.get(played.uid);
      const clone = snap.handClones.get(played.uid);
      if (fromRect && clone) {
        const inBs = nextBsIds.has(played.uid);
        const destKind: 'backstage' | 'discard' | 'exhaust' = inBs ? 'backstage' : nextExhaustIds.has(played.uid) ? 'exhaust' : 'discard';
        const bsEl = inBs ? root.querySelector<HTMLElement>(`[data-bs-uid="${CSS.escape(played.uid)}"]`) : null;
        const destRect = bsEl?.getBoundingClientRect() ?? (destKind === 'exhaust' ? exhaustRect : discardRect);
        if (destRect) {
          spawnPlayedCardShowcase(clone, fromRect, destRect, getFxDuration(speed, 410), destKind, () => {
            if (destKind === 'discard') bouncePile(discardBtn);
            else if (destKind === 'exhaust') bouncePile(exhaustBtn);
          });
        }
      }
      if (snap.targetSlot !== undefined) {
        const targetCol = root.querySelector<HTMLElement>(`#stage-members .member-col[data-slot="${snap.targetSlot}"] .album-card`);
        if (targetCol) {
          targetCol.classList.remove('fx-target-hit');
          void targetCol.offsetWidth;
          targetCol.classList.add('fx-target-hit');
        }
      }
    }

    let drawIdx = 0;
    const drawDur = getFxDuration(speed, 260);
    const drawStagger = getFxDuration(speed, 40);
    for (const card of state.hand) {
      if (snap.handRects.has(card.uid)) continue;
      const destEl = root.querySelector<HTMLElement>(`#hand-panel [data-card-uid="${CSS.escape(card.uid)}"]`);
      if (!destEl) continue;
      const fromRect = snap.bsRects.get(card.uid) ?? (card.defId === 'token_matcha_parfait' ? snap.memberRects.get('member_rana') : undefined) ?? drawRect;
      if (!fromRect) continue;
      const clone = destEl.cloneNode(true) as HTMLElement;
      destEl.style.opacity = '0';
      spawnFlyingClone(clone, fromRect, destEl.getBoundingClientRect(), drawDur, drawIdx * drawStagger, {
        endScale: 1, endOpacity: 1,
        onFinish: () => { destEl.style.opacity = ''; destEl.classList.add('fx-card-landed'); },
      });
      drawIdx += 1;
    }

    const discardDur = getFxDuration(speed, 250);
    for (const [uid, fromRect] of snap.handRects) {
      if (uid === played?.uid || nextHandIds.has(uid)) continue;
      const clone = snap.handClones.get(uid);
      if (!clone) continue;
      const inBs = nextBsIds.has(uid);
      const bsDest = inBs ? root.querySelector<HTMLElement>(`[data-bs-uid="${CSS.escape(uid)}"]`)?.getBoundingClientRect() : null;
      const destRect = bsDest ?? (nextExhaustIds.has(uid) ? exhaustRect : discardRect);
      if (!destRect) continue;
      spawnFlyingClone(clone, fromRect, destRect, discardDur, 0, {
        endScale: inBs ? 0.55 : 0.28, endOpacity: 0.15, rotateDeg: inBs ? -4 : 12,
        onFinish: () => { if (!inBs) bouncePile(nextExhaustIds.has(uid) ? exhaustBtn : discardBtn); },
      });
    }

    for (const card of state.backstage) {
      const prevStacks = snap.bsStacks.get(card.uid);
      if (prevStacks === undefined || card.stacks > prevStacks) {
        root.querySelector<HTMLElement>(`#backstage-panel .pocket-slot[data-bs-uid="${CSS.escape(card.uid)}"]`)?.classList.add('is-bs-entering');
      }
    }
    for (const [uid, fromRect] of snap.bsRects) {
      if (nextBsIds.has(uid) || nextHandIds.has(uid)) continue;
      const clone = snap.bsClones.get(uid);
      const destRect = nextExhaustIds.has(uid) ? exhaustRect : discardRect;
      if (!clone || !destRect) continue;
      spawnFlyingClone(clone, fromRect, destRect, getFxDuration(speed, 270), 0, {
        endScale: 0.4, endOpacity: 0, rotateDeg: -8,
        onFinish: () => bouncePile(nextExhaustIds.has(uid) ? exhaustBtn : discardBtn),
      });
    }

    const events = detectTriggeredVisualEvents(snap.fourDim, state, played);
    for (const deltaInfo of events.memberDeltas) {
      const card = root.querySelector<HTMLElement>(`#stage-members .member-col[data-member-id="${CSS.escape(deltaInfo.defId)}"] .album-card`);
      if (card) {
        card.classList.add('is-member-activated');
        const pop = document.createElement('div');
        pop.className = `member-delta-pop ${deltaInfo.delta >= 0 ? 'is-pos' : 'is-neg'}`;
        pop.textContent = `${deltaInfo.delta >= 0 ? '+' : ''}${formatCompactNumber(deltaInfo.delta)}${deltaInfo.multed ? ' ⚡' : ''}`;
        card.appendChild(pop);
      }
    }
    for (const id of events.triggeredMemberIds) {
      if (!events.memberDeltas.some((d) => d.defId === id)) {
        root.querySelector<HTMLElement>(`#stage-members .member-col[data-member-id="${CSS.escape(id)}"] .album-card`)?.classList.add('is-member-activated');
      }
    }
    for (const relicId of events.triggeredRelicIds) this.pulseRelic(root, relicId);
  }

  pulseRelic(root: HTMLElement, relicId: string): void {
    const el = root.querySelector<HTMLElement>(`#battle-relic-bar [data-relic-id="${CSS.escape(relicId)}"]`);
    if (!el) return;
    el.classList.remove('is-triggered');
    void el.offsetWidth;
    el.classList.add('is-triggered');
  }

  pulseEnemy(root: HTMLElement): void {
    const el = root.querySelector<HTMLElement>('#enemy-panel');
    if (!el) return;
    el.classList.remove('is-enemy-triggered');
    void el.offsetWidth;
    el.classList.add('is-enemy-triggered');
  }
}
