/**
 * 战斗外框与交互子面板渲染辅助（从 battle-view.ts 拆分以释放 350 行红线空间）
 */
import type { BattleSession } from '../game/battle';
import type { BattleState, CardInstance } from '../game/battle-types';
import { type EvictionPreview, getCardDisplayInfo } from '../game/card-preview';
import type { GameEngine } from '../game/engine';
import { renderBackstagePanel } from './backstage-panel';
import {
  renderActionPiles,
  renderBattleRelicBar,
  renderScoreAndEnemy,
  renderStepActionBanner,
  renderTopBar,
} from './battle-hud';
import { getSandboxDeckCardsFromState, renderBattleDevPanel } from './battle-settings';
import type { PileViewKind } from './choice-overlay';
import { evaluateEnemyVisualState } from './four-dim-fx';
import { renderHandPanel } from './hand-panel';
import type {
  BackstageChoiceMode,
  HandChoiceMode,
  InPlaceBannerModel,
  PreCostPickerState,
} from './in-place-choice';
import type { TweenTargets } from './number-tween';
import type { BattleRunConfig } from './run-battle-bridge';
import { openDeckViewerModal } from './run-hud';
import { renderStageMembers } from './stage-members';
import type { TooltipController } from './tooltip';

export interface BattleChromeRenderParams {
  root: HTMLElement;
  state: BattleState;
  engine: GameEngine;
  session: BattleSession;
  runConfig?: BattleRunConfig;
  isAnimatingPerform: boolean;
  isPreCostPicking: boolean;
  previewCard: CardInstance | null;
  onOpenSettings: () => void;
  onOpenPile: (kind: PileViewKind) => void;
  onPerform: () => void;
  onSwitchEnemy: (enemyId: string) => void;
  onRender: () => void;
  onToast: (msg: string) => void;
}

export function renderBattleChrome(p: BattleChromeRenderParams): Omit<TweenTargets, 'memberScores'> {
  const { root, state, runConfig } = p;
  const runState = runConfig?.run.state;

  const wm = root.querySelector<HTMLElement>('#battle-watermark');
  if (wm) {
    wm.textContent = `MYGO!!!!! // ${runState ? `LIVE ${String(runState.floor).padStart(2, '0')}` : 'SANDBOX'}`;
  }

  renderTopBar(root.querySelector('#top-bar')!, {
    act: runState?.act ?? 1,
    floor: runState?.floor ?? 0,
    gold: runState?.gold ?? p.engine.state.gold,
    rehearsalPoints: runState?.rehearsalPoints ?? p.engine.state.rehearsalPoints,
    deckCount: runState ? runState.deck.length : getSandboxDeckCardsFromState(state).length,
    runMode: Boolean(runConfig),
    hasMap: Boolean(runState?.map && runConfig?.onOpenMap),
    onOpenMap: () => runConfig?.onOpenMap?.(),
    onOpenSettings: p.onOpenSettings,
    onOpenDeck: () =>
      runConfig?.onOpenDeck
        ? runConfig.onOpenDeck()
        : openDeckViewerModal(root, getSandboxDeckCardsFromState(p.session.state)),
  });

  renderBattleRelicBar(root.querySelector('#battle-relic-bar')!, state);
  const scoreTargets = renderScoreAndEnemy(
    root.querySelector('#score-banner')!,
    root.querySelector('#enemy-panel')!,
    state,
    undefined,
    p.isAnimatingPerform ? null : p.previewCard,
  );
  renderActionPiles(
    root.querySelector('#draw-pile-slot')!,
    root.querySelector('#action-bar')!,
    state,
    p.isAnimatingPerform || p.isPreCostPicking,
    p.onOpenPile,
    p.onPerform,
  );
  renderBattleDevPanel(root.querySelector('#dev-panel')!, {
    getEngine: () => p.engine,
    getSession: () => p.session,
    runConfig,
    onSwitchEnemy: p.onSwitchEnemy,
    onRender: p.onRender,
    onToast: p.onToast,
  });
  return scoreTargets;
}

