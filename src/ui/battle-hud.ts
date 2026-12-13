/**
 * P2-3a 战斗信息架构渲染器（杀戮尖塔式顶栏 / 纯图标遗物栏 / 绝区零进度条+算分板 / 独立敌方框 / 右下LIVE与牌堆 / 分步横幅）
 */
import { BLESSING_BY_ID, buildDeckWithMemberStarters, CARD_BY_ID, PHASE1_MEMBERS, RELIC_BY_ID } from '../content/catalog';
import type { CardDef } from '../content/types';
import type { BattleState, CardInstance } from '../game/battle-types';
import { renderHandLimitsHtml, renderStageRulePillsHtml } from './battle-hud-rules';
import type { EnemyLiveBuffItem } from '../game/enemy-buff-status';
import { getCardDisplayInfo } from '../game/card-preview';
import { isQuestCardInBackstage } from '../game/quest-engine';
import { renderEnemyEmblemSvg } from './battle-art';
import type { PileViewKind } from './choice-overlay';
import { evaluateEnemyVisualState } from './four-dim-fx';
import { evaluateRelicVisualState, getRelicBattleCounter } from './relic-visuals';
import type { InPlaceBannerModel } from './in-place-choice';
import { formatCompactNumber } from './num-format';
import { renderCardBackHtml } from './card-renderer';
import type { TweenTargets } from './number-tween';
import { renderBatteryStaminaHtml } from './roster-modal';
import { renderScoreBannerHtml, type ScoreVisualPatch } from './score-board-dom';
import { escapeHtml } from './tooltip';

export type SpeedMode = 1 | 2 | 5;
export type DeckPreset = 'showcase' | 'starter_lv1' | 'lv3_high';

const SHOWCASE_EXTRA_IDS = [
  'red_brute_force', 'red_mic_grab', 'red_nonsense_lit', 'red_headbang', 'red_full_momentum',
  'blue_bottom_draw', 'blue_beat_fast_forward', 'blue_slacking', 'blue_tank_pressure',
  'yellow_full_mic', 'yellow_crowd_call', 'yellow_deep_breath', 'yellow_max_lights',
];

export function buildPresetDeck(preset: DeckPreset): { deck: CardDef[]; levels: (0 | 1 | 2 | 3)[] } {
  const lv: 1 | 3 = preset === 'lv3_high' ? 3 : 1;
  const levels: (0 | 1 | 2 | 3)[] = [lv, lv, lv, lv, lv];
  const deck = buildDeckWithMemberStarters(PHASE1_MEMBERS.map((def, i) => ({ def, level: levels[i]! })));
  if (preset !== 'starter_lv1') {
    for (const id of SHOWCASE_EXTRA_IDS) {
      const c = CARD_BY_ID.get(id);
      if (c) deck.push(c);
    }
  }
  return { deck, levels };
}

export function buildBattleShellHtml(): string {
  return `
    <div class="battle-stage-viewport">
      <div class="battle-bg-watermark" id="battle-watermark">MYGO!!!!! // LIVE</div>
      <div class="battle-shell">
        <header class="sts-topbar" id="top-bar" data-testid="run-hud"></header>
        <div class="battle-relic-bar" id="battle-relic-bar" data-testid="hud-relics"></div>
        <div id="dev-panel" class="dev-panel hidden"></div>
        <div class="in-place-backdrop hidden" id="in-place-backdrop" data-testid="in-place-backdrop"></div>
        <div class="battle-workspace">
          <aside class="battle-left-col">
            <div class="enemy-heavy-card" id="enemy-panel"></div>
            <div class="left-pile-anchor" id="draw-pile-slot"></div>
          </aside>
          <main class="battle-center-col center-stage-col">
            <div class="meter-and-formula" id="score-banner"></div>
            <section class="members-arch" id="stage-members"></section>
            <div class="step-action-banner hidden" id="step-action-banner"></div>
            <section class="hand-zone" id="hand-panel"></section>
          </main>
          <aside class="battle-right-col">
            <div class="cassette-rack" id="backstage-panel"></div>
            <div class="right-lower-col" id="action-bar"></div>
          </aside>
        </div>
      </div>
      <svg class="battle-aim-svg" id="battle-aim-svg" aria-hidden="true"></svg>
      <div class="modal-overlay hidden" id="modal-overlay"></div>
      <div class="toast-banner hidden" id="toast-banner"></div>
    </div>
  `;
}

