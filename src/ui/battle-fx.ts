/**
 * P2-3b 卡牌动效引擎（抽/弃飞行 · 炉石悬停打牌 · 后台插入/抽出 · 四维生效反馈）
 */
import type { BattleState, CardInstance } from '../game/battle-types';
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import {
  calcOrbCount,
  clearFxLayer,
  shouldShowcaseCenter,
  spawnBackstageBadge,
  spawnFlyingClone,
  spawnPlayedCardShowcase,
  spawnScoreOrbs,
} from './card-flight';
import { captureFourDimSnapshot, detectTriggeredVisualEvents, type FourDimSnapshot } from './four-dim-fx';
import { liveSynth } from './live-audio';
import { clearLiveFx, clearLivePerformDock, resolveCardHitAnchor, spawnCardHitFx, spawnJudgementStamp, syncLiveEqDock, syncStageLiveTracks } from './live-fx';
import { resolveCardHitCue } from './live-rhythm';
import { formatCompactNumber } from './num-format';
import { getFxDuration, NumberTweenController, type TweenTargets } from './number-tween';
import type { PerformFrame } from './perform-runner';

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

export class BattleFxCoordinator {
  private readonly tweens = new NumberTweenController();
  private pendingSnapshot: CapturedUiSnapshot | null = null;

  resetForNewBattle(): void {
    this.tweens.reset();
    this.pendingSnapshot = null;
    liveSynth.stopSession();
    clearLiveFx();
    clearFxLayer();
  }

