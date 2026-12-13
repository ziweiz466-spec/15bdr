/**
 * P2-3a-sts 战斗主视图协调器（零遮挡箭头瞄准 / 右键取消 / 手牌与后台原地选牌）
 */
import { BattleSession } from '../game/battle';
import type { ResolveChoiceInput } from '../game/battle-interactive';
import type { ScryAction } from '../game/battle-scry';
import type { BattleState, CardInstance, CardPlayTarget } from '../game/battle-types';
import { type EvictionPreview, getCardDisplayInfo, previewCardBackstageEviction } from '../game/card-preview';
import { GameEngine } from '../game/engine';
import { computeBattleMvp } from '../game/scoring';
import { sound } from './audio';
import { clearAimLine } from './battle-art';
import { BattleFxCoordinator, extractMemberScoreMap } from './battle-fx';
import { buildBattleShellHtml, buildPresetDeck, type DeckPreset, type SpeedMode } from './battle-hud';
import { bindBattleCancelShortcuts, createBattleSessionForView, openBattleSettingsModal, showBattleToast, syncBattleOverlayModal } from './battle-settings';
import { renderBattleChrome, syncBattleBackstagePanel, syncBattleBannerView, syncBattleHandView, syncBattleStagePanel, syncEnemyTraitClass } from './battle-view-render';
import type { PileViewKind } from './choice-overlay';
import { type BackstageChoiceMode, buildInPlaceChoiceView, detectPreCommitPicker, type HandChoiceMode, type InPlaceBannerModel, type InPlacePickOutcome, type PreCostPickerState, type ScryChoiceMode, stepConfirmInPlace, stepPickInPlaceCard } from './in-place-choice';
import { type BattleIntroHandle, playBattleIntroSequence } from './battle-intro-fx';
import { playPerformAnimation } from './perform-runner';
import type { BattleRunConfig } from './run-battle-bridge';
import { getSharedTooltip, hideAllTooltips, type TooltipController } from './tooltip';
import { BattleTutorialBridge } from './tutorial-tips';
import { loadUserPrefs, saveUserPrefs } from './user-prefs';

export class BattleApp {
  private readonly root: HTMLElement;
  private readonly tooltip: TooltipController;
  private readonly runConfig?: BattleRunConfig;
  private readonly onReturnTitle?: () => void;
  private engine: GameEngine;
  private session!: BattleSession;

  private enemyId = 'enemy_cold_crowd';
  private preset: DeckPreset = 'showcase';
  private speed: SpeedMode = loadUserPrefs().speed;
  private selectedCardUid: string | null = null;
  private hoverCard: CardInstance | null = null;
  private swapOriginSlot: number | null = null;
  private evictionPreview: EvictionPreview | null = null;
  private dragCard: CardInstance | null = null;
  private preCostPicker: PreCostPickerState | null = null;
  private pendingPickedUids: string[] = [];
  private pendingScryActions: Record<string, ScryAction> = {};
  private pileView: PileViewKind | null = null;
  private isAnimatingPerform = false;
  private isAnimatingIntro = false;
  private introHandle: BattleIntroHandle | null = null;
  private runVictoryDispatched = false;
  private staminaDrainFlash = false;
  private toastTimer: number | null = null;
  private readonly fx = new BattleFxCoordinator();
  private readonly tutorial = new BattleTutorialBridge();

  constructor(root: HTMLElement, seed: string, devMode: boolean, runConfig?: BattleRunConfig, onReturnTitle?: () => void) {
    this.root = root;
    this.runConfig = runConfig;
    this.onReturnTitle = onReturnTitle ?? runConfig?.onReturnTitle;
    this.engine = new GameEngine({ seed, devMode });
    this.root.innerHTML = buildBattleShellHtml();
    this.tooltip = getSharedTooltip();
    hideAllTooltips();
    bindBattleCancelShortcuts(this.root, () => this.handleRightClickCancel(), () => this.canCancelBlankClick());
    this.startBattle(runConfig?.enemy.id ?? this.enemyId, this.preset);
    if (runConfig?.initialToast) this.showToast(runConfig.initialToast);
  }

  private isBusyAnimating(): boolean { return this.isAnimatingPerform || this.isAnimatingIntro; }

