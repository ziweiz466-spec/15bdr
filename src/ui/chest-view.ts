/**
 * 第 6 层赞助宝箱视图（P2-1e）
 * 展示未开箱占位态与开箱后遗物/金币掉落明细，全部操作触发房间级自动存档。
 */
import { MEMBER_BY_ID, RELIC_BY_ID } from '../content/catalog';
import { MEMBER_CRAFT_META } from '../game/crafts';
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

  const stageHtml = !chest.opened
    ? `
      <div class="chest-stage" data-testid="chest-closed">
        <div class="chest-crate-icon">🎁</div>
        <p class="chest-crate-desc">第 6 层巡演赞助商送来了应援物资箱！开启可获得 1 件随机遗物与赞助金币，助你备战后半程。</p>
        <button type="button" class="shell-btn shell-btn-primary" id="btn-open-chest" data-testid="btn-open-chest">
          ✨ 开启赞助宝箱
        </button>
      </div>
    `
    : `
      <div class="chest-stage" data-testid="chest-opened">
        <div class="chest-loot-grid">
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
              : `
                <article class="chest-relic-card" data-testid="chest-fallback-card">
                  <div class="chest-relic-icon">✨</div>
                  <div class="chest-relic-body">
                    <div class="chest-relic-head">
                      <strong>赞助遗物池已全收集</strong>
                    </div>
                    <p class="chest-relic-text">赞助商改为折现发放丰厚追加经费！</p>
                  </div>
                </article>
              `
          }
          <article class="chest-gold-card" data-testid="chest-gold-card">
            <div class="reward-loot-title">💰 赞助经费</div>
            <div class="chest-gold-val">+${chest.bonusGold} 金币</div>
            <div class="reward-loot-formula">${chest.emptyPoolFallback ? '遗物池已满，改为高额金币补偿' : '第 6 层固定赞助补给'}</div>
          </article>
          ${
            chest.memberCraftReward
              ? (() => {
                  const mName = MEMBER_BY_ID.get(chest.memberCraftReward.memberDefId)?.name ?? chest.memberCraftReward.memberDefId;
                  const cm = MEMBER_CRAFT_META[chest.memberCraftReward.craft];
                  return `
                    <article class="chest-relic-card rarity-rare" data-testid="chest-member-craft-card">
                      <div class="chest-relic-icon">✨</div>
                      <div class="chest-relic-body">
                        <div class="chest-relic-head">
                          <strong>${escapeHtml(mName)} · ${escapeHtml(cm.name)}</strong>
                          <span class="chest-relic-rarity">角色工艺</span>
                        </div>
                        <p class="chest-relic-text">${escapeHtml(cm.desc)}</p>
                      </div>
                    </article>
                  `;
                })()
              : ''
          }
        </div>
      </div>
    `;

  mount.innerHTML = `
    <section class="chest-view" data-testid="chest-view">
      <header class="chest-header">
        <div>
          <div class="chest-eyebrow">SPONSOR CHEST · 第 6 层补给站</div>
          <h2 class="chest-title">🎁 赞助宝箱</h2>
          <p class="chest-subtitle">开箱结果已在进入房间时锁定于当前种子流，确保可复现与 SL 一致性。</p>
        </div>
        <div class="reward-save-badge">💾 宝箱状态自动存档</div>
      </header>

      ${stageHtml}

      <footer class="chest-footer">
        <span class="reward-footer-tip">
          ${
            !chest.opened
              ? '点击开启赞助宝箱即可查看并领取奖励。'
              : chest.claimed
                ? '奖励已全部收入行囊，继续前进吧！'
                : '可直接点击收入行囊，或离开时自动补领。'
          }
        </span>
        <div class="chest-footer-actions">
          ${
            chest.opened
              ? `
                <button
                  type="button"
                  class="shell-btn ${chest.claimed ? 'shell-btn-ghost' : 'shell-btn-primary'}"
                  id="btn-claim-chest"
                  data-testid="btn-claim-chest"
                  ${chest.claimed ? 'disabled' : ''}
                >${chest.claimed ? '✓ 已收入行囊' : '收入行囊'}</button>
              `
              : ''
          }
          <button
            type="button"
            class="shell-btn ${!chest.opened || chest.claimed ? 'shell-btn-primary' : 'shell-btn-ghost'}"
            id="btn-chest-continue"
            data-testid="btn-chest-continue"
          >返回巡演路线图 →</button>
        </div>
      </footer>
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
      onChange(
        res.ok
          ? relicName
            ? `开启赞助宝箱！发现遗物「${relicName}」与 +${res.chest?.bonusGold ?? 0} 金币`
            : `开启赞助宝箱！获得 +${res.chest?.bonusGold ?? 0} 金币`
          : '宝箱已开启',
      );
    },
    onClaimChest: () => {
      const res = claimSponsorChest(run);
      const relicName = res.relicId ? (RELIC_BY_ID.get(res.relicId)?.name ?? res.relicId) : null;
      onChange(
        res.ok
          ? relicName
            ? `已获得遗物「${relicName}」与 +${res.gold} 金币并自动存档`
            : `已领取 +${res.gold} 金币并自动存档`
          : '宝箱奖励已领取',
      );
    },
    onLeave: () => {
      leaveChestRoom(run);
      onChange('已返回「巡演路线图」，房间存档已自动更新', true);
    },
  });
}
