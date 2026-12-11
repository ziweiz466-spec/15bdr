/**
 * P2-3b 卡牌动效协调器（抽/弃飞行委派至 battle-fx-flights.ts · 四维生效反馈 · 演奏帧特效）
 */
import type { BattleState, CardInstance } from '../game/battle-types';
import { drainPendingQuestCompletions } from '../game/quest-engine';
import type { SpeedMode } from './battle-hud';
import {
  captureBattleUiSnapshot,
  type CapturedUiSnapshot,
  runInitialDrawFlight,
  runPostMutationFlights,
} from './battle-fx-flights';
import { clearFxLayer, spawnScoreOrbs } from './card-flight';
import { detectTriggeredVisualEvents } from './four-dim-fx';
import { liveSynth } from './live-audio';
import {
  clearLiveFx,
  clearLivePerformDock,
  resolveCardHitAnchor,
  spawnCardHitFx,
  spawnJudgementStamp,
  syncLiveEqDock,
  syncStageLiveTracks,
} from './live-fx';
import { resolveBattleBgmPreset } from './live-presets';
import { resolveCardHitCue } from './live-rhythm';
import { getMemberThemeColor } from './battle-art';
import { SpeechBubbleLimiter, spawnMemberSpeechBubble } from './mygo-bubbles';
import { formatCompactNumber } from './num-format';
import { getFxDuration, NumberTweenController, type TweenTargets } from './number-tween';
import type { PerformFrame } from './perform-runner';
import { playQuestCompleteFx } from './quest-complete-fx';

export { extractMemberScoreMap, type TweenTargets } from './number-tween';

export class BattleFxCoordinator {
  private readonly tweens = new NumberTweenController();
  private readonly bubbles = new SpeechBubbleLimiter();
  private pendingSnapshot: CapturedUiSnapshot | null = null;

  resetForNewBattle(): void {
    this.tweens.reset();
    this.bubbles.reset();
    this.pendingSnapshot = null;
    clearLiveFx();
    clearFxLayer();
  }

  startBattleAudio(state: BattleState, speed: SpeedMode, act = 1, floor = 1): void {
    const preset = resolveBattleBgmPreset({ act, enemyId: state.enemy.id, enemyTier: state.enemy.tier, floor });
    liveSynth.startBattleBacking(preset, speed);
  }

  setAudioSpeed(speed: SpeedMode): void {
    liveSynth.setSpeed(speed);
  }

  clearPerformLiveFx(root: HTMLElement): void {
    clearLivePerformDock(root);
  }

  getTweenController(): NumberTweenController {
    return this.tweens;
  }

  clearSnapshot(): void {
    this.pendingSnapshot = null;
  }

  drainPendingNotices(state: BattleState, onToast: (msg: string) => void, root: HTMLElement, pulseEnemy = true): void {
    const autoLogs = state.pendingAutoPlayLogs?.splice(0) ?? [];
    if (autoLogs.length > 0) {
      const summary = autoLogs.map((l) => `⚡ 抽到自动打出【${l.cardName}】`).join('；');
      onToast(summary);
    }
    const es = state.enemyState;
    if (es?.lastTraitLog) {
      onToast(es.lastTraitLog);
      es.lastTraitLog = undefined;
      if (pulseEnemy) this.pulseEnemy(root);
    }
  }

  captureBefore(root: HTMLElement, state: BattleState, playedCard: CardInstance | null = null, targetSlot?: number): void {
    this.pendingSnapshot = captureBattleUiSnapshot(root, state, playedCard, targetSlot);
  }

  applyLiveTweens(root: HTMLElement, targets: TweenTargets, speed: SpeedMode): void {
    this.tweens.apply(root, targets, speed);
  }

  playInitialDrawFlight(root: HTMLElement, state: BattleState, speed: SpeedMode): void {
    runInitialDrawFlight(root, state, speed);
  }

