/**
 * 后台黑塑卡夹挂袋组件（P2-3a：栈顶突出 + 侧耳标 + 悬停联动预览 + 无废话图例）
 */
import { cardMatchesColor, isDestroyedOnBackstageLeave, isStatusCard } from '../game/backstage';
import { getNegativeQuestProgress } from '../game/battle-purple-mechanics';
import type { BattleState, CardInstance } from '../game/battle-types';
import { type EvictionPreview, getBackstageTriggerPreview } from '../game/card-preview';
import { getBackstageCostDelta } from '../game/enemy-traits';
import { getQuestProgressSnapshot } from '../game/quest-engine';
import { hasBlindfoldConsoleRelic } from '../game/relic-hooks-v6';
import type { BackstageChoiceMode } from './in-place-choice';
import { buildCardTooltipData } from './glossary';
import { escapeHtml, type TooltipController } from './tooltip';

export interface BackstageRenderOptions {
  evictionPreview: EvictionPreview | null;
  previewCard?: CardInstance | null;
  choiceMode?: BackstageChoiceMode;
  onPickCard?: (uid: string) => void;
  activeStepCardUid?: string;
  activeStepText?: string;
}

function getPocketEarTag(card: CardInstance, state: BattleState): string {
  if (card.negativeQuest) {
    const cur = getNegativeQuestProgress(state, card);
    return `⚑ ${cur}/${card.negativeQuest.target}红`;
  }
  if (card.questId) {
    const q = getQuestProgressSnapshot(state, card.questId, card);
    return q.completed ? '✓ 达成' : `⚑ ${q.progress}/${q.target}`;
  }
  if (typeof card.countdown === 'number') return card.countdown === 0 ? '⏳ 0T激活' : `⏳ ${card.countdown}T`;
  if (card.brewSpec) return (card.brewBonus ?? 0) > 0 ? `✨ +${card.brewBonus}` : '✨ 酝酿';
  if (isStatusCard(card)) return `×${card.stacks}`;
  if (card.counter !== undefined) return `计数 ${card.counter}`;
  if (card.backstageSupport) return '常驻';
  if (card.backstagePerform) return '演出';
  if (isDestroyedOnBackstageLeave(card)) return '销毁';
  return '资源';
}

function computePreviewTargets(
  state: BattleState,
  card: CardInstance | null | undefined,
): { libIndices: Set<number>; showEnterHint: boolean } {
  const libIndices = new Set<number>();
  if (!card) return { libIndices, showEnterHint: false };

  const skipYellow = cardMatchesColor(card.color, 'yellow') && state.turnCounters.nextYellowSkipBackstageCost;
  const costDelta = getBackstageCostDelta(state.enemy);
  let topTargetCount = 0;

  for (const cost of card.costs ?? []) {
    if ((cost.type === 'liberate_backstage' || cost.type === 'consume_backstage') && !skipYellow) {
      topTargetCount += cost.count + costDelta;
    } else if (cost.type === 'retrieve_backstage_top') {
      topTargetCount += cost.count;
    } else if (cost.type === 'liberate_backstage_color' && !skipYellow) {
      let rem = cost.count;
      state.backstage.forEach((b, idx) => {
        if (rem > 0 && b.color === cost.color) {
          libIndices.add(idx);
          rem -= 1;
        }
      });
    }
  }
  for (let i = 0; i < Math.min(topTargetCount, state.backstage.length); i += 1) {
    libIndices.add(i);
  }

  const entersBs = Boolean(
    card.playEffects?.some(
      (e) =>
        e.type === 'put_self_backstage' ||
        e.type === 'add_status_backstage' ||
        e.type === 'put_hand_card_backstage' ||
        e.type === 'bury_hand_card',
    ),
  );
  const showEnterHint = entersBs && (libIndices.size > 0 || state.backstage.length < state.backstageCapacity);
  return { libIndices, showEnterHint };
}

