/**
 * V5.0 单页多级战利品结算视图（左：战绩 + MVP 正式立绘高光；右：金币/遗物/特殊战附加卡/角色卡包/通用卡包）
 */
import { CARD_BY_ID, MEMBER_BY_ID, RELIC_BY_ID } from '../content/catalog';
import { CARD_CRAFT_META } from '../game/crafts';
import {
  abandonRewardCharPack,
  claimRewardBonusCraftedCard,
  claimRewardGold,
  claimRewardRelic,
  confirmRewardPack,
  decideRewardPackCard,
  getActiveReward,
  GOLD_PER_REMAINING_TURN,
  leaveRewardRoom,
  openRewardCharPack,
  openRewardPack,
  pickRewardCard,
  pickRewardCharPackMember,
  recycleAllRewardPackCards,
  skipRewardCard,
} from '../game/reward';
import { RUN_PHASE_LABELS, type RunController } from '../game/run-state';
import type { BattleRewardPayload, CharPackPityState, RunMemberState } from '../game/run-types';
import { getMemberThemeColor, renderMemberPortraitHtml } from './battle-art';
import { bindCardPackEvents, renderCardPackHtml } from './card-pack-view';
import { bindCharPackEvents, renderCharPackHtml } from './char-pack-view';
import { hideSharedCardTooltip } from './card-renderer';
import { NODE_KIND_META } from './map-view';
import { escapeHtml } from './tooltip';

export interface RewardViewCallbacks {
  onClaimGold: () => void;
  onClaimRelic: () => void;
  onClaimBonusCard?: () => void;
  onOpenPack?: () => void;
  onDecidePackCard?: (slotIndex: number, decision: 'keep' | 'recycle') => void;
  onRecycleAllPack?: () => void;
  onConfirmPack?: () => void;
  onOpenCharPack?: () => void;
  onPickCharPackMember?: (memberDefId: string, replaceSlotIndex?: number) => void;
  onAbandonCharPack?: () => void;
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
        <span class="reward-mvp-role">${escapeHtml(memberDef?.passiveTitle ?? '核心乐手')}</span>
      </div>
      <div class="reward-mvp-hero">
        <div class="reward-mvp-portrait">${renderMemberPortraitHtml(mvp.memberDefId, mvp.memberName)}</div>
        <div class="reward-mvp-identity">
          <div class="reward-mvp-name">${escapeHtml(mvp.memberName)}</div>
          <div class="reward-mvp-sub">本场演出最高输出乐手</div>
        </div>
      </div>
      <div class="reward-mvp-metrics">
        <div class="reward-mvp-metric"><span>累计贡献</span><strong>${mvp.contributionScore}</strong></div>
        <div class="reward-mvp-metric"><span>输出占比</span><strong>${mvp.sharePercent}%</strong></div>
        <div class="reward-mvp-metric"><span>单回合峰值</span><strong>${mvp.peakSingleTurnScore}</strong></div>
      </div>
    </div>
  `;
}

export function renderRewardView(
  mount: HTMLElement,
  reward: BattleRewardPayload,
  callbacks: RewardViewCallbacks,
  extra?: { currentMembers?: readonly RunMemberState[]; charPity?: CharPackPityState },
): void {
  const nodeMeta = NODE_KIND_META[reward.nodeKind];
  const relicDef = reward.relicId ? RELIC_BY_ID.get(reward.relicId) : undefined;
  const bonusCardDef = reward.bonusCraftedCard ? CARD_BY_ID.get(reward.bonusCraftedCard.cardId) : undefined;
  const packDone = reward.pack ? reward.pack.confirmed : Boolean(reward.pickedCardId) || reward.skippedCard;
  const charPackDone = !reward.charPack || reward.charPack.resolved;
  const unclaimedCount =
    (reward.goldClaimed ? 0 : 1) +
    (reward.relicId && !reward.relicClaimed ? 1 : 0) +
    (reward.bonusCraftedCard && !reward.bonusCraftedCard.claimed ? 1 : 0);

  const relicGoldPart = reward.relicBonusGold ? ` + 遗物 ${reward.relicBonusGold}` : '';
  const goldFormula = `基础 ${reward.baseGold} + 剩余 ${reward.remainingTurns} 回合 × ${GOLD_PER_REMAINING_TURN}${relicGoldPart}`;
  const scoreDisplay =
    typeof reward.scoreEarned === 'number' && reward.scoreEarned > 0
      ? `${reward.scoreEarned}${reward.targetScore ? ` / ${reward.targetScore}` : ''}`
      : reward.targetScore
        ? `≥ ${reward.targetScore}`
        : '达标';

  const currentMembers = extra?.currentMembers ?? [];

  mount.innerHTML = `
    <section class="reward-view" data-testid="reward-view">
      <div class="reward-singlepage-grid">
        <aside class="reward-left-col">
          <div class="reward-clear-card">
            <div class="reward-eyebrow">LIVE CLEAR · 演出达标</div>
            <h2 class="reward-title">击败「${escapeHtml(reward.enemyName)}」</h2>
            <div class="reward-node-chip">${nodeMeta.icon} ${nodeMeta.label}</div>
            <div class="reward-battle-stats">
              <div class="reward-stat-box"><span>演出得分</span><strong>${scoreDisplay}</strong></div>
              <div class="reward-stat-box"><span>用时回合</span><strong>${reward.turnsUsed} / ${reward.maxTurns}</strong></div>
              <div class="reward-stat-box"><span>速通折算</span><strong>+${reward.turnBonusGold} 金</strong></div>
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

