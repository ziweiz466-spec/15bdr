/**
 * V5.1 杀戮尖塔式战内暗化舞台奖励子菜单 + 5 选 1 混搭卡包舞台接入（背板与 MVP 海报拆至 reward-stage-backdrop.ts）
 */
import { CARD_BY_ID, RELIC_BY_ID } from '../content/catalog';
import { CARD_CRAFT_META } from '../game/crafts';
import { MIXED_PACK_TIER_META } from '../game/mixed-pack';
import {
  abandonRewardMixedPack,
  claimRewardBonusCraftedCard,
  claimRewardGold,
  claimRewardRelic,
  confirmRewardMixedPack,
  getActiveReward,
  leaveRewardRoom,
  openRewardMixedPack,
  recycleRewardMixedPackSlot,
} from '../game/reward';
import type { RunController } from '../game/run-state';
import type { BattleRewardPayload, CharPackPityState, RunMemberState } from '../game/run-types';
import { getSharedCardTooltip, hideSharedCardTooltip, toReadonlyCardInstance } from './card-renderer';
import { buildCardTooltipData } from './glossary';
import { NODE_KIND_META } from './map-view';
import { bindMixedPackStageEvents, renderMixedPackStageHtml } from './mixed-pack-view';
import { createRunPackStageInspectActions } from './pack-stage-modal';
import { renderMvpPosterHtml } from './reward-stage-backdrop';
import { escapeHtml } from './tooltip';

export interface RewardViewCallbacks {
  onClaimGold: () => void;
  onClaimRelic: () => void;
  onClaimBonusCard?: () => void;
  onOpenMixedPack?: () => void;
  onRecycleMixedPackSlot?: (slotIndex: number) => void;
  onConfirmMixedPack?: (replaceSlotIndex?: number) => void;
  onAbandonMixedPack?: () => void;
  onOpenDeck?: () => void;
  onOpenRoster?: () => void;
  onContinue: () => void;
}

let activeMixedModalOpen = false;
let stagePeeking = false;

