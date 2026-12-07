/**
 * V5.0 排练室视图（D-027 二选一：免费拆 1 包普通角色包 vs 付费定向升星 R 45 / SR 70 / SSR 105 / UR 150 金）
 */
import {
  CARD_BY_ID,
  getMemberBaseScore,
  getMemberBoundCardId,
  getMemberPassive,
  MEMBER_BY_ID,
} from '../content/catalog';
import type { MemberStar } from '../content/types';
import { getMemberStarUpCost, getRequiredPointsForNextStar } from '../game/char-pack';
import { getMemberCraftBaseBonus, MEMBER_CRAFT_META } from '../game/crafts';
import {
  abandonRehearsalCharPack,
  buyRehearsalStarPoint,
  chooseRehearsalFreeCharPack,
  ensureRehearsalRoom,
  leaveRehearsalRoom,
  pickRehearsalCharPackMember,
} from '../game/rehearsal';
import type { RunController } from '../game/run-state';
import type { RehearsalPayload, RunMemberState, RunState } from '../game/run-types';
import { getMemberThemeColor, renderMemberPortraitHtml, renderMemberStarsText } from './battle-art';
import { escapeHtml } from './card-meta';
import { playPackTearSfx } from './pack-audio';
import { bindCharPackStageEvents, markPackPendingReveal, renderCharPackStageHtml } from './pack-stage-modal';

export interface RehearsalViewCallbacks {
  onChooseFreeCharPack: () => void;
  onPickCharPackMember: (memberDefId: string, replaceSlotIndex?: number) => void;
  onAbandonCharPack: () => void;
  onBuyStarPoint: (memberDefId: string) => void;
  onLeave: () => void;
}

function renderStarPips(star: MemberStar, starPoints: number, isN: boolean): string {
  if (isN) return '<span class="cp-pity-pill">不可升星</span>';
  if (star >= 3) return '<span class="cp-dup-badge is-gold">MAX 3★ ✨</span>';
  const need = getRequiredPointsForNextStar(star);
  const pips = Array.from({ length: need }, (_, i) => `<i class="star-pip ${i < starPoints ? 'is-filled' : ''}"></i>`).join('');
  return `<span class="star-pips" title="升星进度 ${starPoints}/${need}">${pips}<small style="margin-left:3px;font-size:10.5px;color:#475569">${starPoints}/${need}</small></span>`;
}

function renderMemberStarCard(member: RunMemberState, gold: number, lockedByFreePack: boolean): string {
  const def = MEMBER_BY_ID.get(member.defId);
  if (!def) return '';
  const isN = def.rarity === 'N';
  const cost = getMemberStarUpCost(def.rarity);
  const isMax = member.star >= 3;
  const canBuy = !isN && !isMax && cost !== null && gold >= cost && !lockedByFreePack;
  const curBase = getMemberBaseScore(def, member.star) + (member.permBaseScoreBonus ?? 0) + getMemberCraftBaseBonus(member.craft);
  const craftTag = member.craft ? ` · ${MEMBER_CRAFT_META[member.craft].badge}` : '';
  const curPassive = getMemberPassive(def, member.star);
  const nextStar = (member.star < 3 ? member.star + 1 : 3) as MemberStar;
  const nextPassive = !isN && !isMax ? getMemberPassive(def, nextStar) : null;
  const nextSig = !isN && !isMax ? CARD_BY_ID.get(getMemberBoundCardId(def, nextStar)) : null;

  let btnText = 'N 卡不可升星';
  if (!isN) {
    if (isMax) btnText = '✓ 已达满星 3★';
    else if (lockedByFreePack) btnText = '已选免费拆包';
    else if (cost !== null && gold >= cost) btnText = `💰 ${cost} 金 · 升星进度 +1`;
    else btnText = `💰 ${cost ?? '-'} 金（金币不足）`;
  }

  return `
    <article class="rehearsal-member-card lv-${member.star}" data-testid="rehearsal-member-${escapeHtml(def.id)}">
      <div class="rehearsal-member-head">
        <div>
          <span class="rehearsal-slot-tag">${member.slotIndex === 2 ? '3号 C位' : `${member.slotIndex + 1} 号位`}</span>
          <strong>${escapeHtml(def.name)}</strong>
        </div>
        <span class="cp-rarity-tag rarity-${def.rarity}" style="position:static">${def.rarity} ${renderMemberStarsText(member.star, def.rarity)}</span>
      </div>
      <div class="rehearsal-member-thumb" style="--m-color:${getMemberThemeColor(def.id)}">
        ${renderMemberPortraitHtml(def.id, def.name)}
      </div>
      <div class="rehearsal-member-stats">
        基础分 <strong>${curBase}</strong>${escapeHtml(craftTag)} ${renderStarPips(member.star, member.starPoints, isN)}
      </div>
      <ul class="rehearsal-tier-list">
        <li class="rehearsal-tier-item is-unlocked">
          <div class="rehearsal-tier-title"><span>当前 · ${escapeHtml(curPassive.title)}</span></div>
          <p>${escapeHtml(curPassive.desc)}</p>
        </li>
        ${
          nextPassive
            ? `
          <li class="rehearsal-tier-item is-next">
            <div class="rehearsal-tier-title"><span>▶ ${nextStar}★ 进化 · ${escapeHtml(nextPassive.title)}${nextStar === 3 ? ' ✨' : ''}</span><em>基础 ${getMemberBaseScore(def, nextStar)}</em></div>
            <p>${escapeHtml(nextPassive.desc)}</p>
            ${nextSig ? `<p style="margin-top:3px;font-weight:800">招牌卡 → 《${escapeHtml(nextSig.name)}》${nextStar === 3 ? '（自动炫彩工艺）' : ''}</p>` : ''}
          </li>
        `
            : ''
        }
      </ul>
      <button type="button" class="shell-btn ${canBuy ? 'shell-btn-primary' : 'shell-btn-ghost'} rehearsal-upgrade-btn"
        data-star-up-member="${escapeHtml(def.id)}" data-testid="btn-star-up-${escapeHtml(def.id)}" ${canBuy ? '' : 'disabled'}>${btnText}</button>
    </article>
  `;
}