export interface TopBarProps {
  act: number;
  floor: number;
  gold: number;
  stamina: number;
  maxStamina: number;
  staminaDraining?: boolean;
  rehearsalPoints: number;
  deckCount: number;
  runMode: boolean;
  hasMap: boolean;
  onOpenMap?: () => void;
  onOpenRoster?: () => void;
  onOpenDeck: () => void;
  onOpenSettings: () => void;
}

export function renderTopBar(bar: HTMLElement, p: TopBarProps): void {
  const floorLabel = p.runMode ? `第 ${p.act} 幕 · ${p.floor}/10` : '试玩沙盒';
  const pts = p.rehearsalPoints ?? 0;
  bar.innerHTML = `
    <div class="sts-left">
      <span class="brand-tag">${p.runMode ? 'LIVE STAGE' : 'SANDBOX'}</span>
      <span class="hud-chip" data-testid="hud-floor">${escapeHtml(floorLabel)}</span>
      ${renderBatteryStaminaHtml(p.stamina, p.maxStamina, { size: 'compact', draining: p.staminaDraining })}
      <span class="hud-chip gold" data-testid="hud-gold">💰 ${formatCompactNumber(p.gold)}</span>
    </div>
    <div class="sts-right">
      <button type="button" class="sts-icon-btn hud-roster-btn ${pts > 0 ? 'has-rehearsal-pts' : ''}" id="btn-hud-roster" data-testid="hud-roster-stars" title="${pts > 0 ? `有 ${pts} 点待分配排练点，点击查看阵容并分配` : '查看当前 5 名成员阵容详情'}">
        <span>★ 阵容</span>${pts > 0 ? `<span class="hud-pts-badge" data-testid="hud-rehearsal-badge">⚡+${pts}</span>` : ''}
      </button>
      ${p.hasMap ? `<button type="button" class="sts-icon-btn" id="btn-hud-map" data-testid="btn-hud-map">🗺 地图</button>` : ''}
      <button type="button" class="sts-icon-btn" id="btn-hud-deck" data-testid="btn-hud-deck">🃏 卡组 (${p.deckCount})</button>
      <button type="button" class="sts-icon-btn" id="btn-battle-settings" data-testid="btn-battle-settings">⚙ 设置</button>
    </div>
  `;
  bar.querySelector('#btn-hud-roster')?.addEventListener('click', () => p.onOpenRoster?.());
  bar.querySelector('#btn-hud-map')?.addEventListener('click', () => p.onOpenMap?.());
  bar.querySelector('#btn-hud-deck')?.addEventListener('click', p.onOpenDeck);
  bar.querySelector('#btn-battle-settings')?.addEventListener('click', p.onOpenSettings);
}

