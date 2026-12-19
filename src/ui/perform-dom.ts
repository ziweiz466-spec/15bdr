/**
 * P2-5c LIVE 演出期原地增量 DOM 更新器（全程禁止 innerHTML 重建，杜绝补间与动效腰斩）
 */
import type { ScoreStep } from '../game/battle-types';
import { formatCompactNumber, formatMultiplier } from './num-format';
import { resolveMultHeatTier } from './score-board-dom';

export interface LiveBoardPatch {
  step?: ScoreStep;
  baseVal?: number;
  baseMult?: number;
  indepMult?: number;
  turnScore?: number;
  totalScore?: number;
  targetScore?: number;
  previewTotalScore?: number;
  boardHeat?: 0 | 1 | 2 | 3 | 4;
  barNeonPulse?: boolean;
  isColliding?: boolean;
  isTotalSurge?: boolean;
  isSlowStartLocked?: boolean;
  activeStepEnemy?: boolean;
  showSkipHint?: boolean;
  /** 仅同步数字文本（当该数字未在进行老虎机补间时传 true） */
  syncBaseText?: boolean;
  syncMultText?: boolean;
  syncTotalText?: boolean;
  syncPtsText?: boolean;
  syncFillBar?: boolean;
}

export interface LiveMembersPatch {
  isCountIn?: boolean;
  performingMemberId?: string | null;
  performingTier?: 1 | 2 | 3;
  soloMemberId?: string | null;
  performedMemberIds?: ReadonlySet<string>;
  memberSnapshotScores?: ReadonlyMap<string, number>;
  popMemberId?: string | null;
  popText?: string;
}

