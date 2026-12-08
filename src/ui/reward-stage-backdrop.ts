/**
 * 战内奖励暗化舞台背板管理与竖版立绘 MVP 海报渲染（严守 350 行红线）
 */
import { MEMBER_BY_ID } from '../content/catalog';
import type { BattleRewardPayload, RunMemberState } from '../game/run-types';
import { getMemberThemeColor, renderMemberPortraitHtml } from './battle-art';
import { escapeHtml } from './tooltip';

let cachedBattleBackdropEl: HTMLElement | null = null;

/** 战斗胜利切入奖励前，克隆当前真实战后舞台并冻结全部动画作为静态底图（消除卡顿与晃动） */
export function captureBattleStageBackdrop(root: HTMLElement): void {
  const stage = root.querySelector<HTMLElement>('.battle-stage-viewport');
  if (!stage) return;
  const clone = stage.cloneNode(true) as HTMLElement;
  clone.classList.add('is-frozen-backdrop');
  clone.querySelectorAll('.floating-tooltip, .ep-tip, .relic-tip, .toast-banner, .modal-overlay, #aim-line-svg, .battle-intro-backdrop, .battle-intro-enemy-clone, .battle-intro-skip-hint').forEach((n) => n.remove());
  clone.setAttribute('aria-hidden', 'true');
  cachedBattleBackdropEl = clone;
}

export function clearBattleStageBackdrop(): void {
  cachedBattleBackdropEl = null;
}

/** 挂载战内暗化舞台背板（刷新 SL 时优雅回退 5 人立绘背板） */
export function mountRewardStageBackdrop(host: HTMLElement, members: readonly RunMemberState[]): void {
  host.innerHTML = '';
  if (cachedBattleBackdropEl) {
    host.appendChild(cachedBattleBackdropEl);
    return;
  }
  const ordered = [...members].sort((a, b) => a.slotIndex - b.slotIndex);
  const slots = ordered
    .map((m) => {
      const name = MEMBER_BY_ID.get(m.defId)?.name ?? m.defId;
      return `
        <div class="reward-fallback-slot" style="--m-color:${getMemberThemeColor(m.defId)}">
          ${renderMemberPortraitHtml(m.defId, name)}
        </div>
      `;
    })
    .join('');
  host.innerHTML = `<div class="reward-stage-fallback"><div class="reward-fallback-stage-row">${slots}</div></div>`;
}

/** 渲染左列立绘主导竖版 MVP 海报（严守 ≤2 项精简数据） */
export function renderMvpPosterHtml(reward: BattleRewardPayload, members: readonly RunMemberState[]): string {
  const mvp = reward.mvp;
  const fallbackId = members.find((m) => m.slotIndex === 2)?.defId ?? members[0]?.defId ?? 'member_tomori';
  const memberId = mvp?.memberDefId ?? fallbackId;
  const memberName = mvp?.memberName ?? MEMBER_BY_ID.get(memberId)?.name ?? '全场最佳';
  const color = getMemberThemeColor(memberId);

  const kpi1 = mvp
    ? { label: '输出占比', value: `${mvp.sharePercent}%` }
    : { label: '演出得分', value: `${reward.scoreEarned ?? '达标'}` };
  const kpi2 = mvp
    ? { label: '单回合峰值', value: `${mvp.peakSingleTurnScore}` }
    : { label: '通关回合', value: `${reward.turnsUsed}/${reward.maxTurns}` };

  return `
    <aside class="reward-mvp-poster" style="--mvp-color:${color}" data-testid="reward-mvp-card">
      <div class="reward-mvp-art">${renderMemberPortraitHtml(memberId, memberName)}</div>
      <div class="reward-mvp-head">
        <span class="reward-mvp-tag">★ LIVE MVP</span>
        <span class="reward-enemy-pill" title="${escapeHtml(reward.enemyName)}">击败 ${escapeHtml(reward.enemyName)}</span>
      </div>
      <div class="reward-mvp-foot">
        <div class="reward-mvp-name">${escapeHtml(memberName)}</div>
        <div class="reward-mvp-kpis">
          <div class="reward-mvp-kpi"><span>${kpi1.label}</span><strong>${kpi1.value}</strong></div>
          <div class="reward-mvp-kpi"><span>${kpi2.label}</span><strong>${kpi2.value}</strong></div>
        </div>
      </div>
    </aside>
  `;
}
