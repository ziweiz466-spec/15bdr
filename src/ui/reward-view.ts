/**
 * D-026 单页多级战利品结算视图（取消战果转场弹窗，左：战绩 + MVP 高光；右：金币/排练点/遗物/TCG 分档拆包）
 */
import { CARD_BY_ID, MEMBER_BY_ID, RELIC_BY_ID } from '../content/catalog';
import {
  claimRewardGold,
  claimRewardRehearsal,
  claimRewardRelic,
  confirmRewardPack,
  decideRewardPackCard,
  getActiveReward,
  GOLD_PER_REMAINING_TURN,
  leaveRewardRoom,
  openRewardPack,
  pickRewardCard,
  recycleAllRewardPackCards,
  skipRewardCard,
} from '../game/reward';
import { RUN_PHASE_LABELS, type RunController } from '../game/run-state';
import type { BattleRewardPayload, RewardCardOption } from '../game/run-types';
import { getMemberThemeColor, renderMemberPortraitSvg } from './battle-art';
import { bindCardPackEvents, renderCardPackHtml } from './card-pack-view';
import {
  bindUnifiedCardTooltips,
  hideSharedCardTooltip,
  renderUnifiedCardHtml,
  toReadonlyCardInstance,
} from './card-renderer';
import { NODE_KIND_META } from './map-view';
import { escapeHtml } from './tooltip';

export interface RewardViewCallbacks {
  onClaimGold: () => void;
  onClaimRehearsal: () => void;
  onClaimRelic: () => void;
  onOpenPack?: () => void;
  onDecidePackCard?: (slotIndex: number, decision: 'keep' | 'recycle') => void;
  onRecycleAllPack?: () => void;
  onConfirmPack?: () => void;
  onPickCard: (cardId: string) => void;
  onSkipCard: () => void;
  onContinue: () => void;
}

function renderMvpSpotlightHtml(reward: BattleRewardPayload): string {
  const mvp = reward.mvp;
  if (!mvp) {
    return `
      <div class="reward-mvp-card is-fallback" data-testid="reward-mvp-card">
        <div class="reward-mvp-badge">★ LIVE ENCORE CLEAR</div>
        <div class="reward-mvp-fallback-text">全队默契配合完成演出，请挑选右侧战利品继续巡演！</div>
      </div>
    `;
  }
  const color = getMemberThemeColor(mvp.memberDefId);
  const memberDef = MEMBER_BY_ID.get(mvp.memberDefId);
  return `
    <div class="reward-mvp-card" style="--mvp-color:${color}" data-testid="reward-mvp-card">
      <div class="reward-mvp-top">
        <span class="reward-mvp-badge">★ LIVE MVP</span>
        <span class="reward-mvp-role">${escapeHtml(memberDef?.lv1Title ?? '核心乐手')}</span>
      </div>
      <div class="reward-mvp-hero">
        <div class="reward-mvp-portrait">${renderMemberPortraitSvg(mvp.memberDefId)}</div>
        <div class="reward-mvp-identity">
          <div class="reward-mvp-name">${escapeHtml(mvp.memberName)}</div>
          <div class="reward-mvp-sub">本场演出最高输出乐手</div>
        </div>
      </div>
      <div class="reward-mvp-metrics">
        <div class="reward-mvp-metric">
          <span>累计贡献</span>
          <strong>${mvp.contributionScore}</strong>
        </div>
        <div class="reward-mvp-metric">
          <span>输出占比</span>
          <strong>${mvp.sharePercent}%</strong>
        </div>
        <div class="reward-mvp-metric">
          <span>单回合峰值</span>
          <strong>${mvp.peakSingleTurnScore}</strong>
        </div>
      </div>
    </div>
  `;
}

