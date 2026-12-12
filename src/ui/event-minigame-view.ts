/**
 * D-025 交互式事件小游戏 UI（翻牌赌局 / 3 拍节奏校准脉冲光标 / 禁断旋钮多档推拉）
 * 从 event-view.ts 拆分，严守单文件 350 行红线。
 */
import type { EventMinigameState, EventPayload, FlipTileKind } from '../game/run-types';
import { escapeHtml } from './card-meta';
import { bindItabagEvents, renderItabagHtml } from './event-itabag-view';
import { renderRouletteModalBodyHtml } from './minigame-roulette-view';
import { renderScratchModalBodyHtml } from './minigame-scratch-view';

export interface MinigameCallbacks {
  onFlipTile: (index: number) => void;
  onCashOutFlip: () => void;
  onResolveRhythm: (hits: number, leaveDirectly: boolean) => void;
  onTurnKnob: () => void;
  onStopKnob: () => void;
  onItabagClear?: () => void;
  onItabagPlace?: (itemId: string, row: number, col: number, rotated: boolean, forceOverflow: boolean) => void;
  onItabagZip?: () => void;
}

const FLIP_META: Readonly<Record<FlipTileKind, { icon: string; label: string; bad?: boolean }>> = {
  gold_35: { icon: '💰', label: '+35 金币' },
  gold_40: { icon: '💰', label: '+40 金币' },
  craft_random: { icon: '✨', label: '工艺附魔' },
  pack_common: { icon: '📦', label: '普通演出包' },
  char_pack_normal: { icon: '🎤', label: '普通角色包' },
  noise: { icon: '📻', label: '冷场杂音', bad: true },
};

export function renderMinigameLauncherHtml(payload: EventPayload): string {
  const mg = payload.minigame;
  if (!mg) return '';
  if (payload.resolved) return '';

  const descMap: Record<EventMinigameState['kind'], { badge: string; desc: string; btn: string }> = {
    rhythm: { badge: '🥁 音游快闪', desc: '3 拍突击脉冲 QTE：全中可得高阶镀膜 + 精选混搭包！', btn: '🎮 打开音游快闪弹窗' },
    scratch: { badge: '🪙 银漆刮刮乐', desc: '3×3 黑胶刮刮卡：刮出 2 个盗版噪点即作废，见好就收！', btn: '🎮 打开刮刮乐弹窗' },
    roulette: { badge: '🔫 俄式轮盘', desc: '2 实弹 / 4 空弹六发左轮：每扣 1 空弹奖池翻倍，走火损体力！', btn: '🎮 打开俄式轮盘弹窗' },
    itabag: { badge: '🧰 器材箱 4×4', desc: '4×4 网格收纳装备与周边：小心别硬塞爆箱挤掉最高价值物！', btn: '🎮 打开器材箱整理弹窗' },
    flip: { badge: '💿 翻牌寻宝', desc: '翻牌寻宝互动挑战。', btn: '🎮 打开翻牌小游戏' },
    knob: { badge: '⚡ 禁断旋钮', desc: '多档推拉过载挑战。', btn: '🎮 打开旋钮小游戏' },
  };
  const meta = descMap[mg.kind];
  const finished =
    (mg.kind === 'rhythm' && mg.completed) ||
    (mg.kind === 'scratch' && (mg.busted || mg.cashedOut)) ||
    (mg.kind === 'roulette' && (mg.exploded || mg.stopped)) ||
    (mg.kind === 'itabag' && mg.zipped);
  if (finished) return '';

  return `
    <div class="mg-launcher-card" data-testid="mg-launcher-card">
      <div class="mg-launcher-head">
        <span class="d031-tag is-info">${meta.badge}</span>
        <span class="d031-tag is-acid">独立互动弹窗</span>
      </div>
      <p class="mg-launcher-desc">${escapeHtml(meta.desc)}</p>
      <button type="button" class="shell-btn shell-btn-primary mg-cta-lg" id="btn-open-minigame-modal" data-testid="btn-open-minigame-modal">
        ${meta.btn}
      </button>
    </div>
  `;
}

export function renderMinigameHtml(payload: EventPayload): string {
  const mg = payload.minigame;
  if (!mg) return '';
  if (mg.kind === 'flip') return renderFlipHtml(mg, payload.resolved);
  if (mg.kind === 'rhythm') return renderRhythmHtml(mg, payload.resolved);
  if (mg.kind === 'knob') return renderKnobHtml(mg, payload.resolved);
  if (mg.kind === 'itabag') return renderItabagHtml(mg, payload.resolved);
  if (mg.kind === 'scratch') return renderScratchModalBodyHtml(mg, payload.resolved);
  if (mg.kind === 'roulette') return renderRouletteModalBodyHtml(mg, payload.resolved);
  return '';
}