export function renderBattleRelicBar(bar: HTMLElement, state: BattleState, activeRelicId?: string): void {
  const displayIds = state.blessingId ? [state.blessingId, ...state.relicIds] : state.relicIds;
  const relicsHtml =
    displayIds.length === 0
      ? `<span class="relic-empty-chip">暂无遗物</span>`
      : displayIds
          .map((id) => {
            const isBlessing = id === state.blessingId;
            const def = isBlessing ? BLESSING_BY_ID.get(id) : RELIC_BY_ID.get(id);
            const icon = def?.icon ?? '🏅';
            const name = def?.name ?? id;
            const text = def?.text ?? '';
            const rarity = def?.rarity ?? 'common';
            const glow = evaluateRelicVisualState(state, id);
            const counter = getRelicBattleCounter(state, id);
            const triggered = activeRelicId === id ? 'is-triggered' : '';
            const badgeHtml = counter.badge ? `<span class="relic-counter" data-testid="relic-counter">${escapeHtml(counter.badge)}</span>` : '';
            const statusHtml = counter.detail ? `<div style="margin-top:4px;color:#d9f926;font-weight:800;">${escapeHtml(counter.detail)}</div>` : '';
            return `<div class="relic-icon-btn rarity-${rarity} ${isBlessing ? 'is-blessing' : ''} is-${glow} ${triggered}" data-relic-id="${escapeHtml(id)}" data-relic-state="${glow}" aria-label="${escapeHtml(name)}"><span class="relic-dot"></span>${escapeHtml(icon)}${badgeHtml}<div class="relic-tip"><b>${isBlessing ? '启程祝福 · ' : ''}${escapeHtml(name)}</b><br/>${escapeHtml(text)}${statusHtml}</div></div>`;
          })
          .join('');
  const questsHtml = (state.quests ?? [])
    .map((q) => {
      const completedCount = q.completedCount ?? (q.completed ? 1 : 0);
      const pct = Math.min(100, Math.round((q.progress / Math.max(1, q.target)) * 100));
      const inBs = isQuestCardInBackstage(state, q.id);
      const isCompletedOnly = completedCount > 0 && !inBs;
      const offBs = completedCount === 0 && !inBs;
      const statusHint = inBs && completedCount > 0
        ? `已完成 ${completedCount} 次，后台另有同名任务追踪中（达成可叠加）`
        : isCompletedOnly
          ? `已完成 ${completedCount} 次并消耗，本场永久生效`
          : inBs
            ? '后台追踪中，达成后自动消耗'
            : '已离开后台（仅在后台时记录进度，重新进入后台可继续）';
      const progLabel = isCompletedOnly
        ? completedCount > 1 ? `达成×${completedCount}` : '达成'
        : completedCount > 0 ? `${q.progress}/${q.target} (×${completedCount})` : `${q.progress}/${q.target}`;
      return `
        <div class="quest-hud-pill c-${q.color} ${isCompletedOnly ? 'is-completed' : ''} ${offBs ? 'is-off-backstage' : ''}" data-testid="hud-quest-pill" data-quest-id="${escapeHtml(q.id)}">
          <span class="quest-hud-fill" style="width:${pct}%"></span>
          <span class="quest-hud-label">${isCompletedOnly ? '✓' : offBs ? '↩' : '⚑'} ${escapeHtml(q.name)}</span>
          <b class="quest-hud-prog">${progLabel}</b>
          <div class="relic-tip"><b>【任务】${escapeHtml(q.name)}</b><br/>目标：${escapeHtml(q.goalText)}（${q.progress}/${q.target}）<br/>状态：${escapeHtml(statusHint)}<br/>光环：${escapeHtml(q.rewardText)}</div>
        </div>
      `;
    })
    .join('');
  const stageRulesHtml = renderStageRulePillsHtml(state);
  bar.innerHTML = `${relicsHtml}${questsHtml}${stageRulesHtml}`;
}

function renderEnemyLiveBuffsHtml(items: readonly EnemyLiveBuffItem[]): string {
  if (items.length === 0) return '';
  const rows = items
    .map((item) => {
      const meterHtml = item.progress && item.progress.max > 0
        ? `<div class="eh-buff-meter" aria-hidden="true">${Array.from({ length: item.progress.max }, (_, idx) => `<span class="eh-buff-seg ${idx < item.progress!.current ? 'is-lit' : ''}"></span>`).join('')}</div>`
        : '';
      return `
        <div class="eh-buff-bar tone-${item.tone}" data-buff-id="${escapeHtml(item.id)}" data-buff-tone="${item.tone}"${item.detail ? ` title="${escapeHtml(item.detail)}"` : ''}>
          <div class="eh-buff-row">
            <span class="eh-buff-left">${escapeHtml(item.icon)} ${escapeHtml(item.label)}</span>
            <span class="eh-buff-val">${escapeHtml(item.value)}</span>
          </div>
          ${meterHtml}
        </div>
      `;
    })
    .join('');
  return `<div class="eh-live-buffs" data-testid="enemy-live-buffs">${rows}</div>`;
}