function renderLegacyCardOption(opt: RewardCardOption, reward: BattleRewardPayload): string {
  const card = CARD_BY_ID.get(opt.cardId);
  if (!card) return '';
  const done = Boolean(reward.pickedCardId) || reward.skippedCard;
  const isPicked = reward.pickedCardId === opt.cardId;
  const cardHtml = renderUnifiedCardHtml(card, {
    variant: 'display',
    tagName: 'button',
    disabled: done,
    extraClasses: [done ? '' : 'is-interactive', isPicked ? 'is-picked' : done ? 'is-dimmed' : ''].filter(Boolean),
    attrs: { 'data-pick-card': card.id, 'data-testid': `reward-pick-${card.id}` },
    footerHtml: `<div class="pc-card-footer ${isPicked ? 'is-picked' : ''}"><span>${isPicked ? '✓ 已收入' : done ? '已结束' : '点击收入'}</span><span>+</span></div>`,
  });
  return `<article class="reward-card-slot" data-testid="reward-card-slot-${opt.slotIndex}">${cardHtml}</article>`;
}

export function renderRewardView(
  mount: HTMLElement,
  reward: BattleRewardPayload,
  callbacks: RewardViewCallbacks,
): void {
  const nodeMeta = NODE_KIND_META[reward.nodeKind];
  const relicDef = reward.relicId ? RELIC_BY_ID.get(reward.relicId) : undefined;
  const packDone = reward.pack ? reward.pack.confirmed : Boolean(reward.pickedCardId) || reward.skippedCard;
  const unclaimedCount =
    (reward.goldClaimed ? 0 : 1) +
    (reward.rehearsalPoints > 0 && !reward.rehearsalClaimed ? 1 : 0) +
    (reward.relicId && !reward.relicClaimed ? 1 : 0);

  const relicGoldPart = reward.relicBonusGold ? ` + 遗物 ${reward.relicBonusGold}` : '';
  const goldFormula = `基础 ${reward.baseGold} + 剩余 ${reward.remainingTurns} 回合 × ${GOLD_PER_REMAINING_TURN}${relicGoldPart}`;
  const scoreDisplay =
    typeof reward.scoreEarned === 'number' && reward.scoreEarned > 0
      ? `${reward.scoreEarned}${reward.targetScore ? ` / ${reward.targetScore}` : ''}`
      : reward.targetScore
        ? `≥ ${reward.targetScore}`
        : '达标';

  mount.innerHTML = `
    <section class="reward-view" data-testid="reward-view">
      <div class="reward-singlepage-grid">
        <aside class="reward-left-col">
          <div class="reward-clear-card">
            <div class="reward-eyebrow">LIVE CLEAR · 演出达标</div>
            <h2 class="reward-title">击败「${escapeHtml(reward.enemyName)}」</h2>
            <div class="reward-node-chip">${nodeMeta.icon} ${nodeMeta.label}</div>
            <div class="reward-battle-stats">
              <div class="reward-stat-box">
                <span>演出得分</span>
                <strong>${scoreDisplay}</strong>
              </div>
              <div class="reward-stat-box">
                <span>用时回合</span>
                <strong>${reward.turnsUsed} / ${reward.maxTurns}</strong>
              </div>
              <div class="reward-stat-box">
                <span>速通折算</span>
                <strong>+${reward.turnBonusGold} 金</strong>
              </div>
            </div>
            <div class="reward-save-badge">💾 奖励已写入房间级自动存档</div>
          </div>

          ${renderMvpSpotlightHtml(reward)}
        </aside>

        <div class="reward-right-col">
          <div class="reward-loot-stack">
            <div class="reward-loot-card ${reward.goldClaimed ? 'is-claimed' : ''}" data-testid="reward-gold-box">
              <div class="reward-loot-info">
                <div class="reward-loot-title">💰 票房与速通金币</div>
                <div class="reward-loot-value">+${reward.totalGold} 金币</div>
                <div class="reward-loot-formula">${goldFormula}</div>
              </div>
              <button type="button" class="shell-btn ${reward.goldClaimed ? 'shell-btn-ghost' : 'shell-btn-primary'}"
                id="btn-claim-gold" data-testid="btn-claim-gold" ${reward.goldClaimed ? 'disabled' : ''}>
                ${reward.goldClaimed ? '✓ 已领取' : `领取 +${reward.totalGold}`}
              </button>
            </div>

            ${
              reward.rehearsalPoints > 0
                ? `
              <div class="reward-loot-card is-rehearsal ${reward.rehearsalClaimed ? 'is-claimed' : ''}" data-testid="reward-rehearsal-box">
                <div class="reward-loot-info">
                  <div class="reward-loot-title">🎵 强敌排练经验</div>
                  <div class="reward-loot-value">+${reward.rehearsalPoints} 排练点</div>
                  <div class="reward-loot-formula">点击顶栏「排练点」随时为成员升级</div>
                </div>
                <button type="button" class="shell-btn ${reward.rehearsalClaimed ? 'shell-btn-ghost' : 'shell-btn-primary'}"
                  id="btn-claim-rehearsal" data-testid="btn-claim-rehearsal" ${reward.rehearsalClaimed ? 'disabled' : ''}>
                  ${reward.rehearsalClaimed ? '✓ 已领取' : `领取 +${reward.rehearsalPoints}`}
                </button>
              </div>
            `
                : ''
            }

            ${
              relicDef
                ? `
              <div class="reward-loot-card is-relic ${reward.relicClaimed ? 'is-claimed' : ''}" data-testid="reward-relic-box">
                <div class="reward-loot-info">
                  <div class="reward-loot-title">${relicDef.icon ?? '🏅'} 战利品遗物</div>
                  <div class="reward-loot-value">${escapeHtml(relicDef.name)}</div>
                  <div class="reward-loot-formula">${escapeHtml(relicDef.text)}</div>
                </div>
                <button type="button" class="shell-btn ${reward.relicClaimed ? 'shell-btn-ghost' : 'shell-btn-primary'}"
                  id="btn-claim-relic" data-testid="btn-claim-relic" ${reward.relicClaimed ? 'disabled' : ''}>
                  ${reward.relicClaimed ? '✓ 已收下' : '收下遗物'}
                </button>
              </div>
            `
                : ''
            }
          </div>

          <section class="reward-pack-section" data-testid="reward-pack-section">
            ${
              reward.pack
                ? renderCardPackHtml(reward.pack, { testPrefix: 'reward-pack' })
                : `
              <div class="reward-cards-head">
                <h3>🃏 战后选卡</h3>
                <button type="button" class="shell-btn shell-btn-ghost" id="btn-skip-card" data-testid="btn-skip-card" ${packDone ? 'disabled' : ''}>
                  ${reward.skippedCard ? '已跳过' : '跳过选卡'}
                </button>
              </div>
              <div class="reward-cards-grid is-unified-grid" data-testid="reward-cards-grid">
                ${reward.cardOptions.map((opt) => renderLegacyCardOption(opt, reward)).join('')}
              </div>
            `
            }
          </section>
        </div>
      </div>

      <footer class="reward-footer">
        <span class="reward-footer-tip">
          ${
            unclaimedCount > 0
              ? '提示：直接离开时会自动领取未点击的金币、排练点与遗物。'
              : packDone
                ? '本场战利品已全部结算完毕，继续下一站演出！'
                : '可以撕开右侧卡包逐张收入或回收换金，也可直接离开。'
          }
        </span>
        <button type="button" class="shell-btn shell-btn-primary reward-continue-btn"
          id="btn-reward-continue" data-testid="btn-reward-continue">
          ${reward.isBossVictory ? '🏆 前往巡演战绩结算 →' : '继续前往巡演路线图 →'}
        </button>
      </footer>
    </section>
  `;

  mount.querySelector('#btn-claim-gold')?.addEventListener('click', () => callbacks.onClaimGold());
  mount.querySelector('#btn-claim-rehearsal')?.addEventListener('click', () => callbacks.onClaimRehearsal());
  mount.querySelector('#btn-claim-relic')?.addEventListener('click', () => callbacks.onClaimRelic());
  mount.querySelector('#btn-reward-continue')?.addEventListener('click', () => {
    hideSharedCardTooltip();
    callbacks.onContinue();
  });

  if (reward.pack) {
    bindCardPackEvents(mount, {
      onOpenPack: () => callbacks.onOpenPack?.(),
      onDecideCard: (idx, dec) => callbacks.onDecidePackCard?.(idx, dec),
      onRecycleAll: () => callbacks.onRecycleAllPack?.(),
      onConfirm: () => callbacks.onConfirmPack?.(),
    });
  } else {
    bindUnifiedCardTooltips(mount, (el) => toReadonlyCardInstance(el.dataset.pickCard ?? ''));
    mount.querySelector('#btn-skip-card')?.addEventListener('click', () => {
      hideSharedCardTooltip();
      callbacks.onSkipCard();
    });
    mount.querySelectorAll<HTMLButtonElement>('[data-pick-card]').forEach((btn) => {
      btn.addEventListener('click', () => {
        hideSharedCardTooltip();
        const cardId = btn.dataset.pickCard;
        if (cardId) callbacks.onPickCard(cardId);
      });
    });
  }
}

