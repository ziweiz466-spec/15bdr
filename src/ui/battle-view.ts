/**
 * P2-3a 战斗主视图协调器（杀戮尖塔顶栏 / 纯图标遗物栏 / 挂袋后台 / 拱形专辑角色 / 扇形手牌 / 分步横幅 / 演奏演出）
 */
import { BattleSession } from '../game/battle';
import type { BattleState, CardInstance, ScoreStep } from '../game/battle-types';
import { type EvictionPreview, getCardDisplayInfo, previewCardBackstageEviction } from '../game/card-preview';
import { GameEngine } from '../game/engine';
import { sound } from './audio';
import { renderBackstagePanel } from './backstage-panel';
import {
  buildBattleShellHtml,
  buildPresetDeck,
  type DeckPreset,
  renderActionPiles,
  renderBattleRelicBar,
  renderScoreAndEnemy,
  renderStepActionBanner,
  renderTopBar,
  type SpeedMode,
} from './battle-hud';
import {
  createBattleSessionForView,
  getSandboxDeckIdsFromState,
  openBattleSettingsModal,
  renderBattleDevPanel,
  syncBattleOverlayModal,
} from './battle-settings';
import type { PileViewKind, PreCostPickerState } from './choice-overlay';
import { renderHandPanel } from './hand-panel';
import { formatStepPop, playPerformAnimation } from './perform-runner';
import type { BattleRunConfig } from './run-battle-bridge';
import { openDeckViewerModal } from './run-hud';
import { renderStageMembers } from './stage-members';
import { TooltipController } from './tooltip';

type PerformVisual = { state: BattleState; step?: ScoreStep; liveScore?: number; liveBaseMult?: number; liveIndep?: number };

export class BattleApp {
  private readonly root: HTMLElement;
  private readonly tooltip: TooltipController;
  private readonly runConfig?: BattleRunConfig;
  private readonly onReturnTitle?: () => void;
  private engine: GameEngine;
  private session!: BattleSession;

  private enemyId = 'enemy_cold_crowd';
  private preset: DeckPreset = 'showcase';
  private speed: SpeedMode = 1;
  private selectedCardUid: string | null = null;
  private hoverCard: CardInstance | null = null;
  private swapOriginSlot: number | null = null;
  private openSkillMemberId: string | null = null;
  private evictionPreview: EvictionPreview | null = null;
  private dragCard: CardInstance | null = null;
  private preCostPicker: PreCostPickerState | null = null;
  private pileView: PileViewKind | null = null;
  private isAnimatingPerform = false;
  private toastTimer: number | null = null;

  constructor(root: HTMLElement, seed: string, devMode: boolean, runConfig?: BattleRunConfig, onReturnTitle?: () => void) {
    this.root = root;
    this.runConfig = runConfig;
    this.onReturnTitle = onReturnTitle ?? runConfig?.onReturnTitle;
    this.engine = new GameEngine({ seed, devMode });
    this.root.innerHTML = buildBattleShellHtml();
    this.tooltip = new TooltipController(document.body);
    this.startBattle(runConfig?.enemy.id ?? this.enemyId, this.preset);
  }

  private startBattle(enemyId: string, preset: DeckPreset): void {
    this.enemyId = enemyId;
    this.preset = preset;
    this.selectedCardUid = null;
    this.hoverCard = null;
    this.swapOriginSlot = null;
    this.openSkillMemberId = null;
    this.evictionPreview = null;
    this.preCostPicker = null;
    this.pileView = null;
    this.isAnimatingPerform = false;

    this.engine = new GameEngine({ seed: `${this.engine.state.seed}`, devMode: this.engine.state.devMode });
    this.session = createBattleSessionForView({
      enemyId,
      presetDeck: this.runConfig ? null : buildPresetDeck(preset),
      runConfig: this.runConfig,
      engine: this.engine,
    });
    this.renderAll();
  }

