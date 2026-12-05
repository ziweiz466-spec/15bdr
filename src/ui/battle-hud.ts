/**
 * P2-3a 战斗信息架构渲染器（杀戮尖塔式顶栏 / 纯图标遗物栏 / 绝区零进度条+算分板 / 独立敌方框 / 右下LIVE与牌堆 / 分步横幅）
 */
import { buildDeckWithMemberStarters, CARD_BY_ID, PHASE1_MEMBERS, RELIC_BY_ID } from '../content/catalog';
import type { CardDef } from '../content/types';
import type { BattleState, CardInstance, ScoreStep } from '../game/battle-types';
import { getCardDisplayInfo, getProjectedPerformSummary } from '../game/card-preview';
import { renderEnemyEmblemSvg } from './battle-art';
import type { PileViewKind } from './choice-overlay';
import { evaluateEnemyVisualState, evaluateRelicVisualState } from './four-dim-fx';
import type { InPlaceBannerModel } from './in-place-choice';
import { formatCompactNumber, formatMultiplier } from './num-format';
import type { TweenTargets } from './number-tween';
import { escapeHtml } from './tooltip';

export type SpeedMode = 1 | 2 | 5;
export type DeckPreset = 'showcase' | 'starter_lv1' | 'lv3_high';

const SHOWCASE_EXTRA_IDS = [
  'red_brute_force', 'red_mic_grab', 'red_nonsense_lit', 'red_headbang', 'red_full_momentum',
  'blue_empty_promise', 'blue_backdoor', 'blue_slacking', 'blue_tank_pressure',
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
            <div class="cassette-rack" id="backstage-panel"></div>
            <div id="draw-pile-slot"></div>
          </aside>
          <div class="main-right-area">
            <div class="top-encounter-row">
              <div class="meter-and-formula" id="score-banner"></div>
              <div class="enemy-heavy-card" id="enemy-panel"></div>
            </div>
            <div class="lower-stage-row">
              <main class="center-stage-col">
                <section class="members-arch" id="stage-members"></section>
                <div class="step-action-banner hidden" id="step-action-banner"></div>
                <section class="hand-zone" id="hand-panel"></section>
              </main>
              <aside class="right-lower-col" id="action-bar"></aside>
            </div>
          </div>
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
  rehearsalPoints: number;
  deckCount: number;
  runMode: boolean;
  hasMap: boolean;
  onOpenMap?: () => void;
  onOpenDeck: () => void;
  onOpenSettings: () => void;
}

export function renderTopBar(bar: HTMLElement, p: TopBarProps): void {
  const floorLabel = p.runMode ? `第 ${p.act} 幕 · ${p.floor}/10` : '试玩沙盒';
  bar.innerHTML = `
    <div class="sts-left">
      <span class="brand-tag">${p.runMode ? 'LIVE STAGE' : 'SANDBOX'}</span>
      <span class="hud-chip" data-testid="hud-floor">${escapeHtml(floorLabel)}</span>
      <span class="hud-chip gold" data-testid="hud-gold">💰 ${formatCompactNumber(p.gold)}</span>
      <span class="hud-chip pts" data-testid="hud-rehearsal">★ ${p.rehearsalPoints}</span>
    </div>
    <div class="sts-right">
      ${p.hasMap ? `<button type="button" class="sts-icon-btn" id="btn-hud-map" data-testid="btn-hud-map">🗺 地图</button>` : ''}
      <button type="button" class="sts-icon-btn" id="btn-hud-deck" data-testid="btn-hud-deck">🃏 卡组 (${p.deckCount})</button>
      <button type="button" class="sts-icon-btn" id="btn-battle-settings" data-testid="btn-battle-settings">⚙ 设置</button>
    </div>
  `;
  bar.querySelector('#btn-hud-map')?.addEventListener('click', () => p.onOpenMap?.());
  bar.querySelector('#btn-hud-deck')?.addEventListener('click', p.onOpenDeck);
  bar.querySelector('#btn-battle-settings')?.addEventListener('click', p.onOpenSettings);
}

export function renderBattleRelicBar(bar: HTMLElement, state: BattleState, activeRelicId?: string): void {
  if (state.relicIds.length === 0) {
    bar.innerHTML = `<span class="relic-empty-chip">暂无遗物</span>`;
    return;
  }
  bar.innerHTML = state.relicIds
    .map((id) => {
      const def = RELIC_BY_ID.get(id);
      const icon = def?.icon ?? '🏅';
      const name = def?.name ?? id;
      const text = def?.text ?? '';
      const rarity = def?.rarity ?? 'common';
      const glow = evaluateRelicVisualState(state, id);
      const triggered = activeRelicId === id ? 'is-triggered' : '';
      return `
        <div class="relic-icon-btn rarity-${rarity} is-${glow} ${triggered}" data-relic-id="${escapeHtml(id)}" aria-label="${escapeHtml(name)}">
          <span class="relic-dot"></span>${escapeHtml(icon)}
          <div class="relic-tip"><b>${escapeHtml(name)}</b><br/>${escapeHtml(text)}</div>
        </div>
      `;
    })
    .join('');
}