/** 直接绑定 RunController 到战后单页战利品视图 */
export function mountRewardRoom(
  mount: HTMLElement,
  run: RunController,
  onChange: (toastMsg: string, clearRecovered?: boolean) => void,
): void {
  const reward = getActiveReward(run.state);
  if (!reward) return;

  renderRewardView(mount, reward, {
    onClaimGold: () => {
      const res = claimRewardGold(run);
      onChange(res.ok ? `已领取 +${res.amount} 金币并自动存档` : '金币已领取');
    },
    onClaimRehearsal: () => {
      const res = claimRewardRehearsal(run);
      onChange(res.ok ? `已领取 +${res.amount} 排练点，可点击顶栏随时升级成员` : '排练点已领取');
    },
    onClaimRelic: () => {
      const res = claimRewardRelic(run);
      const name = res.relicId ? (RELIC_BY_ID.get(res.relicId)?.name ?? res.relicId) : '遗物';
      onChange(res.ok ? `已收下遗物「${name}」并自动存档` : '遗物已领取');
    },
    onOpenPack: () => {
      const res = openRewardPack(run);
      if (res.ok) onChange('卡包已撕开！请逐张选择「收入卡组」或「回收换金」');
    },
    onDecidePackCard: (idx, decision) => {
      if (decideRewardPackCard(run, idx, decision).ok) onChange(decision === 'keep' ? '已标记为收入卡组' : '已标记为回收换金');
    },
    onRecycleAllPack: () => {
      if (recycleAllRewardPackCards(run).ok) onChange('已将卡包内所有卡牌标记为回收换金');
    },
    onConfirmPack: () => {
      const res = confirmRewardPack(run);
      onChange(
        res.ok
          ? `卡包结算完成：收入 ${res.keptCount} 张卡牌，回收获得 +${res.recycledGold} 金币`
          : (res.reason ?? '请先完成所有卡牌的去向选择'),
      );
    },
    onPickCard: (cardId) => {
      const res = pickRewardCard(run, cardId);
      const name = CARD_BY_ID.get(cardId)?.name ?? cardId;
      onChange(res.ok ? `已将「${name}」加入主牌组` : (res.reason ?? '选卡失败'));
    },
    onSkipCard: () => {
      const res = skipRewardCard(run);
      onChange(res.ok ? '已跳过选卡' : (res.reason ?? '跳过失败'));
    },
    onContinue: () => {
      const next = leaveRewardRoom(run);
      onChange(`已进入「${RUN_PHASE_LABELS[next]}」，房间存档已自动更新`, true);
    },
  });
}
