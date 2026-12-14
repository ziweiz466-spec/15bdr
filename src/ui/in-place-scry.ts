/**
 * V6.0 【预知 N】原地交互手牌区渲染器（复用 in-place-choice 遮罩与横幅）
 */
import type { CardColor } from '../content/types';
import type { ResolveChoiceInput } from '../game/battle-interactive';
import type { ScryAction } from '../game/battle-scry';
import type { BattleState, CardInstance, CardPlayTarget, PendingBattleChoice } from '../game/battle-types';
import { bindUnifiedCardTooltips, renderUnifiedCardHtml } from './card-renderer';
import type { InPlaceBannerModel, PreCostPickerState } from './in-place-choice';
import { escapeHtml, type TooltipController } from './tooltip';

export interface ScryChoiceMode {
  sourceName: string;
  cards: CardInstance[];
  actions: Record<string, ScryAction>;
  allowDestroyColors?: CardColor[];
}

const ACTION_META: Record<ScryAction, { badge: string; cls: string }> = {
  top: { badge: '⬆ 留顶', cls: 'is-scry-top' },
  bottom: { badge: '⬇ 置底', cls: 'is-scry-bottom' },
  discard: { badge: '🗑 弃置', cls: 'is-scry-discard' },
  destroy: { badge: '💥 销毁', cls: 'is-scry-destroy' },
};

export function cycleScryAction(cur: ScryAction | undefined, canDestroy = false): ScryAction {
  if (!cur || cur === 'top') return canDestroy ? 'destroy' : 'discard';
  return 'top';
}

export function buildScryInPlaceView(
  pending: Extract<PendingBattleChoice, { kind: 'scry_deck' }>,
  pendingScryActions: Readonly<Record<string, ScryAction>>,
): {
  showBackdrop: true;
  scryChoice: ScryChoiceMode;
  banner: InPlaceBannerModel;
} {
  const actions: Record<string, ScryAction> = {};
  for (const c of pending.lookedCards) {
    actions[c.uid] = pendingScryActions[c.uid] ?? 'top';
  }
  const tail = pending.thenPlayTopDeckFree
    ? '，确认后免费打出牌库顶'
    : pending.drawAfterCount && pending.drawAfterCount > 0
      ? `，确认后抽 ${pending.drawAfterCount} 张牌`
      : '';
  const destroyHint = pending.allowDestroyColors?.length ? '（弃置黑/紫改为销毁并抽1）' : '';
  return {
    showBackdrop: true,
    scryChoice: { sourceName: pending.card.name, cards: pending.lookedCards, actions, allowDestroyColors: pending.allowDestroyColors },
    banner: {
      prompt: `【${pending.card.name}】· 预知牌库顶 ${pending.lookedCards.length} 张：点击切换 留顶 / 弃置${destroyHint}${tail}`,
      confirmLabel: '确认预知',
      canConfirm: true,
      cancellable: false,
    },
  };
}

