/**
 * 战后奖励结算视图（P2-1d）
 * 展示剩余回合 15 金币/回合折算、精英/Boss 排练点、以及【左 2 通用 + 右 1 LV2+ 专属】三选一卡池。
 */
import { CARD_BY_ID, MEMBER_BY_ID, RELIC_BY_ID } from '../content/catalog';
import type { CardColor, CardDef, CardRarity } from '../content/types';
import {
  claimRewardGold,
  claimRewardRehearsal,
  claimRewardRelic,
  getActiveReward,
  GOLD_PER_REMAINING_TURN,
  leaveRewardRoom,
  pickRewardCard,
  skipRewardCard,
} from '../game/reward';
import { RUN_PHASE_LABELS, type RunController } from '../game/run-state';
import type { BattleRewardPayload, RewardCardOption } from '../game/run-types';
import { NODE_KIND_META } from './map-view';

export interface RewardViewCallbacks {
  onClaimGold: () => void;
  onClaimRehearsal: () => void;
  onClaimRelic: () => void;
  onPickCard: (cardId: string) => void;
  onSkipCard: () => void;
  onContinue: () => void;
}

const COLOR_LABELS: Record<CardColor, string> = {
  red: '红 · 表现',
  blue: '蓝 · 调度',
  yellow: '黄 · 演出',
  green: '绿 · 增益状态',
  purple: '紫 · 负面状态',
  black: '黑 · 诅咒',
  gray: '灰 · 杂音',
  white: '白 · 中立',
  prism: '彩 · 全色',
};