  private cancelIntroIfNeeded(): void {
    if (!this.introHandle) return;
    const h = this.introHandle;
    this.introHandle = null; this.isAnimatingIntro = false;
    h.cancel(); this.tooltip.setSuppressed(false);
  }

  private canCancelBlankClick(): boolean {
    return !this.isBusyAnimating() && !this.session.state.pendingChoice && !this.pileView && Boolean(this.preCostPicker || this.selectedCardUid || this.dragCard || this.swapOriginSlot !== null || this.evictionPreview);
  }

  private resetTransientSelection(): void {
    this.selectedCardUid = null; this.hoverCard = null; this.dragCard = null; this.swapOriginSlot = null;
    this.evictionPreview = null; this.preCostPicker = null;
    this.tooltip.setSuppressed(false); this.tooltip.hide(); clearAimLine();
  }

  private handleRightClickCancel(): void {
    if (this.isBusyAnimating()) return;
    if (this.preCostPicker || this.selectedCardUid || this.dragCard || this.swapOriginSlot !== null || this.evictionPreview) {
      this.resetTransientSelection(); sound.play('select'); this.renderAll();
    } else if (this.pileView !== null) {
      this.pileView = null; this.renderOverlay();
    }
  }

  private tutorialOpts() { return { isBusyAnimating: this.isBusyAnimating(), rehearsalPoints: this.runConfig?.run.state.rehearsalPoints }; }

  private startBattle(enemyId: string, preset: DeckPreset): void {
    this.cancelIntroIfNeeded();
    this.tutorial.resetForNewBattle();
    this.enemyId = enemyId; this.preset = preset;
    this.resetTransientSelection();
    this.pendingPickedUids = []; this.pendingScryActions = {}; this.pileView = null; this.isAnimatingPerform = false; this.runVictoryDispatched = false;
    this.fx.resetForNewBattle();
    this.engine = new GameEngine({ seed: `${this.engine.state.seed}`, devMode: this.engine.state.devMode });
    this.session = createBattleSessionForView({
      enemyId, presetDeck: this.runConfig ? null : buildPresetDeck(preset),
      runConfig: this.runConfig, engine: this.engine,
    });
    this.renderAll();
    this.drainEnemyTraitLog(false);
    this.fx.startBattleAudio(this.session.state, this.speed, this.runConfig?.run.state.act ?? 1, this.runConfig?.run.state.floor ?? 1);
    this.isAnimatingIntro = true; this.tooltip.setSuppressed(true);
    this.introHandle = playBattleIntroSequence(this.root, this.session.state, this.speed, (wasCancelled) => {
      this.introHandle = null; this.isAnimatingIntro = false; this.tooltip.setSuppressed(false);
      if (!wasCancelled && this.root.isConnected) {
        this.fx.playInitialDrawFlight(this.root, this.session.state, this.speed);
        this.tutorial.onIntroFinished(this.root, () => this.session.state, () => this.tutorialOpts());
      }
    });
  }

  private showToast(msg: string, isError = false): void {
    this.toastTimer = showBattleToast(this.root, msg, isError, this.toastTimer);
  }

  private getPreviewCard(state: BattleState): CardInstance | null {
    return (
      this.preCostPicker?.card ??
      this.dragCard ??
      this.hoverCard ??
      (this.selectedCardUid ? state.hand.find((c) => c.uid === this.selectedCardUid) ?? null : null)
    );
  }

  private tryAutoEnterRunReward(): boolean {
    if (!this.runConfig || this.isAnimatingPerform || this.runVictoryDispatched) return false;
    const s = this.session.state;
    if (s.phase === 'victory') {
      this.runVictoryDispatched = true; this.cancelIntroIfNeeded(); this.tutorial.dismiss(); hideAllTooltips();
      this.runConfig.onBattleWin(s.turn, s.maxTurns, s.totalScore, s.members.map((m) => m.defId), computeBattleMvp(s));
      return true;
    }
    if (s.phase === 'retreat' && this.runConfig.onBattleRetreat) {
      this.runVictoryDispatched = true; this.cancelIntroIfNeeded(); this.tutorial.dismiss(); hideAllTooltips();
      this.runConfig.onBattleRetreat(s.turn, s.totalScore, s.members.map((m) => m.defId));
      return true;
    }
    return false;
  }