  private showToast(msg: string, isError = false): void {
    const el = this.root.querySelector<HTMLElement>('#toast-banner');
    if (!el) return;
    el.textContent = msg;
    el.className = `toast-banner ${isError ? 'is-error' : ''}`;
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.add('hidden'), 2400);
  }

  private getPreviewCard(state: BattleState): CardInstance | null {
    return (
      this.dragCard ??
      this.hoverCard ??
      (this.selectedCardUid ? state.hand.find((c) => c.uid === this.selectedCardUid) ?? null : null)
    );
  }

  private renderAll(stepVisual?: PerformVisual): void {
    const state = stepVisual?.state ?? this.session.state;
    const runState = this.runConfig?.run.state;
    const wm = this.root.querySelector<HTMLElement>('#battle-watermark');
    if (wm) wm.textContent = `MYGO!!!!! // ${runState ? `LIVE ${String(runState.floor).padStart(2, '0')}` : 'SANDBOX'}`;

    renderTopBar(this.root.querySelector('#top-bar')!, {
      act: runState?.act ?? 1,
      floor: runState?.floor ?? 0,
      gold: runState?.gold ?? this.engine.state.gold,
      rehearsalPoints: runState?.rehearsalPoints ?? this.engine.state.rehearsalPoints,
      deckCount: runState ? runState.deckCardIds.length : getSandboxDeckIdsFromState(state).length,
      runMode: Boolean(this.runConfig),
      hasMap: Boolean(runState?.map && this.runConfig?.onOpenMap),
      onOpenMap: () => this.runConfig?.onOpenMap?.(),
      onOpenDeck: () => (this.runConfig?.onOpenDeck ? this.runConfig.onOpenDeck() : openDeckViewerModal(this.root, getSandboxDeckIdsFromState(this.session.state))),
      onOpenSettings: () => this.openSettings(),
    });

    renderBattleRelicBar(this.root.querySelector('#battle-relic-bar')!, state.relicIds);
    renderScoreAndEnemy(this.root.querySelector('#score-banner')!, this.root.querySelector('#enemy-panel')!, state, stepVisual);
    renderActionPiles(
      this.root.querySelector('#draw-pile-slot')!,
      this.root.querySelector('#action-bar')!,
      state,
      this.isAnimatingPerform,
      (kind) => { this.pileView = kind; this.renderOverlay(this.session.state); },
      () => void this.runPerformSequence(),
    );

    this.syncStageMembers(state, stepVisual);
    this.syncBackstage(state, stepVisual);
    this.syncStepBanner(state);
    this.syncHandPanel(state, stepVisual);
    renderBattleDevPanel(this.root.querySelector('#dev-panel')!, {
      getEngine: () => this.engine,
      getSession: () => this.session,
      runConfig: this.runConfig,
      onSwitchEnemy: (id) => this.startBattle(id, this.preset),
      onRender: () => this.renderAll(),
      onToast: (msg) => this.showToast(msg),
    });
    this.renderOverlay(state);
  }

  private openSettings(): void {
    openBattleSettingsModal(this.root, {
      seed: this.engine.state.seed,
      speed: this.speed,
      runMode: Boolean(this.runConfig),
      enemyId: this.enemyId,
      preset: this.preset,
      onChangeSpeed: (s) => { this.speed = s; },
      onToggleMute: () => { sound.muted = !sound.muted; },
      onChangeEnemy: (id) => this.startBattle(id, this.preset),
      onChangePreset: (p) => this.startBattle(this.enemyId, p),
      onRestart: () => this.startBattle(this.enemyId, this.preset),
      onReturnTitle: this.onReturnTitle,
    });
  }

  private syncHandPanel(state: BattleState, stepVisual?: PerformVisual): void {
    renderHandPanel(
      this.root.querySelector('#hand-panel')!,
      state,
      {
        selectedCardUid: this.selectedCardUid,
        activeStepCardUid: stepVisual?.step?.block === 'hand' ? stepVisual.step.sourceId : undefined,
        activeStepText: stepVisual?.step?.block === 'hand' ? formatStepPop(stepVisual.step) : undefined,
        membersContainerEl: this.root.querySelector('#stage-members'),
      },
      {
        onSelectCard: (uid) => { this.selectedCardUid = uid; if (uid) sound.play('select'); this.renderAll(); },
        onPlayCard: (uid, slot) => { this.selectedCardUid = null; this.hoverCard = null; this.handlePlayCardAttempt(uid, slot); },
        onInvalidPlay: (reason) => { sound.play('invalid'); this.showToast(reason, true); },
        onPreviewEviction: (preview) => { this.evictionPreview = preview; this.syncBackstage(this.session.state); },
        onHoverCard: (card) => { this.hoverCard = card; this.syncBackstage(this.session.state); this.syncStageMembers(this.session.state); },
        onDragStateChange: (card) => { this.dragCard = card; this.syncStepBanner(this.session.state); this.syncStageMembers(this.session.state); this.syncBackstage(this.session.state); },
        tooltip: this.tooltip,
      },
    );
  }

  private syncBackstage(state: BattleState, stepVisual?: PerformVisual): void {
    renderBackstagePanel(this.root.querySelector('#backstage-panel')!, state, {
      evictionPreview: this.evictionPreview,
      previewCard: stepVisual ? null : this.getPreviewCard(state),
      activeStepCardUid: stepVisual?.step?.block === 'backstage' ? stepVisual.step.sourceId : undefined,
      activeStepText: stepVisual?.step?.block === 'backstage' ? formatStepPop(stepVisual.step) : undefined,
    }, this.tooltip);
  }

  private syncStageMembers(state: BattleState, stepVisual?: PerformVisual): void {
    const active = stepVisual ? null : this.getPreviewCard(state);
    const targeting = active && getCardDisplayInfo(state, active).needsMemberTarget ? active : null;
    renderStageMembers(this.root.querySelector('#stage-members')!, state, {
      targetingCard: targeting,
      swapOriginSlot: this.swapOriginSlot,
      openSkillMemberId: this.openSkillMemberId,
      onToggleSwapOrigin: (slot) => { this.swapOriginSlot = slot; if (slot !== null) sound.play('select'); this.renderAll(); },
      activeStepMemberId: stepVisual?.step?.block === 'members' ? stepVisual.step.sourceId : undefined,
      activeStepText: stepVisual?.step?.block === 'members' ? formatStepPop(stepVisual.step) : undefined,
    }, {
      onSwap: (a, b) => {
        const res = this.session.swapMembers(a, b);
        if (!res.ok) { sound.play('invalid'); this.showToast(res.reason, true); return; }
        sound.play('swap');
        this.renderAll();
      },
      onSelectTargetMember: (slot) => {
        if (!this.selectedCardUid) return;
        const uid = this.selectedCardUid;
        this.selectedCardUid = null;
        this.handlePlayCardAttempt(uid, slot);
      },
      onToggleSkillDialog: (memberId) => { this.openSkillMemberId = memberId; this.syncStageMembers(this.session.state); },
      tooltip: this.tooltip,
    });
  }

  private syncStepBanner(state: BattleState): void {
    renderStepActionBanner(this.root.querySelector('#step-action-banner')!, state, {
      selectedCardUid: this.selectedCardUid,
      dragCard: this.dragCard,
      swapOriginSlot: this.swapOriginSlot,
      onPlaySelectedNoTarget: (uid) => {
        this.selectedCardUid = null;
        this.handlePlayCardAttempt(uid);
      },
      onCancelSelection: () => {
        this.selectedCardUid = null;
        this.swapOriginSlot = null;
        this.evictionPreview = null;
        this.renderAll();
      },
    });
  }

  private handlePlayCardAttempt(cardUid: string, memberSlot?: number): void {
    const card = this.session.state.hand.find((c) => c.uid === cardUid);
    if (!card) return;
    const info = getCardDisplayInfo(this.session.state, card);
    if (!info.playable) {
      sound.play('invalid');
      this.showToast(info.unplayableReason ?? '当前无法打出', true);
      return;
    }
    if (info.needsMemberTarget && memberSlot === undefined) {
      this.selectedCardUid = cardUid;
      this.renderAll();
      return;
    }
    if (info.needsDiscardChoice) {
      this.preCostPicker = { card, memberSlot, discardCount: info.discardChoiceCount };
      this.renderOverlay(this.session.state);
      return;
    }
    this.commitPlayCard(cardUid, { memberSlot });
  }

  private commitPlayCard(cardUid: string, target: { memberSlot?: number; discardHandUid?: string; preCostDiscardUids?: string[] }): void {
    const card = this.session.state.hand.find((c) => c.uid === cardUid);
    const hadEvict = card ? previewCardBackstageEviction(this.session.state, card) : null;
    const res = this.session.playCard(cardUid, target, true);
    if (!res.ok) {
      sound.play('invalid');
      this.showToast(res.reason, true);
      return;
    }
    if (hadEvict) sound.play('backstage_evict');
    else if (card?.color === 'red') sound.play('play_red');
    else if (card?.color === 'blue') sound.play('play_blue');
    else sound.play('play_yellow');
    this.evictionPreview = null;
    this.hoverCard = null;
    this.renderAll();
  }

  private async runPerformSequence(): Promise<void> {
    if (this.isAnimatingPerform || this.session.state.phase !== 'setup' || this.session.state.pendingChoice) return;
    this.isAnimatingPerform = true;
    this.selectedCardUid = null;
    this.hoverCard = null;
    this.swapOriginSlot = null;
    this.openSkillMemberId = null;
    this.evictionPreview = null;
    this.tooltip.hide();

    await playPerformAnimation(this.session, this.speed, (frame) => this.renderAll(frame));
    this.isAnimatingPerform = false;
    this.renderAll();
  }

  private renderOverlay(state: BattleState): void {
    void state;
    syncBattleOverlayModal(this.root.querySelector<HTMLElement>('#modal-overlay')!, {
      session: this.session,
      preCostPicker: this.preCostPicker,
      pileView: this.pileView,
      isAnimatingPerform: this.isAnimatingPerform,
      runConfig: this.runConfig,
      enemyId: this.enemyId,
      preset: this.preset,
      onClearPreCost: () => { this.preCostPicker = null; },
      onCommitPreCost: (picker, discardUids) => {
        this.commitPlayCard(picker.card.uid, { memberSlot: picker.memberSlot, preCostDiscardUids: discardUids });
      },
      onClosePile: () => { this.pileView = null; },
      onRestartBattle: (enemyId, preset) => this.startBattle(enemyId, preset),
      onToast: (msg, err) => this.showToast(msg, err),
      onRender: () => this.renderAll(),
    });
  }
}
