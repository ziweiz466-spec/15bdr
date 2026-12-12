/**
 * V5.2 第 6 层纯遗物赞助宝箱视图（D-037 #7：纯遗物展示与领取，无金币/无能力加成文案）
 */
import { RELIC_BY_ID } from '../content/catalog';
import {
  claimSponsorChest,
  ensureChestRoom,
  leaveChestRoom,
  openSponsorChest,
} from '../game/chest';
import type { RunController } from '../game/run-state';
import type { ChestPayload } from '../game/run-types';
import { escapeHtml } from './tooltip';

export interface ChestViewCallbacks {
  onOpenChest: () => void;
  onClaimChest: () => void;
  onLeave: () => void;
}

const RARITY_LABEL: Record<string, string> = {
  common: '普通遗物',
  uncommon: '进阶遗物',
  rare: '稀有遗物',
  boss: '首领遗物',
};

export function renderChestView(
  mount: HTMLElement,
  chest: ChestPayload,
  callbacks: ChestViewCallbacks,
): void {
  const relic = chest.relicId ? RELIC_BY_ID.get(chest.relicId) : undefined;
  const hasGoldFallback = !relic && chest.bonusGold > 0;

  const stageHtml = !chest.opened
    ? `
      <div class="chest-stage" data-testid="chest-closed">
        <div class="chest-crate-icon">🎁</div>
        <p class="chest-crate-desc">第 6 层巡演补给箱 · 开启查看补给</p>
        <button type="button" class="shell-btn shell-btn-primary chest-open-btn" id="btn-open-chest" data-testid="btn-open-chest">
          ✨ 开启赞助宝箱
        </button>
      </div>
    `
    : `
      <div class="chest-stage is-opened" data-testid="chest-opened">
        ${
          relic
            ? `
              <article class="chest-relic-card rarity-${relic.rarity}" data-testid="chest-relic-card" data-relic-id="${escapeHtml(relic.id)}">
                <div class="chest-relic-icon">${relic.icon ?? '🏅'}</div>
                <div class="chest-relic-body">
                  <div class="chest-relic-head">
                    <strong>${escapeHtml(relic.name)}</strong>
                    <span class="chest-relic-rarity">${RARITY_LABEL[relic.rarity] ?? relic.rarity}</span>
                  </div>
                  <p class="chest-relic-text">${escapeHtml(relic.text)}</p>
                </div>
              </article>
            `
            : hasGoldFallback
              ? `
                <article class="chest-relic-card" data-testid="chest-gold-card">
                  <div class="chest-relic-icon">💰</div>
                  <div class="chest-relic-body">
                    <div class="chest-relic-head">
                      <strong>巡演赞助经费 +${chest.bonusGold} 金</strong>
                    </div>
                    <p class="chest-relic-text">赞助方提供了巡演差旅现金补贴。</p>
                  </div>
                </article>
              `
              : `
                <article class="chest-relic-card" data-testid="chest-fallback-card">
                  <div class="chest-relic-icon">✨</div>
                  <div class="chest-relic-body">
                    <div class="chest-relic-head">
                      <strong>赞助遗物池已全收集</strong>
                    </div>
                    <p class="chest-relic-text">普通遗物池已全部集齐。</p>
                  </div>
                </article>
              `
        }
      </div>
    `;

  mount.innerHTML = `
    <section class="chest-view" data-testid="chest-view">
      <header class="chest-header">
        <div class="chest-head-left">
          <h2 class="chest-title">🎁 第 6 层赞助宝箱</h2>
          <span class="d031-tag is-info">纯遗物补给</span>
        </div>
        <button
          type="button"
          class="shell-btn ${!chest.opened || chest.claimed ? 'shell-btn-primary' : 'shell-btn-ghost'}"
          id="btn-chest-continue"
          data-testid="btn-chest-continue"
        >继续巡演 →</button>
      </header>

      ${stageHtml}

      ${
        chest.opened
          ? `
            <footer class="chest-footer">
              <button
                type="button"
                class="shell-btn ${chest.claimed ? 'shell-btn-ghost' : 'shell-btn-primary'} chest-claim-btn"
                id="btn-claim-chest"
                data-testid="btn-claim-chest"
                ${chest.claimed ? 'disabled' : ''}
              >${chest.claimed ? '✓ 已收入行囊' : (hasGoldFallback ? `💰 领取 +${chest.bonusGold} 金` : '🏅 收下遗物')}</button>
            </footer>
          `
          : ''
      }
    </section>
  `;

  mount.querySelector('#btn-open-chest')?.addEventListener('click', () => callbacks.onOpenChest());
  mount.querySelector('#btn-claim-chest')?.addEventListener('click', () => callbacks.onClaimChest());
  mount.querySelector('#btn-chest-continue')?.addEventListener('click', () => callbacks.onLeave());
}

/** 绑定 RunController 到第 6 层赞助宝箱视图 */
export function mountChestRoom(
  mount: HTMLElement,
  run: RunController,
  onChange: (toastMsg: string, clearRecovered?: boolean) => void,
): void {
  const chest = ensureChestRoom(run);
  if (!chest) return;

  renderChestView(mount, chest, {
    onOpenChest: () => {
      const res = openSponsorChest(run);
      const relicName = res.chest?.relicId ? (RELIC_BY_ID.get(res.chest.relicId)?.name ?? res.chest.relicId) : null;
      const goldAmt = res.chest?.bonusGold ?? 0;
      onChange(
        res.ok
          ? relicName
            ? `开启赞助宝箱！发现遗物「${relicName}」`
            : goldAmt > 0
              ? `开启赞助宝箱！获得赞助经费 +${goldAmt} 金`
              : '开启赞助宝箱！普通遗物池已全收集'
          : '',
      );
    },
    onClaimChest: () => {
      const res = claimSponsorChest(run);
      const relicName = res.relicId ? (RELIC_BY_ID.get(res.relicId)?.name ?? res.relicId) : null;
      onChange(
        res.ok
          ? relicName
            ? `已收下遗物「${relicName}」`
            : res.gold > 0
              ? `已领取赞助经费 +${res.gold} 金`
              : ''
          : '',
      );
    },
    onLeave: () => {
      leaveChestRoom(run);
      onChange('', true);
    },
  });
}
