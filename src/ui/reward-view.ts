/**
 * P3-8c 杀戮尖塔式战内暗化舞台奖励子菜单 + 52px 紧凑战利品胶带条（背板与 MVP 海报拆至 reward-stage-backdrop.ts）
 */
import { CARD_BY_ID, RELIC_BY_ID } from '../content/catalog';
import { PACK_TIER_META } from '../game/card-pack';
import { CHAR_PACK_TIER_META } from '../game/char-pack';
import { CARD_CRAFT_META } from '../game/crafts';
import {
  abandonRewardCharPack,
  claimRewardBonusCraftedCard,
  claimRewardGold,
  claimRewardRelic,
  confirmRewardPack,
  decideRewardPackCard,
  getActiveReward,
  leaveRewardRoom,
  openRewardCharPack,
  openRewardPack,
  pickRewardCharPackMember,
  recycleAllRewardPackCards,
} from '../game/reward';
import { RUN_PHASE_LABELS, type RunController } from '../game/run-state';
import type { BattleRewardPayload, CharPackPityState, RunMemberState } from '../game/run-types';
import { bindCardPackEvents, renderCardPackHtml } from './card-pack-view';
import { bindCharPackEvents, renderCharPackHtml } from './char-pack-view';
import { getSharedCardTooltip, hideSharedCardTooltip, toReadonlyCardInstance } from './card-renderer';
import { buildCardTooltipData } from './glossary';
import { NODE_KIND_META } from './map-view';
import { renderMvpPosterHtml } from './reward-stage-backdrop';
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
  onContinue: () => void;
}

type RewardModalKind = 'char_pack' | 'card_pack' | null;
let activeRewardModal: RewardModalKind = null;
let stagePeeking = false;

export function resetRewardOverlayUiState(): void {
  activeRewardModal = null;
  stagePeeking = false;
}

