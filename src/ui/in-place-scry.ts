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
  if (!cur || cur === 'top') return 'bottom';
  if (cur === 'bottom') return 'discard';
  if (cur === 'discard' && canDestroy) return 'destroy';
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
  const destroyHint = pending.allowDestroyColors?.length ? ' / 销毁(黑/紫)' : '';
  return {
    showBackdrop: true,
    scryChoice: { sourceName: pending.card.name, cards: pending.lookedCards, actions, allowDestroyColors: pending.allowDestroyColors },
    banner: {
      prompt: `【${pending.card.name}】· 预知牌库顶 ${pending.lookedCards.length} 张：点击切换 留顶 / 置底 / 弃置${destroyHint}${tail}`,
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
      const meta = ACTION_META[act];
      const canDestroy = Boolean(scry.allowDestroyColors?.includes(card.color));
      const destroyBtn = canDestroy
        ? `<button type="button" class="scry-btn is-destroy ${act === 'destroy' ? 'is-on' : ''}" data-scry-uid="${escapeHtml(card.uid)}" data-scry-act="destroy">销毁</button>`
        : '';
      const footerHtml = `
        <div class="scry-footer-btns ${canDestroy ? 'has-4' : ''}" role="group" aria-label="${escapeHtml(card.name)} 预知操作">
          <button type="button" class="scry-btn ${act === 'top' ? 'is-on' : ''}" data-scry-uid="${escapeHtml(card.uid)}" data-scry-act="top">留顶</button>
          <button type="button" class="scry-btn ${act === 'bottom' ? 'is-on' : ''}" data-scry-uid="${escapeHtml(card.uid)}" data-scry-act="bottom">置底</button>
          <button type="button" class="scry-btn is-discard ${act === 'discard' ? 'is-on' : ''}" data-scry-uid="${escapeHtml(card.uid)}" data-scry-act="discard">弃置</button>
          ${destroyBtn}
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
  if (pending.kind === 'discard_hand' || pending.kind === 'distracted_discard') return togglePicked(pendingPickedUids, uid, pending.count);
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
  if (
    pending?.kind === 'retrieve_backstage_up_to' &&
    pendingPickedUids.length >= (pending.minCount ?? 0) &&
    pendingPickedUids.length <= pending.maxCount
  ) {
    return { action: 'resolve_pending', input: { kind: 'retrieve_backstage_up_to', retrieveUids: [...pendingPickedUids] } };
  }
  return { action: 'none' };
}