const RARITY_LABELS: Record<CardRarity, string> = {
  starter: '初始',
  common: '普通',
  uncommon: '进阶',
  rare: '稀有',
  status: '状态',
  token: '衍生',
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatSlotBadge(opt: RewardCardOption): { label: string; badgeClass: string; tip: string } {
  if (opt.slotKind === 'general') {
    return {
      label: `通用槽 ${opt.slotIndex + 1}`,
      badgeClass: 'slot-general',
      tip: '左侧 2 格永远仅从通用卡池抽取，不受队伍人数稀释',
    };
  }
  if (opt.slotKind === 'exclusive') {
    const owner = opt.ownerMemberId ? MEMBER_BY_ID.get(opt.ownerMemberId)?.name ?? opt.ownerMemberId : '角色';
    return {
      label: `LV2+ 专属 · ${owner}`,
      badgeClass: 'slot-exclusive',
      tip: `来自已升至 LV2+ 角色「${owner}」的专属掉落池`,
    };
  }
  const reasonText =
    opt.fallbackReason === 'no_lv2_member'
      ? '暂无 LV2+ 角色 · 降级通用'
      : '专属池暂空 · 降级通用';
  return {
    label: `第 3 槽 · ${reasonText}`,
    badgeClass: 'slot-fallback',
    tip: '当队伍中有角色升至 LV2/LV3 后，此槽位将优先掉落对应角色专属卡',
  };
}

function renderCardTags(card: CardDef): string {
  const tags: string[] = [];
  if (card.retain) tags.push('保留');
  if (card.exhaust) tags.push('消耗');
  if (card.backstageSupport) tags.push('后台支援');
  if (card.backstagePerform) tags.push('后台演出');
  if (tags.length === 0) return '';
  return `<div class="reward-card-tags">${tags.map((t) => `<span>${t}</span>`).join('')}</div>`;
}

function renderCardOption(opt: RewardCardOption, reward: BattleRewardPayload): string {
  const card = CARD_BY_ID.get(opt.cardId);
  if (!card) return '';
  const badge = formatSlotBadge(opt);
  const done = Boolean(reward.pickedCardId) || reward.skippedCard;
  const isPicked = reward.pickedCardId === opt.cardId;
  const stateClass = isPicked ? 'is-picked' : done ? 'is-dimmed' : 'is-selectable';

  return `
    <article class="reward-card-slot ${stateClass}" data-testid="reward-card-slot-${opt.slotIndex}">
      <div class="reward-slot-badge ${badge.badgeClass}" title="${escapeHtml(badge.tip)}">${escapeHtml(badge.label)}</div>
      <button
        type="button"
        class="reward-card-btn color-${card.color} rarity-${card.rarity}"
        data-pick-card="${escapeHtml(card.id)}"
        data-testid="reward-pick-${escapeHtml(card.id)}"
        ${done ? 'disabled' : ''}
      >
        <div class="reward-card-head">
          <strong>${escapeHtml(card.name)}</strong>
          <span class="reward-rarity-tag rarity-${card.rarity}">${RARITY_LABELS[card.rarity]}</span>
        </div>
        <div class="reward-card-color">${COLOR_LABELS[card.color]}</div>
        <p class="reward-card-text">${escapeHtml(card.text)}</p>
        ${renderCardTags(card)}
        <div class="reward-card-cta">
          ${isPicked ? '✓ 已加入主牌组' : done ? '已结束选卡' : '点击收入卡组'}
        </div>
      </button>
    </article>
  `;
}

export function renderRewardView(
  mount: HTMLElement,
  reward: BattleRewardPayload,
  callbacks: RewardViewCallbacks,
): void {
  const nodeMeta = NODE_KIND_META[reward.nodeKind];
  const cardDone = Boolean(reward.pickedCardId) || reward.skippedCard;
  const relicDef = reward.relicId ? RELIC_BY_ID.get(reward.relicId) : undefined;
  const unclaimedCount =
    (reward.goldClaimed ? 0 : 1) +
    (reward.rehearsalPoints > 0 && !reward.rehearsalClaimed ? 1 : 0) +
    (reward.relicId && !reward.relicClaimed ? 1 : 0);

  const relicGoldPart = reward.relicBonusGold ? ` + 遗物 ${reward.relicBonusGold}` : '';
  const goldFormula = `基础 ${reward.baseGold} + 剩余 ${reward.remainingTurns} 回合 × ${GOLD_PER_REMAINING_TURN}${relicGoldPart} = ${reward.totalGold} 金币`;

  mount.innerHTML = `
    <section class="reward-view" data-testid="reward-view">
      <header class="reward-header">
        <div>
          <div class="reward-eyebrow">LIVE CLEAR · 演出达标结算</div>
          <h2 class="reward-title">✨ 演出大成功！击败「${escapeHtml(reward.enemyName)}」</h2>
          <p class="reward-subtitle">
            <span>${nodeMeta.icon} ${nodeMeta.label}</span>
            <span>·</span>
            <span>用时 <strong>${reward.turnsUsed} / ${reward.maxTurns}</strong> 回合</span>
            <span>·</span>
            <span>剩余 <strong>${reward.remainingTurns}</strong> 回合折算 <strong>+${reward.turnBonusGold}</strong> 金币</span>
          </p>
        </div>
        <div class="reward-save-badge">💾 奖励已锁入自动存档</div>
      </header>

      <div class="reward-loot-row">
        <div class="reward-loot-card ${reward.goldClaimed ? 'is-claimed' : ''}" data-testid="reward-gold-box">
          <div class="reward-loot-info">
            <div class="reward-loot-title">💰 演出票房与提早达标奖励</div>
            <div class="reward-loot-value">+${reward.totalGold} 金币</div>
            <div class="reward-loot-formula">${goldFormula}</div>
          </div>
          <button
            type="button"
            class="shell-btn ${reward.goldClaimed ? 'shell-btn-ghost' : 'shell-btn-primary'}"
            id="btn-claim-gold"
            data-testid="btn-claim-gold"
            ${reward.goldClaimed ? 'disabled' : ''}
          >${reward.goldClaimed ? '✓ 已领取金币' : `领取 +${reward.totalGold} 金币`}</button>
        </div>

        ${
          reward.rehearsalPoints > 0
            ? `
          <div class="reward-loot-card is-rehearsal ${reward.rehearsalClaimed ? 'is-claimed' : ''}" data-testid="reward-rehearsal-box">
            <div class="reward-loot-info">
              <div class="reward-loot-title">🎵 强敌演出经验 · 排练点</div>
              <div class="reward-loot-value">+${reward.rehearsalPoints} 排练点</div>
              <div class="reward-loot-formula">可在排练室提升成员等级（LV1 解锁被动与初始卡，LV2+ 解锁专属池）</div>
            </div>
            <button
              type="button"
              class="shell-btn ${reward.rehearsalClaimed ? 'shell-btn-ghost' : 'shell-btn-primary'}"
              id="btn-claim-rehearsal"
              data-testid="btn-claim-rehearsal"
              ${reward.rehearsalClaimed ? 'disabled' : ''}
            >${reward.rehearsalClaimed ? '✓ 已领取排练点' : `领取 +${reward.rehearsalPoints} 排练点`}</button>
          </div>
        `
            : ''
        }

        ${
          relicDef
            ? `
          <div class="reward-loot-card ${reward.relicClaimed ? 'is-claimed' : ''}" data-testid="reward-relic-box">
            <div class="reward-loot-info">
              <div class="reward-loot-title">${relicDef.icon ?? '🏅'} 强敌战利品 · 遗物</div>
              <div class="reward-loot-value">${escapeHtml(relicDef.name)}</div>
              <div class="reward-loot-formula">${escapeHtml(relicDef.text)}</div>
            </div>
            <button
              type="button"
              class="shell-btn ${reward.relicClaimed ? 'shell-btn-ghost' : 'shell-btn-primary'}"
              id="btn-claim-relic"
              data-testid="btn-claim-relic"
              ${reward.relicClaimed ? 'disabled' : ''}
            >${reward.relicClaimed ? '✓ 已收下遗物' : '收下遗物'}</button>
          </div>
        `
            : ''
        }
      </div>

      <section class="reward-cards-section">
        <div class="reward-cards-head">
          <div>
            <h3>🃏 战后三选一（2 通用 + 1 专属隔离）</h3>
            <p>左侧 2 格永远来自通用卡池；右侧第 3 格专属于已升至 LV2+ 的成员专属池（暂无 LV2+ 时自动降级为通用卡）。</p>
          </div>
          <button
            type="button"
            class="shell-btn shell-btn-ghost"
            id="btn-skip-card"
            data-testid="btn-skip-card"
            ${cardDone ? 'disabled' : ''}
          >${reward.skippedCard ? '已跳过选卡' : '跳过选卡（保持卡组精简）'}</button>
        </div>

        <div class="reward-cards-grid" data-testid="reward-cards-grid">
          ${reward.cardOptions.map((opt) => renderCardOption(opt, reward)).join('')}
        </div>
      </section>

      <footer class="reward-footer">
        <span class="reward-footer-tip">
          ${
            unclaimedCount > 0
              ? '提示：直接离开时会自动一并领取未点击的金币/排练点。'
              : cardDone
                ? '本场奖励已全部结算完毕，可以继续前进！'
                : '可先挑选 1 张卡牌或跳过选卡，也可以直接离开。'
          }
        </span>
        <button
          type="button"
          class="shell-btn shell-btn-primary reward-continue-btn"
          id="btn-reward-continue"
          data-testid="btn-reward-continue"
        >${reward.isBossVictory ? '🏆 前往巡演战绩结算 →' : '继续前往巡演路线图 →'}</button>
      </footer>
    </section>
  `;

  mount.querySelector('#btn-claim-gold')?.addEventListener('click', () => callbacks.onClaimGold());
  mount.querySelector('#btn-claim-rehearsal')?.addEventListener('click', () => callbacks.onClaimRehearsal());
  mount.querySelector('#btn-claim-relic')?.addEventListener('click', () => callbacks.onClaimRelic());
  mount.querySelector('#btn-skip-card')?.addEventListener('click', () => callbacks.onSkipCard());
  mount.querySelector('#btn-reward-continue')?.addEventListener('click', () => callbacks.onContinue());
  mount.querySelectorAll<HTMLButtonElement>('[data-pick-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cardId = btn.dataset.pickCard;
      if (cardId) callbacks.onPickCard(cardId);
    });
  });
}

/** 直接绑定 RunController 到战后奖励视图，统一处理领奖/选卡/跳过/离开与自动存档 */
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
      onChange(res.ok ? `已领取 +${res.amount} 排练点并自动存档` : '排练点已领取');
    },
    onClaimRelic: () => {
      const res = claimRewardRelic(run);
      const name = res.relicId ? (RELIC_BY_ID.get(res.relicId)?.name ?? res.relicId) : '遗物';
      onChange(res.ok ? `已收下遗物「${name}」并自动存档` : '遗物已领取');
    },
    onPickCard: (cardId) => {
      const res = pickRewardCard(run, cardId);
      const name = CARD_BY_ID.get(cardId)?.name ?? cardId;
      onChange(res.ok ? `已将「${name}」加入主牌组并自动存档` : (res.reason ?? '选卡失败'));
    },
    onSkipCard: () => {
      const res = skipRewardCard(run);
      onChange(res.ok ? '已跳过本次选卡并自动存档' : (res.reason ?? '跳过失败'));
    },
    onContinue: () => {
      const next = leaveRewardRoom(run);
      onChange(`已进入「${RUN_PHASE_LABELS[next]}」，房间存档已自动更新`, true);
    },
  });
}
