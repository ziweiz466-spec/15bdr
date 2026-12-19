/**
 * P3-8e 双栏杂志跨页突发事件视图（D-031：左栏氛围视觉+叙事；右栏极简得失选项/小游戏/战利品 + 全局模态开包舞台）
 */
import { CARD_BY_ID, EVENT_BY_ID, RELIC_BY_ID } from '../content/catalog';
import {
  abandonEventCharPack, abandonEventMixedPack, applyCraftAndCopyAtEventRoom, applyCraftAtEvent,
  canPickEventChoice, chooseEventOption, chooseRareCardAtEvent, chooseRelicOptionAtEvent,
  confirmEventMixedPack, confirmEventPack, copyCardAtEventRoom, decideEventPackCard,
  ensureEventRoom, leaveEventRoom, pickEventCharPackMember, recycleAllEventPackCards,
  recycleEventMixedPackSlot, removeCardAtEvent,
} from '../game/event';
import type { RunController } from '../game/run-state';
import type { EventPayload, RunState } from '../game/run-types';
import { escapeHtml } from './card-meta';
import { renderMinigameLauncherHtml } from './event-minigame-view';
import { bindEventPendingActions, renderEventPendingHtml } from './event-pending-view';
import { bindEventChoiceAndLootTooltips, renderEventInlineRefsHtml } from './event-tooltips';
import {
  bindMixedPackStageEvents,
  markMixedPackPendingReveal,
  renderMixedPackStageHtml,
} from './mixed-pack-view';
import { closeMinigameModal, openMinigameModal, syncMinigameModal } from './minigame-modal';
import { playPackTearSfx } from './pack-audio';
import {
  bindCardPackStageEvents,
  bindCharPackStageEvents,
  createRunPackStageInspectActions,
  markPackPendingReveal,
  renderCardPackStageHtml,
  renderCharPackStageHtml,
} from './pack-stage-modal';

export interface EventViewCallbacks {
  onChooseOption: (choiceId: string) => void;
  onRemoveCard: (deckIndex: number) => void;
  onCraftCard: (deckIndex: number) => void;
  onPickCardChoice?: (cardId: string) => void;
  onPickRelicChoice?: (relicId: string) => void;
  onCopyCard?: (deckIndex: number) => void;
  onCraftAndCopyCard?: (deckIndex: number) => void;
  onDecidePackCard?: (slotIndex: number, decision: 'keep' | 'recycle') => void;
  onRecycleAllPack?: () => void;
  onConfirmPack?: () => void;
  onPickCharPackMember?: (memberDefId: string, replaceSlotIndex?: number) => void;
  onAbandonCharPack?: () => void;
  onRecycleMixedPackSlot?: (slotIndex: number) => void;
  onConfirmMixedPack?: (replaceSlotIndex?: number) => void;
  onAbandonMixedPack?: () => void;
  onOpenMinigameModal?: () => void;
  onOpenDeck?: () => void;
  onOpenRoster?: () => void;
  onLeave: () => void;
}

function getEventKindBadge(kind: string | undefined): { label: string; cls: string } {
  if (kind === 'special_battle') return { label: '⚔ 特殊演出挑战', cls: 'is-risk' };
  if (kind === 'dynamic_night_gig' || kind === 'dynamic_member_crisis') return { label: '🎸 成员抉择', cls: 'is-info' };
  if (kind && ['minigame_flip', 'minigame_rhythm', 'minigame_knob', 'minigame_itabag', 'minigame_scratch', 'minigame_roulette'].includes(kind)) {
    return { label: '🎮 互动小游戏', cls: 'is-info' };
  }
  return { label: '❓ 街头奇遇', cls: 'is-acid' };
}

