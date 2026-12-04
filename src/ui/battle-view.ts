/**
 * Phase 1 战斗主视图协调器（统筹 5人站位 / 后台堆栈 / 手牌区 / 跳字演出动画 / 调试栏）
 */
import { ENEMY_BY_ID, PHASE1_ENEMIES, PHASE1_MEMBERS } from '../content/catalog';
import { BattleSession } from '../game/battle';
import type { BattleState, CardInstance, ScoreStep } from '../game/battle-types';
import { type EvictionPreview, getCardDisplayInfo, previewCardBackstageEviction } from '../game/card-preview';
import { GameEngine } from '../game/engine';
import { sound } from './audio';
import { renderBackstagePanel } from './backstage-panel';
import { buildBattleShellHtml, buildPresetDeck, type DeckPreset, renderActionBar, renderDropzonePrompt, renderScoreBanner, renderTopBar, type SpeedMode } from './battle-hud';
import { type PileViewKind, type PreCostPickerState, renderBattleOverlay } from './choice-overlay';
import { renderDevPanel } from './dev-panel';
import { renderHandPanel } from './hand-panel';
import { formatStepPop, playPerformAnimation } from './perform-runner';
import type { BattleRunConfig } from './run-battle-bridge';
import { renderStageMembers } from './stage-members';
import { TooltipController } from './tooltip';

export class BattleApp {
  private readonly root: HTMLElement;
  private readonly tooltip: TooltipController;
  private readonly runConfig?: BattleRunConfig;
  private engine: GameEngine;
  private session!: BattleSession;

  private enemyId = 'enemy_cold_crowd';
  private preset: DeckPreset = 'showcase';
  private speed: SpeedMode = 1;
  private selectedCardUid: string | null = null;
  private swapOriginSlot: number | null = null;
  private evictionPreview: EvictionPreview | null = null;
  private dragCard: CardInstance | null = null;
  private preCostPicker: PreCostPickerState | null = null;
  private pileView: PileViewKind | null = null;
  private isAnimatingPerform = false;
  private toastTimer: number | null = null;

  constructor(root: HTMLElement, seed: string, devMode: boolean, runConfig?: BattleRunConfig) {
    this.root = root;
    this.runConfig = runConfig;
    this.engine = new GameEngine({ seed, devMode });
    this.buildShell();
    this.tooltip = new TooltipController(document.body);
    this.startBattle(runConfig?.enemy.id ?? this.enemyId, this.preset);
  }

  private startBattle(enemyId: string, preset: DeckPreset): void {
    this.enemyId = enemyId;
    this.preset = preset;
    this.selectedCardUid = null;
    this.swapOriginSlot = null;
    this.evictionPreview = null;
    this.preCostPicker = null;
    this.pileView = null;
    this.isAnimatingPerform = false;

    this.engine = new GameEngine({ seed: `${this.engine.state.seed}`, devMode: this.engine.state.devMode });
    const sandboxPreset = this.runConfig ? null : buildPresetDeck(preset);
    this.session = new BattleSession({
      enemy: this.runConfig?.enemy ?? ENEMY_BY_ID.get(enemyId) ?? PHASE1_ENEMIES[0]!,
      members: this.runConfig?.members ?? PHASE1_MEMBERS,
      memberLevels: this.runConfig?.memberLevels ?? sandboxPreset!.levels,
      relicIds: this.runConfig?.relicIds,
      deck: this.runConfig?.deck ?? sandboxPreset!.deck,
      rng: this.engine.rng,
      replay: this.engine.replay,
    });
    this.renderAll();
  }

  private buildShell(): void {
    this.root.innerHTML = buildBattleShellHtml();
  }