  private renderAll(): void {
    if (this.tryAutoEnterRunReward()) return;
    const state = this.session.state;
    const scoreTargets = renderBattleChrome({
      root: this.root, state, engine: this.engine, session: this.session, runConfig: this.runConfig,
      isAnimatingPerform: this.isAnimatingPerform, isPreCostPicking: Boolean(this.preCostPicker),
      staminaDraining: this.staminaDrainFlash,
      previewCard: this.getPreviewCard(state),
      onOpenSettings: () => this.openSettings(),
      onOpenPile: (kind) => { this.pileView = kind; this.renderOverlay(); },
      onPerform: () => void this.runPerformSequence(),
      onSwitchEnemy: (id) => this.startBattle(id, this.preset),
      onRender: () => this.renderAll(),
      onToast: (msg) => this.showToast(msg),
    });

    const inPlace = this.isAnimatingPerform ? {} : buildInPlaceChoiceView(state, this.preCostPicker, this.pendingPickedUids, this.pendingScryActions);
    this.syncStageMembers(state);
    this.syncBackstage(state, inPlace.backstageChoice);
    this.syncStepBanner(state, inPlace.banner);
    this.syncHandPanel(state, inPlace.handChoice, inPlace.scryChoice);
    this.fx.applyLiveTweens(this.root, { ...scoreTargets, memberScores: extractMemberScoreMap(state) }, this.speed);
    this.renderOverlay();
    this.tutorial.evaluate(this.root, state, this.tutorialOpts());
  }

  private openSettings(): void {
    openBattleSettingsModal(this.root, {
      seed: this.engine.state.seed, speed: this.speed, runMode: Boolean(this.runConfig), devMode: this.engine.state.devMode,
      enemyId: this.enemyId, preset: this.preset,
      onChangeSpeed: (s) => { this.speed = s; saveUserPrefs({ speed: s }); this.fx.setAudioSpeed(s); },
      onToggleMute: () => { sound.muted = !sound.muted; },
      onToggleDevMode: () => { const next = !this.engine.state.devMode; this.engine.state.devMode = next; this.renderAll(); return next; },
      onChangeEnemy: (id) => this.startBattle(id, this.preset),
      onChangePreset: (p) => this.startBattle(this.enemyId, p),
      onRestart: () => this.startBattle(this.enemyId, this.preset),
      onRewatchTutorial: () => this.tutorial.openGuide(this.root, () => this.session.state, () => this.tutorialOpts()),
      onReturnTitle: this.onReturnTitle ? () => { this.cancelIntroIfNeeded(); this.tutorial.dismiss(); hideAllTooltips(); this.onReturnTitle?.(); } : undefined,
    });
  }

  private syncHandPanel(state: BattleState, choiceMode?: HandChoiceMode, scryChoice?: ScryChoiceMode): void {
    syncBattleHandView(this.root, state, {
      selectedCardUid: this.selectedCardUid, choiceMode, scryChoice, tooltip: this.tooltip,
      onSelectCard: (uid) => { if (this.isBusyAnimating()) return; this.selectedCardUid = uid; if (uid) sound.play('select'); this.renderAll(); },
      onPlayCard: (uid, slot) => { if (this.isBusyAnimating()) return; this.selectedCardUid = null; this.hoverCard = null; this.handlePlayCardAttempt(uid, slot); },
      onInvalidPlay: (reason) => { if (this.isBusyAnimating()) return; sound.play('invalid'); this.showToast(reason, true); if (reason.includes('星探')) this.fx.pulseEnemy(this.root); },
      onPreviewEviction: (preview) => { if (this.isBusyAnimating()) return; this.evictionPreview = preview; this.syncBackstage(this.session.state); },
      onHoverCard: (card) => { if (this.isBusyAnimating()) return; this.hoverCard = card; this.syncBackstage(this.session.state); this.syncStageMembers(this.session.state); syncEnemyTraitClass(this.root, this.session.state, card); },
      onDragStateChange: (card) => { if (this.isBusyAnimating()) return; this.dragCard = card; this.syncStepBanner(this.session.state); this.syncStageMembers(this.session.state); this.syncBackstage(this.session.state); syncEnemyTraitClass(this.root, this.session.state, card); },
      onPickChoiceCard: (uid) => { if (this.isBusyAnimating()) return; this.applyInPlaceOutcome(stepPickInPlaceCard(uid, this.preCostPicker, this.session.state.pendingChoice, this.pendingPickedUids)); },
      onSetScryAction: (uid, act) => { if (this.isBusyAnimating()) return; this.pendingScryActions[uid] = act; sound.play('select'); this.renderAll(); },
      onCancelSelection: () => this.handleRightClickCancel(),
    });
  }