export function syncEnemyTraitClass(root: HTMLElement, state: BattleState, card: CardInstance | null): void {
  const ep = root.querySelector<HTMLElement>('#enemy-panel');
  if (ep) ep.classList.toggle('is-trait-active', evaluateEnemyVisualState(state, card).traitActive);
}

export function syncBattleBackstagePanel(
  root: HTMLElement,
  state: BattleState,
  opts: {
    evictionPreview: EvictionPreview | null;
    previewCard: CardInstance | null;
    choiceMode?: BackstageChoiceMode;
    tooltip: TooltipController;
  },
): void {
  renderBackstagePanel(
    root.querySelector('#backstage-panel')!,
    state,
    { evictionPreview: opts.evictionPreview, previewCard: opts.previewCard, choiceMode: opts.choiceMode },
    opts.tooltip,
  );
}

export function syncBattleStagePanel(
  root: HTMLElement,
  state: BattleState,
  opts: {
    previewCard: CardInstance | null;
    preCostPicker: PreCostPickerState | null;
    isAnimatingPerform: boolean;
    swapOriginSlot: number | null;
    openSkillMemberId: string | null;
    onToggleSwapOrigin: (slot: number | null) => void;
    onSwap: (a: number, b: number) => void;
    onSelectTargetMember: (slot: number) => void;
    onToggleSkillDialog: (memberId: string | null) => void;
    tooltip: TooltipController;
  },
): void {
  const active = opts.isAnimatingPerform || opts.preCostPicker ? null : opts.previewCard;
  renderStageMembers(
    root.querySelector('#stage-members')!,
    state,
    {
      targetingCard: active && getCardDisplayInfo(state, active).needsMemberTarget ? active : null,
      lockedTargetSlot: opts.preCostPicker?.memberSlot ?? null,
      interactionDisabled: Boolean(opts.isAnimatingPerform || opts.preCostPicker || state.pendingChoice),
      swapOriginSlot: opts.swapOriginSlot,
      openSkillMemberId: opts.openSkillMemberId,
      onToggleSwapOrigin: opts.onToggleSwapOrigin,
    },
    {
      onSwap: opts.onSwap,
      onSelectTargetMember: opts.onSelectTargetMember,
      onToggleSkillDialog: opts.onToggleSkillDialog,
      tooltip: opts.tooltip,
    },
  );
}

export function syncBattleHandView(
  root: HTMLElement,
  state: BattleState,
  opts: {
    selectedCardUid: string | null;
    choiceMode?: HandChoiceMode;
    tooltip: TooltipController;
    onSelectCard: (uid: string | null) => void;
    onPlayCard: (uid: string, slot?: number) => void;
    onInvalidPlay: (reason: string) => void;
    onPreviewEviction: (preview: EvictionPreview | null) => void;
    onHoverCard: (card: CardInstance | null) => void;
    onDragStateChange: (card: CardInstance | null) => void;
    onPickChoiceCard: (uid: string) => void;
    onCancelSelection: () => void;
  },
): void {
  renderHandPanel(
    root.querySelector('#hand-panel')!,
    state,
    { selectedCardUid: opts.selectedCardUid, choiceMode: opts.choiceMode, membersContainerEl: root.querySelector('#stage-members') },
    {
      onSelectCard: opts.onSelectCard,
      onPlayCard: opts.onPlayCard,
      onInvalidPlay: opts.onInvalidPlay,
      onPreviewEviction: opts.onPreviewEviction,
      onHoverCard: opts.onHoverCard,
      onDragStateChange: opts.onDragStateChange,
      onPickChoiceCard: opts.onPickChoiceCard,
      onCancelSelection: opts.onCancelSelection,
      tooltip: opts.tooltip,
    },
  );
}

export function syncBattleBannerView(
  root: HTMLElement,
  state: BattleState,
  opts: {
    selectedCardUid: string | null;
    dragCard: CardInstance | null;
    swapOriginSlot: number | null;
    inPlaceBanner?: InPlaceBannerModel;
    onPlaySelectedNoTarget: (uid: string) => void;
    onConfirmInPlace: () => void;
    onCancelSelection: () => void;
  },
): void {
  renderStepActionBanner(root.querySelector('#step-action-banner')!, state, opts);
}
