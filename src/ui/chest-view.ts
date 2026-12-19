/**
 * V2 第 6 层赞助宝箱视图（1:1 还原 public/美术参考/v2/赞助宝箱场景.html）
 * - 状态 1：后台定位标 + L 型金属角码航空箱 + 蝴蝶锁扣 + 悬停缝隙微光；
 * - 状态 2：掀盖开箱态 + 深炭黑 EVA 海绵凹槽悬浮遗物 + 米白器材装箱单。
 */
import { RELIC_BY_ID } from '../content/catalog';
import { claimSponsorChest, ensureChestRoom, leaveChestRoom, openSponsorChest } from '../game/chest';
import type { RunController } from '../game/run-state';
import type { ChestPayload } from '../game/run-types';
import { escapeHtml } from './tooltip';

export interface ChestViewCallbacks {
  onOpenChest: () => void;
  onClaimChest: () => void;
  onLeave: () => void;
}

const RARITY_LABEL: Record<string, string> = { common: '普通遗物', uncommon: '进阶遗物', rare: '稀有遗物', boss: '首领遗物' };

export function renderChestView(mount: HTMLElement, chest: ChestPayload, callbacks: ChestViewCallbacks): void {
  const relic = chest.relicId ? RELIC_BY_ID.get(chest.relicId) : undefined;
  const hasGoldFallback = !relic && chest.bonusGold > 0;

  const innerHtml = !chest.opened
    ? `
      <div class="v2-sealed-view" id="v2-sealed-case" data-testid="chest-closed">
        <div class="v2-case-lid">
          <div class="v2-lid-title-block">
            <span class="v2-lid-kicker">TOUR SUPPLY // FLOOR 06</span>
            <div class="v2-lid-title-row">
              <h2 class="v2-lid-title">赞助器材补给箱</h2>
              <span class="v2-supply-tag">纯遗物</span>
            </div>
          </div>
          <div class="v2-hazard-plate"><span>SPONSORED</span></div>
        </div>
        <div class="v2-case-seam">
          <div class="v2-seam-glow"></div>
          <div class="v2-butterfly-latch"><div class="v2-latch-wing"></div></div>
          <div class="v2-butterfly-latch"><div class="v2-latch-wing"></div></div>
        </div>
        <div class="v2-case-lower-front">
          <div class="v2-waybill-label">
            <div class="v2-wb-top"><span>WAYBILL // 15¥-BAND</span><span class="air">PRIORITY</span></div>
            <div class="v2-wb-body">
              <div class="v2-wb-info">
                <div><span>DEST</span>LIVEHOUSE BACKSTAGE F6</div>
                <div><span>ITEM</span>1× SPONSORED RELIC</div>
              </div>
              <div class="v2-wb-barcode"></div>
            </div>
          </div>
          <button type="button" class="v2-open-case-btn" id="btn-open-chest" data-testid="btn-open-chest">✨ 掀盖开箱</button>
        </div>
      </div>
    `
    : `
      <div class="v2-opened-view" data-testid="chest-opened">
        <div class="v2-open-lid-canopy">
          <div class="v2-canopy-left"><span class="v2-canopy-badge">UNBOXED</span><span class="v2-canopy-title">赞助器材已解锁</span></div>
          <span class="v2-canopy-serial">EVA FOAM // F6 SUPPLY</span>
        </div>
        <div class="v2-eva-foam-interior">
          <div class="v2-foam-relic-well ${chest.claimed ? 'claimed' : ''}" id="v2-foam-well"
            data-testid="${relic ? 'chest-relic-card' : hasGoldFallback ? 'chest-gold-card' : 'chest-fallback-card'}"
            ${relic ? `data-relic-id="${escapeHtml(relic.id)}"` : ''}>
            <div class="v2-relic-glow-halo"></div>
            <span class="v2-relic-hero-icon">${relic ? (relic.icon ?? '🏅') : hasGoldFallback ? '💰' : '✨'}</span>
          </div>
          <div class="v2-packing-slip">
            <div>
              <div class="v2-slip-head">
                <strong>${relic ? escapeHtml(relic.name) : hasGoldFallback ? `巡演赞助经费 +${chest.bonusGold} 金` : '赞助遗物池已全收集'}</strong>
                <span class="d031-tag ${relic ? 'is-acid' : 'is-info'}">${relic ? (RARITY_LABEL[relic.rarity] ?? relic.rarity) : '补给单'}</span>
              </div>
              <p class="v2-slip-desc" style="margin-top:12px;">${relic ? escapeHtml(relic.text) : hasGoldFallback ? '赞助方提供了巡演差旅现金补贴。' : '普通遗物池已全部集齐。'}</p>
            </div>
            <div class="v2-slip-footer">
              <span style="font-family:var(--v2-font-mono);font-size:11px;color:#57534E;">PACKING SLIP // F6</span>
              <button type="button" class="shell-btn ${chest.claimed ? 'shell-btn-ghost' : 'shell-btn-primary'}"
                id="btn-claim-chest" data-testid="btn-claim-chest" ${chest.claimed ? 'disabled' : ''}>
                ${chest.claimed ? '✓ 已收入行囊' : hasGoldFallback ? `💰 领取 +${chest.bonusGold} 金` : '🏅 收下遗物'}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

  mount.innerHTML = `
    <section class="v2-chest-stage" data-testid="chest-view">
      <div class="v2-floor-marks" aria-hidden="true"></div>
      <div class="v2-flight-case-wrap">
        <div class="v2-case-handle" aria-hidden="true"></div>
        <div class="v2-case-frame">
          <svg class="v2-corner-guard tl"><use href="#v2-i-corner-guard"/></svg>
          <svg class="v2-corner-guard tr"><use href="#v2-i-corner-guard"/></svg>
          <svg class="v2-corner-guard bl"><use href="#v2-i-corner-guard"/></svg>
          <svg class="v2-corner-guard br"><use href="#v2-i-corner-guard"/></svg>
          <div class="v2-flight-case">${innerHtml}</div>
        </div>
      </div>
      <div class="v2-chest-continue-below">
        <button type="button" class="shell-btn ${!chest.opened || chest.claimed ? 'shell-btn-primary' : 'shell-btn-ghost'}"
          id="btn-chest-continue" data-testid="btn-chest-continue">继续巡演 →</button>
      </div>
    </section>
  `;

  mount.querySelector('#v2-sealed-case')?.addEventListener('click', () => callbacks.onOpenChest());
  mount.querySelector('#v2-foam-well')?.addEventListener('click', () => { if (!chest.claimed) callbacks.onClaimChest(); });
  mount.querySelector('#btn-claim-chest')?.addEventListener('click', () => callbacks.onClaimChest());
  mount.querySelector('#btn-chest-continue')?.addEventListener('click', () => callbacks.onLeave());
}

/** 绑定 RunController 到第 6 层赞助宝箱视图 */
export function mountChestRoom(mount: HTMLElement, run: RunController, onChange: (toastMsg: string, clearRecovered?: boolean) => void): void {
  const chest = ensureChestRoom(run);
  if (!chest) return;
  renderChestView(mount, chest, {
    onOpenChest: () => {
      const res = openSponsorChest(run);
      const relicName = res.chest?.relicId ? (RELIC_BY_ID.get(res.chest.relicId)?.name ?? res.chest.relicId) : null;
      const goldAmt = res.chest?.bonusGold ?? 0;
      onChange(res.ok ? (relicName ? `开启赞助宝箱！发现遗物「${relicName}」` : goldAmt > 0 ? `开启赞助宝箱！获得赞助经费 +${goldAmt} 金` : '开启赞助宝箱！普通遗物池已全收集') : '');
    },
    onClaimChest: () => {
      const res = claimSponsorChest(run);
      const relicName = res.relicId ? (RELIC_BY_ID.get(res.relicId)?.name ?? res.relicId) : null;
      onChange(res.ok ? (relicName ? `已收下遗物「${relicName}」` : res.gold > 0 ? `已领取赞助经费 +${res.gold} 金` : '') : '');
    },
    onLeave: () => { leaveChestRoom(run); onChange('', true); },
  });
}
