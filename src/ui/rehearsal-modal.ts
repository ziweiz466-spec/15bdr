/**
 * D-026 全局非战斗 HUD 随时排练升级弹窗
 * 任意非战斗画面（出发/地图/奖励/商店/宝箱/事件/排练室）点击顶栏排练点即可分配升星与完成 LV2 专属三选一。
 */
import { CARD_BY_ID, MEMBER_BY_ID } from '../content/catalog';
import { getMemberCraftBaseBonus, MEMBER_CRAFT_META } from '../game/crafts';
import { allocateRehearsalUpgrade, pickLv2ExclusiveCard, skipLv2ExclusiveCard } from '../game/rehearsal';
import { MEMBER_UPGRADE_COSTS, type RunController } from '../game/run-state';
import { bindUnifiedCardTooltips, hideSharedCardTooltip, renderUnifiedCardHtml, toReadonlyCardInstance } from './card-renderer';
import { escapeHtml } from './tooltip';

export function openRehearsalUpgradeModal(
  hostRoot: HTMLElement,
  run: RunController,
  onMutated: (msg: string) => void,
): void {
  hostRoot.querySelector('.hud-rehearsal-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay hud-rehearsal-overlay';
  overlay.dataset.testid = 'hud-rehearsal-modal';

  const close = () => {
    hideSharedCardTooltip();
    window.removeEventListener('keydown', onKey);
    overlay.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };

  const renderInner = () => {
    const s = run.state;
    const pendingLv2 = s.currentRoom?.rehearsal?.pendingLv2Choice ?? s.pendingGlobalLv2Choice ?? null;

    if (pendingLv2) {
      const mName = MEMBER_BY_ID.get(pendingLv2.memberDefId)?.name ?? pendingLv2.memberDefId;
      const cardsHtml = pendingLv2.candidateCardIds
        .map((id) => {
          const def = CARD_BY_ID.get(id);
          if (!def) return '';
          return renderUnifiedCardHtml(def, {
            variant: 'display',
            tagName: 'button',
            extraClasses: ['is-interactive'],
            attrs: { 'data-global-lv2-pick': def.id, 'data-testid': `global-lv2-pick-${def.id}` },
            footerHtml: '<div class="pc-card-footer"><span>选择加入卡组</span><span>＋</span></div>',
          });
        })
        .join('');
      overlay.innerHTML = `
        <div class="modal-card wide rehearsal-lv2-modal" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div>
              <h3>🌟 ${escapeHtml(mName)} 升至 LV2！专属卡牌三选一</h3>
              <p class="remove-modal-sub">立即挑选 1 张专属卡加入主牌组。</p>
            </div>
            <button type="button" class="shell-btn shell-btn-ghost" id="btn-global-lv2-skip">跳过</button>
          </div>
          <div class="reward-cards-grid is-unified-grid">${cardsHtml}</div>
        </div>
      `;
      bindUnifiedCardTooltips(overlay, (el) => toReadonlyCardInstance(el.dataset.globalLv2Pick ?? ''));
      overlay.querySelectorAll<HTMLButtonElement>('[data-global-lv2-pick]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cid = btn.dataset.globalLv2Pick;
          if (!cid) return;
          const res = pickLv2ExclusiveCard(run, cid);
          if (res.ok) {
            const cname = CARD_BY_ID.get(cid)?.name ?? cid;
            onMutated(`已将 LV2 专属卡【${cname}】加入主牌组`);
            renderInner();
          }
        });
      });
      overlay.querySelector('#btn-global-lv2-skip')?.addEventListener('click', () => {
        skipLv2ExclusiveCard(run);
        onMutated('已跳过 LV2 专属三选一');
        renderInner();
      });
      return;
    }

    const ordered = [...s.members].sort((a, b) => a.slotIndex - b.slotIndex);
    const rowsHtml = ordered
      .map((m) => {
        const def = MEMBER_BY_ID.get(m.defId);
        if (!def) return '';
        const nextCost = m.level < 3 ? MEMBER_UPGRADE_COSTS[m.level as 0 | 1 | 2] : null;
        const canUp = nextCost !== null && s.rehearsalPoints >= nextCost;
        const totalBase = def.baseScore + (m.permBaseScoreBonus ?? 0) + getMemberCraftBaseBonus(m.craft);
        const craftBadge = m.craft ? `<span class="hud-craft-tag">${MEMBER_CRAFT_META[m.craft].badge}</span>` : '';
        const nextDesc = m.level === 0 ? `LV1：${def.lv1Desc}` : m.level === 1 ? 'LV2：解锁专属池 + 当场 3 选 1 专属卡' : m.level === 2 ? `LV3：${def.lv3Desc}` : '已达满级 LV3';
        return `
          <article class="rehearsal-member-card lv-${m.level}">
            <div class="rehearsal-member-head">
              <div><span class="rehearsal-slot-tag">${m.slotIndex + 1}号位</span> <strong>${escapeHtml(def.name)}</strong> ${craftBadge}</div>
              <span class="rehearsal-lv-badge">LV${m.level}</span>
            </div>
            <div class="rehearsal-member-stats">基础分 ${totalBase} · 签约 ${def.cost} 块</div>
            <p class="hud-up-next-desc">${escapeHtml(nextDesc)}</p>
            <button type="button" class="shell-btn ${canUp ? 'shell-btn-primary' : 'shell-btn-ghost'} rehearsal-upgrade-btn"
              data-hud-upgrade="${escapeHtml(def.id)}" data-testid="btn-hud-upgrade-${escapeHtml(def.id)}" ${canUp ? '' : 'disabled'}>
              ${nextCost === null ? '✓ 满级 LV3' : canUp ? `升至 LV${m.level + 1}（-${nextCost} 排练点）` : `需 ${nextCost} 排练点`}
            </button>
          </article>
        `;
      })
      .join('');

    overlay.innerHTML = `
      <div class="modal-card wide hud-rehearsal-card" role="dialog" aria-modal="true" aria-label="随时排练升星">
        <div class="modal-head">
          <div>
            <h3>🎵 随时排练 · 成员升星（可用排练点：${s.rehearsalPoints}）</h3>
            <p class="remove-modal-sub">非战斗期间随时可分配排练点：LV0→1 需 1 点（解锁被动 + ×2 初始卡）、LV1→2 需 2 点、LV2→3 需 3 点。</p>
          </div>
          <button type="button" class="shell-btn shell-btn-ghost" id="btn-close-hud-rehearsal">关闭</button>
        </div>
        <div class="rehearsal-members-grid">${rowsHtml}</div>
      </div>
    `;

    overlay.querySelector('#btn-close-hud-rehearsal')?.addEventListener('click', close);
    overlay.querySelectorAll<HTMLButtonElement>('[data-hud-upgrade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mid = btn.dataset.hudUpgrade;
        if (!mid) return;
        const res = allocateRehearsalUpgrade(run, mid);
        if (res.ok) {
          const mName = MEMBER_BY_ID.get(mid)?.name ?? mid;
          onMutated(`${mName} 升至 LV${res.newLevel}！存档已更新`);
          renderInner();
        }
      });
    });
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  window.addEventListener('keydown', onKey);
  renderInner();
  hostRoot.appendChild(overlay);
}