function renderFlipHtml(mg: Extract<EventMinigameState, { kind: 'flip' }>, resolved: boolean): string {
  const goodCount = mg.tiles.filter((t, i) => mg.revealed[i] && t !== 'noise').length;
  const tilesHtml = mg.tiles
    .map((tile, idx) => {
      const open = Boolean(mg.revealed[idx]);
      const meta = FLIP_META[tile];
      const cls = open ? (meta.bad ? 'is-open is-noise' : 'is-open is-good') : 'is-hidden';
      return `
        <button type="button" class="mg-flip-tile ${cls}" data-flip-idx="${idx}" data-testid="mg-flip-tile-${idx}" ${open || resolved ? 'disabled' : ''}>
          ${open ? `<span class="mg-flip-icon">${meta.icon}</span><strong>${escapeHtml(meta.label)}</strong>` : `<span class="mg-flip-icon">💿</span><strong>黑胶 #${idx + 1}</strong>`}
        </button>
      `;
    })
    .join('');

  return `
    <div class="mg-panel" data-testid="mg-flip-panel">
      <div class="mg-status-row">
        <span>已翻好牌：<strong>${goodCount} / 3</strong></span>
        <span class="${mg.noiseHits > 0 ? 'is-warn' : ''}">冷场杂音：<strong>${mg.noiseHits} / 2</strong></span>
      </div>
      <div class="mg-flip-grid">${tilesHtml}</div>
      ${
        !resolved
          ? `<div class="mg-actions">
               <button type="button" class="shell-btn shell-btn-primary" id="btn-mg-flip-cashout" data-testid="btn-mg-flip-cashout">
                 ${goodCount > 0 ? `见好就收 · 带走全部 ${goodCount} 份奖品` : '不赌了 · 谨慎离开'}
               </button>
             </div>`
          : ''
      }
    </div>
  `;
}

function renderRhythmHtml(mg: Extract<EventMinigameState, { kind: 'rhythm' }>, resolved: boolean): string {
  if (resolved || mg.completed) {
    return `
      <div class="mg-panel" data-testid="mg-rhythm-panel">
        <div class="mg-status-row"><span>节拍校准完成：命中 <strong>${mg.hits} / 3</strong> 拍</span></div>
      </div>
    `;
  }
  return `
    <div class="mg-panel" data-testid="mg-rhythm-panel">
      <div class="mg-rhythm-hud">
        <span id="mg-rhythm-beat-label">准备就绪 · 共 3 拍脉冲</span>
        <span id="mg-rhythm-score-label">命中：0 / 3</span>
      </div>
      <div class="mg-rhythm-track" id="mg-rhythm-track">
        <div class="mg-rhythm-zone" style="left:38%;width:24%"></div>
        <div class="mg-rhythm-cursor" id="mg-rhythm-cursor" style="left:0%"></div>
      </div>
      <div class="mg-actions">
        <button type="button" class="shell-btn shell-btn-primary" id="btn-mg-rhythm-start" data-testid="btn-mg-rhythm-start">
          🥁 上台试音（点击 / 空格踩拍）
        </button>
        <button type="button" class="shell-btn shell-btn-ghost" id="btn-mg-rhythm-leave" data-testid="btn-mg-rhythm-leave">
          直接离开（+15 金币）
        </button>
      </div>
    </div>
  `;
}

function renderKnobHtml(mg: Extract<EventMinigameState, { kind: 'knob' }>, resolved: boolean): string {
  const stageInfos = [
    { num: 1, rate: '85%', loot: '随机 1 张卡贴「浮雕/闪膜」' },
    { num: 2, rate: '65%', loot: '+45 金币 + 随机「全息」工艺' },
    { num: 3, rate: '40%', loot: '夺得专属遗物【过载改装失真器】' },
  ];
  const next = stageInfos[mg.stage];
  const stepsHtml = stageInfos
    .map((s) => {
      const cls = mg.stage >= s.num ? 'is-passed' : mg.stage + 1 === s.num && !resolved ? 'is-next' : '';
      return `<div class="mg-knob-step ${cls}"><strong>档位 ${s.num}（${s.rate}）</strong><span>${escapeHtml(s.loot)}</span></div>`;
    })
    .join('');

  return `
    <div class="mg-panel" data-testid="mg-knob-panel">
      <div class="mg-knob-steps">${stepsHtml}</div>
      ${
        !resolved && next
          ? `<div class="mg-actions">
               <button type="button" class="shell-btn shell-btn-danger" id="btn-mg-knob-turn" data-testid="btn-mg-knob-turn">
                 ⚡ 拧向档位 ${next.num}（成功率 ${next.rate} · 失败塞诅咒）
               </button>
               <button type="button" class="shell-btn shell-btn-ghost" id="btn-mg-knob-stop" data-testid="btn-mg-knob-stop">
                 ${mg.stage > 0 ? '见好就收 · 带走已得奖励' : '收手离开'}
               </button>
             </div>`
          : ''
      }
    </div>
  `;
}

export function bindMinigameEvents(mount: HTMLElement, payload: EventPayload, cb: MinigameCallbacks): void {
  const mg = payload.minigame;
  if (!mg || payload.resolved) return;

  if (mg.kind === 'flip') {
    mount.querySelectorAll<HTMLButtonElement>('[data-flip-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.flipIdx);
        if (!Number.isNaN(idx)) cb.onFlipTile(idx);
      });
    });
    mount.querySelector('#btn-mg-flip-cashout')?.addEventListener('click', () => cb.onCashOutFlip());
    return;
  }

  if (mg.kind === 'knob') {
    mount.querySelector('#btn-mg-knob-turn')?.addEventListener('click', () => cb.onTurnKnob());
    mount.querySelector('#btn-mg-knob-stop')?.addEventListener('click', () => cb.onStopKnob());
    return;
  }

  if (mg.kind === 'itabag') {
    bindItabagEvents(mount, mg, payload.resolved, {
      onClearObstacle: () => cb.onItabagClear?.(),
      onPlaceItem: (id, r, c, rot, ov) => cb.onItabagPlace?.(id, r, c, rot, ov),
      onZipLeave: () => cb.onItabagZip?.(),
    });
    return;
  }

  if (mg.kind === 'rhythm') {
    const startBtn = mount.querySelector<HTMLButtonElement>('#btn-mg-rhythm-start');
    const leaveBtn = mount.querySelector<HTMLButtonElement>('#btn-mg-rhythm-leave');
    const cursor = mount.querySelector<HTMLElement>('#mg-rhythm-cursor');
    const beatLabel = mount.querySelector<HTMLElement>('#mg-rhythm-beat-label');
    const scoreLabel = mount.querySelector<HTMLElement>('#mg-rhythm-score-label');

    leaveBtn?.addEventListener('click', () => cb.onResolveRhythm(0, true));

    let running = false;
    let beatIdx = 0;
    let hits = 0;
    let pos = 0;
    let rafId = 0;
    let lastTs = 0;
    const speeds = [68, 84, 102]; // % per second

    const cleanup = () => {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKey);
    };

    const registerHit = () => {
      if (!running) return;
      const isHit = pos >= 36 && pos <= 64;
      if (isHit) hits += 1;
      beatIdx += 1;
      if (scoreLabel) scoreLabel.textContent = `命中：${hits} / 3`;
      if (beatIdx >= 3) {
        cleanup();
        cb.onResolveRhythm(hits, false);
        return;
      }
      pos = 0;
      if (beatLabel) beatLabel.textContent = `第 ${beatIdx + 1} / 3 拍 · 踩中绿区！`;
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        registerHit();
      }
    };

    const tick = (ts: number) => {
      if (!running || !mount.isConnected) {
        cleanup();
        return;
      }
      if (!lastTs) lastTs = ts;
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      pos += (speeds[beatIdx] ?? 85) * dt;
      if (pos >= 100) {
        // missed this beat
        beatIdx += 1;
        pos = 0;
        if (beatIdx >= 3) {
          cleanup();
          cb.onResolveRhythm(hits, false);
          return;
        }
        if (beatLabel) beatLabel.textContent = `第 ${beatIdx + 1} / 3 拍 · 踩中绿区！`;
      }
      if (cursor) cursor.style.left = `${Math.min(98, pos).toFixed(1)}%`;
      rafId = requestAnimationFrame(tick);
    };

    startBtn?.addEventListener('click', () => {
      if (!running) {
        running = true;
        beatIdx = 0;
        hits = 0;
        pos = 0;
        lastTs = 0;
        if (leaveBtn) leaveBtn.disabled = true;
        startBtn.textContent = '⚡ 踩拍！（空格 / 点击）';
        if (beatLabel) beatLabel.textContent = '第 1 / 3 拍 · 踩中绿区！';
        window.addEventListener('keydown', onKey);
        rafId = requestAnimationFrame(tick);
      } else {
        registerHit();
      }
    });
  }
}
