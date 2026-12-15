import { getStageHost } from './stage';
/**
 * P2-3c 音游化 Live 视觉演出层
 * 负责：打牌音游判定光环与字标、演奏 6 轨 EQ 波形条、角色聚光律动、终局判定印章
 */
import type { SpeedMode } from './battle-hud';
import type { CardHitCue, LiveJudgement, LiveMixSnapshot } from './live-rhythm';
import { getFxDuration } from './number-tween';
import { escapeHtml } from './tooltip';

let lastPointerUp: { x: number; y: number; at: number } | null = null;
let pointerBound = false;

function ensurePointerTracker(): void {
  if (pointerBound || typeof window === 'undefined') return;
  pointerBound = true;
  window.addEventListener(
    'pointerup',
    (ev) => {
      lastPointerUp = { x: ev.clientX, y: ev.clientY, at: performance.now() };
    },
    true,
  );
}
ensurePointerTracker();

function getOrCreateFxLayer(): HTMLElement {
  let layer = document.getElementById('battle-fx-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'battle-fx-layer';
    layer.className = 'battle-fx-layer';
    getStageHost().appendChild(layer);
  }
  return layer;
}

/** 仅收起 6 轨 EQ 条与舞台光效（允许终局判定印章自然淡出） */
export function clearLivePerformDock(root?: HTMLElement): void {
  document.getElementById('live-eq-dock')?.remove();
  if (root) {
    root
      .querySelector('.battle-stage-viewport')
      ?.classList.remove(
        'is-live-performing',
        'is-live-climax',
        'is-live-night',
        'is-live-countin',
        'is-solo-dim',
        'is-overkill-neon',
        'fx-hit-stop',
      );
  }
}

/** 清理全部音游临时 DOM（重开战斗时调用） */
export function clearLiveFx(root?: HTMLElement): void {
  clearLivePerformDock(root);
  document.querySelectorAll('.fx-judgement-wrap').forEach((el) => el.remove());
}

/** 操作阶段打牌：音游击打光环 + 菱形波纹 + 星花 + 判定短标 */
export function spawnCardHitFx(
  anchor: { x: number; y: number },
  cue: CardHitCue,
  speed: SpeedMode,
): void {
  const layer = getOrCreateFxLayer();
  const dur = getFxDuration(speed, cue.heavy ? 540 : 420);

  const wrap = document.createElement('div');
  wrap.className = `fx-rhythm-hit is-${cue.kind}${cue.heavy ? ' is-heavy' : ''}`;
  wrap.dataset.testid = 'rhythm-hit-fx';
  wrap.style.left = `${anchor.x}px`;
  wrap.style.top = `${anchor.y}px`;
  wrap.style.setProperty('--hit-accent', cue.accent);
  wrap.style.setProperty('--hit-dur', `${dur}ms`);

  const rings = cue.ringCount === 2
    ? '<span class="fx-rhythm-ring"></span><span class="fx-rhythm-ring is-outer"></span><span class="fx-rhythm-diamond"></span>'
    : '<span class="fx-rhythm-ring"></span><span class="fx-rhythm-diamond"></span>';
  const sparkCount = cue.heavy ? 6 : 4;
  let sparks = '';
  for (let i = 0; i < sparkCount; i += 1) {
    const angle = (360 / sparkCount) * i + 24;
    sparks += `<span class="fx-rhythm-spark" style="--spark-rot:${angle}deg"></span>`;
  }

  wrap.innerHTML = `${rings}${sparks}`;
  layer.appendChild(wrap);
  window.setTimeout(() => wrap.remove(), dur + 120);
}

/** 根据打牌释放落点推算音游光圈坐标（优先：指定目标角色 → 拖拽松手落点 → 卡牌原位/后台入槽） */
export function resolveCardHitAnchor(
  root: HTMLElement,
  opts: { targetSlot?: number; enteredBackstageUid?: string; cardFromRect?: DOMRect },
): { x: number; y: number } {
  if (opts.targetSlot !== undefined) {
    const card = root.querySelector<HTMLElement>(`#stage-members .member-col[data-slot="${opts.targetSlot}"] .album-card`);
    if (card) {
      const r = card.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height * 0.48 };
    }
  }
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  if (lastPointerUp && now - lastPointerUp.at < 450) {
    const handRect = root.querySelector<HTMLElement>('#hand-panel')?.getBoundingClientRect();
    // 拖拽到舞台或后台松手时，直接在松手释放点绽放光圈
    if (!handRect || lastPointerUp.y < handRect.top + 12) {
      return { x: lastPointerUp.x, y: lastPointerUp.y };
    }
  }
  if (opts.enteredBackstageUid) {
    const slot = root.querySelector<HTMLElement>(`#backstage-panel [data-bs-uid="${CSS.escape(opts.enteredBackstageUid)}"]`);
    if (slot) {
      const r = slot.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
  }
  if (opts.cardFromRect) {
    return { x: opts.cardFromRect.left + opts.cardFromRect.width / 2, y: opts.cardFromRect.top + opts.cardFromRect.height * 0.35 };
  }
  return { x: window.innerWidth / 2, y: window.innerHeight * 0.48 };
}

