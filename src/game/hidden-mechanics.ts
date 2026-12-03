/**
 * V4 可试探隐藏机制（《秘密调音》《回响留白》）
 * 首次触发前悬浮窗显示"尚待发掘的共鸣…"，触发后记录解锁分支。
 */
import type { CardColor } from '../content/types';
import type { BattleState, CardInstance } from './battle-types';

export type BackstageLeaveReason = 'liberate' | 'consume' | 'evict';

function recordDiscovery(state: BattleState, key: string): void {
  if (!state.discoveredMechanics.includes(key)) {
    state.discoveredMechanics.push(key);
  }
}

/**
 * 《秘密调音》根据被消耗后台牌的类型触发共鸣：
 * - 红牌 -> 随机 1 名角色永久能力值 +2
 * - 蓝牌 -> 抽 2 张牌
 * - 黄牌 -> 全体角色本回合能力倍率 +0.15
 * - 状态牌 -> 3 号位角色本回合能力值 +6
 */
export function triggerSecretTuning(
  state: BattleState,
  consumedCard: CardInstance | null,
  drawCards: (count: number) => void,
  pickRandomIndex: (length: number) => number,
): void {
  if (!consumedCard) return;
  const color: CardColor = consumedCard.color;
  const activeMembers = state.members.filter((m) => !m.absent);

  if (color === 'red' || color === 'prism') {
    if (activeMembers.length > 0) {
      const idx = pickRandomIndex(activeMembers.length);
      const picked = activeMembers[idx] ?? activeMembers[0];
      if (picked) picked.permBonus += 2;
    }
    recordDiscovery(state, 'secret_tuning:red');
  } else if (color === 'blue') {
    drawCards(2);
    recordDiscovery(state, 'secret_tuning:blue');
  } else if (color === 'yellow') {
    for (const m of activeMembers) {
      m.personalMult = Number((m.personalMult + 0.15).toFixed(4));
    }
    recordDiscovery(state, 'secret_tuning:yellow');
  } else if (color === 'green' || color === 'purple') {
    const center = state.members[2];
    if (center && !center.absent) {
      center.tempBonus += 6;
    }
    recordDiscovery(state, 'secret_tuning:status');
  }
}

/**
 * 《回响留白》离开后台时根据离场方式触发效果：
 * - 被解放（回弃牌堆） -> 3 号位角色本回合能力值 +8
 * - 被消耗（本场移除） -> 全体角色本回合能力倍率 +0.15
 * - 被挤出（满格溢出） -> 抽 1 张牌
 */
export function triggerEchoBlankOnLeave(
  state: BattleState,
  card: CardInstance,
  reason: BackstageLeaveReason,
  drawCards: (count: number) => void,
): void {
  if (card.leaveBackstageTrigger !== 'echo_blank') return;

  if (reason === 'liberate') {
    const center = state.members[2];
    if (center && !center.absent) {
      center.tempBonus += 8;
    }
    recordDiscovery(state, 'echo_blank:liberate');
  } else if (reason === 'consume') {
    for (const m of state.members) {
      if (!m.absent) {
        m.personalMult = Number((m.personalMult + 0.15).toFixed(4));
      }
    }
    recordDiscovery(state, 'echo_blank:consume');
  } else if (reason === 'evict') {
    drawCards(1);
    recordDiscovery(state, 'echo_blank:evict');
  }
}