export function renderRehearsalView(
  mount: HTMLElement,
  state: RunState,
  room: RehearsalPayload,
  callbacks: RehearsalViewCallbacks,
): void {
  const orderedMembers = [...state.members].sort((a, b) => a.slotIndex - b.slotIndex);
  const choseFreePack = room.primaryAction === 'free_char_pack';
  const chosePaidStar = room.primaryAction === 'paid_star_up';
  const hasUnresolvedPack = Boolean(room.activeCharPack && !room.activeCharPack.resolved);

  mount.innerHTML = `
    <section class="rehearsal-view" data-testid="rehearsal-view">
      <header class="rehearsal-header">
        <div>
          <div class="rehearsal-eyebrow">REHEARSAL STUDIO · V5.0 成员排练室</div>
          <h2 class="rehearsal-title">🎵 排练室（二选一）</h2>
          <p class="rehearsal-subtitle">免费拆 1 包「普通角色包」扩充/换人，或消耗金币为心仪的非 N 核心定向升星（二者互斥）。</p>
        </div>
        <div class="rehearsal-points-pill" data-testid="rehearsal-gold-pill">
          <span>当前持有金币</span>
          <strong>💰 ${state.gold}</strong>
        </div>
      </header>

      <section class="rehearsal-primary-grid" data-testid="rehearsal-primary-grid">
        <article class="rehearsal-action-card ${choseFreePack ? 'is-chosen' : chosePaidStar ? 'is-dimmed' : ''}">
          <div class="rehearsal-action-icon">🎟️</div>
          <div class="rehearsal-action-body">
            <h3>方案 ①：免费拆 1 包普通角色包</h3>
            <p>零费用试音招募 3 选 1（保底 ≥1 位 R+，共享 SR+/SSR+ 双保底），同名自动 +1 升星点或全部放弃换金。</p>
          </div>
          <button type="button" class="shell-btn ${!choseFreePack && !chosePaidStar ? 'shell-btn-primary' : 'shell-btn-ghost'}"
            id="btn-rehearsal-free-pack" data-testid="btn-rehearsal-free-pack" ${choseFreePack || chosePaidStar ? 'disabled' : ''}>
            ${choseFreePack ? '✓ 已开启免费角色包' : chosePaidStar ? '已选付费定向升星' : '选择：免费拆普通角色包'}
          </button>
        </article>

        <article class="rehearsal-action-card ${chosePaidStar ? 'is-chosen' : choseFreePack ? 'is-dimmed' : ''}">
          <div class="rehearsal-action-icon">⭐</div>
          <div class="rehearsal-action-body">
            <h3>方案 ②：付费定向升星（R 45 / SR 70 / SSR 105 / UR 150 金）</h3>
            <p>直接点击下方非 N 乐手的升星按钮推进星级进度（1★→2★ 需 1 点，2★→3★ 需 2 点；3★ 自动附带炫彩招牌卡）。</p>
          </div>
          <div class="cp-pity-pill">${chosePaidStar ? `✓ 本房间已完成 ${room.starUpCount ?? 1} 次特训升星` : choseFreePack ? '已选免费角色包' : '在下方任选非 N 成员特训'}</div>
        </article>
      </section>

      ${
        room.activeCharPack && !room.activeCharPack.resolved
          ? `<div data-testid="rehearsal-char-pack">${renderCharPackStageHtml(room.activeCharPack, state.members, { testPrefix: 'rehearsal-char-pack', pity: state.charPity })}</div>`
          : ''
      }

      <section class="rehearsal-members-section">
        <div class="rehearsal-section-head">
          <h3>🎸 当前 5 人阵容 · 付费定向升星面板</h3>
          <span>1★→2★ 需 1 点 · 2★→3★ 需 2 点 · N 卡不可升星</span>
        </div>
        <div class="rehearsal-members-grid">
          ${orderedMembers.map((m) => renderMemberStarCard(m, state.gold, choseFreePack)).join('')}
        </div>
      </section>

      <footer class="rehearsal-footer">
        <span class="reward-footer-tip">
          ${hasUnresolvedPack ? '请先完成上方角色招募包的选择或全弃回收。' : '所有操作已实时存档；随时可离开返回路线图。'}
        </span>
        <button type="button" class="shell-btn ${room.primaryAction ? 'shell-btn-primary' : 'shell-btn-ghost'}"
          id="btn-rehearsal-leave" data-testid="btn-rehearsal-leave" ${hasUnresolvedPack ? 'disabled' : ''}>
          离开排练室 → 返回巡演路线图
        </button>
      </footer>
    </section>
  `;

  mount.querySelector('#btn-rehearsal-free-pack')?.addEventListener('click', () => callbacks.onChooseFreeCharPack());
  const packHost = mount.querySelector<HTMLElement>('[data-testid="rehearsal-char-pack"]');
  if (packHost && room.activeCharPack && !room.activeCharPack.resolved) {
    bindCharPackStageEvents(
      packHost,
      room.activeCharPack,
      state.members,
      {
        onPickMember: callbacks.onPickCharPackMember,
        onAbandonPack: callbacks.onAbandonCharPack,
      },
      { testPrefix: 'rehearsal-char-pack', pity: state.charPity },
    );
  }
  mount.querySelectorAll<HTMLButtonElement>('[data-star-up-member]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.starUpMember;
      if (id) callbacks.onBuyStarPoint(id);
    });
  });
  mount.querySelector('#btn-rehearsal-leave')?.addEventListener('click', () => callbacks.onLeave());
}