/** 渲染 / 更新演奏期 6 轨 Live EQ 均衡器条（浮于算分板下方，不占版面高度） */
export function syncLiveEqDock(root: HTMLElement, mix: LiveMixSnapshot): void {
  const layer = getOrCreateFxLayer();
  let dock = document.getElementById('live-eq-dock');
  if (!dock) {
    dock = document.createElement('div');
    dock.id = 'live-eq-dock';
    dock.className = 'live-eq-dock';
    dock.dataset.testid = 'live-eq-dock';
    layer.appendChild(dock);
  }

  const banner = root.querySelector<HTMLElement>('.formula-hanging') ?? root.querySelector<HTMLElement>('#score-banner');
  if (banner) {
    const r = banner.getBoundingClientRect();
    dock.style.left = `${r.left + r.width / 2}px`;
    dock.style.top = `${r.bottom + 8}px`;
  }

  dock.innerHTML = `
    <span class="live-eq-badge">ON AIR · ${mix.activeCount}/6</span>
    <div class="live-eq-tracks">
      ${mix.tracks
        .map((t) => {
          const tierDots = t.active ? '●'.repeat(t.tier) : '○';
          const cls = [
            'live-eq-chip',
            t.active ? 'is-active' : 'is-standby',
            `tier-${t.tier}`,
            t.justCutIn ? 'is-cut-in' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return `
            <div class="${cls}" style="--trk-color:${t.color}" data-track-id="${t.trackId}">
              <span class="eq-bars" aria-hidden="true"><i></i><i></i><i></i></span>
              <span class="eq-label">${escapeHtml(t.shortLabel)}</span>
              <span class="eq-dots">${tierDots}</span>
            </div>
          `;
        })
        .join('')}
    </div>
  `;

  const vp = root.querySelector<HTMLElement>('.battle-stage-viewport');
  if (vp) {
    vp.classList.add('is-live-performing');
    vp.classList.toggle('is-live-climax', mix.peakTier === 3 || mix.backstageActive);
  }
}

/** 同步舞台 1→5 号位乐手的音轨激活态、三档律动与切入聚光 */
export function syncStageLiveTracks(root: HTMLElement, mix: LiveMixSnapshot): void {
  for (const t of mix.tracks) {
    if (!t.memberId) continue;
    const col = root.querySelector<HTMLElement>(`#stage-members .member-col[data-member-id="${CSS.escape(t.memberId)}"]`);
    const card = col?.querySelector<HTMLElement>('.album-card');
    if (!card) continue;
    card.classList.toggle('is-track-active', t.active);
    card.classList.remove('is-track-tier-1', 'is-track-tier-2', 'is-track-tier-3', 'is-track-cutin');
    if (t.active) {
      card.classList.add(`is-track-tier-${t.tier}`);
      if (t.justCutIn) {
        card.classList.add('is-track-cutin');
      }
    }
  }
}

/** 终局音游判定印章（位于算分板与舞台之间，1x 定格 950–1100ms） */
export function spawnJudgementStamp(
  root: HTMLElement,
  judgement: LiveJudgement,
  speed: SpeedMode,
  holdMsOverride?: number,
): void {
  const layer = getOrCreateFxLayer();
  layer.querySelectorAll('.fx-judgement-wrap').forEach((el) => el.remove());

  const stage = root.querySelector<HTMLElement>('#stage-members');
  const board = root.querySelector<HTMLElement>('.formula-hanging') ?? root.querySelector<HTMLElement>('#score-banner');
  const stageRect = stage?.getBoundingClientRect();
  const boardRect = board?.getBoundingClientRect();
  const cx = stageRect
    ? stageRect.left + stageRect.width / 2
    : boardRect
      ? boardRect.left + boardRect.width / 2
      : window.innerWidth / 2;
  const cy =
    boardRect && stageRect
      ? Math.round((boardRect.bottom + stageRect.top) / 2)
      : stageRect
        ? Math.round(stageRect.top - 10)
        : Math.round(window.innerHeight * 0.3);
  const holdMs = holdMsOverride ?? getFxDuration(speed, judgement.tierClass === 'all-perfect' ? 1100 : 950);

  const wrap = document.createElement('div');
  wrap.className = `fx-judgement-wrap is-${judgement.tierClass}`;
  wrap.dataset.testid = 'live-judgement-stamp';
  wrap.dataset.rank = judgement.rank;
  wrap.style.left = `${cx}px`;
  wrap.style.top = `${cy}px`;
  wrap.style.setProperty('--judge-dur', `${holdMs}ms`);

  const burstCount = judgement.tierClass === 'all-perfect' ? 14 : judgement.tierClass === 'perfect' ? 10 : 6;
  let particles = '';
  for (let i = 0; i < burstCount; i += 1) {
    const angle = (360 / burstCount) * i;
    const dist = 76 + (i % 3) * 28;
    particles += `<span class="fx-judge-spark" style="--ja:${angle}deg;--jd:${dist}px"></span>`;
  }

  wrap.innerHTML = `
    <div class="fx-judge-beam"></div>
    ${particles}
    <div class="fx-judge-plate">
      <div class="fx-judge-rank">${escapeHtml(judgement.rank)}</div>
      <div class="fx-judge-sub">${escapeHtml(judgement.sublabel)} · ${Math.round(judgement.ratio * 100)}%</div>
    </div>
  `;

  layer.appendChild(wrap);
  window.setTimeout(() => wrap.remove(), holdMs + 160);
}