export function renderScoreAndEnemy(
  scoreEl: HTMLElement,
  enemyEl: HTMLElement,
  state: BattleState,
  stepVisual?: {
    step?: ScoreStep;
    liveScore?: number;
    liveBaseMult?: number;
    liveIndep?: number;
    liveTurnScore?: number;
    liveTotalScore?: number;
    livePreviewTotalScore?: number;
    activeStepEnemy?: boolean;
    boardHeat?: 0 | 1 | 2 | 3 | 4;
    barNeonPulse?: boolean;
  },
  activeCard?: CardInstance | null,
): Omit<TweenTargets, 'memberScores'> {
  const proj = getProjectedPerformSummary(state);
  const target = Math.max(1, state.targetScore);
  const totalScore = stepVisual?.liveTotalScore ?? state.totalScore;
  const fillPct = Math.min(100, Math.round((totalScore / target) * 100));

  const baseVal = stepVisual ? (stepVisual.liveScore ?? 0) : 0;
  const bMult = stepVisual ? (stepVisual.liveBaseMult ?? 1) : 1;
  const iMult = stepVisual ? (stepVisual.liveIndep ?? 1) : 1;
  const turnPreview = stepVisual
    ? (stepVisual.liveTurnScore ?? Math.floor(baseVal * bMult * iMult))
    : 0;
  const combinedMult = stepVisual ? (proj.multLocked ? 1 : bMult * iMult) : 1;
  const previewTotalScore = stepVisual ? (stepVisual.livePreviewTotalScore ?? totalScore) : totalScore;
  const previewPct = Math.min(100, Math.round((previewTotalScore / target) * 100));
  const lethalPreview = Boolean(stepVisual) && previewTotalScore >= target;
  const isTotalStep = stepVisual?.step?.block === 'total';
  const heatCls = stepVisual?.boardHeat ? `is-heat-${stepVisual.boardHeat}` : '';
  const neonBarCls = stepVisual?.barNeonPulse || lethalPreview ? 'is-bar-neon-pulse' : '';

  scoreEl.innerHTML = `
    <div class="zzz-meter-wrap">
      <div class="zzz-meter-head">
        <span class="beat-pill">BEAT ${state.turn} / ${state.maxTurns}</span>
        <div class="pts-badge">
          <small>PTS</small>
          <strong data-num-key="pts">${formatCompactNumber(totalScore)} / ${formatCompactNumber(state.targetScore)}</strong>
        </div>
      </div>
      <div class="zzz-bar-bezel ${lethalPreview ? 'is-lethal-preview' : ''} ${neonBarCls}">
        <div class="zzz-bar-preview" style="width:${previewPct}%"></div>
        <div class="zzz-bar-fill" style="width:${fillPct}%"></div>
        <div class="zzz-bar-ticks"></div>
      </div>
    </div>
    <div class="formula-hanging ${stepVisual ? 'is-animating' : 'is-standby'} ${isTotalStep ? 'is-total-surge' : ''} ${heatCls} ${proj.multLocked ? 'is-mult-locked' : ''}">
      <div class="fc-pill base"><small>基础</small><strong data-num-key="base">${formatCompactNumber(baseVal)}</strong></div>
      <span class="fc-op">×</span>
      <div class="fc-pill mult">
        <small>倍率</small>
        <strong data-num-key="mult">${formatMultiplier(combinedMult)}</strong>
        <div class="mult-tip">基础 ×${bMult.toFixed(2)} · 独立 ×${iMult.toFixed(2)}${proj.multLocked ? ' · 慢热锁×1.0' : ''}</div>
      </div>
      <span class="fc-op">=</span>
      <div class="fc-total"><strong data-num-key="total">${formatCompactNumber(turnPreview)}</strong></div>
      <span class="fc-lock-chip ${proj.multLocked ? '' : 'hidden'}" id="fc-lock-chip">🔒 慢热</span>
    </div>
    <div class="step-ticker-pill ${stepVisual?.step ? '' : 'hidden'}" id="step-ticker-pill">${stepVisual?.step ? escapeHtml(stepVisual.step.note) : ''}</div>
  `;

  const tierLabel = state.enemy.tier === 'normal' ? 'NORMAL' : state.enemy.tier === 'elite' ? 'ELITE' : 'BOSS';
  const enemyFx = evaluateEnemyVisualState(state, activeCard);
  enemyEl.classList.toggle('is-trait-active', enemyFx.traitActive);
  enemyEl.classList.toggle('is-enemy-triggered', Boolean(stepVisual?.activeStepEnemy));
  enemyEl.innerHTML = `
    <div class="eh-head">
      <span class="eh-name">${escapeHtml(state.enemy.name)}</span>
      <span class="eh-tier tier-${state.enemy.tier}">${tierLabel}</span>
    </div>
    <div class="eh-trait">⚡ ${escapeHtml(state.enemy.traitTitle || state.enemy.traitText)}${enemyFx.badge ? `<span class="eh-trait-badge">${escapeHtml(enemyFx.badge)}</span>` : ''}</div>
    <div class="eh-portrait-box">${renderEnemyEmblemSvg(state.enemy.tier)}</div>
    <div class="ep-tip">
      <b>${escapeHtml(state.enemy.traitTitle || '敌人特质')}</b><br/>
      ${escapeHtml(state.enemy.traitText)}
    </div>
  `;
  return { totalScore, targetScore: target, baseVal, combinedMult, turnPreview, fillPct, previewPct };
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
  drawSlot.innerHTML = `<button type="button" class="tape-pile" data-pile="draw"><span>DRAW</span><b>${state.drawPile.length}</b></button>`;
  actionCol.innerHTML = `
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
