/**
 * 战斗卡牌飞行与快照采集子模块（从 battle-fx.ts 拆分以释放 350 行红线空间）
 */
import type { BattleState, CardInstance } from '../game/battle-types';
import { sound } from './audio';
import type { SpeedMode } from './battle-hud';
import {
  shouldShowcaseCenter,
  spawnBackstageBadge,
  spawnFlyingClone,
  spawnPlayedCardShowcase,
} from './card-flight';
import { captureFourDimSnapshot, type FourDimSnapshot } from './four-dim-fx';
import { getFxDuration } from './number-tween';

export interface CapturedUiSnapshot {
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

export function captureBattleUiSnapshot(
  root: HTMLElement,
  state: BattleState,
  playedCard: CardInstance | null = null,
  targetSlot?: number,
): CapturedUiSnapshot {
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

  return {
    handRects,
    handClones,
    bsRects,
    bsClones,
    bsStacks,
    memberRects,
    drawRect: root.querySelector<HTMLElement>('[data-pile="draw"]')?.getBoundingClientRect() ?? null,
    discardRect: root.querySelector<HTMLElement>('[data-pile="discard"]')?.getBoundingClientRect() ?? null,
    exhaustRect: root.querySelector<HTMLElement>('[data-pile="exhaust"]')?.getBoundingClientRect() ?? null,
    playedCard,
    targetSlot,
    fourDim: captureFourDimSnapshot(state),
  };
}

export function runInitialDrawFlight(root: HTMLElement, state: BattleState, speed: SpeedMode): void {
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
      endScale: 1,
      endOpacity: 1,
      onFinish: () => {
        destEl.style.opacity = '';
        destEl.classList.add('fx-card-landed');
      },
    });
  });
}

function bouncePileButton(btn: HTMLElement | null): void {
  if (!btn) return;
  btn.classList.remove('fx-pile-bounce');
  void btn.offsetWidth;
  btn.classList.add('fx-pile-bounce');
}

export function runPostMutationFlights(
  root: HTMLElement,
  state: BattleState,
  snap: CapturedUiSnapshot,
  speed: SpeedMode,
  onStageShake: () => void,
  skipBackstageLeaveUids?: ReadonlySet<string>,
): { nextBsIds: Set<string> } {
  const drawRect = root.querySelector<HTMLElement>('[data-pile="draw"]')?.getBoundingClientRect() ?? snap.drawRect;
  const discardBtn = root.querySelector<HTMLElement>('[data-pile="discard"]');
  const exhaustBtn = root.querySelector<HTMLElement>('[data-pile="exhaust"]');
  const discardRect = discardBtn?.getBoundingClientRect() ?? snap.discardRect;
  const exhaustRect = exhaustBtn?.getBoundingClientRect() ?? snap.exhaustRect;
  const nextHandIds = new Set(state.hand.map((c) => c.uid));
  const nextBsIds = new Set(state.backstage.map((c) => c.uid));
  const nextExhaustIds = new Set(state.exhaustPile.map((c) => c.uid));

  const played = snap.playedCard;
  if (played && !skipBackstageLeaveUids?.has(played.uid)) {
    const fromRect = snap.handRects.get(played.uid);
    const clone = snap.handClones.get(played.uid);
    const targetCard =
      snap.targetSlot !== undefined
        ? root.querySelector<HTMLElement>(`#stage-members .member-col[data-slot="${snap.targetSlot}"] .album-card`)
        : null;
    if (fromRect && clone) {
      const inBs = nextBsIds.has(played.uid);
      const destKind: 'backstage' | 'discard' | 'exhaust' = inBs
        ? 'backstage'
        : nextExhaustIds.has(played.uid)
          ? 'exhaust'
          : 'discard';
      const bsEl = inBs ? root.querySelector<HTMLElement>(`[data-bs-uid="${CSS.escape(played.uid)}"]`) : null;
      const destRect = bsEl?.getBoundingClientRect() ?? (destKind === 'exhaust' ? exhaustRect : discardRect);
      if (shouldShowcaseCenter(played, snap.targetSlot) && destRect) {
        spawnPlayedCardShowcase(clone, fromRect, destRect, getFxDuration(speed, 620), destKind, () => {
          if (destKind === 'discard') bouncePileButton(discardBtn);
          else if (destKind === 'exhaust') bouncePileButton(exhaustBtn);
        });
      } else if (targetCard) {
        spawnFlyingClone(clone, fromRect, targetCard.getBoundingClientRect(), getFxDuration(speed, 320), 0, {
          endScale: 0.55,
          endOpacity: 0.1,
          rotateDeg: 4,
          onFinish: () => bouncePileButton(destKind === 'exhaust' ? exhaustBtn : discardBtn),
        });
      }
    }
    if (targetCard) {
      targetCard.classList.remove('fx-target-hit');
      void targetCard.offsetWidth;
      targetCard.classList.add('fx-target-hit');
      if (shouldShowcaseCenter(played, snap.targetSlot)) onStageShake();
    }
  }

  let drawIdx = 0;
  const drawDur = getFxDuration(speed, 260);
  const drawStagger = getFxDuration(speed, 40);
  for (const card of state.hand) {
    if (snap.handRects.has(card.uid)) continue;
    const destEl = root.querySelector<HTMLElement>(`#hand-panel [data-card-uid="${CSS.escape(card.uid)}"]`);
    if (!destEl) continue;
    const fromRect =
      snap.bsRects.get(card.uid) ??
      (card.defId === 'token_matcha_parfait' ? snap.memberRects.get('member_rana') : undefined) ??
      drawRect;
    if (!fromRect) continue;
    const clone = destEl.cloneNode(true) as HTMLElement;
    destEl.style.opacity = '0';
    spawnFlyingClone(clone, fromRect, destEl.getBoundingClientRect(), drawDur, drawIdx * drawStagger, {
      endScale: 1,
      endOpacity: 1,
      onFinish: () => {
        destEl.style.opacity = '';
        destEl.classList.add('fx-card-landed');
      },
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
      endScale: inBs ? 0.55 : 0.28,
      endOpacity: 0.15,
      rotateDeg: inBs ? -4 : 12,
      onFinish: () => {
        if (!inBs) bouncePileButton(nextExhaustIds.has(uid) ? exhaustBtn : discardBtn);
      },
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
    if (nextBsIds.has(uid) || nextHandIds.has(uid) || skipBackstageLeaveUids?.has(uid)) continue;
    bsLeft = true;
    const clone = snap.bsClones.get(uid);
    const destRect = nextExhaustIds.has(uid) ? exhaustRect : discardRect;
    if (!clone || !destRect) continue;
    clone.classList.add('fx-bs-leave-clone');
    spawnFlyingClone(clone, fromRect, destRect, getFxDuration(speed, 410), 0, {
      endScale: 0.65,
      endOpacity: 0,
      rotateDeg: -10,
      onFinish: () => bouncePileButton(nextExhaustIds.has(uid) ? exhaustBtn : discardBtn),
    });
  }
  if (bsLeft) {
    sound.playBackstageMove(false);
    spawnBackstageBadge(root.querySelector<HTMLElement>('#backstage-panel .rack-head'), '▼ 离场', 'leave');
  }

  return { nextBsIds };
}
