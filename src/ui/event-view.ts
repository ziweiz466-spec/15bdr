/**
 * `?` 突发事件房间视图（D-025 去模板化重塑：支持翻牌/节奏/旋钮小游戏、连续剧情、MyGO动态分支与工艺贴膜）
 */
import { CARD_BY_ID, EVENT_BY_ID, RELIC_BY_ID } from '../content/catalog';
import {
  applyCraftAtEvent,
  canPickEventChoice,
  cashOutFlipMinigame,
  chooseEventOption,
  ensureEventRoom,
  flipMinigameTile,
  leaveEventRoom,
  removeCardAtEvent,
  resolveRhythmMinigame,
  stopKnobMinigame,
  turnKnobMinigame,
} from '../game/event';
import type { RunController } from '../game/run-state';
import type { EventPayload, RunState } from '../game/run-types';
import { escapeHtml, openRemoveCardModal } from './card-meta';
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
          .map(
            (choice) => `
              <button type="button" class="event-choice-btn ${choice.ok ? '' : 'is-disabled'}"
                data-choice-id="${escapeHtml(choice.id)}" data-testid="event-choice-${escapeHtml(choice.id)}"
                ${choice.ok ? '' : 'disabled'}>
                <div class="event-choice-main">
                  <strong>${escapeHtml(choice.label)}</strong>
                  <span class="event-choice-hint">${escapeHtml(choice.resultHint)}</span>
                </div>
                ${choice.ok ? '<span class="event-choice-arrow">选择 →</span>' : `<span class="event-choice-lock">${escapeHtml(choice.reason ?? '条件不足')}</span>`}
              </button>
            `,
          )
          .join('')}
      </div>
    `
    : '';

  const minigameHtml = isMinigame ? renderMinigameHtml(payload) : '';

  const pendingRemoveHtml = needsRemove
    ? `
      <div class="event-pending-remove" data-testid="event-pending-remove">
        <div>
          <strong>✂️ 还有 ${payload.pendingRemoveCount} 张卡牌待移除</strong>
          <p>请从主牌组中选择要永久移除的卡牌（刷新页面后仍可继续完成）。</p>
        </div>
        <button type="button" class="shell-btn shell-btn-primary" id="btn-event-open-remove" data-testid="btn-event-open-remove">选择要移除的卡牌</button>
      </div>
    `
    : '';

  const pendingCraftHtml = needsCraft
    ? `
      <div class="event-pending-remove" data-testid="event-pending-craft">
        <div>
          <strong>💎 还有 1 次卡牌工艺附魔待分配</strong>
          <p>请从主牌组中选择 1 张卡牌贴上高阶工艺。</p>
        </div>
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
      ${pendingRemoveHtml}
      ${pendingCraftHtml}
      ${resultHtml}

      <footer class="event-footer">
        <span class="reward-footer-tip">
          ${payload.resolved ? '事件已结算完毕，可以继续巡演路线。' : needsRemove ? '完成删牌后即可离开当前房间。' : needsCraft ? '完成工艺附魔后即可离开。' : '请完成当前事件互动或选择。'}
        </span>
        <button type="button" class="shell-btn ${payload.resolved ? 'shell-btn-primary' : 'shell-btn-ghost'}"
          id="btn-event-leave" data-testid="btn-event-leave" ${payload.resolved ? '' : 'disabled'}>
          返回路线图 →
        </button>
      </footer>
    </section>
  `;

  mount.querySelectorAll<HTMLButtonElement>('[data-choice-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const choiceId = btn.dataset.choiceId;
      if (choiceId) callbacks.onChooseOption(choiceId);
    });
  });

  bindMinigameEvents(mount, payload, {
    onFlipTile: callbacks.onFlipTile,
    onCashOutFlip: callbacks.onCashOutFlip,
    onResolveRhythm: callbacks.onResolveRhythm,
    onTurnKnob: callbacks.onTurnKnob,
    onStopKnob: callbacks.onStopKnob,
  });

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
      onRoomChange(res.payload?.pendingRemoveCount ? '请选择要永久移除的卡牌' : '突发事件已结算，存档已自动更新', true);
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
    onFlipTile: (index) => {
      const res = flipMinigameTile(run, index);
      onRoomChange(res.ok ? '翻开了黑胶封套' : (res.reason ?? '无法翻牌'), res.ok);
    },
    onCashOutFlip: () => {
      const res = cashOutFlipMinigame(run);
      onRoomChange(res.ok ? '翻牌赌局已收手结算' : (res.reason ?? '收手失败'), res.ok);
    },
    onResolveRhythm: (hits, leaveDirectly) => {
      const res = resolveRhythmMinigame(run, hits, leaveDirectly);
      onRoomChange(res.ok ? (leaveDirectly ? '领走车马费离开' : `节拍校准命中 ${hits}/3 拍`) : (res.reason ?? '结算失败'), res.ok);
    },
    onTurnKnob: () => {
      const res = turnKnobMinigame(run);
      onRoomChange(res.ok ? '旋钮档位已切换' : (res.reason ?? '操作失败'), res.ok);
    },
    onStopKnob: () => {
      const res = stopKnobMinigame(run);
      onRoomChange(res.ok ? '已收手离开废弃器材室' : (res.reason ?? '操作失败'), res.ok);
    },
    onLeave: () => {
      const res = leaveEventRoom(run);
      if (res.ok) onRoomChange('已返回巡演路线图', true);
      else onRoomChange(res.reason ?? '尚无法离开事件房间');
    },
  });
}