export function renderScryInPlacePanel(
  container: HTMLElement,
  state: BattleState,
  scry: ScryChoiceMode,
  tooltip: TooltipController,
  onSetScryAction: (uid: string, action: ScryAction) => void,
): void {
  const cardsHtml = scry.cards
    .map((card, i) => {
      const act = scry.actions[card.uid] ?? 'top';
      const canDestroy = Boolean(scry.allowDestroyColors?.includes(card.color));
      const isDiscardSelected = act === 'discard' || act === 'destroy';
      const meta = isDiscardSelected && canDestroy ? ACTION_META.destroy : (act === 'bottom' ? ACTION_META.top : ACTION_META[act]);
      const secondAct: ScryAction = canDestroy ? 'destroy' : 'discard';
      const secondLabel = canDestroy ? '销毁+抽1' : '弃置';
      const footerHtml = `
        <div class="scry-footer-btns" role="group" aria-label="${escapeHtml(card.name)} 预知操作">
          <button type="button" class="scry-btn ${!isDiscardSelected ? 'is-on' : ''}" data-scry-uid="${escapeHtml(card.uid)}" data-scry-act="top">留顶</button>
          <button type="button" class="scry-btn ${canDestroy ? 'is-destroy' : 'is-discard'} ${isDiscardSelected ? 'is-on' : ''}" data-scry-uid="${escapeHtml(card.uid)}" data-scry-act="${secondAct}">${secondLabel}</button>
        </div>
      `;
      return renderUnifiedCardHtml(card, {
        variant: 'hand',
        battleState: state,
        extraClasses: ['is-choice-candidate', 'is-scry-card', meta.cls],
        attrs: { 'data-card-uid': card.uid, 'data-scry-idx': i },
        overlayTopHtml: `<div class="scry-action-badge ${meta.cls}">${meta.badge}</div>`,
        footerHtml,
      });
    })
    .join('');

  container.innerHTML = `<div class="hand-fan scry-fan" data-testid="scry-in-place-panel">${cardsHtml}</div>`;
  bindUnifiedCardTooltips(
    container,
    (el) => scry.cards.find((c) => c.uid === el.dataset.cardUid) ?? null,
    { battleState: state, tooltip },
  );

  container.querySelectorAll<HTMLElement>('.is-scry-card').forEach((cardEl) => {
    const uid = cardEl.dataset.cardUid;
    if (!uid) return;
    cardEl.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-scry-act]');
      tooltip.hide();
      if (btn && btn.dataset.scryAct) {
        e.stopPropagation();
        onSetScryAction(uid, btn.dataset.scryAct as ScryAction);
        return;
      }
      const cardObj = scry.cards.find((c) => c.uid === uid);
      onSetScryAction(uid, cycleScryAction(scry.actions[uid], Boolean(cardObj && scry.allowDestroyColors?.includes(cardObj.color))));
    });
  });
}

export type InPlacePickOutcome =
  | { action: 'none' }
  | { action: 'toggle' }
  | { action: 'commit_play'; cardUid: string; target: CardPlayTarget }
  | { action: 'resolve_pending'; input: ResolveChoiceInput };

function resolvePreDiscardCount(picker: PreCostPickerState): number {
  if (picker.mode !== 'discard' && picker.mode !== 'discard_retain') return 1;
  if (typeof picker.discardCount === 'number' && Number.isFinite(picker.discardCount) && picker.discardCount > 0) {
    return Math.floor(picker.discardCount);
  }
  const fromCosts = (picker.card.costs ?? []).reduce(
    (sum, c) => (c.type === 'discard_other_hand' || c.type === 'discard_other_hand_retain' ? sum + c.count : sum),
    0,
  );
  return Math.max(1, Math.floor(fromCosts || 1));
}

function buildPreCommitTarget(picker: PreCostPickerState, uids: string[]): CardPlayTarget {
  const target: CardPlayTarget = {};
  if (picker.memberSlot !== undefined) target.memberSlot = picker.memberSlot;
  if (picker.mode === 'put_backstage') target.putBackstageHandUid = uids[0];
  else if (picker.mode === 'grant_retain') target.retainHandUid = uids[0];
  else if (picker.mode === 'copy_hand') target.copyHandUid = uids[0];
  else if (picker.mode === 'exhaust_hand') target.exhaustHandUids = uids;
  else target.preCostDiscardUids = uids;
  return target;
}

function togglePicked(list: string[], uid: string, max: number): InPlacePickOutcome {
  const idx = list.indexOf(uid);
  if (idx >= 0) list.splice(idx, 1);
  else if (list.length < max) list.push(uid);
  return { action: 'toggle' };
}

