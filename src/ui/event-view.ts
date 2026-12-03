/**
 * `?` 突发事件房间视图（P2-1g）
 * - 展示事件剧情、选项列表（含前置条件校验提示）、待选删牌弹窗与结算反馈
 * - 全部操作自动落盘房间级存档，支持刷新 SL 无损恢复
 */
import { CARD_BY_ID, EVENT_BY_ID, RELIC_BY_ID } from '../content/catalog';
import {
  canPickEventChoice,
  chooseEventOption,
  ensureEventRoom,
  leaveEventRoom,
  removeCardAtEvent,
} from '../game/event';
import type { RunController } from '../game/run-state';
import type { EventPayload, RunState } from '../game/run-types';
import { escapeHtml, openRemoveCardModal } from './card-meta';

export interface EventViewCallbacks {
  onChooseOption: (choiceId: string) => void;
  onRemoveCard: (deckIndex: number) => void;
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

  const isChoosing = payload.chosenId === null;
  const needsRemove = payload.chosenId !== null && payload.pendingRemoveCount > 0;

  const choicesHtml = isChoosing
    ? `
      <div class="event-choices" data-testid="event-choices">
        ${def.choices
          .map((choice) => {
            const check = canPickEventChoice(state, choice);
            return `
              <button
                type="button"
                class="event-choice-btn ${check.ok ? '' : 'is-disabled'}"
                data-choice-id="${escapeHtml(choice.id)}"
                data-testid="event-choice-${escapeHtml(choice.id)}"
                ${check.ok ? '' : 'disabled'}
              >
                <div class="event-choice-main">
                  <strong>${escapeHtml(choice.label)}</strong>
                  <span class="event-choice-hint">${escapeHtml(choice.resultHint)}</span>
                </div>
                ${
                  check.ok
                    ? '<span class="event-choice-arrow">选择 →</span>'
                    : `<span class="event-choice-lock">${escapeHtml(check.reason ?? '条件不足')}</span>`
                }
              </button>
            `;
          })
          .join('')}
      </div>
    `
    : '';

  const pendingRemoveHtml = needsRemove
    ? `
      <div class="event-pending-remove" data-testid="event-pending-remove">
        <div>
          <strong>✂️ 还有 ${payload.pendingRemoveCount} 张卡牌待移除</strong>
          <p>请从主牌组中选择要永久移除的卡牌（刷新页面后仍可继续完成）。</p>
        </div>
        <button type="button" class="shell-btn shell-btn-primary" id="btn-event-open-remove" data-testid="btn-event-open-remove">
          选择要移除的卡牌
        </button>
      </div>
    `
    : '';

  const addedCardsHtml = payload.addedCardIds
    .map((id) => {
      const card = CARD_BY_ID.get(id);
      if (!card) return '';
      return `<div class="event-loot-chip">🃏 获得卡牌：<strong>${escapeHtml(card.name)}</strong><span>${escapeHtml(card.text)}</span></div>`;
    })
    .join('');

  const addedRelicsHtml = payload.addedRelicIds
    .map((id) => {
      const relic = RELIC_BY_ID.get(id);
      if (!relic) return '';
      return `<div class="event-loot-chip">🏅 获得遗物：<strong>${escapeHtml(relic.name)}</strong><span>${escapeHtml(relic.text)}</span></div>`;
    })
    .join('');

  const resultHtml =
    payload.chosenId !== null
      ? `
        <div class="event-result-box" data-testid="event-result">
          <div class="event-result-title">事件结果</div>
          <ul class="event-result-list">
            ${payload.resultLines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}
          </ul>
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

      <div class="event-narrative" data-testid="event-narrative">
        <p>${escapeHtml(def.narrative)}</p>
      </div>

      ${choicesHtml}
      ${pendingRemoveHtml}
      ${resultHtml}

      <footer class="event-footer">
        <span class="reward-footer-tip">
          ${
            isChoosing
              ? '请从上方选择一个应对方式。'
              : needsRemove
                ? '完成删牌后即可离开当前房间。'
                : '事件已结算完毕，可以继续巡演路线。'
          }
        </span>
        <button
          type="button"
          class="shell-btn ${payload.resolved ? 'shell-btn-primary' : 'shell-btn-ghost'}"
          id="btn-event-leave"
          data-testid="btn-event-leave"
          ${payload.resolved ? '' : 'disabled'}
        >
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

  const openRemove = () => {
    openRemoveCardModal(document.body, state.deckCardIds, {
      title: `${def.title} · 永久移除 1 张卡牌`,
      subtitle: '被移除的卡牌将在本局余下旅程中永久离开主牌组。',
      actionLabel: '永久移除',
      onPickIndex: (idx) => callbacks.onRemoveCard(idx),
    });
  };

  mount.querySelector('#btn-event-open-remove')?.addEventListener('click', openRemove);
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
      if (!res.ok) {
        onRoomChange(res.reason ?? '无法选择该事件选项');
        return;
      }
      if (res.payload && res.payload.pendingRemoveCount > 0) {
        onRoomChange('请选择要从主牌组永久移除的卡牌', true);
        const def = EVENT_BY_ID.get(res.payload.eventId);
        openRemoveCardModal(document.body, run.state.deckCardIds, {
          title: `${def?.title ?? '突发事件'} · 永久移除 1 张卡牌`,
          subtitle: '被移除的卡牌将在本局余下旅程中永久离开主牌组。',
          actionLabel: '永久移除',
          onPickIndex: (idx) => {
            const rm = removeCardAtEvent(run, idx);
            if (rm.ok) {
              const card = rm.removedCardId ? CARD_BY_ID.get(rm.removedCardId) : undefined;
              onRoomChange(`已永久移除【${card?.name ?? rm.removedCardId ?? ''}】`, true);
            } else {
              onRoomChange(rm.reason ?? '删牌失败');
            }
          },
        });
        return;
      }
      onRoomChange('突发事件已结算，存档已自动更新', true);
    },
    onRemoveCard: (deckIndex) => {
      const rm = removeCardAtEvent(run, deckIndex);
      if (rm.ok) {
        const card = rm.removedCardId ? CARD_BY_ID.get(rm.removedCardId) : undefined;
        onRoomChange(`已永久移除【${card?.name ?? rm.removedCardId ?? ''}】`, true);
      } else {
        onRoomChange(rm.reason ?? '删牌失败');
      }
    },
    onLeave: () => {
      const res = leaveEventRoom(run);
      if (res.ok) {
        onRoomChange('已返回巡演路线图', true);
      } else {
        onRoomChange(res.reason ?? '尚无法离开事件房间');
      }
    },
  });
}