export function mountRehearsalRoom(
  mount: HTMLElement,
  run: RunController,
  onChange: (toastMsg: string, clearRecovered?: boolean) => void,
): void {
  const room = ensureRehearsalRoom(run);
  if (!room) return;

  renderRehearsalView(mount, run.state, room, {
    onChooseFreeCharPack: () => {
      const res = chooseRehearsalFreeCharPack(run);
      if (res.ok && room.activeCharPack) {
        playPackTearSfx('normal');
        markPackPendingReveal('char', room.activeCharPack, 'rehearsal-char-pack');
      }
      onChange(res.ok ? '免费普通角色包已开启！' : (res.reason ?? '开启失败'));
    },
    onPickCharPackMember: (memberDefId, replaceSlotIndex) => {
      const res = pickRehearsalCharPackMember(run, memberDefId, replaceSlotIndex);
      onChange(res.ok ? (res.summary ?? '招募完成') : (res.reason ?? '招募失败'));
    },
    onAbandonCharPack: () => {
      const res = abandonRehearsalCharPack(run);
      onChange(res.ok ? `已放弃全部候选并回收 +${res.goldGained} 金币` : (res.reason ?? '回收失败'));
    },
    onBuyStarPoint: (memberDefId) => {
      const res = buyRehearsalStarPoint(run, memberDefId);
      const name = MEMBER_BY_ID.get(memberDefId)?.name ?? memberDefId;
      if (!res.ok) {
        onChange(res.reason ?? '升星失败');
        return;
      }
      onChange(
        res.promoted
          ? `✨ ${name} 突破至 ${res.newStar}★（花费 ${res.costSpent} 金）！`
          : `${name} 升星进度 +1（花费 ${res.costSpent} 金）`,
      );
    },
    onLeave: () => {
      leaveRehearsalRoom(run);
      onChange('已离开排练室，返回巡演路线图', true);
    },
  });
}