  private syncBackstage(state: BattleState, choiceMode?: BackstageChoiceMode): void {
    const activeChoice = choiceMode ?? (this.isAnimatingPerform ? undefined : buildInPlaceChoiceView(state, this.preCostPicker, this.pendingPickedUids).backstageChoice);
    syncBattleBackstagePanel(this.root, state, {
      evictionPreview: this.evictionPreview, previewCard: this.isAnimatingPerform ? null : this.getPreviewCard(state),
      choiceMode: activeChoice, tooltip: this.tooltip,
      onPickCard: (uid) => { if (!this.isBusyAnimating()) this.applyInPlaceOutcome(stepPickInPlaceCard(uid, this.preCostPicker, this.session.state.pendingChoice, this.pendingPickedUids)); },
    });
  }

  private syncStageMembers(state: BattleState): void {
    syncBattleStagePanel(this.root, state, {
      previewCard: this.getPreviewCard(state), preCostPicker: this.preCostPicker,
      isAnimatingPerform: this.isBusyAnimating(), swapOriginSlot: this.swapOriginSlot, tooltip: this.tooltip,
      onToggleSwapOrigin: (slot) => { this.swapOriginSlot = slot; if (slot !== null) sound.play('select'); this.renderAll(); },
      onSwap: (a, b) => {
        this.fx.captureBefore(this.root, this.session.state, null);
        const res = this.session.swapMembers(a, b);
        if (!res.ok) { this.fx.clearSnapshot(); sound.play('invalid'); this.showToast(res.reason, true); return; }
        sound.play('swap'); this.renderAll(); this.fx.playPostMutationFx(this.root, this.session.state, this.speed);
      },
      onSelectTargetMember: (slot) => {
        if (!this.selectedCardUid) return;
        const uid = this.selectedCardUid; this.selectedCardUid = null; this.handlePlayCardAttempt(uid, slot);
      },
    });
  }

  private syncStepBanner(state: BattleState, bannerModel?: InPlaceBannerModel): void {
    const inPlaceBanner = bannerModel ?? buildInPlaceChoiceView(state, this.preCostPicker, this.pendingPickedUids).banner;
    syncBattleBannerView(this.root, state, {
      selectedCardUid: this.selectedCardUid, dragCard: this.dragCard, swapOriginSlot: this.swapOriginSlot, inPlaceBanner,
      onPlaySelectedNoTarget: (uid) => { this.selectedCardUid = null; this.handlePlayCardAttempt(uid); },
      onConfirmInPlace: () => this.applyInPlaceOutcome(stepConfirmInPlace(this.preCostPicker, this.session.state.pendingChoice, this.pendingPickedUids, this.pendingScryActions)),
      onCancelSelection: () => this.handleRightClickCancel(),
    });
  }

  private applyInPlaceOutcome(outcome: InPlacePickOutcome): void {
    if (outcome.action === 'none') return;
    if (outcome.action === 'toggle') { sound.play('select'); this.renderAll(); return; }
    if (outcome.action === 'commit_play') { this.preCostPicker = null; this.commitPlayCard(outcome.cardUid, outcome.target); return; }
    this.pendingPickedUids = []; this.pendingScryActions = {};
    this.commitPendingChoice(outcome.input);
  }

  private commitPendingChoice(input: ResolveChoiceInput): void {
    this.tooltip.hide();
    this.fx.captureBefore(this.root, this.session.state, null);
    const res = this.session.resolvePendingChoice(input);
    if (!res.ok) { this.fx.clearSnapshot(); sound.play('invalid'); this.showToast(res.reason, true); }
    else sound.play('play_blue');
    this.renderAll();
    if (res.ok) { this.fx.playPostMutationFx(this.root, this.session.state, this.speed); this.checkAutoForcePerform(); }
  }

