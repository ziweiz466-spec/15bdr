/**
 * V5.0 `?` 突发事件房间视图（覆盖 3 特殊战 + 3 高风险 + 5 奖励/小游戏含痛包 4×4、事件内卡包与角色包）
 */
import { CARD_BY_ID, EVENT_BY_ID, RELIC_BY_ID } from '../content/catalog';
import {
  abandonEventCharPack, applyCraftAtEvent, canPickEventChoice, cashOutFlipMinigame,
  chooseEventOption, clearItabagObstacle, confirmEventPack, decideEventPackCard,
  ensureEventRoom, flipMinigameTile, leaveEventRoom, pickEventCharPackMember,
  placeItabagItem, recycleAllEventPackCards, removeCardAtEvent, resolveRhythmMinigame,
  stopKnobMinigame, turnKnobMinigame, zipItabagAndSettle,
} from '../game/event';
import type { RunController } from '../game/run-state';
import type { EventPayload, RunState } from '../game/run-types';
import { escapeHtml, openRemoveCardModal } from './card-meta';
import { bindCardPackEvents, renderCardPackHtml } from './card-pack-view';
import { bindCharPackEvents, renderCharPackHtml } from './char-pack-view';
import { bindMinigameEvents, renderMinigameHtml } from './event-minigame-view';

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
  onLeave: () => void;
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

  const choicesList = payload.dynamicChoices
    ? payload.dynamicChoices.map((c) => ({
        id: c.id,
        label: c.label,
        resultHint: c.resultHint,
        ok: !c.disabled,
        reason: c.disabledReason,
      }))
    : def.choices.map((c) => {
        const check = canPickEventChoice(state, c);
        return { id: c.id, label: c.label, resultHint: c.resultHint, ok: check.ok, reason: check.reason };
      });

  const choicesHtml = isChoosing
    ? `
      <div class="event-choices" data-testid="event-choices">
        ${choicesList
          .map((choice) => {
            const isBattleAccept = def.kind === 'special_battle' && choice.id.startsWith('accept_');
            const isRisk = choice.resultHint.includes('高风险');
            const toneCls = isBattleAccept ? 'is-special-battle' : isRisk ? 'is-high-risk' : '';
            return `
              <button type="button" class="event-choice-btn ${toneCls} ${choice.ok ? '' : 'is-disabled'}"
                data-choice-id="${escapeHtml(choice.id)}" data-testid="event-choice-${escapeHtml(choice.id)}"
                ${choice.ok ? '' : 'disabled'}>
                <div class="event-choice-main">
                  <strong>${escapeHtml(choice.label)}</strong>
                  <span class="event-choice-hint">${escapeHtml(choice.resultHint)}</span>
                </div>
                ${choice.ok ? `<span class="event-choice-arrow">${isBattleAccept ? '开战 →' : '选择 →'}</span>` : `<span class="event-choice-lock">${escapeHtml(choice.reason ?? '条件不足')}</span>`}
              </button>
            `;
          })
          .join('')}
      </div>
    `
    : '';

  const minigameHtml = isMinigame ? renderMinigameHtml(payload) : '';
  const activeCharPackHtml =
    hasCharPack && payload.activeCharPack
      ? `<section class="event-pack-slot" data-testid="event-active-char-pack">${renderCharPackHtml(payload.activeCharPack, state.members, { testPrefix: 'event-char-pack', pity: state.charPity })}</section>`
      : '';
  const activePackHtml =
    hasPack && payload.activePack
      ? `<section class="event-pack-slot" data-testid="event-active-pack">${renderCardPackHtml(payload.activePack, { testPrefix: 'event-pack' })}</section>`
      : '';

  const pendingRemoveHtml = needsRemove
    ? `
      <div class="event-pending-remove" data-testid="event-pending-remove">
        <div><strong>✂️ 还有 ${payload.pendingRemoveCount} 张卡牌待移除</strong><p>请从主牌组中选择要永久移除的卡牌。</p></div>
        <button type="button" class="shell-btn shell-btn-primary" id="btn-event-open-remove" data-testid="btn-event-open-remove">选择要移除的卡牌</button>
      </div>
    `
    : '';

  const pendingCraftHtml = needsCraft
    ? `
      <div class="event-pending-remove" data-testid="event-pending-craft">
        <div><strong>💎 还有 1 次卡牌工艺附魔待分配</strong><p>请从主牌组中选择 1 张卡牌贴上工艺特效。</p></div>
        <button type="button" class="shell-btn shell-btn-primary" id="btn-event-open-craft" data-testid="btn-event-open-craft">选择卡牌贴工艺</button>
      </div>
    `
    : '';

  const addedCardsHtml = payload.addedCardIds
    .map((id) => {
      const card = CARD_BY_ID.get(id);
      return card ? `<div class="event-loot-chip">🃏 获得卡牌：<strong>${escapeHtml(card.name)}</strong><span>${escapeHtml(card.text)}</span></div>` : '';
    })
    .join('');
  const addedRelicsHtml = payload.addedRelicIds
    .map((id) => {
      const relic = RELIC_BY_ID.get(id);
      return relic ? `<div class="event-loot-chip">🏅 获得遗物：<strong>${escapeHtml(relic.name)}</strong><span>${escapeHtml(relic.text)}</span></div>` : '';
    })
    .join('');

  const resultHtml =
    payload.resultLines.length > 0
      ? `
        <div class="event-result-box" data-testid="event-result">
          <div class="event-result-title">事件记录</div>
          <ul class="event-result-list">${payload.resultLines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>
          ${addedCardsHtml || addedRelicsHtml ? `<div class="event-loot-list">${addedCardsHtml}${addedRelicsHtml}</div>` : ''}
        </div>
      `
      : '';

  const footerTip = payload.resolved
    ? '事件已结算完毕，可以继续巡演路线。'
    : hasCharPack
      ? '请先完成角色招募包的选择或全弃回收。'
      : hasPack
        ? '请先完成通用卡牌包的逐张分配。'
        : needsRemove
          ? '完成删牌后即可离开当前房间。'
          : needsCraft
            ? '完成工艺附魔后即可离开。'
            : '请完成当前事件互动或选择。';

  mount.innerHTML = `
    <section class="event-view" data-testid="event-view" data-event-id="${escapeHtml(def.id)}">
      <header class="event-header">
        <div>
          <div class="event-eyebrow">RANDOM EVENT · 第 ${state.act} 幕突发事件</div>
          <h2 class="event-title">${escapeHtml(def.icon ?? '❓')} ${escapeHtml(def.title)}</h2>
        </div>
        <div class="reward-save-badge">💾 事件状态自动存档</div>
      </header>

      <div class="event-narrative" data-testid="event-narrative"><p>${escapeHtml(def.narrative)}</p></div>

      ${minigameHtml}
      ${choicesHtml}
      ${activeCharPackHtml}
      ${activePackHtml}
      ${pendingRemoveHtml}
      ${pendingCraftHtml}
      ${resultHtml}

      <footer class="event-footer">
        <span class="reward-footer-tip">${footerTip}</span>
        <button type="button" class="shell-btn ${payload.resolved ? 'shell-btn-primary' : 'shell-btn-ghost'}"
          id="btn-event-leave" data-testid="btn-event-leave" ${payload.resolved ? '' : 'disabled'}>
          返回路线图 →
        </button>
      </footer>
    </section>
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

  if (hasPack) {
    const packHost = mount.querySelector<HTMLElement>('[data-testid="event-active-pack"]');
    if (packHost) {
      bindCardPackEvents(packHost, {
        onDecideCard: (i, d) => callbacks.onDecidePackCard?.(i, d),
        onRecycleAll: () => callbacks.onRecycleAllPack?.(),
        onConfirm: () => callbacks.onConfirmPack?.(),
      });
    }
  }
  if (hasCharPack && payload.activeCharPack) {
    const charHost = mount.querySelector<HTMLElement>('[data-testid="event-active-char-pack"]');
    if (charHost) {
      bindCharPackEvents(
        charHost,
        payload.activeCharPack,
        state.members,
        {
          onPickMember: (id, slot) => callbacks.onPickCharPackMember?.(id, slot),
          onAbandonPack: () => callbacks.onAbandonCharPack?.(),
        },
        { testPrefix: 'event-char-pack', pity: state.charPity },
      );
    }
  }

  mount.querySelector('#btn-event-open-remove')?.addEventListener('click', () => {
    openRemoveCardModal(document.body, state.deck, {
      title: `${def.title} · 永久移除 1 张卡牌`,
      subtitle: '被移除的卡牌将在本局余下旅程中永久离开主牌组。',
      actionLabel: '永久移除',
      onPickIndex: (idx) => callbacks.onRemoveCard(idx),
    });
  });
  mount.querySelector('#btn-event-open-craft')?.addEventListener('click', () => {
    openRemoveCardModal(document.body, state.deck, {
      title: `${def.title} · 选择卡牌贴工艺`,
      subtitle: '为选中的卡牌贴上工艺效果，跨战永久生效。',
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

  renderEventView(mount, run.state, payload, {
    onChooseOption: (choiceId) => {
      const res = chooseEventOption(run, choiceId);
      if (!res.ok) { onRoomChange(res.reason ?? '无法选择该事件选项'); return; }
      if (res.enteredBattle) { onRoomChange('⚔ 进入特殊事件挑战战斗！', true); return; }
      onRoomChange(res.payload?.pendingRemoveCount ? '请选择要永久移除的卡牌' : '突发事件已更新，存档已自动落盘', true);
    },
    onRemoveCard: (deckIndex) => {
      const rm = removeCardAtEvent(run, deckIndex);
      if (rm.ok) {
        const card = rm.removedCardId ? CARD_BY_ID.get(rm.removedCardId) : undefined;
        onRoomChange(`已永久移除【${card?.name ?? rm.removedCardId ?? ''}】`, true);
      } else onRoomChange(rm.reason ?? '删牌失败');
    },
    onCraftCard: (deckIndex) => {
      const res = applyCraftAtEvent(run, deckIndex);
      onRoomChange(res.ok ? '工艺贴膜完成！' : (res.reason ?? '贴膜失败'), res.ok);
    },
    onFlipTile: (index) => { const r = flipMinigameTile(run, index); onRoomChange(r.ok ? '翻开了黑胶封套' : (r.reason ?? '无法翻牌'), r.ok); },
    onCashOutFlip: () => { const r = cashOutFlipMinigame(run); onRoomChange(r.ok ? '翻牌寻宝已收手结算' : (r.reason ?? '收手失败'), r.ok); },
    onResolveRhythm: (hits, leaveDirectly) => { const r = resolveRhythmMinigame(run, hits, leaveDirectly); onRoomChange(r.ok ? (leaveDirectly ? '领走车马费离开' : `节拍校准命中 ${hits}/3 拍`) : (r.reason ?? '结算失败'), r.ok); },
    onTurnKnob: () => { const r = turnKnobMinigame(run); onRoomChange(r.ok ? '旋钮档位已切换' : (r.reason ?? '操作失败'), r.ok); },
    onStopKnob: () => { const r = stopKnobMinigame(run); onRoomChange(r.ok ? '已收手离开' : (r.reason ?? '操作失败'), r.ok); },
    onItabagClear: () => { const r = clearItabagObstacle(run); onRoomChange(r.ok ? '清除了 2×2 防震废纸盒！' : (r.reason ?? '清理失败'), r.ok); },
    onItabagPlace: (id, r, c, rot, ov) => {
      const res = placeItabagItem(run, id, r, c, rot, ov);
      onRoomChange(res.ok ? (res.overflowed ? '💥 爆包溢出！拉链崩开，已强制结算剩余战利品' : '周边已装入痛包！') : (res.reason ?? '放置失败'), res.ok);
    },
    onItabagZip: () => { const r = zipItabagAndSettle(run); onRoomChange(r.ok ? '🎒 已拉上拉链撤离并结算全部战利品！' : (r.reason ?? '撤离失败'), r.ok); },
    onDecidePackCard: (slot, dec) => {
      if (decideEventPackCard(run, slot, dec).ok) onRoomChange(dec === 'keep' ? '已标记收入卡组' : '已标记回收换金');
    },
    onRecycleAllPack: () => {
      if (recycleAllEventPackCards(run).ok) onRoomChange('已标记全包回收换金');
    },
    onConfirmPack: () => {
      const res = confirmEventPack(run);
      onRoomChange(res.ok ? `卡包结算完成：收入 ${res.keptCount} 张，回收 +${res.recycledGold} 金` : (res.reason ?? '结算失败'));
    },
    onPickCharPackMember: (id, slot) => {
      const res = pickEventCharPackMember(run, id, slot);
      onRoomChange(res.ok ? (res.summary ?? '招募完成') : (res.reason ?? '招募失败'));
    },
    onAbandonCharPack: () => {
      const res = abandonEventCharPack(run);
      onRoomChange(res.ok ? `已放弃全部候选并回收 +${res.goldGained} 金币` : (res.reason ?? '回收失败'));
    },
    onLeave: () => {
      const res = leaveEventRoom(run);
      if (res.ok) onRoomChange('已返回巡演路线图', true);
      else onRoomChange(res.reason ?? '尚无法离开事件房间');
    },
  });
}
