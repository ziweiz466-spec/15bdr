/**
 * P3-8e 双栏杂志跨页突发事件视图（D-031：左栏氛围视觉+叙事；右栏极简得失选项/小游戏/战利品 + 全局模态开包舞台）
 */
import { CARD_BY_ID, EVENT_BY_ID, RELIC_BY_ID } from '../content/catalog';
import {
  abandonEventCharPack, abandonEventMixedPack, applyCraftAtEvent, canPickEventChoice, cashOutFlipMinigame,
  chooseEventOption, clearItabagObstacle, confirmEventMixedPack, confirmEventPack, decideEventPackCard,
  ensureEventRoom, flipMinigameTile, leaveEventRoom, pickEventCharPackMember,
  placeItabagItem, recycleAllEventPackCards, recycleEventMixedPackSlot, removeCardAtEvent, resolveRhythmMinigame,
  stopKnobMinigame, turnKnobMinigame, zipItabagAndSettle,
} from '../game/event';
import type { RunController } from '../game/run-state';
import type { EventPayload, RunState } from '../game/run-types';
import { escapeHtml, openRemoveCardModal } from './card-meta';
import { bindMinigameEvents, renderMinigameHtml } from './event-minigame-view';
import {
  bindMixedPackStageEvents,
  markMixedPackPendingReveal,
  renderMixedPackStageHtml,
} from './mixed-pack-view';
import { playPackTearSfx } from './pack-audio';
import {
  bindCardPackStageEvents,
  bindCharPackStageEvents,
  markPackPendingReveal,
  renderCardPackStageHtml,
  renderCharPackStageHtml,
} from './pack-stage-modal';

export interface EventViewCallbacks {
  onChooseOption: (choiceId: string) => void;
  onRemoveCard: (deckIndex: number) => void;
  onCraftCard: (deckIndex: number) => void;
  onFlipTile: (index: number) => void;
  onCashOutFlip: () => void;
  onResolveRhythm: (hits: number, leaveDirectly: boolean) => void;
  onTurnKnob: () => void;
  onStopKnob: () => void;
  onItabagClear?: () => void;
  onItabagPlace?: (itemId: string, row: number, col: number, rotated: boolean, forceOverflow: boolean) => void;
  onItabagZip?: () => void;
  onDecidePackCard?: (slotIndex: number, decision: 'keep' | 'recycle') => void;
  onRecycleAllPack?: () => void;
  onConfirmPack?: () => void;
  onPickCharPackMember?: (memberDefId: string, replaceSlotIndex?: number) => void;
  onAbandonCharPack?: () => void;
  onRecycleMixedPackSlot?: (slotIndex: number) => void;
  onConfirmMixedPack?: (replaceSlotIndex?: number) => void;
  onAbandonMixedPack?: () => void;
  onLeave: () => void;
}