  playPostMutationFx(
    root: HTMLElement,
    state: BattleState,
    speed: SpeedMode,
    skipBackstageLeaveUids?: ReadonlySet<string>,
  ): void {
    const snap = this.pendingSnapshot;
    this.pendingSnapshot = null;
    if (!snap) return;

    const questCompletions = drainPendingQuestCompletions(state);
    const mergedSkipUids =
      questCompletions.length > 0
        ? new Set([...(skipBackstageLeaveUids ?? []), ...questCompletions.map((q) => q.cardUid)])
        : skipBackstageLeaveUids;

    const { nextBsIds } = runPostMutationFlights(
      root,
      state,
      snap,
      speed,
      () => this.pulseStageShake(root),
      mergedSkipUids,
    );

    if (questCompletions.length > 0) {
      playQuestCompleteFx(root, questCompletions, snap, speed);
    }

    const played = snap.playedCard;
    const events = detectTriggeredVisualEvents(snap.fourDim, state, played);
    const multByMember = new Map<string, number>();
    for (const popEv of state.pendingMemberMultPops?.splice(0) ?? []) {
      multByMember.set(popEv.memberDefId, Number(((multByMember.get(popEv.memberDefId) ?? 1) * popEv.factor).toFixed(4)));
    }
    if (played) {
      if (nextBsIds.has(played.uid)) this.pulseCardTrigger(root, played.uid);
      const cue = resolveCardHitCue(played, { multed: multByMember.size > 0 || events.memberDeltas.some((d) => d.multed) });
      const anchor = resolveCardHitAnchor(root, {
        targetSlot: snap.targetSlot,
        enteredBackstageUid: nextBsIds.has(played.uid) ? played.uid : undefined,
        cardFromRect: snap.handRects.get(played.uid),
      });
      spawnCardHitFx(anchor, cue, speed);
      liveSynth.playCardHitCue(cue);
    }
    const poppedMultIds = new Set<string>();
    for (const deltaInfo of events.memberDeltas) {
      const col = root.querySelector<HTMLElement>(
        `#stage-members .member-col[data-member-id="${CSS.escape(deltaInfo.defId)}"]`,
      );
      const card = col?.querySelector<HTMLElement>('.album-card') ?? null;
      const multFactor = multByMember.get(deltaInfo.defId);
      const isMult = Boolean(multFactor && multFactor !== 1);
      if (isMult) poppedMultIds.add(deltaInfo.defId);
      if (card) {
        card.classList.add(isMult ? 'is-blue-boost' : 'is-member-activated');
        const pop = document.createElement('div');
        pop.className = `member-delta-pop ${isMult ? 'is-mult' : deltaInfo.delta >= 0 ? 'is-pos' : 'is-neg'}`;
        pop.textContent = isMult
          ? `×${Number(multFactor!.toFixed(2))}`
          : `${deltaInfo.delta >= 0 ? '+' : ''}${formatCompactNumber(deltaInfo.delta)}`;
        card.appendChild(pop);
      }
      if (col) {
        const line = this.bubbles.tryPickLine(state.turn, deltaInfo.defId, { ...deltaInfo, multed: isMult || deltaInfo.multed });
        if (line) spawnMemberSpeechBubble(col, line, getMemberThemeColor(deltaInfo.defId));
      }
    }
    for (const [defId, factor] of multByMember.entries()) {
      if (poppedMultIds.has(defId) || factor === 1) continue;
      const card = root.querySelector<HTMLElement>(
        `#stage-members .member-col[data-member-id="${CSS.escape(defId)}"] .album-card`,
      );
      if (card) {
        card.classList.add('is-blue-boost');
        const pop = document.createElement('div');
        pop.className = 'member-delta-pop is-mult';
        pop.textContent = `×${Number(factor.toFixed(2))}`;
        card.appendChild(pop);
      }
    }
    for (const id of events.triggeredMemberIds) {
      if (!events.memberDeltas.some((d) => d.defId === id)) {
        root
          .querySelector<HTMLElement>(`#stage-members .member-col[data-member-id="${CSS.escape(id)}"] .album-card`)
          ?.classList.add('is-member-activated');
      }
    }
    for (const relicId of events.triggeredRelicIds) this.pulseRelic(root, relicId);
  }

  pulseCardTrigger(root: HTMLElement, uid: string): void {
    const el = root.querySelector<HTMLElement>(`[data-uid="${CSS.escape(uid)}"]`);
    if (!el) return;
    el.classList.remove('is-trigger-pop');
    void el.offsetWidth;
    el.classList.add('is-trigger-pop');
    window.setTimeout(() => el.classList.remove('is-trigger-pop'), 300);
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
        frame.finalTier && frame.finalTier >= 4 ? 18 : 12,
        getFxDuration(speed, 220),
        getFxDuration(speed, 12),
      );
      return;
    }
    if (frame.landOnBar) {
      this.pulseHitImpact(bezel, 'fx-bar-jitter');
      this.pulseStageShake(root, (frame.finalTier ?? 1) >= 3);
      if (frame.judgement) spawnJudgementStamp(root, frame.judgement, speed, frame.stampHoldMs);
    }
  }
}