  private showToast(msg: string, isError = false): void {
    const el = this.root.querySelector<HTMLElement>('#toast-banner');
    if (!el) return;
    el.textContent = msg;
    el.className = `toast-banner ${isError ? 'is-error' : ''}`;
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.add('hidden'), 2400);
  }

  private renderAll(stepVisual?: { state: BattleState; step?: ScoreStep; liveScore?: number; liveBaseMult?: number; liveIndep?: number }): void {
    const state = stepVisual?.state ?? this.session.state;
    renderTopBar(this.root.querySelector('#top-bar')!, {
      seed: this.engine.state.seed,
      gold: this.engine.state.gold,
      rehearsalPoints: this.engine.state.rehearsalPoints,
      enemyId: this.enemyId,
      preset: this.preset,
      speed: this.speed,
      turn: state.turn,
      maxTurns: state.maxTurns,
      runMode: Boolean(this.runConfig),
      onChangeEnemy: (id) => this.startBattle(id, this.preset),
      onChangePreset: (p) => this.startBattle(this.enemyId, p),
      onChangeSpeed: (s) => {
        this.speed = s;
        this.renderAll(stepVisual);
      },
      onToggleMute: () => {
        sound.muted = !sound.muted;
        this.renderAll(stepVisual);
      },
      onRestart: () => this.startBattle(this.enemyId, this.preset),
    });
    renderScoreBanner(this.root.querySelector('#score-banner')!, state, stepVisual);
    this.syncDropzone(state);
    renderActionBar(
      this.root.querySelector('#action-bar')!,
      state,
      this.isAnimatingPerform,
      (kind) => {
        this.pileView = kind;
        this.renderOverlay(this.session.state);
      },
      () => void this.runPerformSequence(),
    );

    this.syncStageMembers(state, stepVisual);

    renderBackstagePanel(
      this.root.querySelector('#backstage-panel')!,
      state,
      {
        evictionPreview: this.evictionPreview,
        activeStepCardUid: stepVisual?.step?.block === 'backstage' ? stepVisual.step.sourceId : undefined,
        activeStepText: stepVisual?.step?.block === 'backstage' ? formatStepPop(stepVisual.step) : undefined,
      },
      this.tooltip,
    );

    renderHandPanel(
      this.root.querySelector('#hand-panel')!,
      state,
      {
        selectedCardUid: this.selectedCardUid,
        activeStepCardUid: stepVisual?.step?.block === 'hand' ? stepVisual.step.sourceId : undefined,
        activeStepText: stepVisual?.step?.block === 'hand' ? formatStepPop(stepVisual.step) : undefined,
        stageDropEl: this.root.querySelector('#stage-dropzone'),
        membersContainerEl: this.root.querySelector('#stage-members'),
      },
      {
        onSelectCard: (uid) => {
          this.selectedCardUid = uid;
          if (uid) sound.play('select');
          this.renderAll();
        },
        onPlayCard: (uid, slot) => {
          this.selectedCardUid = null;
          this.handlePlayCardAttempt(uid, slot);
        },
        onInvalidPlay: (reason) => {
          sound.play('invalid');
          this.showToast(reason, true);
        },
        onPreviewEviction: (preview) => {
          this.evictionPreview = preview;
          renderBackstagePanel(this.root.querySelector('#backstage-panel')!, this.session.state, { evictionPreview: preview }, this.tooltip);
        },
        onDragStateChange: (card) => {
          this.dragCard = card;
          this.syncDropzone(this.session.state);
          this.syncStageMembers(this.session.state);
        },
        tooltip: this.tooltip,
      },
    );

    renderDevPanel(this.root.querySelector('#dev-panel')!, {
      getEngine: () => this.engine,
      getSession: () => this.session,
      runConfig: this.runConfig,
      onSwitchEnemy: (id) => this.startBattle(id, this.preset),
      onForceWin: () => {
        const s = this.session.state;
        s.totalScore = Math.max(s.totalScore, s.targetScore);
        s.phase = 'victory';
        this.renderAll();
      },
      onForceLose: () => {
        this.session.state.phase = 'defeat';
        this.renderAll();
      },
      onStateMutated: (msg) => {
        this.showToast(msg);
        this.renderAll();
      },
    });

    this.renderOverlay(state);
  }

  private syncStageMembers(state: BattleState, stepVisual?: { step?: ScoreStep }): void {
    renderStageMembers(
      this.root.querySelector('#stage-members')!,
      state,
      {
        targetingCard: this.getTargetingCard(state),
        swapOriginSlot: this.swapOriginSlot,
        onToggleSwapOrigin: (slot) => {
          this.swapOriginSlot = slot;
          if (slot !== null) sound.play('select');
          this.renderAll();
        },
        activeStepMemberId: stepVisual?.step?.block === 'members' ? stepVisual.step.sourceId : undefined,
        activeStepText: stepVisual?.step?.block === 'members' ? formatStepPop(stepVisual.step) : undefined,
      },
      {
        onSwap: (a, b) => {
          const res = this.session.swapMembers(a, b);
          if (!res.ok) {
            sound.play('invalid');
            this.showToast(res.reason, true);
            return;
          }
          sound.play('swap');
          this.renderAll();
        },
        onSelectTargetMember: (slot) => {
          if (!this.selectedCardUid) return;
          const uid = this.selectedCardUid;
          this.selectedCardUid = null;
          this.handlePlayCardAttempt(uid, slot);
        },
        tooltip: this.tooltip,
      },
    );
  }

  private getTargetingCard(state: BattleState): CardInstance | null {
    const active = this.dragCard ?? (this.selectedCardUid ? state.hand.find((c) => c.uid === this.selectedCardUid) ?? null : null);
    if (!active) return null;
    return getCardDisplayInfo(state, active).needsMemberTarget ? active : null;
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
    this.renderAll();
  }

  private async runPerformSequence(): Promise<void> {
    if (this.isAnimatingPerform || this.session.state.phase !== 'setup' || this.session.state.pendingChoice) return;
    this.isAnimatingPerform = true;
    this.selectedCardUid = null;
    this.swapOriginSlot = null;
    this.evictionPreview = null;
    this.tooltip.hide();

    await playPerformAnimation(this.session, this.speed, (frame) => this.renderAll(frame));
    this.isAnimatingPerform = false;
    this.renderAll();
  }

  private syncDropzone(state: BattleState): void {
    renderDropzonePrompt(this.root, state, {
      selectedCardUid: this.selectedCardUid,
      dragCard: this.dragCard,
      swapOriginSlot: this.swapOriginSlot,
      isAnimatingPerform: this.isAnimatingPerform,
      onPlaySelectedNoTarget: (uid) => {
        this.selectedCardUid = null;
        this.handlePlayCardAttempt(uid);
      },
    });
  }

  private renderOverlay(state: BattleState): void {
    const overlay = this.root.querySelector<HTMLElement>('#modal-overlay')!;
    renderBattleOverlay(overlay, state, {
      preCostPicker: this.preCostPicker,
      pileView: this.pileView,
      isAnimatingPerform: this.isAnimatingPerform,
      runMode: Boolean(this.runConfig),
      onPickPreCost: (discardUids) => {
        const picker = this.preCostPicker!;
        this.preCostPicker = null;
        this.commitPlayCard(picker.card.uid, { memberSlot: picker.memberSlot, preCostDiscardUids: discardUids });
      },
      onCancelPreCost: () => {
        this.preCostPicker = null;
        this.renderOverlay(this.session.state);
      },
      onResolvePending: (input) => {
        const res = this.session.resolvePendingChoice(input);
        if (!res.ok) this.showToast(res.reason, true);
        else sound.play('play_blue');
        this.renderAll();
      },
      onClosePile: () => {
        this.pileView = null;
        this.renderOverlay(this.session.state);
      },
      onRestart: () => {
        if (this.runConfig && state.phase === 'defeat') {
          this.runConfig.onBattleLose(state.turn, state.totalScore);
          return;
        }
        this.startBattle(this.enemyId, this.preset);
      },
      onNextEnemy: () => {
        if (this.runConfig && state.phase === 'victory') {
          this.runConfig.onBattleWin(state.turn, state.maxTurns, state.totalScore);
          return;
        }
        const idx = PHASE1_ENEMIES.findIndex((e) => e.id === this.enemyId);
        const next = PHASE1_ENEMIES[(idx + 1) % PHASE1_ENEMIES.length]!;
        this.startBattle(next.id, this.preset);
      },
    });
  }
}
