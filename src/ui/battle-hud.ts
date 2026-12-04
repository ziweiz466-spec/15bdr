/**
 * 战斗顶部控制栏与计分横幅渲染
 */
import { buildDeckWithMemberStarters, CARD_BY_ID, PHASE1_ENEMIES, PHASE1_MEMBERS } from '../content/catalog';
import type { CardDef } from '../content/types';
import type { BattleState, CardInstance, ScoreStep } from '../game/battle-types';
import { getCardDisplayInfo, getProjectedPerformSummary } from '../game/card-preview';
import { sound } from './audio';
import type { PileViewKind } from './choice-overlay';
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
    <div class="battle-shell">
      <header class="top-bar" id="top-bar"></header>
      <div id="dev-panel" class="dev-panel hidden"></div>
      <main class="battle-grid">
        <section class="stage-column">
          <div class="score-banner" id="score-banner"></div>
          <div class="members-zone">
            <div class="zone-header">
              <h3>舞台角色区（1→5 号位依次结算 · 拖拽或点击可免费换位）</h3>
              <span class="zone-hint" id="member-hint"></span>
            </div>
            <div class="members-grid" id="stage-members"></div>
          </div>
          <div class="stage-dropzone" id="stage-dropzone">
            <span id="dropzone-label">拖拽卡牌到此处打出 · 或点击卡牌后点击目标</span>
          </div>
          <div class="action-bar" id="action-bar"></div>
        </section>
        <aside class="backstage-column" id="backstage-panel"></aside>
      </main>
      <section class="hand-zone" id="hand-panel"></section>
      <div class="modal-overlay hidden" id="modal-overlay"></div>
      <div class="toast-banner hidden" id="toast-banner"></div>
    </div>
  `;
}

export interface TopBarProps {
  seed: string;
  gold: number;
  rehearsalPoints: number;
  enemyId: string;
  preset: DeckPreset;
  speed: SpeedMode;
  turn: number;
  maxTurns: number;
  runMode?: boolean;
  onChangeEnemy: (id: string) => void;
  onChangePreset: (preset: DeckPreset) => void;
  onChangeSpeed: (speed: SpeedMode) => void;
  onToggleMute: () => void;
  onRestart: () => void;
}

export function renderTopBar(bar: HTMLElement, p: TopBarProps): void {
  const enemyOpts = PHASE1_ENEMIES.map(
    (e) =>
      `<option value="${escapeHtml(e.id)}" ${e.id === p.enemyId ? 'selected' : ''}>${escapeHtml(e.name)} (${
        e.tier === 'normal' ? '普通' : e.tier === 'elite' ? '精英' : 'Boss'
      })</option>`,
  ).join('');

  const brandHtml = p.runMode
    ? `<div class="brand"><strong>Live 演出舞台</strong><span class="seed-pill">种子: ${escapeHtml(p.seed)}</span></div>`
    : `
      <div class="brand">
        <strong>15块组乐队</strong>
        <span class="seed-pill">种子: ${escapeHtml(p.seed)}</span>
        <span class="meta-pill">金币 ${p.gold}</span>
        <span class="meta-pill">排练点 ${p.rehearsalPoints}</span>
      </div>
    `;

  const sandboxControls = p.runMode
    ? ''
    : `
      <select class="ctrl-select" id="enemy-picker" title="切换测试敌人">${enemyOpts}</select>
      <select class="ctrl-select" id="preset-picker" title="切换开局配置">
        <option value="showcase" ${p.preset === 'showcase' ? 'selected' : ''}>切片体验 (LV1·26张)</option>
        <option value="starter_lv1" ${p.preset === 'starter_lv1' ? 'selected' : ''}>标准开局 (LV1·14张)</option>
        <option value="lv3_high" ${p.preset === 'lv3_high' ? 'selected' : ''}>LV3 高燃测试 (26张)</option>
      </select>
    `;

  bar.innerHTML = `
    ${brandHtml}
    <div class="top-controls">
      ${sandboxControls}
      <div class="speed-group">
        <button class="btn-chip ${p.speed === 1 ? 'active' : ''}" data-speed="1">1x</button>
        <button class="btn-chip ${p.speed === 2 ? 'active' : ''}" data-speed="2">2x</button>
        <button class="btn-chip ${p.speed === 5 ? 'active' : ''}" data-speed="5">极速</button>
      </div>
      <button class="btn-chip" id="mute-btn">${sound.muted ? '🔇 静音' : '🔊 音效'}</button>
      ${p.runMode ? '' : '<button class="btn-chip" id="restart-btn">重开本场</button>'}
      <span class="turn-pill">回合 ${p.turn} / ${p.maxTurns}</span>
    </div>
  `;

  bar.querySelector<HTMLSelectElement>('#enemy-picker')?.addEventListener('change', (e) => {
    p.onChangeEnemy((e.target as HTMLSelectElement).value);
  });
  bar.querySelector<HTMLSelectElement>('#preset-picker')?.addEventListener('change', (e) => {
    p.onChangePreset((e.target as HTMLSelectElement).value as DeckPreset);
  });
  bar.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((btn) => {
    btn.addEventListener('click', () => p.onChangeSpeed(Number(btn.dataset.speed) as SpeedMode));
  });
  bar.querySelector('#mute-btn')?.addEventListener('click', p.onToggleMute);
  bar.querySelector('#restart-btn')?.addEventListener('click', p.onRestart);
}

export function renderScoreBanner(
  banner: HTMLElement,
  state: BattleState,
  stepVisual?: { step?: ScoreStep; liveScore?: number; liveBaseMult?: number; liveIndep?: number },
): void {
  const proj = getProjectedPerformSummary(state);
  const pct = Math.min(100, Math.round((state.totalScore / Math.max(1, state.targetScore)) * 100));
  const baseVal = stepVisual ? (stepVisual.liveScore ?? 0) : Math.max(0, proj.sumMembers + proj.performFlatBonus - proj.enemyPenalty);
  const bMult = stepVisual ? (stepVisual.liveBaseMult ?? 1) : proj.baseMult;
  const iMult = stepVisual ? (stepVisual.liveIndep ?? 1) : proj.indepMult;
  const turnPreview = stepVisual
    ? stepVisual.step?.block === 'total'
      ? (stepVisual.liveScore ?? 0)
      : Math.floor(baseVal * bMult * iMult)
    : proj.projectedTurnScore;

  banner.innerHTML = `
    <div class="enemy-box">
      <div class="enemy-title">
        <span class="tier-tag tier-${state.enemy.tier}">${state.enemy.tier === 'normal' ? '普通' : state.enemy.tier === 'elite' ? '精英' : 'BOSS'}</span>
        <strong>${escapeHtml(state.enemy.name)}</strong>
        ${state.enemy.traitTitle ? `<span class="trait-tag">特质：${escapeHtml(state.enemy.traitTitle)}</span>` : ''}
      </div>
      <div class="enemy-trait-text">${escapeHtml(state.enemy.traitText)}</div>
    </div>
    <div class="score-progress-box">
      <div class="score-numbers">
        <span>目标进度</span>
        <strong>${state.totalScore} / ${state.targetScore}</strong>
      </div>
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      <div class="formula-row ${stepVisual ? 'is-animating' : ''}">
        <span class="f-label">${stepVisual ? '演奏结算中' : '当前预计演奏'}</span>
        <span class="f-chip score">${baseVal}</span>
        <span>×</span>
        <span class="f-chip base">${bMult.toFixed(2)}</span>
        <span>×</span>
        <span class="f-chip indep">${iMult.toFixed(2)}</span>
        <span>=</span>
        <strong class="f-result">${turnPreview}</strong>
        ${proj.multLocked && !stepVisual ? '<span class="lock-tag">慢热锁×1.0</span>' : ''}
      </div>
      ${stepVisual?.step ? `<div class="step-ticker">${escapeHtml(stepVisual.step.note)}</div>` : ''}
    </div>
  `;
}

export function renderDropzonePrompt(
  root: HTMLElement,
  state: BattleState,
  opts: {
    selectedCardUid: string | null;
    dragCard: CardInstance | null;
    swapOriginSlot: number | null;
    isAnimatingPerform: boolean;
    onPlaySelectedNoTarget: (uid: string) => void;
  },
): void {
  const drop = root.querySelector<HTMLElement>('#stage-dropzone')!;
  const label = root.querySelector<HTMLElement>('#dropzone-label')!;
  const hint = root.querySelector<HTMLElement>('#member-hint')!;
  const selected = opts.selectedCardUid ? state.hand.find((c) => c.uid === opts.selectedCardUid) : null;
  const active = opts.dragCard ?? selected;

  if (active) {
    const info = getCardDisplayInfo(state, active);
    hint.textContent = info.needsMemberTarget ? '请点击或拖到目标角色上' : '';
    label.textContent = info.needsMemberTarget
      ? `已选【${active.name}】：请点击上方合法角色释放`
      : `已选【${active.name}】：点击此处（或再次点击该牌 / 拖至舞台）立即打出`;
    drop.classList.toggle('is-clickable', !info.needsMemberTarget);
  } else {
    hint.textContent = opts.swapOriginSlot !== null ? `已选中 ${opts.swapOriginSlot + 1} 号位，点击另一角色换位` : '';
    label.textContent = '拖拽卡牌到舞台打出 · 悬停可查看词条与满格顶出预警';
    drop.classList.remove('is-clickable');
  }

  drop.onclick = () => {
    if (!selected || opts.isAnimatingPerform) return;
    const info = getCardDisplayInfo(state, selected);
    if (!info.needsMemberTarget) opts.onPlaySelectedNoTarget(selected.uid);
  };
}

export function renderActionBar(
  bar: HTMLElement,
  state: BattleState,
  isAnimatingPerform: boolean,
  onOpenPile: (kind: PileViewKind) => void,
  onPerform: () => void,
): void {
  const canPerform = state.phase === 'setup' && !state.pendingChoice && !isAnimatingPerform;
  bar.innerHTML = `
    <div class="pile-buttons">
      <button class="btn-pile" data-pile="draw">抽牌堆 (${state.drawPile.length})</button>
      <button class="btn-pile" data-pile="discard">弃牌堆 (${state.discardPile.length})</button>
      <button class="btn-pile" data-pile="exhaust">消耗堆 (${state.exhaustPile.length})</button>
    </div>
    <button class="btn-perform" id="perform-btn" ${canPerform ? '' : 'disabled'}>
      ▶ 演奏（结算第 ${state.turn} 回合）
    </button>
  `;
  bar.querySelectorAll<HTMLButtonElement>('[data-pile]').forEach((btn) => {
    btn.addEventListener('click', () => onOpenPile(btn.dataset.pile as PileViewKind));
  });
  bar.querySelector('#perform-btn')?.addEventListener('click', onPerform);
}