export function buildBackstagePanelHtml(
  state: BattleState,
  opts: BackstageRenderOptions,
): { html: string; isBlindfolded: boolean } {
  const cap = state.backstageCapacity;
  const bs = state.backstage;
  const emptyCount = Math.max(0, cap - bs.length);
  const isBlindfolded = hasBlindfoldConsoleRelic(state.relicIds);
  const evictedUid = isBlindfolded ? undefined : opts.evictionPreview?.evicted.uid;
  const { libIndices, showEnterHint } = isBlindfolded
    ? { libIndices: new Set<number>(), showEnterHint: false }
    : computePreviewTargets(state, opts.previewCard);
  const insertHint = opts.choiceMode?.insertHint;
  const candidateUids = opts.choiceMode?.candidateUids;
  const pickedUids = opts.choiceMode?.pickedUids;

  const slots: string[] = [];
  for (let row = 0; row < cap; row += 1) {
    if (row < emptyCount) {
      const isNextEmpty = row === emptyCount - 1;
      const hintTop = (showEnterHint || insertHint === 'top') && isNextEmpty;
      slots.push(
        `<div class="pocket-slot is-empty ${hintTop ? 'is-enter-hint' : ''}" data-bs-empty="${row}"><div class="pocket-lip"></div></div>`,
      );
      continue;
    }
    const idx = row - emptyCount;
    const card = bs[idx];
    if (!card) continue;

    const trigger = getBackstageTriggerPreview(state, card);
    const isTop = idx === 0;
    const isBottom = idx === bs.length - 1;
    const isLibTarget = libIndices.has(idx);
    const isEvicted = card.uid === evictedUid;
    const isPop = opts.activeStepCardUid === card.uid;
    const isCandidate = Boolean(candidateUids?.has(card.uid));
    const isPicked = Boolean(pickedUids?.has(card.uid));
    if (isBlindfolded) {
      const blindClasses = [
        'pocket-slot',
        'is-filled',
        'is-blind-slot',
        isTop ? 'is-top' : '',
        isCandidate ? 'is-choice-candidate' : '',
        isPicked ? 'is-choice-picked' : '',
      ]
        .filter(Boolean)
        .join(' ');
      const posLabel = isTop ? ' (顶)' : isBottom ? ' (底)' : '';
      const earText = isPicked ? `✓ 已选 #${idx + 1}` : isCandidate ? `盲点 #${idx + 1}` : '???';
      slots.push(`
        <div class="${blindClasses}" data-bs-index="${idx}" data-bs-uid="${escapeHtml(card.uid)}">
          <div class="pocket-card">
            <span class="pocket-stripe"></span>
            <span class="pocket-name">盲槽 #${idx + 1}${posLabel}</span>
            <span class="pocket-ear">${earText}</span>
          </div>
          <div class="pocket-lip"></div>
        </div>
      `);
      continue;
    }

    const isBuryTarget = insertHint === 'bottom' && isBottom;
    const isTopTarget = insertHint === 'top' && isTop && emptyCount === 0;

    const questSnap = card.questId ? getQuestProgressSnapshot(state, card.questId, card) : null;
    const questPct = questSnap ? Math.min(100, Math.round((questSnap.progress / Math.max(1, questSnap.target)) * 100)) : 0;
    const isQuestNear = Boolean(questSnap && !questSnap.completed && questPct >= 75);

    const classes = [
      'pocket-slot',
      'is-filled',
      `c-${card.color}`,
      isTop ? 'is-top' : '',
      trigger.willTrigger ? 'has-condition-glow' : '',
      questSnap ? 'is-quest-slot' : '',
      card.negativeQuest ? 'is-negative-quest' : '',
      isQuestNear ? 'is-quest-near' : '',
      typeof card.countdown === 'number' ? (card.countdown <= 1 ? 'is-countdown-urgent' : 'is-countdown') : '',
      card.brewSpec && (card.brewBonus ?? 0) > 0 ? 'is-brewed' : '',
      isLibTarget ? 'is-lib-target' : '',
      isEvicted ? 'is-evict-warning' : '',
      isPop ? 'is-performing-pop' : '',
      isCandidate ? 'is-choice-candidate' : '',
      isPicked ? 'is-choice-picked' : '',
      isBuryTarget || isTopTarget ? 'is-enter-hint' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const questBarHtml = questSnap
      ? `<span class="pocket-quest-bar" aria-hidden="true"><span class="pocket-quest-fill" style="width:${questPct}%"></span></span>`
      : '';

    slots.push(`
      <div class="${classes}" data-bs-index="${idx}" data-bs-uid="${escapeHtml(card.uid)}"${card.questId ? ` data-quest-id="${escapeHtml(card.questId)}"` : ''}>
        <div class="pocket-card">
          <span class="pocket-stripe"></span>
          <span class="pocket-name">${escapeHtml(card.name)}</span>
          <span class="pocket-ear">${escapeHtml(isPicked ? '✓ 已选' : getPocketEarTag(card, state))}</span>
          ${questBarHtml}
        </div>
        <div class="pocket-lip"></div>
        ${isPop && opts.activeStepText ? `<div class="step-float-pop">${escapeHtml(opts.activeStepText)}</div>` : ''}
      </div>
    `);
  }

  const rackHint = insertHint ? `<span class="rack-hint-pill">${insertHint === 'bottom' ? '▼ 埋入底部' : '▲ 投入顶部'}</span>` : '';
  const html = `
    <div class="rack-head">
      <span class="rack-title">BACKSTAGE</span>
      ${rackHint}
      <span class="rack-cap ${bs.length >= cap ? 'full' : ''}">${bs.length} / ${cap}</span>
    </div>
    <div class="pocket-stack">${slots.join('')}</div>
  `;
  return { html, isBlindfolded };
}

export function renderBackstagePanel(
  container: HTMLElement,
  state: BattleState,
  opts: BackstageRenderOptions,
  tooltip: TooltipController,
): void {
  const bs = state.backstage;
  const candidateUids = opts.choiceMode?.candidateUids;
  const evictedUid = opts.evictionPreview?.evicted.uid;
  const { html, isBlindfolded } = buildBackstagePanelHtml(state, opts);
  container.classList.toggle('is-choice-focus', Boolean(opts.choiceMode));
  container.classList.toggle('is-blindfolded', isBlindfolded);
  container.innerHTML = html;

  container.querySelectorAll<HTMLElement>('.pocket-slot.is-filled').forEach((el) => {
    const uid = el.dataset.bsUid;
    const card = bs.find((c) => c.uid === uid);
    if (!card) return;
    if (!isBlindfolded) {
      const qSnap = card.questId ? getQuestProgressSnapshot(state, card.questId, card) : null;
      const negCur = card.negativeQuest ? getNegativeQuestProgress(state, card) : 0;
      const baseBody = qSnap
        ? `${card.text}\n当前任务进度：${qSnap.progress} / ${qSnap.target}（仅在后台区时记录进度；达成即消耗并可叠加）`
        : card.negativeQuest
          ? `${card.text}\n本回合解咒进度：${negCur} / ${card.negativeQuest.target} 张红牌（达成立即销毁，未达成回合末惩罚）`
          : card.text;
      const bodyText = card.originNote ? `${baseBody}\n${card.originNote}` : baseBody;
      const payload = buildCardTooltipData(state, card, bodyText, {
        eviction: card.uid === evictedUid ? opts.evictionPreview : null,
      });
      el.addEventListener('pointerenter', (e) =>
        tooltip.show(payload, e.clientX, e.clientY, { anchorEl: el, preferSide: 'left', padAnchorX: 12 }),
      );
      el.addEventListener('pointerleave', () => tooltip.hide());
    }
    if (uid && candidateUids?.has(uid)) {
      el.addEventListener('click', () => opts.onPickCard?.(uid));
    }
  });
}
