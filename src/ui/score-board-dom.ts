/**
 * D-2.6A 计分板独立渲染模块（亮底潮酷杂志风：上层目标进度条 + 下层蓝红双盒主角区 + 三档热度与碰撞总分印章）
 */
import type { BattleState, ScoreStep } from '../game/battle-types';
import { getProjectedPerformSummary } from '../game/card-preview';
import { formatCompactNumber, formatMultiplier } from './num-format';
import type { TweenTargets } from './number-tween';
import { escapeHtml } from './tooltip';

export type MultHeatTier = 0 | 1 | 2 | 3;

export interface ScoreVisualPatch {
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
  isColliding?: boolean;
  isTotalRevealed?: boolean;
}

export interface ScoreBannerRenderResult {
  html: string;
  metrics: Omit<TweenTargets, 'memberScores'>;
}

/** 根据总倍率解析三档热度：≥1.5 档1（酸橙脉冲边）、≥3.0 档2（斜纹+微震）、≥5.0 档3（双盒霓虹过载） */
export function resolveMultHeatTier(combinedMult: number, multLocked = false): MultHeatTier {
  if (multLocked || !Number.isFinite(combinedMult)) return 0;
  if (combinedMult >= 5) return 3;
  if (combinedMult >= 3) return 2;
  if (combinedMult >= 1.5) return 1;
  return 0;
}

/** 渲染顶部计分板（上层：BEAT + PTS 目标进度条；下层：蓝=基础分 × 红=倍率 双盒主角 + 降权/爆发总分签） */
export function renderScoreBannerHtml(
  state: BattleState,
  stepVisual?: ScoreVisualPatch,
): ScoreBannerRenderResult {
  const proj = getProjectedPerformSummary(state);
  const target = Math.max(1, state.targetScore);
  const totalScore = stepVisual?.liveTotalScore ?? state.totalScore;
  const fillPct = Math.min(100, Math.round((totalScore / target) * 100));

  const baseVal = stepVisual ? (stepVisual.liveScore ?? 0) : 0;
  const bMult = stepVisual ? (stepVisual.liveBaseMult ?? 1) : 1;
  const iMult = stepVisual ? (stepVisual.liveIndep ?? 1) : 1;
  const combinedMult = stepVisual ? (proj.multLocked ? 1 : bMult * iMult) : 1;
  const turnPreview = stepVisual
    ? (stepVisual.liveTurnScore ?? Math.floor(baseVal * combinedMult))
    : 0;
  const previewTotalScore = stepVisual ? (stepVisual.livePreviewTotalScore ?? totalScore) : totalScore;
  const previewPct = Math.min(100, Math.round((previewTotalScore / target) * 100));
  const lethalPreview = Boolean(stepVisual) && previewTotalScore >= target;

  const isTotalStep = stepVisual?.step?.block === 'total' || Boolean(stepVisual?.isTotalRevealed);
  const isColliding = Boolean(stepVisual?.isColliding);
  const heatTier = stepVisual ? resolveMultHeatTier(combinedMult, proj.multLocked) : 0;
  const neonBarCls = stepVisual?.barNeonPulse || lethalPreview ? 'is-bar-neon-pulse' : '';

  const boardClasses = [
    'formula-hanging',
    'fc-dual-board',
    stepVisual ? 'is-animating' : 'is-standby',
    isTotalStep ? 'is-total-surge' : '',
    isColliding ? 'is-colliding' : '',
    heatTier > 0 ? `is-mult-heat-${heatTier}` : '',
    proj.multLocked ? 'is-mult-locked' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const html = `
    <div class="zzz-meter-wrap">
      <div class="zzz-meter-head">
        <span class="beat-pill">BEAT ${state.turn} / ${state.maxTurns}</span>
      </div>
      <div class="zzz-meter-rail-row ${lethalPreview ? 'is-lethal-preview' : ''} ${neonBarCls}">
        <div class="zzz-bar-bezel ${lethalPreview ? 'is-lethal-preview' : ''} ${neonBarCls}">
          <div class="zzz-bar-preview" style="width:${previewPct}%"></div>
          <div class="zzz-bar-fill" style="width:${fillPct}%"></div>
          <div class="zzz-bar-ticks"></div>
        </div>
        <div class="zzz-meter-joint" aria-hidden="true"></div>
        <div class="pts-badge zzz-target-cap">
          <div class="pts-cap-label"><span>CURRENT</span><b>TARGET</b></div>
          <div class="pts-cap-values">
            <strong class="pts-cap-cur" data-num-key="pts">${formatCompactNumber(totalScore)}</strong>
            <span class="pts-cap-sep">/</span>
            <strong class="pts-cap-target" data-num-key="target">${formatCompactNumber(state.targetScore)}</strong>
          </div>
        </div>
      </div>
    </div>
    <div class="${boardClasses}" data-mult-heat="${heatTier}">
      <div class="fc-dual-stage">
        <div class="fc-box is-chips fc-pill base" data-score-box="chips">
          <small class="fc-box-label">基础</small>
          <strong class="fc-box-val" data-num-key="base">${formatCompactNumber(baseVal)}</strong>
        </div>
        <span class="fc-op" aria-hidden="true">×</span>
        <div class="fc-box is-mult fc-pill mult" data-score-box="mult">
          <small class="fc-box-label">倍率</small>
          <strong class="fc-box-val" data-num-key="mult">${formatMultiplier(combinedMult)}</strong>
        </div>
      </div>
      <div class="fc-total-chip fc-total" data-score-box="total" aria-label="回合总分">
        <small class="fc-total-eq">=</small>
        <strong data-num-key="total">${formatCompactNumber(turnPreview)}</strong>
      </div>
      <span class="fc-lock-chip ${proj.multLocked ? '' : 'hidden'}" id="fc-lock-chip">🔒 慢热</span>
    </div>
  `;

  return {
    html,
    metrics: { totalScore, targetScore: target, baseVal, combinedMult, turnPreview, fillPct, previewPct },
  };
}