function getEventKindBadge(kind: string | undefined): { label: string; cls: string } {
  if (kind === 'special_battle') return { label: '⚔ 特殊演出挑战', cls: 'is-risk' };
  if (kind === 'minigame_flip' || kind === 'minigame_rhythm' || kind === 'minigame_knob' || kind === 'minigame_itabag') {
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
  const needsRemove = payload.pendingRemoveCount > 0;
  const needsCraft = Boolean(payload.pendingCraftPool && payload.pendingCraftPool.length > 0);
  const hasPack = Boolean(payload.activePack && !payload.activePack.confirmed);
  const hasCharPack = Boolean(payload.activeCharPack && !payload.activeCharPack.resolved);
  const hasMixedPack = Boolean(payload.activeMixedPack && !payload.activeMixedPack.resolved);
  const kindBadge = getEventKindBadge(def.kind);

  const choicesList = payload.dynamicChoices
    ? payload.dynamicChoices.map((c) => ({
        id: c.id, label: c.label, resultHint: c.resultHint, ok: !c.disabled, reason: c.disabledReason,
      }))
    : def.choices.map((c) => {
        const check = canPickEventChoice(state, c);
        return { id: c.id, label: c.label, resultHint: c.resultHint, ok: check.ok, reason: check.reason };
      });

  const choicesHtml = isChoosing
    ? `<div class="event-choices" data-testid="event-choices">
        ${choicesList
          .map((choice) => {
            const isBattleAccept = def.kind === 'special_battle' && choice.id.startsWith('accept_');
            const isRisk = choice.resultHint.includes('高风险') || choice.resultHint.includes('诅咒') || choice.resultHint.includes('降');
            const tagCls = isBattleAccept || isRisk ? 'is-risk' : choice.resultHint.includes('离开') ? 'is-info' : 'is-gain';
            return `
              <button type="button" class="event-choice-btn ${isBattleAccept ? 'is-special-battle' : ''} ${choice.ok ? '' : 'is-disabled'}"
                data-choice-id="${escapeHtml(choice.id)}" data-testid="event-choice-${escapeHtml(choice.id)}" ${choice.ok ? '' : 'disabled'}>
                <div class="event-choice-main">
                  <strong>${escapeHtml(choice.label)}</strong>
                  <span class="d031-tag ${tagCls} event-choice-tag">${escapeHtml(choice.resultHint)}</span>
                </div>
                ${choice.ok ? `<span class="event-choice-arrow">${isBattleAccept ? '开战 →' : '选择 →'}</span>` : `<span class="event-choice-lock">${escapeHtml(choice.reason ?? '条件不足')}</span>`}
              </button>
            `;
          })
          .join('')}
      </div>`
    : '';

  const minigameHtml = isMinigame ? renderMinigameHtml(payload) : '';
  const pendingHtml = [
    needsRemove
      ? `<div class="loot-tape" data-testid="event-pending-remove">
          <div class="loot-tape-left">
            <span class="loot-tape-icon is-dark">✂️</span>
            <div class="loot-tape-text"><span class="loot-tape-title">永久移除 ${payload.pendingRemoveCount} 张卡牌</span><span class="loot-tape-sub">点击打开选牌面板</span></div>
          </div>
          <button type="button" class="shell-btn shell-btn-primary" id="btn-event-open-remove" data-testid="btn-event-open-remove">选牌移除</button>
        </div>`
      : '',
    needsCraft
      ? `<div class="loot-tape" data-testid="event-pending-craft">
          <div class="loot-tape-left">
            <span class="loot-tape-icon">💎</span>
            <div class="loot-tape-text"><span class="loot-tape-title">分配 1 次卡牌工艺贴膜</span><span class="loot-tape-sub">跨战永久生效</span></div>
          </div>
          <button type="button" class="shell-btn shell-btn-primary" id="btn-event-open-craft" data-testid="btn-event-open-craft">选牌贴膜</button>
        </div>`
      : '',
  ].filter(Boolean).join('');

  const lootChipsHtml = [
    ...payload.addedCardIds.map((id) => {
      const card = CARD_BY_ID.get(id);
      return card ? `<div class="event-loot-chip">🃏 <strong>${escapeHtml(card.name)}</strong><span>${escapeHtml(card.text)}</span></div>` : '';
    }),
    ...payload.addedRelicIds.map((id) => {
      const relic = RELIC_BY_ID.get(id);
      return relic ? `<div class="event-loot-chip">🏅 <strong>${escapeHtml(relic.name)}</strong><span>${escapeHtml(relic.text)}</span></div>` : '';
    }),
  ].filter(Boolean).join('');

  const resultHtml =
    payload.resultLines.length > 0
      ? `<div class="event-result-box" data-testid="event-result">
          <ul class="event-result-list">${payload.resultLines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>
          ${lootChipsHtml ? `<div class="event-loot-list">${lootChipsHtml}</div>` : ''}
        </div>`
      : '';

  const modalPackHtml = [
    hasMixedPack && payload.activeMixedPack
      ? `<div data-testid="event-active-mixed-pack">${renderMixedPackStageHtml(payload.activeMixedPack, state.members, state.relicIds, { testPrefix: 'event-mixed-pack', pity: state.charPity })}</div>`
      : '',
    hasCharPack && payload.activeCharPack
      ? `<div data-testid="event-active-char-pack">${renderCharPackStageHtml(payload.activeCharPack, state.members, { testPrefix: 'event-char-pack', pity: state.charPity })}</div>`
      : '',
    hasPack && payload.activePack
      ? `<div data-testid="event-active-pack">${renderCardPackStageHtml(payload.activePack, { testPrefix: 'event-pack' })}</div>`
      : '',
  ].filter(Boolean).join('');

  mount.innerHTML = `
    <section class="event-view event-spread" data-testid="event-view" data-event-id="${escapeHtml(def.id)}">
      <aside class="event-spread-left">
        <div class="event-cover-box">
          <span class="d031-tag ${kindBadge.cls}">${kindBadge.label}</span>
          <div class="event-cover-icon">${escapeHtml(def.icon ?? '❓')}</div>
          <h2 class="event-title">${escapeHtml(def.title)}</h2>
        </div>
        <div class="event-narrative" data-testid="event-narrative"><p>${escapeHtml(def.narrative)}</p></div>
      </aside>

      <div class="event-spread-right">
        <div class="event-right-body">
          ${minigameHtml}
          ${choicesHtml}
          ${pendingHtml}
          ${resultHtml}
        </div>
        <footer class="event-footer">
          <button type="button" class="shell-btn ${payload.resolved ? 'shell-btn-primary' : 'shell-btn-ghost'}"
            id="btn-event-leave" data-testid="btn-event-leave" ${payload.resolved ? '' : 'disabled'}>
            继续巡演 →
          </button>
        </footer>
      </div>
    </section>
    ${modalPackHtml}
  `;

  mount.querySelectorAll<HTMLButtonElement>('[data-choice-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.choiceId) callbacks.onChooseOption(btn.dataset.choiceId);
    });
  });

  bindMinigameEvents(mount, payload, {
    onFlipTile: callbacks.onFlipTile,
    onCashOutFlip: callbacks.onCashOutFlip,
    onResolveRhythm: callbacks.onResolveRhythm,
    onTurnKnob: callbacks.onTurnKnob,
    onStopKnob: callbacks.onStopKnob,
    onItabagClear: callbacks.onItabagClear,
    onItabagPlace: callbacks.onItabagPlace,
    onItabagZip: callbacks.onItabagZip,
  });

  if (hasMixedPack && payload.activeMixedPack) {
    const mixedHost = mount.querySelector<HTMLElement>('[data-testid="event-active-mixed-pack"]');
    if (mixedHost) {
      bindMixedPackStageEvents(mixedHost, payload.activeMixedPack, state.members, {
        onRecycleSlot: (idx) => callbacks.onRecycleMixedPackSlot?.(idx),
        onConfirmPack: (rep) => callbacks.onConfirmMixedPack?.(rep),
        onAbandonPack: () => callbacks.onAbandonMixedPack?.(),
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
      }, { testPrefix: 'event-pack' });
    }
  }
  if (hasCharPack && payload.activeCharPack) {
    const charHost = mount.querySelector<HTMLElement>('[data-testid="event-active-char-pack"]');
    if (charHost) {
      bindCharPackStageEvents(charHost, payload.activeCharPack, state.members, {
        onPickMember: (id, slot) => callbacks.onPickCharPackMember?.(id, slot),
        onAbandonPack: () => callbacks.onAbandonCharPack?.(),
      }, { testPrefix: 'event-char-pack', pity: state.charPity });
    }
  }

  mount.querySelector('#btn-event-open-remove')?.addEventListener('click', () => {
    openRemoveCardModal(document.body, state.deck, {
      title: `${def.title} · 移除 1 张卡牌`,
      subtitle: '永久移出主牌组',
      actionLabel: '永久移除',
      onPickIndex: (idx) => callbacks.onRemoveCard(idx),
    });
  });
  mount.querySelector('#btn-event-open-craft')?.addEventListener('click', () => {
    openRemoveCardModal(document.body, state.deck, {
      title: `${def.title} · 选择卡牌贴工艺`,
      subtitle: '跨战永久生效',
      actionLabel: '贴上工艺',
      onPickIndex: (idx) => callbacks.onCraftCard(idx),
    });
  });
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
    onFlipTile: (i) => { const r = flipMinigameTile(run, i); onRoomChange(r.ok ? '' : (r.reason ?? '无法翻牌'), r.ok); },
    onCashOutFlip: () => { const r = cashOutFlipMinigame(run); notifyPackOpened(); onRoomChange(r.ok ? '寻宝收手结算' : (r.reason ?? '收手失败'), r.ok); },
    onResolveRhythm: (hits, leave) => { const r = resolveRhythmMinigame(run, hits, leave); notifyPackOpened(); onRoomChange(r.ok ? '' : (r.reason ?? '结算失败'), r.ok); },
    onTurnKnob: () => { const r = turnKnobMinigame(run); notifyPackOpened(); onRoomChange(r.ok ? '' : (r.reason ?? '操作失败'), r.ok); },
    onStopKnob: () => { const r = stopKnobMinigame(run); notifyPackOpened(); onRoomChange(r.ok ? '' : (r.reason ?? '操作失败'), r.ok); },
    onItabagClear: () => { const r = clearItabagObstacle(run); onRoomChange(r.ok ? '清除了防震废纸盒' : (r.reason ?? '清理失败'), r.ok); },
    onItabagPlace: (id, r, c, rot, ov) => {
      const res = placeItabagItem(run, id, r, c, rot, ov);
      notifyPackOpened();
      onRoomChange(res.ok ? (res.overflowed ? '💥 爆包溢出！已结算剩余战利品' : '') : (res.reason ?? '放置失败'), res.ok);
    },
    onItabagZip: () => { const r = zipItabagAndSettle(run); notifyPackOpened(); onRoomChange(r.ok ? '🎒 拉链撤离结算！' : (r.reason ?? '撤离失败'), r.ok); },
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
    onLeave: () => {
      const res = leaveEventRoom(run);
      onRoomChange(res.ok ? '' : (res.reason ?? '请先完成当前事件'), res.ok);
    },
  });
}