function renderLootTape(opts: {
  id: string;
  testId: string;
  icon: string;
  iconCls?: string;
  title: string;
  sub: string;
  cta: string;
  done: boolean;
}): string {
  return `
    <button type="button" class="loot-tape is-clickable ${opts.done ? 'is-done' : ''}" id="${opts.id}" data-testid="${opts.testId}" ${opts.done ? 'disabled' : ''}>
      <div class="loot-tape-left">
        <span class="loot-tape-icon ${opts.iconCls ?? ''}">${opts.icon}</span>
        <div class="loot-tape-text">
          <span class="loot-tape-title">${opts.title}</span>
          <span class="loot-tape-sub">${opts.sub}</span>
        </div>
      </div>
      <span class="reward-tape-cta">${opts.cta}</span>
    </button>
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
  const currentMembers = extra?.currentMembers ?? [];

  if (activeRewardModal === 'char_pack' && (!reward.charPack || reward.charPack.resolved)) activeRewardModal = null;
  if (activeRewardModal === 'card_pack' && (!reward.pack || reward.pack.confirmed)) activeRewardModal = null;

  const charPackMeta = reward.charPack ? CHAR_PACK_TIER_META[reward.charPack.tier] : null;
  const cardPackMeta = reward.pack ? PACK_TIER_META[reward.pack.tier] : null;

  const tapes: string[] = [
    renderLootTape({
      id: 'btn-claim-gold',
      testId: 'btn-claim-gold',
      icon: '💰',
      iconCls: 'is-gold',
      title: `+${reward.totalGold} 金币`,
      sub: reward.remainingTurns > 0 ? `含速通 ${reward.remainingTurns} 回合` : '基础票房',
      cta: reward.goldClaimed ? '✓ 已领' : '领取',
      done: reward.goldClaimed,
    }),
  ];

  if (relicDef) {
    tapes.push(
      renderLootTape({
        id: 'btn-claim-relic',
        testId: 'btn-claim-relic',
        icon: relicDef.icon ?? '🏅',
        iconCls: 'is-blue',
        title: escapeHtml(relicDef.name),
        sub: '悬停查看遗物效果',
        cta: reward.relicClaimed ? '✓ 已收' : '收下',
        done: Boolean(reward.relicClaimed),
      }),
    );
  }

  if (reward.bonusCraftedCard && bonusCardDef) {
    tapes.push(
      renderLootTape({
        id: 'btn-claim-bonus-card',
        testId: 'btn-claim-bonus-card',
        icon: '✨',
        iconCls: 'is-dark',
        title: `${escapeHtml(bonusCardDef.name)} · ${escapeHtml(CARD_CRAFT_META[reward.bonusCraftedCard.craft].badge)}`,
        sub: '特殊战限定工艺稀有卡',
        cta: reward.bonusCraftedCard.claimed ? '✓ 已收' : '收入',
        done: reward.bonusCraftedCard.claimed,
      }),
    );
  }

  if (reward.charPack && charPackMeta) {
    tapes.push(
      renderLootTape({
        id: 'btn-open-reward-char-pack',
        testId: 'reward-char-pack-tape',
        icon: '🎤',
        title: escapeHtml(charPackMeta.name),
        sub: reward.charPack.resolved ? '已完成招募' : '3 选 1 招募乐手 / 同名升星',
        cta: reward.charPack.resolved ? '✓ 完成' : '拆包',
        done: reward.charPack.resolved,
      }),
    );
  }

  if (reward.pack && cardPackMeta) {
    tapes.push(
      renderLootTape({
        id: 'btn-open-reward-card-pack',
        testId: 'reward-pack-tape',
        icon: reward.pack.tier === 'master' ? '👑' : '🃏',
        iconCls: 'is-dark',
        title: escapeHtml(cardPackMeta.name),
        sub: reward.pack.confirmed ? '已结算入库 / 回收' : '3 张通用卡 · 逐张收入或回收',
        cta: reward.pack.confirmed ? '✓ 完成' : '拆包',
        done: reward.pack.confirmed,
      }),
    );
  }

  const modalHtml =
    activeRewardModal === 'char_pack' && reward.charPack
      ? `<div class="modal-overlay" id="reward-pack-modal"><div class="reward-pack-modal-card" data-testid="reward-char-pack-section"><div class="modal-head"><h3>🎤 拆开角色招募包</h3><button type="button" class="shell-btn shell-btn-ghost" id="btn-close-pack-modal">返回战利品</button></div>${renderCharPackHtml(reward.charPack, currentMembers, { testPrefix: 'reward-char-pack', pity: extra?.charPity })}</div></div>`
      : activeRewardModal === 'card_pack' && reward.pack
        ? `<div class="modal-overlay" id="reward-pack-modal"><div class="reward-pack-modal-card" data-testid="reward-pack-section"><div class="modal-head"><h3>🃏 拆开演出卡牌包</h3><button type="button" class="shell-btn shell-btn-ghost" id="btn-close-pack-modal">返回战利品</button></div>${renderCardPackHtml(reward.pack, { testPrefix: 'reward-pack' })}</div></div>`
        : '';

  mount.innerHTML = `
    <div class="reward-overlay-layer ${stagePeeking ? 'is-peeking' : ''}" data-testid="reward-overlay-layer">
      <section class="reward-view" data-testid="reward-view">
        ${renderMvpPosterHtml(reward, currentMembers)}
        <div class="reward-right-pane">
          <div class="reward-pane-top">
            <h2 class="reward-pane-title"><span>${nodeMeta.icon}</span><span>战利品</span><span class="d031-tag is-ink">${reward.turnsUsed}/${reward.maxTurns} 回合</span></h2>
            <button type="button" class="shell-btn shell-btn-ghost reward-peek-btn" id="btn-toggle-stage-peek" data-testid="btn-toggle-stage-peek">👁 查看舞台</button>
          </div>
          <div class="reward-tape-list">${tapes.join('')}</div>
          <div class="reward-pane-foot">
            <button type="button" class="shell-btn shell-btn-primary reward-continue-btn" id="btn-reward-continue" data-testid="btn-reward-continue">
              ${reward.isBossVictory ? '🏆 巡演战绩 →' : '继续巡演 →'}
            </button>
          </div>
        </div>
      </section>
      <div class="reward-peek-return-bar">
        <button type="button" class="shell-btn shell-btn-primary" id="btn-return-reward-menu" data-testid="btn-return-reward-menu">← 返回战利品菜单</button>
      </div>
    </div>
    ${modalHtml}
  `;

  const tooltip = getSharedCardTooltip();
  mount.querySelector('#btn-claim-gold')?.addEventListener('click', () => callbacks.onClaimGold());
  mount.querySelector('#btn-claim-relic')?.addEventListener('click', () => { tooltip.hide(); callbacks.onClaimRelic(); });
  mount.querySelector('#btn-claim-bonus-card')?.addEventListener('click', () => { tooltip.hide(); callbacks.onClaimBonusCard?.(); });

  if (relicDef) {
    const relicBtn = mount.querySelector<HTMLElement>('#btn-claim-relic');
    relicBtn?.addEventListener('pointerenter', (e) =>
      tooltip.show({ title: `${relicDef.icon ?? '🏅'} ${relicDef.name}`, subtitle: `遗物 · ${relicDef.rarity}`, body: relicDef.text }, e.clientX, e.clientY, { anchorEl: relicBtn, preferSide: 'left', padAnchorX: 8 }),
    );
    relicBtn?.addEventListener('pointerleave', () => tooltip.hide());
  }

  if (reward.bonusCraftedCard && bonusCardDef) {
    const bonusBtn = mount.querySelector<HTMLElement>('#btn-claim-bonus-card');
    const cardInst = toReadonlyCardInstance({ uid: 'bonus_preview', defId: bonusCardDef.id, craft: reward.bonusCraftedCard.craft });
    if (bonusBtn && cardInst) {
      const tipData = buildCardTooltipData(null, cardInst, cardInst.text, {});
      bonusBtn.addEventListener('pointerenter', (e) => tooltip.show(tipData, e.clientX, e.clientY, { anchorEl: bonusBtn, preferSide: 'left', padAnchorX: 8 }));
      bonusBtn.addEventListener('pointerleave', () => tooltip.hide());
    }
  }

  mount.querySelector('#btn-toggle-stage-peek')?.addEventListener('click', () => {
    stagePeeking = true;
    mount.querySelector('.reward-overlay-layer')?.classList.add('is-peeking');
  });
  mount.querySelector('#btn-return-reward-menu')?.addEventListener('click', () => {
    stagePeeking = false;
    mount.querySelector('.reward-overlay-layer')?.classList.remove('is-peeking');
  });

  mount.querySelector('#btn-open-reward-char-pack')?.addEventListener('click', () => {
    activeRewardModal = 'char_pack';
    if (reward.charPack && !reward.charPack.opened) callbacks.onOpenCharPack?.();
    else renderRewardView(mount, reward, callbacks, extra);
  });
  mount.querySelector('#btn-open-reward-card-pack')?.addEventListener('click', () => {
    activeRewardModal = 'card_pack';
    if (reward.pack && !reward.pack.opened) callbacks.onOpenPack?.();
    else renderRewardView(mount, reward, callbacks, extra);
  });
  mount.querySelector('#btn-close-pack-modal')?.addEventListener('click', () => {
    hideSharedCardTooltip();
    activeRewardModal = null;
    renderRewardView(mount, reward, callbacks, extra);
  });
  mount.querySelector('#btn-reward-continue')?.addEventListener('click', () => {
    hideSharedCardTooltip();
    resetRewardOverlayUiState();
    callbacks.onContinue();
  });

  const charHost = mount.querySelector<HTMLElement>('[data-testid="reward-char-pack-section"]');
  if (charHost && reward.charPack) {
    bindCharPackEvents(charHost, reward.charPack, currentMembers, {
      onOpenPack: () => callbacks.onOpenCharPack?.(),
      onPickMember: (id, slot) => { activeRewardModal = null; callbacks.onPickCharPackMember?.(id, slot); },
      onAbandonPack: () => { activeRewardModal = null; callbacks.onAbandonCharPack?.(); },
    }, { testPrefix: 'reward-char-pack', pity: extra?.charPity });
  }

  const packHost = mount.querySelector<HTMLElement>('[data-testid="reward-pack-section"]');
  if (packHost && reward.pack) {
    bindCardPackEvents(packHost, {
      onOpenPack: () => callbacks.onOpenPack?.(),
      onDecideCard: (idx, dec) => callbacks.onDecidePackCard?.(idx, dec),
      onRecycleAll: () => callbacks.onRecycleAllPack?.(),
      onConfirm: () => { activeRewardModal = null; callbacks.onConfirmPack?.(); },
    });
  }
}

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
      onChange(res.ok ? `已领取 +${res.amount} 金币` : '金币已领取');
    },
    onClaimRelic: () => {
      const res = claimRewardRelic(run);
      const name = res.relicId ? (RELIC_BY_ID.get(res.relicId)?.name ?? res.relicId) : '遗物';
      onChange(res.ok ? `已收下遗物「${name}」` : '遗物已领取');
    },
    onClaimBonusCard: () => {
      const res = claimRewardBonusCraftedCard(run);
      const name = res.cardId ? (CARD_BY_ID.get(res.cardId)?.name ?? res.cardId) : '卡牌';
      onChange(res.ok ? `已收入工艺稀有卡【${name}】` : '奖励已领取');
    },
    onOpenCharPack: () => { if (openRewardCharPack(run).ok) onChange('角色招募包已撕开！'); },
    onPickCharPackMember: (id, slot) => {
      const res = pickRewardCharPackMember(run, id, slot);
      onChange(res.ok ? (res.summary ?? '招募完成！') : (res.reason ?? '招募失败'));
    },
    onAbandonCharPack: () => {
      const res = abandonRewardCharPack(run);
      onChange(res.ok ? `已回收 +${res.goldGained} 金币` : (res.reason ?? '操作失败'));
    },
    onOpenPack: () => { if (openRewardPack(run).ok) onChange('卡包已撕开！'); },
    onDecidePackCard: (idx, decision) => { if (decideRewardPackCard(run, idx, decision).ok) onChange(''); },
    onRecycleAllPack: () => { if (recycleAllRewardPackCards(run).ok) onChange('已全标回收换金'); },
    onConfirmPack: () => {
      const res = confirmRewardPack(run);
      onChange(res.ok ? `收入 ${res.keptCount} 张牌，回收 +${res.recycledGold} 金` : (res.reason ?? '请完成选择'));
    },
    onContinue: () => {
      const next = leaveRewardRoom(run);
      onChange(`进入「${RUN_PHASE_LABELS[next]}」`, true);
    },
  }, { currentMembers: run.state.members, charPity: run.state.charPity });
}
