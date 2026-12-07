/**
 * V5.1 排练室视图（D-033：0 金币纯免费互斥 3 选 1）
 * A【一对一特训】R+ 成员免费 +1 点 / B【曲目精简】免费删 1 牌 / C【工艺精雕】指定牌随机 3 选 1 工艺附魔
 */
import { CARD_BY_ID, getMemberBaseScore, MEMBER_BY_ID } from '../content/catalog';
import type { CardCraftKind } from '../content/types';
import { CARD_CRAFT_META } from '../game/crafts';
import { getMemberMaxStars, getRequiredPointsForNextStar } from '../game/member-roster';
import {
  chooseRehearsalFreeCraftCard,
  chooseRehearsalFreeRemoveCard,
  chooseRehearsalFreeStarPoint,
  ensureRehearsalRoom,
  leaveRehearsalRoom,
  MIN_DECK_SIZE_FOR_REMOVE,
} from '../game/rehearsal';
import type { RunController } from '../game/run-state';
import type { RehearsalPayload, RunMemberState, RunState } from '../game/run-types';
import { renderMemberStarsText } from './battle-art';
import { escapeHtml, openRemoveCardModal } from './card-meta';

export interface RehearsalViewCallbacks {
  onFreeStarPoint: (memberDefId: string) => void;
  onFreeRemoveCard: (deckIndex: number) => void;
  onFreeCraftCard: (deckIndex: number, craft: CardCraftKind) => void;
  onLeave: () => void;
}

function renderMemberTrainRow(member: RunMemberState, done: boolean): string {
  const def = MEMBER_BY_ID.get(member.defId);
  if (!def) return '';
  const isN = def.rarity === 'N';
  const maxStars = getMemberMaxStars(def.rarity);
  const isMax = member.star >= maxStars;
  const need = getRequiredPointsForNextStar(member.star);
  const canPick = !done && !isN && !isMax;
  const curBase = getMemberBaseScore(def, member.star) + (member.permBaseScoreBonus ?? 0);

  return `
    <div class="reh-member-row ${isN || isMax ? 'is-muted' : ''}" data-testid="rehearsal-member-${escapeHtml(def.id)}">
      <div class="reh-member-info">
        <span class="cp-rarity-tag rarity-${def.rarity}" style="position:static">${def.rarity}</span>
        <strong>${escapeHtml(def.name)}</strong>
        <small>${renderMemberStarsText(member.star, def.rarity)} · 基础${curBase} · ${isN ? 'N锁1★' : isMax ? '满星' : `${member.starPoints}/${need}`}</small>
      </div>
      <button type="button" class="shell-btn ${canPick ? 'shell-btn-primary' : 'shell-btn-ghost'} reh-mini-btn"
        data-star-up-member="${escapeHtml(def.id)}" data-testid="btn-star-up-${escapeHtml(def.id)}" ${canPick ? '' : 'disabled'}>
        ${isN ? '不可升星' : isMax ? '已满 3★' : '免费 +1 点'}
      </button>
    </div>
  `;
}