export function resetRewardOverlayUiState(): void {
  activeMixedModalOpen = false;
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
  extra?: {
    act?: 1 | 2 | 3;
    currentMembers?: readonly RunMemberState[];
    ownedRelics?: readonly string[];
    charPity?: CharPackPityState;
    deckCount?: number;
  },
): void {
  const nodeMeta = NODE_KIND_META[reward.nodeKind];
  const relicDef = reward.relicId ? RELIC_BY_ID.get(reward.relicId) : undefined;
  const bonusRelicDef = reward.bonusRelicId ? RELIC_BY_ID.get(reward.bonusRelicId) : undefined;
  const bonusCardDef = reward.bonusCraftedCard ? CARD_BY_ID.get(reward.bonusCraftedCard.cardId) : undefined;
  const currentMembers = extra?.currentMembers ?? [];
  const ownedRelics = extra?.ownedRelics ?? [];

  if (activeMixedModalOpen && (!reward.mixedPack || reward.mixedPack.resolved)) {
    activeMixedModalOpen = false;
  }

  const mixedMeta = reward.mixedPack ? MIXED_PACK_TIER_META[reward.mixedPack.tier] : null;
  const tapes: string[] = [
    renderLootTape({
      id: 'btn-claim-gold',
      testId: 'btn-claim-gold',
      icon: '💰',
      iconCls: 'is-gold',
      title: `+${reward.totalGold} 金币`,
      sub: reward.turnBonusGold > 0 ? `含速通奖 +${reward.turnBonusGold} 金` : '基础票房',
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
  if (bonusRelicDef) {
    tapes.push(
      renderLootTape({
        id: 'btn-claim-bonus-relic',
        testId: 'btn-claim-bonus-relic',
        icon: bonusRelicDef.icon ?? '🏅',
        iconCls: 'is-blue',
        title: escapeHtml(bonusRelicDef.name),
        sub: '悬停查看额外遗物效果',
        cta: reward.bonusRelicClaimed ? '✓ 已收' : '收下',
        done: Boolean(reward.bonusRelicClaimed),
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

  if (reward.mixedPack && mixedMeta) {
    tapes.push(
      renderLootTape({
        id: 'btn-open-reward-mixed-pack',
        testId: 'reward-mixed-pack-tape',
        icon: reward.mixedPack.tier === 'master' ? '👑' : reward.mixedPack.tier === 'select' ? '⚡' : '🎁',
        iconCls: 'is-dark',
        title: escapeHtml(mixedMeta.name),
        sub: reward.mixedPack.resolved
          ? escapeHtml(reward.mixedPack.resultSummary ?? '已完成领取')
          : '1+3 默认全收 · 可单向回收换金',
        cta: reward.mixedPack.resolved ? '✓ 完成' : '拆包',
        done: reward.mixedPack.resolved,
      }),
    );
  }

  const modalHtml =
    activeMixedModalOpen && reward.mixedPack
      ? `<div data-testid="reward-mixed-pack-section">${renderMixedPackStageHtml(
          reward.mixedPack,
          currentMembers,
          ownedRelics,
          {
            testPrefix: 'reward-mixed-pack',
            pity: extra?.charPity,
            closeLabel: '返回战利品',
            hasDeckAction: Boolean(callbacks.onOpenDeck),
            hasRosterAction: Boolean(callbacks.onOpenRoster),
            deckCount: extra?.deckCount,
          },
        )}</div>`
      : '';

  mount.closest('.run-reward-container')?.classList.toggle('has-pack-modal', Boolean(modalHtml));
  mount.innerHTML = `
    <div class="reward-overlay-layer ${stagePeeking ? 'is-peeking' : ''} ${modalHtml ? 'has-pack-modal' : ''}" data-testid="reward-overlay-layer">
      <section class="reward-view" data-testid="reward-view">
        ${renderMvpPosterHtml(reward, currentMembers)}
        <div class="v2-printer-unit">
          <div class="v2-printer-head">
            <div class="v2-printer-title-group">
              <span class="v2-printer-led"></span>
              <h2 class="v2-printer-title">${nodeMeta.icon} 战利品小票</h2>
              <span class="d031-tag is-acid">${reward.turnsUsed}/${reward.maxTurns} 回合</span>
            </div>
            <button type="button" class="shell-btn shell-btn-ghost reward-peek-btn" id="btn-toggle-stage-peek" data-testid="btn-toggle-stage-peek">👁 查看舞台</button>
          </div>
          <div class="v2-receipt-mask">
            <div class="v2-thermal-receipt">
              <div class="v2-rc-meta"><span>RECEIPT // ${escapeHtml(reward.nodeKind.toUpperCase())}</span><strong>LIVEHOUSE CLEAR</strong></div>
              <div class="v2-receipt-tapes">${tapes.join('')}</div>
              <div class="v2-rc-footer">
                <div class="v2-rc-barcode"><div class="v2-rc-bars"></div><span>15¥-BAND // THANK YOU</span></div>
                <button type="button" class="shell-btn shell-btn-primary reward-continue-btn" id="btn-reward-continue" data-testid="btn-reward-continue">
                  ${reward.isBossVictory ? ((extra?.act ?? 1) < 3 ? `🚀 进入第 ${(extra?.act ?? 1) + 1} 幕 →` : '🏆 巡演战绩 →') : '继续巡演 →'}
                </button>
              </div>
            </div>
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
  mount.querySelector('#btn-claim-bonus-relic')?.addEventListener('click', () => { tooltip.hide(); callbacks.onClaimRelic(); });
  mount.querySelector('#btn-claim-bonus-card')?.addEventListener('click', () => { tooltip.hide(); callbacks.onClaimBonusCard?.(); });

  if (relicDef) {
    const relicBtn = mount.querySelector<HTMLElement>('#btn-claim-relic');
    relicBtn?.addEventListener('pointerenter', (e) =>
      tooltip.show({ title: `${relicDef.icon ?? '🏅'} ${relicDef.name}`, subtitle: `遗物 · ${relicDef.rarity}`, body: relicDef.text }, e.clientX, e.clientY, { anchorEl: relicBtn, preferSide: 'left', padAnchorX: 8 }),
    );
    relicBtn?.addEventListener('pointerleave', () => tooltip.hide());
  }
  if (bonusRelicDef) {
    const relicBtn2 = mount.querySelector<HTMLElement>('#btn-claim-bonus-relic');
    relicBtn2?.addEventListener('pointerenter', (e) =>
      tooltip.show({ title: `${bonusRelicDef.icon ?? '🏅'} ${bonusRelicDef.name}`, subtitle: `遗物 · ${bonusRelicDef.rarity}`, body: bonusRelicDef.text }, e.clientX, e.clientY, { anchorEl: relicBtn2, preferSide: 'left', padAnchorX: 8 }),
    );
    relicBtn2?.addEventListener('pointerleave', () => tooltip.hide());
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
  mount.querySelector('#btn-open-reward-mixed-pack')?.addEventListener('click', () => {
    activeMixedModalOpen = true;
    renderRewardView(mount, reward, callbacks, extra);
  });
  mount.querySelector('#btn-reward-continue')?.addEventListener('click', () => {
    hideSharedCardTooltip();
    resetRewardOverlayUiState();
    callbacks.onContinue();
  });

  const mixedHost = mount.querySelector<HTMLElement>('[data-testid="reward-mixed-pack-section"]');
  if (mixedHost && reward.mixedPack) {
    bindMixedPackStageEvents(mixedHost, reward.mixedPack, currentMembers, {
      onOpenPack: () => callbacks.onOpenMixedPack?.(),
      onRecycleSlot: (slotIndex) => {
        callbacks.onRecycleMixedPackSlot?.(slotIndex);
      },
      onConfirmPack: (replaceSlot) => {
        activeMixedModalOpen = false;
        callbacks.onConfirmMixedPack?.(replaceSlot);
      },
      onAbandonPack: () => {
        activeMixedModalOpen = false;
        callbacks.onAbandonMixedPack?.();
      },
      onClose: () => {
        activeMixedModalOpen = false;
        renderRewardView(mount, reward, callbacks, extra);
      },
      onOpenDeck: callbacks.onOpenDeck,
      onOpenRoster: callbacks.onOpenRoster,
    }, { testPrefix: 'reward-mixed-pack' });
  }
}

export function mountRewardRoom(
  mount: HTMLElement,
  run: RunController,
  onChange: (toastMsg: string, clearRecovered?: boolean) => void,
  onHudRefresh?: () => void,
): void {
  const rerenderInPlace = () => {
    const latest = getActiveReward(run.state);
    if (!latest) return;
    onHudRefresh?.();
    render(latest);
  };

  const render = (reward: BattleRewardPayload) => {
    const inspect = createRunPackStageInspectActions(run, rerenderInPlace);
    renderRewardView(mount, reward, {
      onClaimGold: () => { claimRewardGold(run); rerenderInPlace(); },
      onClaimRelic: () => { claimRewardRelic(run); rerenderInPlace(); },
      onClaimBonusCard: () => { claimRewardBonusCraftedCard(run); rerenderInPlace(); },
      onOpenMixedPack: () => { if (openRewardMixedPack(run).ok) rerenderInPlace(); },
      onRecycleMixedPackSlot: (slotIndex) => {
        const res = recycleRewardMixedPackSlot(run, slotIndex);
        if (res.ok) rerenderInPlace();
        else onChange(res.reason ?? '回收失败');
      },
      onConfirmMixedPack: (replaceSlot) => {
        const res = confirmRewardMixedPack(run, typeof replaceSlot === 'number' ? { replaceSlotIndex: replaceSlot } : undefined);
        if (res.ok) rerenderInPlace();
        else onChange(res.reason ?? '结算失败');
      },
      onAbandonMixedPack: () => {
        const res = abandonRewardMixedPack(run);
        if (res.ok) rerenderInPlace();
        else onChange(res.reason ?? '操作失败');
      },
      onOpenDeck: inspect.onOpenDeck,
      onOpenRoster: inspect.onOpenRoster,
      onContinue: () => {
        leaveRewardRoom(run);
        onChange('', true);
      },
    }, {
      act: run.state.act,
      currentMembers: run.state.members,
      ownedRelics: run.state.relicIds,
      charPity: run.state.charPity,
      deckCount: inspect.deckCount,
    });
  };

  const initial = getActiveReward(run.state);
  if (initial) render(initial);
}