            ${
              reward.bonusCraftedCard && bonusCardDef
                ? `
              <div class="reward-loot-card is-relic ${reward.bonusCraftedCard.claimed ? 'is-claimed' : ''}" data-testid="reward-bonus-card-box">
                <div class="reward-loot-info">
                  <div class="reward-loot-title">✨ 特殊战限定工艺稀有卡</div>
                  <div class="reward-loot-value">【${escapeHtml(bonusCardDef.name)}】· ${escapeHtml(CARD_CRAFT_META[reward.bonusCraftedCard.craft].badge)}</div>
                  <div class="reward-loot-formula">${escapeHtml(bonusCardDef.text)}</div>
                </div>
                <button type="button" class="shell-btn ${reward.bonusCraftedCard.claimed ? 'shell-btn-ghost' : 'shell-btn-primary'}"
                  id="btn-claim-bonus-card" ${reward.bonusCraftedCard.claimed ? 'disabled' : ''}>
                  ${reward.bonusCraftedCard.claimed ? '✓ 已收入' : '收入卡组'}
                </button>
              </div>
            `
                : ''
            }
          </div>

          ${
            reward.charPack
              ? `<section class="reward-pack-section" data-testid="reward-char-pack-section">${renderCharPackHtml(reward.charPack, currentMembers, { testPrefix: 'reward-char-pack', pity: extra?.charPity })}</section>`
              : ''
          }

          ${
            reward.pack
              ? `<section class="reward-pack-section" data-testid="reward-pack-section">${renderCardPackHtml(reward.pack, { testPrefix: 'reward-pack' })}</section>`
              : ''
          }
        </div>
      </div>

      <footer class="reward-footer">
        <span class="reward-footer-tip">
          ${
            unclaimedCount > 0
              ? '提示：直接离开时会自动领取未点击的金币与遗物。'
              : packDone && charPackDone
                ? '本场战利品已全部结算完毕，继续下一站演出！'
                : '可以拆开右侧角色招募包或通用卡牌包，也可直接离开。'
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
  mount.querySelector('#btn-claim-relic')?.addEventListener('click', () => callbacks.onClaimRelic());
  mount.querySelector('#btn-claim-bonus-card')?.addEventListener('click', () => callbacks.onClaimBonusCard?.());
  mount.querySelector('#btn-reward-continue')?.addEventListener('click', () => {
    hideSharedCardTooltip();
    callbacks.onContinue();
  });

  if (reward.charPack) {
    const charHost = mount.querySelector<HTMLElement>('[data-testid="reward-char-pack-section"]');
    if (charHost) {
      bindCharPackEvents(
        charHost,
        reward.charPack,
        currentMembers,
        {
          onOpenPack: () => callbacks.onOpenCharPack?.(),
          onPickMember: (id, slot) => callbacks.onPickCharPackMember?.(id, slot),
          onAbandonPack: () => callbacks.onAbandonCharPack?.(),
        },
        { testPrefix: 'reward-char-pack', pity: extra?.charPity },
      );
    }
  }

  if (reward.pack) {
    const packHost = mount.querySelector<HTMLElement>('[data-testid="reward-pack-section"]');
    if (packHost) {
      bindCardPackEvents(packHost, {
        onOpenPack: () => callbacks.onOpenPack?.(),
        onDecideCard: (idx, dec) => callbacks.onDecidePackCard?.(idx, dec),
        onRecycleAll: () => callbacks.onRecycleAllPack?.(),
        onConfirm: () => callbacks.onConfirmPack?.(),
      });
    }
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

  renderRewardView(
    mount,
    reward,
    {
      onClaimGold: () => {
        const res = claimRewardGold(run);
        onChange(res.ok ? `已领取 +${res.amount} 金币并自动存档` : '金币已领取');
      },
      onClaimRelic: () => {
        const res = claimRewardRelic(run);
        const name = res.relicId ? (RELIC_BY_ID.get(res.relicId)?.name ?? res.relicId) : '遗物';
        onChange(res.ok ? `已收下遗物「${name}」并自动存档` : '遗物已领取');
      },
      onClaimBonusCard: () => {
        const res = claimRewardBonusCraftedCard(run);
        const name = res.cardId ? (CARD_BY_ID.get(res.cardId)?.name ?? res.cardId) : '卡牌';
        onChange(res.ok ? `已收入工艺稀有卡【${name}】` : '奖励已领取');
      },
      onOpenCharPack: () => {
        if (openRewardCharPack(run).ok) onChange('角色招募包已撕开！请选择 1 位成员留下或全部放弃回收');
      },
      onPickCharPackMember: (memberDefId, replaceSlotIndex) => {
        const res = pickRewardCharPackMember(run, memberDefId, replaceSlotIndex);
        onChange(res.ok ? (res.summary ?? '招募完成！') : (res.reason ?? '招募失败'));
      },
      onAbandonCharPack: () => {
        const res = abandonRewardCharPack(run);
        onChange(res.ok ? `已放弃全部候选并回收 +${res.goldGained} 金币` : (res.reason ?? '操作失败'));
      },
      onOpenPack: () => {
        if (openRewardPack(run).ok) onChange('卡包已撕开！请逐张选择「收入卡组」或「回收换金」');
      },
      onDecidePackCard: (idx, decision) => {
        if (decideRewardPackCard(run, idx, decision).ok) {
          onChange(decision === 'keep' ? '已标记为收入卡组' : '已标记为回收换金');
        }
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
    },
    { currentMembers: run.state.members, charPity: run.state.charPity },
  );
}