function retrigger(el: HTMLElement | null, cls: string): void {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/** 原地增量更新顶部进度条、算分板、慢热锁态与敌方面板（绝不写 innerHTML） */
export function updateScoreBoardInPlace(root: HTMLElement, patch: LiveBoardPatch): void {
  const board = root.querySelector<HTMLElement>('.formula-hanging');
  const bezel = root.querySelector<HTMLElement>('.zzz-bar-bezel');
  const previewBar = root.querySelector<HTMLElement>('.zzz-bar-preview');
  const fillBar = root.querySelector<HTMLElement>('.zzz-bar-fill');
  const lockChip = root.querySelector<HTMLElement>('#fc-lock-chip');
  const enemyEl = root.querySelector<HTMLElement>('#enemy-panel');

  if (board) {
    board.classList.remove('is-standby', 'is-mult-heat-1', 'is-mult-heat-2', 'is-mult-heat-3');
    board.classList.add('is-animating');
    board.classList.toggle('is-total-surge', Boolean(patch.isTotalSurge));
    board.classList.toggle('is-colliding', Boolean(patch.isColliding));
    if (patch.isSlowStartLocked !== undefined) {
      board.classList.toggle('is-mult-locked', patch.isSlowStartLocked);
    }
    if (patch.baseMult !== undefined && patch.indepMult !== undefined) {
      const locked = patch.isSlowStartLocked ?? board.classList.contains('is-mult-locked');
      const heatTier = resolveMultHeatTier(patch.baseMult * patch.indepMult, locked);
      if (heatTier > 0) board.classList.add(`is-mult-heat-${heatTier}`);
      board.dataset.multHeat = String(heatTier);
    }
  }

  if (lockChip && patch.isSlowStartLocked !== undefined) {
    lockChip.classList.toggle('hidden', !patch.isSlowStartLocked);
  }

  if (patch.syncBaseText && patch.baseVal !== undefined) {
    const el = root.querySelector<HTMLElement>('[data-num-key="base"]');
    if (el) el.textContent = formatCompactNumber(patch.baseVal);
  }
  if (patch.syncMultText && patch.baseMult !== undefined && patch.indepMult !== undefined) {
    const el = root.querySelector<HTMLElement>('[data-num-key="mult"]');
    const combined = patch.isSlowStartLocked ? 1 : patch.baseMult * patch.indepMult;
    if (el) el.textContent = formatMultiplier(combined);
  }
  if (patch.syncTotalText && patch.turnScore !== undefined) {
    const el = root.querySelector<HTMLElement>('[data-num-key="total"]');
    if (el) el.textContent = formatCompactNumber(patch.turnScore);
  }
  if (patch.syncPtsText && patch.totalScore !== undefined && patch.targetScore !== undefined) {
    const el = root.querySelector<HTMLElement>('[data-num-key="pts"]');
    if (el) el.textContent = formatCompactNumber(patch.totalScore);
    const tEl = root.querySelector<HTMLElement>('[data-num-key="target"]');
    if (tEl) tEl.textContent = formatCompactNumber(patch.targetScore);
  }

  const target = Math.max(1, patch.targetScore ?? 1);
  if (previewBar && patch.previewTotalScore !== undefined && patch.targetScore !== undefined) {
    const previewPct = Math.min(100, Math.round((patch.previewTotalScore / target) * 100));
    previewBar.style.width = `${previewPct}%`;
    if (bezel) {
      const lethal = patch.previewTotalScore >= target;
      bezel.classList.toggle('is-lethal-preview', lethal);
      bezel.classList.toggle('is-bar-neon-pulse', Boolean(patch.barNeonPulse) || lethal);
      const railRow = bezel.closest<HTMLElement>('.zzz-meter-rail-row');
      if (railRow) {
        railRow.classList.toggle('is-lethal-preview', lethal);
        railRow.classList.toggle('is-bar-neon-pulse', Boolean(patch.barNeonPulse) || lethal);
      }
    }
  } else if (bezel && patch.barNeonPulse !== undefined) {
    bezel.classList.toggle('is-bar-neon-pulse', patch.barNeonPulse);
  }

  if (fillBar && patch.syncFillBar && patch.totalScore !== undefined && patch.targetScore !== undefined) {
    const fillPct = Math.min(100, Math.round((patch.totalScore / target) * 100));
    fillBar.style.width = `${fillPct}%`;
  }

  if (enemyEl && patch.activeStepEnemy !== undefined) {
    enemyEl.classList.toggle('is-enemy-triggered', patch.activeStepEnemy);
  }
}

function applyMemberScoreDisplay(scoreEl: HTMLElement, newScore: number): void {
  const formatted = formatCompactNumber(newScore);
  if (scoreEl.textContent !== formatted) {
    scoreEl.textContent = formatted;
  }
  scoreEl.classList.toggle('is-compact', formatted.length >= 4);
  scoreEl.classList.toggle('len-mid', formatted.length >= 3 && formatted.length <= 4);
  scoreEl.classList.toggle('len-high', formatted.length >= 5);
  const rawBase = scoreEl.dataset.baseScore;
  if (rawBase !== undefined) {
    const baseScore = Number(rawBase);
    if (!Number.isNaN(baseScore)) {
      scoreEl.classList.toggle('is-buffed', newScore > baseScore);
      scoreEl.classList.toggle('is-nerfed', newScore < baseScore);
    }
  }
}

/** 原地增量更新 5 人角色卡状态（演完保持数值常亮律动，绝不归零、绝不变灰、绝不重建 DOM） */
export function updateStageMembersInPlace(root: HTMLElement, patch: LiveMembersPatch): void {
  const cols = root.querySelectorAll<HTMLElement>('#stage-members .member-col[data-member-id]');
  cols.forEach((col) => {
    const id = col.dataset.memberId;
    if (!id) return;
    const card = col.querySelector<HTMLElement>('.album-card');
    if (!card) return;

    const isPerforming = patch.performingMemberId === id;
    const isSolo = patch.soloMemberId === id;
    const isPerformed = Boolean(patch.performedMemberIds?.has(id));
    const isPop = patch.popMemberId === id;

    col.classList.toggle('is-solo-beam', isSolo);
    card.classList.toggle('is-countin-ready', Boolean(patch.isCountIn));
    card.classList.toggle('is-member-performing', isPerforming);
    card.classList.remove('is-perf-tier-1', 'is-perf-tier-2', 'is-perf-tier-3', 'is-member-drained');
    if (isPerforming) {
      card.classList.add(`is-perf-tier-${patch.performingTier ?? 1}`);
    }
    card.classList.toggle('is-solo-spotlight', isSolo);
    card.classList.toggle('is-solo-bystander', Boolean(patch.soloMemberId) && !isSolo);
    card.classList.toggle('is-member-performed', isPerformed && !isPerforming);
    card.classList.toggle('is-performing-pop', isPop);

    // 同步快照分（如爱音 C 位复制或 Anon Tokyo 带来的分数更新），保持非归零常亮并刷新变色
    const snapScore = patch.memberSnapshotScores?.get(id);
    if (snapScore !== undefined) {
      const scoreEl = card.querySelector<HTMLElement>(`[data-member-score="${CSS.escape(id)}"]`);
      if (scoreEl) applyMemberScoreDisplay(scoreEl, snapScore);
    }

    // 频谱柱原地增删
    const eqEl = card.querySelector<HTMLElement>('.member-eq-bars');
    if (isPerforming && !eqEl) {
      const bars = document.createElement('span');
      bars.className = 'member-eq-bars';
      bars.setAttribute('aria-hidden', 'true');
      bars.innerHTML = '<i></i><i></i><i></i><i></i>';
      card.appendChild(bars);
    } else if (!isPerforming && eqEl) {
      eqEl.remove();
    }

    // 角色头顶浮字原地增删
    const oldPop = card.querySelector<HTMLElement>('.step-float-pop');
    if (isPop && patch.popText) {
      if (oldPop) {
        oldPop.textContent = patch.popText;
      } else {
        const pop = document.createElement('div');
        pop.className = 'step-float-pop';
        pop.textContent = patch.popText;
        card.appendChild(pop);
      }
    } else if (oldPop) {
      oldPop.remove();
    }
  });
}

/** 原地高亮正在触发的后台牌 / 手牌 / 遗物，并附加浮字（绝不重建面板 DOM） */
export function updateSourcesInPlace(
  root: HTMLElement,
  opts: {
    backstageUid?: string | null;
    handUid?: string | null;
    relicId?: string | null;
    popText?: string;
  },
): void {
  root.querySelectorAll<HTMLElement>('#backstage-panel .pocket-slot.is-performing-pop').forEach((el) => {
    el.classList.remove('is-performing-pop');
    el.querySelector('.step-float-pop')?.remove();
  });
  if (opts.backstageUid) {
    const slot = root.querySelector<HTMLElement>(`#backstage-panel .pocket-slot[data-bs-uid="${CSS.escape(opts.backstageUid)}"]`);
    if (slot) {
      slot.classList.add('is-performing-pop');
      if (opts.popText) {
        const pop = document.createElement('div');
        pop.className = 'step-float-pop';
        pop.textContent = opts.popText;
        slot.appendChild(pop);
      }
    }
  }

  root.querySelectorAll<HTMLElement>('#hand-panel .play-card.is-performing-pop').forEach((el) => {
    el.classList.remove('is-performing-pop');
    el.querySelector('.step-float-pop')?.remove();
  });
  if (opts.handUid) {
    const card = root.querySelector<HTMLElement>(`#hand-panel .play-card[data-card-uid="${CSS.escape(opts.handUid)}"]`);
    if (card) {
      card.classList.add('is-performing-pop');
      if (opts.popText) {
        const pop = document.createElement('div');
        pop.className = 'step-float-pop';
        pop.textContent = opts.popText;
        card.appendChild(pop);
      }
    }
  }

  root.querySelectorAll<HTMLElement>('#battle-relic-bar .relic-icon-btn.is-triggered').forEach((el) => {
    el.classList.remove('is-triggered');
  });
  if (opts.relicId) {
    const relic = root.querySelector<HTMLElement>(`#battle-relic-bar [data-relic-id="${CSS.escape(opts.relicId)}"]`);
    retrigger(relic, 'is-triggered');
  }
}

/** 原地更新单个角色的能力值显示与变色态，并可选触发蓝域增益/红域削弱闪光 */
export function updateSingleMemberScoreInPlace(
  root: HTMLElement,
  memberId: string,
  score: number,
  boostTone: boolean | 'buff' | 'nerf' = false,
): HTMLElement | null {
  const card = root.querySelector<HTMLElement>(
    `#stage-members .member-col[data-member-id="${CSS.escape(memberId)}"] .album-card`,
  );
  if (!card) return null;
  const scoreEl = card.querySelector<HTMLElement>(`[data-member-score="${CSS.escape(memberId)}"]`);
  if (scoreEl) {
    applyMemberScoreDisplay(scoreEl, score);
    if (boostTone === 'buff' || boostTone === true) retrigger(scoreEl, 'fx-stat-up');
    else if (boostTone === 'nerf') retrigger(scoreEl, 'fx-stat-down');
  }
  if (boostTone === 'buff' || boostTone === true) retrigger(card, 'is-blue-boost');
  else if (boostTone === 'nerf') retrigger(card, 'is-nerf-flash');
  return card;
}

/** 解析阶段 3 非聚光步骤的源 DOM（手牌 / 角色 / 敌人 / 后台槽 / 遗物图标） */
export function resolveScoreSourceElement(root: HTMLElement, step: ScoreStep, isRelic: boolean): HTMLElement | null {
  if (isRelic) {
    return root.querySelector<HTMLElement>(`#battle-relic-bar [data-relic-id="${CSS.escape(step.sourceId)}"]`);
  }
  if (step.block === 'hand') {
    return root.querySelector<HTMLElement>(`#hand-panel .play-card[data-card-uid="${CSS.escape(step.sourceId)}"]`);
  }
  if (step.block === 'members') {
    return root.querySelector<HTMLElement>(
      `#stage-members .member-col[data-member-id="${CSS.escape(step.sourceId)}"] .album-card`,
    );
  }
  if (step.block === 'enemy') return root.querySelector<HTMLElement>('#enemy-panel');
  if (step.block === 'backstage') {
    return root.querySelector<HTMLElement>(`#backstage-panel .pocket-slot[data-bs-uid="${CSS.escape(step.sourceId)}"]`);
  }
  return null;
}

/** 慢热前置挂锁弹开特效：铁锁震动 + 倍率格弹拒反馈（绝不先涨后清零） */
export function triggerSlowStartLockBounce(root: HTMLElement): void {
  const multPill = root.querySelector<HTMLElement>('.fc-pill.mult');
  const lockChip = root.querySelector<HTMLElement>('#fc-lock-chip');
  retrigger(multPill, 'fx-lock-bounce');
  retrigger(lockChip, 'fx-lock-bounce');
  if (multPill) {
    multPill.querySelector('.lock-deflect-pop')?.remove();
    const pop = document.createElement('span');
    pop.className = 'lock-deflect-pop';
    pop.textContent = '🔒 弹开';
    multPill.appendChild(pop);
    window.setTimeout(() => pop.remove(), 650);
  }
}