  clearPerformLiveFx(root: HTMLElement): void {
    clearLivePerformDock(root);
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
      const targetRect = snap.targetSlot !== undefined
        ? root.querySelector<HTMLElement>(`#stage-members .member-col[data-slot="${snap.targetSlot}"] .album-card`)?.getBoundingClientRect()
        : undefined;
      if (fromRect && clone) {
        const inBs = nextBsIds.has(played.uid);
        const destKind: 'backstage' | 'discard' | 'exhaust' = inBs ? 'backstage' : nextExhaustIds.has(played.uid) ? 'exhaust' : 'discard';
        const bsEl = inBs ? root.querySelector<HTMLElement>(`[data-bs-uid="${CSS.escape(played.uid)}"]`) : null;
        const destRect = bsEl?.getBoundingClientRect() ?? (destKind === 'exhaust' ? exhaustRect : discardRect);
        const useShowcase = shouldShowcaseCenter(played, snap.targetSlot);
        if (useShowcase && destRect) {
          spawnPlayedCardShowcase(clone, fromRect, destRect, getFxDuration(speed, 620), destKind, () => {
            if (destKind === 'discard') bouncePile(discardBtn);
            else if (destKind === 'exhaust') bouncePile(exhaustBtn);
          });
        } else if (targetRect) {
          spawnFlyingClone(clone, fromRect, targetRect, getFxDuration(speed, 320), 0, {
            endScale: 0.55, endOpacity: 0.1, rotateDeg: 4,
            onFinish: () => bouncePile(destKind === 'exhaust' ? exhaustBtn : discardBtn),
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
        if (shouldShowcaseCenter(played, snap.targetSlot)) this.pulseStageShake(root);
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

    let bsEntered = false;
    for (const card of state.backstage) {
      const prevStacks = snap.bsStacks.get(card.uid);
      if (prevStacks === undefined || card.stacks > prevStacks) {
        bsEntered = true;
        const slotEl = root.querySelector<HTMLElement>(`#backstage-panel .pocket-slot[data-bs-uid="${CSS.escape(card.uid)}"]`);
        slotEl?.classList.add('is-bs-entering');
        spawnBackstageBadge(slotEl, prevStacks === undefined ? '▲ 入后台' : `+${card.stacks - prevStacks}层`, 'enter');
      }
    }
    if (bsEntered) sound.playBackstageMove(true);

    let bsLeft = false;
    for (const [uid, fromRect] of snap.bsRects) {
      if (nextBsIds.has(uid) || nextHandIds.has(uid)) continue;
      bsLeft = true;
      const clone = snap.bsClones.get(uid);
      const destRect = nextExhaustIds.has(uid) ? exhaustRect : discardRect;
      if (!clone || !destRect) continue;
      clone.classList.add('fx-bs-leave-clone');
      spawnFlyingClone(clone, fromRect, destRect, getFxDuration(speed, 410), 0, {
        endScale: 0.65, endOpacity: 0, rotateDeg: -10,
        onFinish: () => bouncePile(nextExhaustIds.has(uid) ? exhaustBtn : discardBtn),
      });
    }
    if (bsLeft) {
      sound.playBackstageMove(false);
      spawnBackstageBadge(root.querySelector<HTMLElement>('#backstage-panel .rack-head'), '▼ 离场', 'leave');
    }

    const events = detectTriggeredVisualEvents(snap.fourDim, state, played);
    if (played) {
      const cue = resolveCardHitCue(played, { multed: events.memberDeltas.some((d) => d.multed) });
      const anchor = resolveCardHitAnchor(root, {
        targetSlot: snap.targetSlot,
        enteredBackstageUid: nextBsIds.has(played.uid) ? played.uid : undefined,
        cardFromRect: snap.handRects.get(played.uid),
      });
      spawnCardHitFx(anchor, cue, speed);
      liveSynth.playCardHitCue(cue);
    }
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

  pulseStageShake(root: HTMLElement, heavy = false): void {
    const vp = root.querySelector<HTMLElement>('.battle-stage-viewport');
    if (!vp) return;
    const cls = heavy ? 'fx-window-shake-heavy' : 'fx-window-shake';
    vp.classList.remove('fx-window-shake', 'fx-window-shake-heavy');
    void vp.offsetWidth;
    vp.classList.add(cls);
  }

  private pulseHitImpact(el: HTMLElement | null, cls: string): void {
    if (!el) return;
    el.classList.remove(cls, 'fx-hit-flash');
    void el.offsetWidth;
    el.classList.add(cls, 'fx-hit-flash');
  }

  playPerformFrameFx(root: HTMLElement, frame: PerformFrame, speed: SpeedMode): void {
    if (frame.liveMix) {
      syncLiveEqDock(root, frame.liveMix);
      syncStageLiveTracks(root, frame.liveMix);
    }
    const board = root.querySelector<HTMLElement>('.formula-hanging');
    const bezel = root.querySelector<HTMLElement>('.zzz-bar-bezel');
    if (frame.drainToBar) {
      this.pulseHitImpact(board, 'fx-board-jitter');
      spawnScoreOrbs(
        root.querySelector<HTMLElement>('.fc-total') ?? board,
        bezel,
        'drain',
        16,
        getFxDuration(speed, 260),
        getFxDuration(speed, 14),
      );
      return;
    }
    if (frame.landOnBar) {
      this.pulseHitImpact(bezel, 'fx-bar-jitter');
      this.pulseStageShake(root, true);
      if (frame.judgement) spawnJudgementStamp(root, frame.judgement, speed);
      return;
    }

    const step = frame.step;
    if (frame.isEnsembleTick || step.block === 'total' || step.block === 'enemy') return;
    const isMult = Boolean(step.deltaBaseMult || step.indepMult);
    const amount = isMult ? (step.indepMult ?? step.deltaBaseMult ?? 1) : Math.max(0, step.deltaScore ?? 0);
    if (amount <= 0) return;

    const fromEl =
      step.block === 'members'
        ? root.querySelector<HTMLElement>(`#stage-members .member-col[data-member-id="${CSS.escape(step.sourceId)}"] .album-card`)
        : step.block === 'backstage'
          ? root.querySelector<HTMLElement>(`#backstage-panel [data-bs-uid="${CSS.escape(step.sourceId)}"] .pocket-card`)
          : root.querySelector<HTMLElement>(`#hand-panel [data-card-uid="${CSS.escape(step.sourceId)}"]`);

    const targetEl = root.querySelector<HTMLElement>(isMult ? '.fc-pill.mult' : '.fc-pill.base');
    const count = calcOrbCount(amount, isMult);
    spawnScoreOrbs(fromEl, targetEl, isMult ? 'mult' : 'base', count, getFxDuration(speed, 220), getFxDuration(speed, 20), () => {
      this.pulseHitImpact(board, 'fx-board-jitter');
      if (!frame.suppressStageShake && (count >= 10 || isMult)) this.pulseStageShake(root, isMult && (step.indepMult ?? 1) >= 1.5);
    });
  }
}