export function renderEventView(
  mount: HTMLElement,
  state: RunState,
  payload: EventPayload,
  callbacks: EventViewCallbacks,
): void {
  const def = EVENT_BY_ID.get(payload.eventId);
  if (!def) {
    mount.innerHTML = '<section class="event-view"><p>未找到突发事件数据。</p></section>';
    return;
  }

  const isMinigame = Boolean(payload.minigame);
  const isChoosing = !isMinigame && payload.chosenId === null;
  const hasPack = Boolean(payload.activePack && !payload.activePack.confirmed);
  const hasCharPack = Boolean(payload.activeCharPack && !payload.activeCharPack.resolved);
  const hasMixedPack = Boolean(payload.activeMixedPack && !payload.activeMixedPack.resolved);
  const kindBadge = getEventKindBadge(def.kind);

  const choicesList = payload.dynamicChoices
    ? payload.dynamicChoices.map((c) => ({
        id: c.id, label: c.label, resultHint: c.resultHint, memberDefId: c.memberDefId, ok: !c.disabled, reason: c.disabledReason,
      }))
    : def.choices.map((c) => {
        const check = canPickEventChoice(state, c);
        return { id: c.id, label: c.label, resultHint: c.resultHint, memberDefId: undefined, ok: check.ok, reason: check.reason };
      });

  const choicesHtml = isChoosing
    ? `<div class="event-choices" data-testid="event-choices">
        ${choicesList
          .map((choice, idx) => {
            const isBattleAccept = def.kind === 'special_battle' && choice.id.startsWith('accept_');
            const isRisk = choice.resultHint.includes('高风险') || choice.resultHint.includes('诅咒') || choice.resultHint.includes('降');
            const tagCls = isBattleAccept || isRisk ? 'is-risk' : choice.resultHint.includes('离开') ? 'is-info' : 'is-gain';
            return `
              <button type="button" class="v2-choice-slip ${isBattleAccept ? 'is-special-battle' : ''} ${choice.ok ? '' : 'is-disabled'}"
                data-choice-id="${escapeHtml(choice.id)}" data-testid="event-choice-${escapeHtml(choice.id)}" ${choice.ok ? '' : 'disabled'}>
                <div class="v2-slip-stub">0${idx + 1}</div>
                <div class="v2-slip-body">
                  <strong class="v2-slip-title">${renderEventInlineRefsHtml(choice.label)}</strong>
                  <span class="d031-tag ${tagCls} event-choice-tag">${renderEventInlineRefsHtml(choice.resultHint)}</span>
                </div>
                ${choice.ok ? `<span class="v2-slip-action">${isBattleAccept ? '开战 →' : '选择 →'}</span>` : `<span class="v2-slip-action is-lock">${escapeHtml(choice.reason ?? '条件不足')}</span>`}
              </button>
            `;
          })
          .join('')}
      </div>`
    : '';

  const minigameHtml = isMinigame ? renderMinigameLauncherHtml(payload) : '';
  const pendingHtml = renderEventPendingHtml(state, payload);

  const lootChipsHtml = [
    ...payload.addedCardIds.map((id) => {
      const card = CARD_BY_ID.get(id);
      return card ? `<div class="event-loot-chip" data-event-card-tip="${escapeHtml(card.id)}">🃏 <strong>${escapeHtml(card.name)}</strong><span>${escapeHtml(card.text)}</span></div>` : '';
    }),
    ...payload.addedRelicIds.map((id) => {
      const relic = RELIC_BY_ID.get(id);
      return relic ? `<div class="event-loot-chip" data-event-relic-tip="${escapeHtml(relic.id)}">🏅 <strong>${escapeHtml(relic.name)}</strong><span>${escapeHtml(relic.text)}</span></div>` : '';
    }),
  ].filter(Boolean).join('');

  const resultHtml =
    payload.resultLines.length > 0
      ? `<div class="event-result-box" data-testid="event-result">
          <ul class="event-result-list">${payload.resultLines.map((line) => `<li>${renderEventInlineRefsHtml(line)}</li>`).join('')}</ul>
          ${lootChipsHtml ? `<div class="event-loot-list">${lootChipsHtml}</div>` : ''}
        </div>`
      : '';

  const stageInspectOpts = { hasDeckAction: Boolean(callbacks.onOpenDeck), hasRosterAction: Boolean(callbacks.onOpenRoster), deckCount: state.deck.length };
  const modalPackHtml = [
    hasMixedPack && payload.activeMixedPack
      ? `<div data-testid="event-active-mixed-pack">${renderMixedPackStageHtml(payload.activeMixedPack, state.members, state.relicIds, { testPrefix: 'event-mixed-pack', pity: state.charPity, ...stageInspectOpts })}</div>`
      : '',
    hasCharPack && payload.activeCharPack
      ? `<div data-testid="event-active-char-pack">${renderCharPackStageHtml(payload.activeCharPack, state.members, { testPrefix: 'event-char-pack', pity: state.charPity, ...stageInspectOpts })}</div>`
      : '',
    hasPack && payload.activePack
      ? `<div data-testid="event-active-pack">${renderCardPackStageHtml(payload.activePack, { testPrefix: 'event-pack', ...stageInspectOpts })}</div>`
      : '',
  ].filter(Boolean).join('');

  mount.innerHTML = `
    <section class="v2-event-stage" data-testid="event-view" data-event-id="${escapeHtml(def.id)}">
      <div class="v2-dossier-shell">
        <svg class="v2-binder-clip-svg" viewBox="0 0 84 74" fill="none" aria-hidden="true"><path d="M27 32 C22 10, 32 4, 42 4 C52 4, 62 10, 57 32" stroke="#09090B" stroke-width="6" stroke-linecap="round"/><path d="M27 32 C22 10, 32 4, 42 4 C52 4, 62 10, 57 32" stroke="#D4D4D8" stroke-width="2.6" stroke-linecap="round"/><path d="M12 36 L18 26 H66 L72 36 L68 68 H16 Z" fill="#1E1F26" stroke="#09090B" stroke-width="3" stroke-linejoin="round"/><path d="M16 36 H68" stroke="rgba(255,255,255,0.22)" stroke-width="2"/><rect x="20" y="60" width="44" height="6" rx="1" fill="#0D0E12"/></svg>

        <aside class="v2-story-mount">
          <div class="v2-story-top-meta">
            <span class="v2-cat-pill ${kindBadge.cls}">${kindBadge.label}</span>
            <span class="v2-case-code">ACT 0${state.act} // F${state.floor}</span>
          </div>
          <div class="v2-polaroid-card">
            <div class="v2-polaroid-photo"><span class="v2-polaroid-icon">${escapeHtml(def.icon ?? '❓')}</span></div>
            <div class="v2-polaroid-chin">
              <h2 class="v2-event-title">${escapeHtml(def.title)}</h2>
              <span class="v2-polaroid-tag">SNAP!</span>
            </div>
          </div>
          <div class="v2-story-desc-box" data-testid="event-narrative"><p>${escapeHtml(def.narrative)}</p></div>
          <div class="v2-story-foot-mark"><span>BACKSTAGE DOSSIER</span><span>CASE // ${escapeHtml(def.id)}</span></div>
        </aside>

        <div class="v2-choices-sheet">
          <span class="v2-crop-mark tr" aria-hidden="true"></span><span class="v2-crop-mark br" aria-hidden="true"></span>
          <div class="v2-sheet-bleed-word" aria-hidden="true">PICK!</div>
          <div class="v2-choices-header">
            <div class="v2-choices-heading"><span class="blk">DECISION</span><span>做出你的抉择</span></div>
            <span class="v2-choices-sub">CHOOSE ONE ↘</span>
          </div>
          <div class="v2-choices-body">${minigameHtml}${choicesHtml}${pendingHtml}${resultHtml}</div>
          <footer class="v2-choices-footer">
            <span class="v2-outcome-hint ${payload.resolved ? 'is-resolved' : ''}">${payload.resolved ? '事件已处理完毕，可以继续前进。' : '从上方撕下一条决定你的应对方式…'}</span>
            <button type="button" class="v2-event-continue-btn ${payload.resolved ? 'is-ready' : ''}" id="btn-event-leave" data-testid="btn-event-leave" ${payload.resolved ? '' : 'disabled'}>继续巡演 →</button>
          </footer>
        </div>
      </div>
    </section>
    ${modalPackHtml}
  `;

  mount.querySelectorAll<HTMLButtonElement>('[data-choice-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.choiceId) callbacks.onChooseOption(btn.dataset.choiceId);
    });
  });

  mount.querySelector('#btn-open-minigame-modal')?.addEventListener('click', () => {
    callbacks.onOpenMinigameModal?.();
  });

  if (hasMixedPack && payload.activeMixedPack) {
    const mixedHost = mount.querySelector<HTMLElement>('[data-testid="event-active-mixed-pack"]');
    if (mixedHost) {
      bindMixedPackStageEvents(mixedHost, payload.activeMixedPack, state.members, {
        onRecycleSlot: (idx) => callbacks.onRecycleMixedPackSlot?.(idx),
        onConfirmPack: (rep) => callbacks.onConfirmMixedPack?.(rep),
        onAbandonPack: () => callbacks.onAbandonMixedPack?.(),
        onOpenDeck: callbacks.onOpenDeck,
        onOpenRoster: callbacks.onOpenRoster,
      }, { testPrefix: 'event-mixed-pack' });
    }
  }
  if (hasPack && payload.activePack) {
    const packHost = mount.querySelector<HTMLElement>('[data-testid="event-active-pack"]');
    if (packHost) {
      bindCardPackStageEvents(packHost, payload.activePack, {
        onDecideCard: (i, d) => callbacks.onDecidePackCard?.(i, d),
        onRecycleAll: () => callbacks.onRecycleAllPack?.(),
        onConfirm: () => callbacks.onConfirmPack?.(),
        onOpenDeck: callbacks.onOpenDeck,
        onOpenRoster: callbacks.onOpenRoster,
      }, { testPrefix: 'event-pack' });
    }
  }
  if (hasCharPack && payload.activeCharPack) {
    const charHost = mount.querySelector<HTMLElement>('[data-testid="event-active-char-pack"]');
    if (charHost) {
      bindCharPackStageEvents(charHost, payload.activeCharPack, state.members, {
        onPickMember: (id, slot) => callbacks.onPickCharPackMember?.(id, slot),
        onAbandonPack: () => callbacks.onAbandonCharPack?.(),
        onOpenDeck: callbacks.onOpenDeck,
        onOpenRoster: callbacks.onOpenRoster,
      }, { testPrefix: 'event-char-pack', pity: state.charPity });
    }
  }

  bindEventPendingActions(mount, def.title, state, payload, callbacks);
  bindEventChoiceAndLootTooltips(mount, def, state, choicesList);
  mount.querySelector('#btn-event-leave')?.addEventListener('click', () => {
    if (payload.resolved) callbacks.onLeave();
  });
}