export function stepPickInPlaceCard(
  uid: string,
  preCostPicker: PreCostPickerState | null,
  pending: PendingBattleChoice | undefined,
  pendingPickedUids: string[],
): InPlacePickOutcome {
  if (preCostPicker) {
    if (preCostPicker.mode === 'exhaust_hand') {
      return togglePicked(preCostPicker.pickedUids, uid, Math.max(1, preCostPicker.discardCount));
    }
    const count = resolvePreDiscardCount(preCostPicker);
    if (count === 1) {
      return { action: 'commit_play', cardUid: preCostPicker.card.uid, target: buildPreCommitTarget(preCostPicker, [uid]) };
    }
    return togglePicked(preCostPicker.pickedUids, uid, count);
  }
  if (!pending) return { action: 'none' };
  if (pending.kind === 'bury_hand') return { action: 'resolve_pending', input: { kind: 'bury_hand', buryHandUid: uid } };
  if (pending.kind === 'put_hand_backstage') return { action: 'resolve_pending', input: { kind: 'put_hand_backstage', putBackstageHandUid: uid } };
  if (pending.kind === 'grant_retain_hand') return { action: 'resolve_pending', input: { kind: 'grant_retain_hand', retainHandUid: uid } };
  if (pending.kind === 'copy_hand_card') return { action: 'resolve_pending', input: { kind: 'copy_hand_card', copyHandUid: uid } };
  if (pending.kind === 'pick_backstage_countdown') return { action: 'resolve_pending', input: { kind: 'pick_backstage_countdown', countdownUid: uid } };
  if (pending.kind === 'discard_hand' || pending.kind === 'distracted_discard' || pending.kind === 'hand_overflow_discard') {
    return togglePicked(pendingPickedUids, uid, pending.count);
  }
  if (pending.kind === 'exhaust_hand_up_to' || pending.kind === 'retrieve_backstage_up_to') return togglePicked(pendingPickedUids, uid, pending.maxCount);
  return { action: 'none' };
}

export function stepConfirmInPlace(
  preCostPicker: PreCostPickerState | null,
  pending: PendingBattleChoice | undefined,
  pendingPickedUids: string[],
  pendingScryActions: Readonly<Record<string, ScryAction>> = {},
): InPlacePickOutcome {
  if (preCostPicker) {
    if (preCostPicker.mode === 'exhaust_hand') {
      const maxCan = Math.max(1, preCostPicker.discardCount);
      if (preCostPicker.pickedUids.length > maxCan) return { action: 'none' };
      return { action: 'commit_play', cardUid: preCostPicker.card.uid, target: buildPreCommitTarget(preCostPicker, [...preCostPicker.pickedUids]) };
    }
    const count = resolvePreDiscardCount(preCostPicker);
    if (preCostPicker.pickedUids.length !== count) return { action: 'none' };
    return { action: 'commit_play', cardUid: preCostPicker.card.uid, target: buildPreCommitTarget(preCostPicker, [...preCostPicker.pickedUids]) };
  }
  if (pending?.kind === 'scry_deck') {
    const actions: Record<string, ScryAction> = {};
    for (const c of pending.lookedCards) actions[c.uid] = pendingScryActions[c.uid] ?? 'top';
    return { action: 'resolve_pending', input: { kind: 'scry_deck', actions } };
  }
  if (pending?.kind === 'exhaust_hand_up_to' && pendingPickedUids.length <= pending.maxCount) {
    return { action: 'resolve_pending', input: { kind: 'exhaust_hand_up_to', exhaustHandUids: [...pendingPickedUids] } };
  }
  if (pending?.kind === 'discard_hand' && pendingPickedUids.length === pending.count) {
    return { action: 'resolve_pending', input: { kind: 'discard_hand', discardHandUids: [...pendingPickedUids] } };
  }
  if (pending?.kind === 'distracted_discard' && pendingPickedUids.length === pending.count) {
    return { action: 'resolve_pending', input: { kind: 'distracted_discard', discardHandUids: [...pendingPickedUids] } };
  }
  if (pending?.kind === 'hand_overflow_discard' && pendingPickedUids.length === pending.count) {
    return { action: 'resolve_pending', input: { kind: 'hand_overflow_discard', discardHandUids: [...pendingPickedUids] } };
  }
  if (
    pending?.kind === 'retrieve_backstage_up_to' &&
    pendingPickedUids.length >= (pending.minCount ?? 0) &&
    pendingPickedUids.length <= pending.maxCount
  ) {
    return { action: 'resolve_pending', input: { kind: 'retrieve_backstage_up_to', retrieveUids: [...pendingPickedUids] } };
  }
  return { action: 'none' };
}
