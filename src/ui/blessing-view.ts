/**
 * 开局 3 选 1「启程祝福」选择界面 & 顶部遗物栏复用渲染辅助
 */
import { BLESSING_BY_ID } from '../content/catalog';
import type { StarterBlessingSlot } from '../content/types';
import type { BattleState } from '../game/battle-types';
import type { RunState, StarterBlessingOffer } from '../game/run-types';
import { WARMUP_MIC_MAX_BATTLES } from '../game/starter-blessings';
import type { RelicCounterInfo, RelicGlowState } from './relic-visuals';
import { escapeHtml } from './tooltip';

const SLOT_META: Readonly<Record<StarterBlessingSlot, { tag: string; desc: string }>> = {
  A: { tag: '槽位 A · 稳健启程', desc: '经济 / 容错 / 平滑起步' },
  B: { tag: '槽位 B · 流派点火', desc: '弃牌 / 后台 / 工艺方向' },
  C: { tag: '槽位 C · 高风险高回报', desc: '强力收益 × 伴随代价' },
};

function formatBlessingBodyHtml(text: string): string {
  const splitIdx = text.indexOf('代价：');
  if (splitIdx < 0) return `<p class="blessing-card-text">${escapeHtml(text)}</p>`;
  const benefit = text.slice(0, splitIdx).replace(/[；;]\s*$/, '');
  const cost = text.slice(splitIdx);
  return `
    <p class="blessing-card-text">${escapeHtml(benefit)}</p>
    <p class="blessing-card-cost">⚠ ${escapeHtml(cost)}</p>
  `;
}

export function renderStarterBlessingStepHtml(
  offer: StarterBlessingOffer,
  totalSteps: number,
  devMode: boolean,
): string {
  const cardsHtml = offer.optionIds
    .map((id) => {
      const def = BLESSING_BY_ID.get(id);
      if (!def) return '';
      const slotInfo = SLOT_META[def.slot];
      return `
        <button
          type="button"
          class="blessing-choice-card slot-${def.slot.toLowerCase()}"
          data-blessing-id="${escapeHtml(def.id)}"
          data-testid="blessing-option-${escapeHtml(def.id)}"
        >
          <div class="blessing-card-top">
            <span class="blessing-slot-pill">${escapeHtml(slotInfo.tag)}</span>
            <span class="blessing-slot-sub">${escapeHtml(slotInfo.desc)}</span>
          </div>
          <div class="blessing-card-icon" aria-hidden="true">${escapeHtml(def.icon ?? '✨')}</div>
          <h3 class="blessing-card-name">${escapeHtml(def.name)}</h3>
          <div class="blessing-card-body">${formatBlessingBodyHtml(def.text)}</div>
          <span class="blessing-pick-cta">选择此祝福 →</span>
        </button>
      `;
    })
    .join('');

  const unlockNote =
    offer.tier === 'choice_2'
      ? '已解锁 2 选 1（抵达第 1 幕 Boss 后永久解锁第 3 槽位）'
      : devMode
        ? '已解锁完整 3 选 1（DEV 模式自动全解锁）'
        : '已永久解锁完整 3 选 1（A / B / C 三槽各抽 1 件）';

  return `
    <section class="depart-view is-step-blessing" data-testid="depart-view">
      <div class="depart-step-head">
        <span class="d031-tag is-ink">STEP 1 / ${totalSteps}</span>
        <h2 class="depart-title">选择启程祝福</h2>
        <span class="depart-mini-tip" data-testid="blessing-unlock-note">${escapeHtml(unlockNote)}</span>
      </div>
      <div class="blessing-choice-grid cols-${offer.optionIds.length}" data-testid="blessing-choice-grid">
        ${cardsHtml}
      </div>
    </section>
  `;
}

export function bindStarterBlessingEvents(
  mount: HTMLElement,
  onPick: (blessingId: string) => void,
): void {
  mount.querySelectorAll<HTMLButtonElement>('[data-blessing-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.blessingId;
      if (id) onPick(id);
    });
  });
}

export function evaluateBlessingVisualState(state: BattleState, id: string): RelicGlowState {
  switch (id) {
    case 'blessing_warmup_mic':
      return (state.relicCounters?.warmupBattlesUsed ?? 0) < WARMUP_MIC_MAX_BATTLES ? 'active' : 'spent';
    case 'blessing_scrap_bin':
      return state.turnCounters.firstHandDiscardRelicTriggered ? 'spent' : 'ready';
    case 'blessing_lozenge_box':
      return Number(state.battleCounters.extraFlags?.lozengeTriggers ?? 0) > 0 ? 'active' : 'ready';
    case 'blessing_thick_chart_bag':
    case 'blessing_portable_amp':
    case 'blessing_travel_stipend':
    case 'blessing_practice_memo':
    case 'blessing_sticker_box':
    case 'blessing_overdraft_contract':
    case 'blessing_temp_sub':
    case 'blessing_underground_blindbox':
    case 'blessing_crash_training':
      return 'spent';
    default:
      return 'active';
  }
}

export function getBlessingBattleCounter(state: BattleState, id: string): RelicCounterInfo {
  const extra = state.battleCounters.extraFlags;
  switch (id) {
    case 'blessing_warmup_mic': {
      const used = state.relicCounters?.warmupBattlesUsed ?? 0;
      const rem = Math.max(0, WARMUP_MIC_MAX_BATTLES - used);
      return rem > 0
        ? { badge: `${used}/${WARMUP_MIC_MAX_BATTLES}`, detail: `热身生效中：本场目标分 -25%（剩余 ${rem} 战）` }
        : { badge: '✓', detail: '前 3 场热身已结束（已失效）' };
    }
    case 'blessing_scrap_bin':
      return state.turnCounters.firstHandDiscardRelicTriggered
        ? { badge: '1/1', detail: '本回合首次弃牌已触发随机角色 +4（下回合重置）' }
        : { badge: '0/1', detail: '本回合首次弃置手牌时随机 1 名角色 +4' };
    case 'blessing_lozenge_box': {
      const n = Number(extra?.lozengeTriggers ?? 0);
      return { badge: `${n}`, detail: `本场紫牌离场/清除触发 ${n} 次` };
    }
    case 'blessing_thick_chart_bag':
      return { badge: '✓', detail: '每场第 1 回合已额外抽 2 张牌' };
    case 'blessing_portable_amp':
      return { badge: '✓', detail: '本场开局已放入「空白筹备」' };
    default:
      return { badge: '祝福', detail: '开局启程祝福效果已生效' };
  }
}

export function getBlessingRunCounter(state: RunState, id: string): RelicCounterInfo {
  if (id === 'blessing_warmup_mic') {
    const used = state.relicCounters?.warmupBattlesUsed ?? 0;
    const rem = Math.max(0, WARMUP_MIC_MAX_BATTLES - used);
    return rem > 0
      ? { badge: `${used}/${WARMUP_MIC_MAX_BATTLES}`, detail: `前 3 战目标分 -25%（剩余 ${rem} 场）` }
      : { badge: '✓', detail: '前 3 场已用完' };
  }
  return {};
}