export function mountEventRoom(
  mount: HTMLElement,
  run: RunController,
  onRoomChange: (msg: string, clearRecovered?: boolean) => void,
): void {
  const payload = ensureEventRoom(run);
  if (!payload) return;
  const inspect = createRunPackStageInspectActions(run, () => onRoomChange(''));

  const notifyPackOpened = () => {
    if (payload.activeMixedPack && !payload.activeMixedPack.resolved) {
      playPackTearSfx(payload.activeMixedPack.tier === 'master' ? 'super' : 'high');
      markMixedPackPendingReveal(payload.activeMixedPack, 'event-mixed-pack');
    }
    if (payload.activePack && !payload.activePack.confirmed) {
      playPackTearSfx(payload.activePack.tier === 'master' ? 'super' : 'high');
      markPackPendingReveal('card', payload.activePack, 'event-pack');
    }
    if (payload.activeCharPack && !payload.activeCharPack.resolved) {
      playPackTearSfx('high');
      markPackPendingReveal('char', payload.activeCharPack, 'event-char-pack');
    }
  };

  renderEventView(mount, run.state, payload, {
    onChooseOption: (choiceId) => {
      const res = chooseEventOption(run, choiceId);
      if (!res.ok) { onRoomChange(res.reason ?? '无法选择'); return; }
      if (res.enteredBattle) { onRoomChange('⚔ 进入特殊演出挑战！', true); return; }
      notifyPackOpened();
      onRoomChange('', true);
    },
    onRemoveCard: (idx) => {
      const rm = removeCardAtEvent(run, idx);
      const card = rm.removedCardId ? CARD_BY_ID.get(rm.removedCardId) : undefined;
      onRoomChange(rm.ok ? `已移除【${card?.name ?? rm.removedCardId ?? ''}】` : (rm.reason ?? '删牌失败'), rm.ok);
    },
    onCraftCard: (idx) => {
      const res = applyCraftAtEvent(run, idx);
      onRoomChange(res.ok ? '工艺贴膜完成！' : (res.reason ?? '贴膜失败'), res.ok);
    },
    onPickCardChoice: (cardId) => {
      const res = chooseRareCardAtEvent(run, cardId);
      const card = CARD_BY_ID.get(cardId);
      onRoomChange(res.ok ? `获得稀有牌【${card?.name ?? cardId}】` : (res.reason ?? '选牌失败'), res.ok);
    },
    onPickRelicChoice: (relicId) => {
      const res = chooseRelicOptionAtEvent(run, relicId);
      const relic = RELIC_BY_ID.get(relicId);
      onRoomChange(res.ok ? `已选择【${relic?.name ?? relicId}】` : (res.reason ?? '选择遗物失败'), res.ok);
    },
    onCopyCard: (idx) => {
      const res = copyCardAtEventRoom(run, idx);
      const card = res.cardId ? CARD_BY_ID.get(res.cardId) : undefined;
      onRoomChange(res.ok ? `已复制【${card?.name ?? res.cardId ?? ''}】` : (res.reason ?? '复制失败'), res.ok);
    },
    onCraftAndCopyCard: (idx) => {
      const res = applyCraftAndCopyAtEventRoom(run, idx);
      const card = res.cardId ? CARD_BY_ID.get(res.cardId) : undefined;
      onRoomChange(res.ok ? `贴膜并复制【${card?.name ?? res.cardId ?? ''}】` : (res.reason ?? '操作失败'), res.ok);
    },
    onDecidePackCard: (s, d) => { if (decideEventPackCard(run, s, d).ok) onRoomChange(''); },
    onRecycleAllPack: () => { if (recycleAllEventPackCards(run).ok) onRoomChange(''); },
    onConfirmPack: () => {
      const res = confirmEventPack(run);
      onRoomChange(res.ok ? `收入 ${res.keptCount} 张牌，回收 +${res.recycledGold} 金` : (res.reason ?? '结算失败'));
    },
    onPickCharPackMember: (id, slot) => {
      const res = pickEventCharPackMember(run, id, slot);
      onRoomChange(res.ok ? (res.summary ?? '招募完成') : (res.reason ?? '招募失败'));
    },
    onAbandonCharPack: () => {
      const res = abandonEventCharPack(run);
      onRoomChange(res.ok ? `已回收 +${res.goldGained} 金` : (res.reason ?? '回收失败'));
    },
    onRecycleMixedPackSlot: (idx) => { const r = recycleEventMixedPackSlot(run, idx); onRoomChange(r.ok ? '' : (r.reason ?? '回收失败')); },
    onConfirmMixedPack: (rep) => {
      const res = confirmEventMixedPack(run, typeof rep === 'number' ? { replaceSlotIndex: rep } : undefined);
      onRoomChange(res.ok ? (res.summary ?? '已收下') : (res.reason ?? '结算失败'));
    },
    onAbandonMixedPack: () => {
      const res = abandonEventMixedPack(run);
      onRoomChange(res.ok ? (res.goldGained > 0 ? `放弃混搭包（+${res.goldGained} 金）` : '已放弃混搭包') : (res.reason ?? '操作失败'));
    },
    onOpenMinigameModal: () => {
      const def = EVENT_BY_ID.get(payload.eventId);
      if (def) openMinigameModal(run, def, payload, onRoomChange, notifyPackOpened);
    },
    onOpenDeck: inspect.onOpenDeck,
    onOpenRoster: inspect.onOpenRoster,
    onLeave: () => {
      closeMinigameModal();
      const res = leaveEventRoom(run);
      onRoomChange(res.ok ? '' : (res.reason ?? '请先完成当前事件'), res.ok);
    },
  });

  const def = EVENT_BY_ID.get(payload.eventId);
  if (def && payload.minigame) {
    syncMinigameModal(run, def, payload, onRoomChange, notifyPackOpened);
  } else {
    closeMinigameModal();
  }
}