export function renderRehearsalView(
  mount: HTMLElement,
  state: RunState,
  room: RehearsalPayload,
  callbacks: RehearsalViewCallbacks,
): void {
  const orderedMembers = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const done = room.primaryAction !== null;
  const choseStar = room.primaryAction === 'free_star_up';
  const choseRemove = room.primaryAction === 'free_remove_card';
  const choseCraft = room.primaryAction === 'free_craft_card';
  const canRemove = !done && state.deck.length > MIN_DECK_SIZE_FOR_REMOVE;
  const craftChoices = room.craftOptions ?? ['foil', 'holo', 'full_art'];

  mount.innerHTML = `
    <section class="rehearsal-view reh-v51" data-testid="rehearsal-view">
      <header class="rehearsal-header">
        <div>
          <h2 class="rehearsal-title">🎵 排练室 · 免费 3 选 1</h2>
          <p class="rehearsal-subtitle">0 金币专属休整：从「一对一特训」「曲目精简」「工艺精雕」中任选 1 项执行。</p>
        </div>
        <button type="button" class="shell-btn ${done ? 'shell-btn-primary' : 'shell-btn-ghost'}"
          id="btn-rehearsal-leave" data-testid="btn-rehearsal-leave">
          ${done ? '完成排练 → 地图' : '跳过离开 →'}
        </button>
      </header>

      <div class="reh-three-grid" data-testid="rehearsal-primary-grid">
        <article class="rehearsal-action-card ${choseStar ? 'is-chosen' : done ? 'is-dimmed' : ''}" data-testid="rehearsal-opt-star">
          <div class="reh-opt-head">
            <span class="rehearsal-action-icon">⭐</span>
            <div>
              <h3>选项 A · 一对一特训</h3>
              <p>免费为 1 名非 N 成员 +1 排练点（1★→2★ 需 2 点，2★→3★ 需 3 点）</p>
            </div>
          </div>
          <div class="reh-member-list">
            ${orderedMembers.map((m) => renderMemberTrainRow(m, done)).join('')}
          </div>
        </article>

        <article class="rehearsal-action-card ${choseRemove ? 'is-chosen' : done ? 'is-dimmed' : ''}" data-testid="rehearsal-opt-remove">
          <div class="reh-opt-head">
            <span class="rehearsal-action-icon">✂️</span>
            <div>
              <h3>选项 B · 曲目精简</h3>
              <p>免费从牌库中永久移除 1 张卡牌，压缩循环直达核心 Combo。</p>
            </div>
          </div>
          <div class="reh-opt-center">
            <div class="reh-deck-badge">当前主牌组 <strong>${state.deck.length}</strong> 张</div>
            <button type="button" class="shell-btn ${canRemove ? 'shell-btn-primary' : 'shell-btn-ghost'}"
              id="btn-rehearsal-remove" data-testid="btn-rehearsal-remove" ${canRemove ? '' : 'disabled'}>
              ${choseRemove ? `✓ 已移除【${escapeHtml(CARD_BY_ID.get(room.removedCardId ?? '')?.name ?? '卡牌')}】` : '免费选牌移除'}
            </button>
          </div>
        </article>

        <article class="rehearsal-action-card ${choseCraft ? 'is-chosen' : done ? 'is-dimmed' : ''}" data-testid="rehearsal-opt-craft">
          <div class="reh-opt-head">
            <span class="rehearsal-action-icon">💎</span>
            <div>
              <h3>选项 C · 工艺精雕（随机 3 选 1）</h3>
              <p>从下方 3 种高阶演出工艺中任选 1 项，免费附魔到指定卡牌上。</p>
            </div>
          </div>
          <div class="reh-craft-list">
            ${craftChoices
              .map((craft) => {
                const meta = CARD_CRAFT_META[craft];
                const picked = choseCraft && room.craftedKind === craft;
                return `
                  <button type="button" class="reh-craft-btn ${picked ? 'is-picked' : ''}"
                    data-rehearsal-craft="${craft}" data-testid="btn-rehearsal-craft-${craft}" ${done ? 'disabled' : ''}>
                    <strong>${escapeHtml(meta.badge)}</strong>
                    <span>${escapeHtml(meta.desc)}</span>
                  </button>
                `;
              })
              .join('')}
          </div>
        </article>
      </div>
    </section>
  `;

  mount.querySelectorAll<HTMLButtonElement>('[data-star-up-member]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.starUpMember) callbacks.onFreeStarPoint(btn.dataset.starUpMember);
    });
  });

  mount.querySelector('#btn-rehearsal-remove')?.addEventListener('click', () => {
    openRemoveCardModal(mount, state.deck, {
      title: '✂️ 排练室 · 免费曲目精简',
      subtitle: '选择 1 张卡牌永久移出主牌组（0 金币）',
      actionLabel: '免费移除',
      onPickIndex: (idx) => callbacks.onFreeRemoveCard(idx),
    });
  });

  mount.querySelectorAll<HTMLButtonElement>('[data-rehearsal-craft]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const craft = btn.dataset.rehearsalCraft as CardCraftKind | undefined;
      if (!craft) return;
      const meta = CARD_CRAFT_META[craft];
      openRemoveCardModal(mount, state.deck, {
        title: `💎 工艺精雕 · ${meta.badge}`,
        subtitle: `${meta.desc}（0 金币，选择目标卡牌）`,
        actionLabel: `附魔 ${meta.name}`,
        onPickIndex: (idx) => callbacks.onFreeCraftCard(idx, craft),
      });
    });
  });

  mount.querySelector('#btn-rehearsal-leave')?.addEventListener('click', () => callbacks.onLeave());
}

export function mountRehearsalRoom(
  mount: HTMLElement,
  run: RunController,
  onChange: (toastMsg: string, clearRecovered?: boolean) => void,
): void {
  const room = ensureRehearsalRoom(run);
  if (!room) return;

  renderRehearsalView(mount, run.state, room, {
    onFreeStarPoint: (memberDefId) => {
      const res = chooseRehearsalFreeStarPoint(run, memberDefId);
      const name = MEMBER_BY_ID.get(memberDefId)?.name ?? memberDefId;
      onChange(
        res.ok
          ? res.promoted ? `✨ ${name} 免费特训突破至 ${res.newStar}★！` : `${name} 免费特训 +1 排练点`
          : (res.reason ?? '特训失败'),
      );
    },
    onFreeRemoveCard: (deckIndex) => {
      const res = chooseRehearsalFreeRemoveCard(run, deckIndex);
      const name = res.removedCardId ? (CARD_BY_ID.get(res.removedCardId)?.name ?? res.removedCardId) : '卡牌';
      onChange(res.ok ? `免费精简移除【${name}】` : (res.reason ?? '移除失败'));
    },
    onFreeCraftCard: (deckIndex, craft) => {
      const res = chooseRehearsalFreeCraftCard(run, deckIndex, craft);
      const name = res.cardId ? (CARD_BY_ID.get(res.cardId)?.name ?? res.cardId) : '卡牌';
      onChange(res.ok ? `💎 【${name}】获得「${CARD_CRAFT_META[craft].name}」工艺！` : (res.reason ?? '附魔失败'));
    },
    onLeave: () => {
      leaveRehearsalRoom(run);
      onChange('', true);
    },
  });
}