export function renderScoreAndEnemy(
  scoreEl: HTMLElement,
  enemyEl: HTMLElement,
  state: BattleState,
  stepVisual?: ScoreVisualPatch,
  activeCard?: CardInstance | null,
): Omit<TweenTargets, 'memberScores'> {
  const { html, metrics } = renderScoreBannerHtml(state, stepVisual);
  scoreEl.innerHTML = html;

  const tierLabel = state.enemy.tier === 'normal' ? 'NORMAL' : state.enemy.tier === 'elite' ? 'ELITE' : 'BOSS';
  const enemyFx = evaluateEnemyVisualState(state, activeCard);
  enemyEl.classList.toggle('is-trait-active', enemyFx.traitActive);
  enemyEl.classList.toggle('is-enemy-triggered', Boolean(stepVisual?.activeStepEnemy));
  const liveDetails = enemyFx.items
    .map((it) => `<div>• <b>${escapeHtml(it.label)}</b>：${escapeHtml(it.value)}${it.detail ? `（${escapeHtml(it.detail)}）` : ''}</div>`)
    .join('');
  enemyEl.innerHTML = `
    <div class="eh-head">
      <span class="eh-name">${escapeHtml(state.enemy.name)}</span>
      <span class="eh-tier tier-${state.enemy.tier}">${tierLabel}</span>
    </div>
    <div class="eh-portrait-box">${renderEnemyEmblemSvg(state.enemy.tier)}</div>
    ${renderEnemyLiveBuffsHtml(enemyFx.items)}
    <div class="eh-trait-box">
      <div class="eh-trait">⚡ ${escapeHtml(state.enemy.traitTitle || '敌方特质')}</div>
      <p class="eh-trait-desc">${escapeHtml(state.enemy.traitText)}</p>
    </div>
    <div class="eh-target-foot">
      <span>TARGET</span>
      <strong>${formatCompactNumber(state.targetScore)}</strong>
    </div>
    <div class="ep-tip">
      <b>${escapeHtml(state.enemy.traitTitle || '敌人特质')}</b><br/>
      ${escapeHtml(state.enemy.traitText)}
      ${liveDetails ? `<div style="margin-top:6px;padding-top:5px;border-top:1px dashed rgba(255,255,255,0.22);">${liveDetails}</div>` : ''}
    </div>
  `;
  return metrics;
}

export function renderActionPiles(
  drawSlot: HTMLElement,
  actionCol: HTMLElement,
  state: BattleState,
  isBlocked: boolean,
  onOpenPile: (kind: PileViewKind) => void,
  onPerform: () => void,
): void {
  const canPerform = state.phase === 'setup' && !state.pendingChoice && !isBlocked;
  drawSlot.innerHTML = `
    <button type="button" class="draw-deck-btn" data-pile="draw" aria-label="抽牌堆 ${state.drawPile.length} 张">
      ${state.drawPile.length > 1 ? renderCardBackHtml({ extraClasses: ['draw-deck-back-layer'] }) : ''}
      ${renderCardBackHtml({ extraClasses: ['draw-deck-card'] })}
      <span class="draw-deck-meta">
        <span class="draw-deck-label">DRAW</span>
        <b class="draw-deck-count">${state.drawPile.length}</b>
      </span>
    </button>
  `;
  actionCol.innerHTML = `
    <div class="action-limits-row" data-testid="action-limits-row">${renderHandLimitsHtml(state)}</div>
    <button type="button" class="btn-live" id="perform-btn" ${canPerform ? '' : 'disabled'}>▶ LIVE!</button>
    <div class="pile-row-right">
      <button type="button" class="tape-pile" data-pile="discard"><span>DISCARD</span><b>${state.discardPile.length}</b></button>
      <button type="button" class="tape-pile" data-pile="exhaust"><span>EXHAUST</span><b>${state.exhaustPile.length}</b></button>
    </div>
  `;
  drawSlot.querySelector<HTMLButtonElement>('[data-pile]')?.addEventListener('click', () => onOpenPile('draw'));
  actionCol.querySelectorAll<HTMLButtonElement>('[data-pile]').forEach((btn) => {
    btn.addEventListener('click', () => onOpenPile(btn.dataset.pile as PileViewKind));
  });
  actionCol.querySelector('#perform-btn')?.addEventListener('click', onPerform);
}