  private handlePlayCardAttempt(cardUid: string, memberSlot?: number): void {
    const card = this.session.state.hand.find((c) => c.uid === cardUid);
    if (!card) return;
    const info = getCardDisplayInfo(this.session.state, card);
    if (!info.playable) { sound.play('invalid'); this.showToast(info.unplayableReason ?? '当前无法打出', true); return; }
    if (info.needsMemberTarget && memberSlot === undefined) { this.selectedCardUid = cardUid; this.renderAll(); return; }
    const picker = detectPreCommitPicker(this.session.state, card, memberSlot);
    if (picker) {
      this.preCostPicker = picker; this.selectedCardUid = null; this.hoverCard = null; this.dragCard = null; this.evictionPreview = null;
      sound.play('select'); this.renderAll(); return;
    }
    this.commitPlayCard(cardUid, { memberSlot });
  }

  private commitPlayCard(cardUid: string, target: CardPlayTarget): void {
    this.tooltip.hide();
    const card = this.session.state.hand.find((c) => c.uid === cardUid);
    const hadEvict = card ? previewCardBackstageEviction(this.session.state, card) : null;
    this.fx.captureBefore(this.root, this.session.state, card ?? null, target.memberSlot);
    const res = this.session.playCard(cardUid, target, true);
    if (!res.ok) {
      this.fx.clearSnapshot(); sound.play('invalid'); this.showToast(res.reason, true);
      if (res.reason.includes('星探')) this.fx.pulseEnemy(this.root);
      return;
    }
    if (hadEvict) sound.play('backstage_evict');
    this.evictionPreview = null; this.hoverCard = null; this.pendingPickedUids = []; this.pendingScryActions = {};
    this.renderAll();
    this.fx.playPostMutationFx(this.root, this.session.state, this.speed);
    this.checkAutoForcePerform();
  }

  private drainEnemyTraitLog(pulseEnemy = true): void {
    this.fx.drainPendingNotices(this.session.state, (msg) => this.showToast(msg), this.root, pulseEnemy);
  }

  private checkAutoForcePerform(): void {
    this.drainEnemyTraitLog(true);
    const es = this.session.state.enemyState;
    if (es?.forceEndTurnPending && this.session.state.phase === 'setup' && !this.session.state.pendingChoice) {
      void this.runPerformSequence();
    }
  }

  private async runPerformSequence(): Promise<void> {
    if (this.isBusyAnimating() || this.session.state.phase !== 'setup' || this.session.state.pendingChoice || this.preCostPicker) return;
    this.isAnimatingPerform = true;
    this.tutorial.dismiss();
    this.resetTransientSelection();
    this.tooltip.setSuppressed(true);
    this.renderAll();
    this.fx.captureBefore(this.root, this.session.state, null);
    const { ejectedBackstageUids } = await playPerformAnimation(
      this.root, this.session, this.speed, this.fx.getTweenController(),
      (frame) => this.fx.playPerformFrameFx(this.root, frame, this.speed),
    );
    this.fx.clearPerformLiveFx(this.root);
    this.isAnimatingPerform = false;
    this.tooltip.setSuppressed(false);
    hideAllTooltips();
    if (this.tryAutoEnterRunReward()) return;
    if (this.session.state.lastOvertimeEvent) {
      this.staminaDrainFlash = true;
      this.showToast(this.session.state.lastOvertimeEvent.message, true);
      this.session.state.lastOvertimeEvent = null;
      window.setTimeout(() => { this.staminaDrainFlash = false; }, 650);
    } else {
      this.drainEnemyTraitLog(true);
    }
    this.renderAll();
    this.fx.playPostMutationFx(this.root, this.session.state, this.speed, ejectedBackstageUids);
  }

  private renderOverlay(): void {
    syncBattleOverlayModal(this.root.querySelector<HTMLElement>('#modal-overlay')!, {
      session: this.session, pileView: this.pileView, isAnimatingPerform: this.isAnimatingPerform,
      runConfig: this.runConfig, enemyId: this.enemyId, preset: this.preset,
      onClosePile: () => { this.pileView = null; },
      onRestartBattle: (enemyId, preset) => this.startBattle(enemyId, preset),
      onToast: (msg, err) => this.showToast(msg, err),
      onRender: () => this.renderAll(),
    });
  }
}