export function renderStepActionBanner(
  banner: HTMLElement,
  state: BattleState,
  opts: {
    selectedCardUid: string | null;
    dragCard: CardInstance | null;
    swapOriginSlot: number | null;
    inPlaceBanner?: InPlaceBannerModel;
    onPlaySelectedNoTarget: (uid: string) => void;
    onConfirmInPlace?: () => void;
    onCancelSelection: () => void;
  },
): void {
  const backdrop = banner.closest('.battle-shell')?.querySelector<HTMLElement>('#in-place-backdrop');
  if (backdrop) backdrop.classList.toggle('hidden', !opts.inPlaceBanner);

  if (opts.inPlaceBanner) {
    const b = opts.inPlaceBanner;
    banner.classList.remove('hidden');
    banner.innerHTML = `
      <div class="step-banner-main">
        <span class="step-banner-text">${escapeHtml(b.prompt)}</span>
        ${b.warningText ? `<span class="step-banner-warn">⚠ ${escapeHtml(b.warningText)}</span>` : ''}
      </div>
      <div class="step-banner-actions">
        ${
          b.confirmLabel
            ? `<button type="button" class="step-banner-btn confirm" id="step-confirm-btn" data-testid="in-place-confirm" ${b.canConfirm ? '' : 'disabled'}>${escapeHtml(b.confirmLabel)}</button>`
            : ''
        }
        ${
          b.cancellable
            ? `<button type="button" class="step-banner-btn cancel" id="step-cancel-btn" data-testid="step-cancel-btn">✕ 取消打出</button>`
            : ''
        }
      </div>
    `;
    banner.querySelector('#step-confirm-btn')?.addEventListener('click', () => opts.onConfirmInPlace?.());
    banner.querySelector('#step-cancel-btn')?.addEventListener('click', opts.onCancelSelection);
    return;
  }

  const active = opts.dragCard ?? (opts.selectedCardUid ? state.hand.find((c) => c.uid === opts.selectedCardUid) ?? null : null);
  if (active) {
    const info = getCardDisplayInfo(state, active);
    const prompt = opts.dragCard
      ? info.needsMemberTarget
        ? `瞄准【${active.name}】· 指向上方高亮角色松手（右键取消）`
        : `打出【${active.name}】· 在舞台区松手立即打出（右键取消）`
      : info.needsMemberTarget
        ? `已选【${active.name}】· 点击上方高亮角色（右键取消）`
        : `已选【${active.name}】· 再次点击或拖向舞台打出（右键取消）`;
    banner.classList.remove('hidden');
    banner.innerHTML = `
      <span class="step-banner-text">${escapeHtml(prompt)}</span>
      ${!info.needsMemberTarget && !opts.dragCard ? `<button type="button" class="step-banner-btn confirm" id="step-play-btn">立即打出</button>` : ''}
      ${!opts.dragCard ? `<button type="button" class="step-banner-btn cancel" id="step-cancel-btn" data-testid="step-cancel-btn">✕ 取消</button>` : ''}
    `;
    banner.querySelector('#step-play-btn')?.addEventListener('click', () => opts.onPlaySelectedNoTarget(active.uid));
    banner.querySelector('#step-cancel-btn')?.addEventListener('click', opts.onCancelSelection);
    return;
  }

  if (opts.swapOriginSlot !== null) {
    banner.classList.remove('hidden');
    banner.innerHTML = `
      <span class="step-banner-text">换位中：已选 ${opts.swapOriginSlot + 1} 号位 · 请点击目标位置交换（右键取消）</span>
      <button type="button" class="step-banner-btn cancel" id="step-cancel-btn" data-testid="step-cancel-btn">✕ 取消换位</button>
    `;
    banner.querySelector('#step-cancel-btn')?.addEventListener('click', opts.onCancelSelection);
    return;
  }

  banner.classList.add('hidden');
  banner.innerHTML = '';
}
