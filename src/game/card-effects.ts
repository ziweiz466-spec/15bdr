/**
 * V4 卡牌前置代价支付与出牌即时效果结算（纯逻辑，严禁依赖 DOM 或浏览器 API）
 */
import type { CardEffectSpec } from '../content/types';
import { getStatusStacks, popBackstageTop, pushToBackstage } from './backstage';
import type { BattleState, CardInstance, CardPlayTarget, MemberSlot } from './battle-types';

export const MOMENTUM_STATUS_ID = 'status_momentum';
export const MOMENTUM_BONUS_PER_STACK = 2;

function resolveMemberTargets(
  state: BattleState,
  mode: 'selected' | 'all' | 'leftmost',
  target?: CardPlayTarget,
): MemberSlot[] {
  if (mode === 'all') {
    return state.members.filter((m) => !m.absent);
  }
  if (mode === 'leftmost') {
    const first = state.members.find((m) => !m.absent);
    return first ? [first] : [];
  }
  const idx = target?.memberSlot ?? 0;
  const picked = state.members[idx];
  return picked && !picked.absent ? [picked] : [];
}

/** 支付卡牌前置代价（调用前已通过 canPlayCard 校验） */
export function payCardCosts(
  state: BattleState,
  card: CardInstance,
  target?: CardPlayTarget,
): void {
  for (const cost of card.costs ?? []) {
    if (cost.type === 'discard_other_hand') {
      for (let i = 0; i < cost.count; i += 1) {
        const idx = target?.discardHandUid
          ? state.hand.findIndex((c) => c.uid === target.discardHandUid)
          : 0;
        const safeIdx = idx >= 0 ? idx : 0;
        const [discarded] = state.hand.splice(safeIdx, 1);
        if (discarded) state.discardPile.push(discarded);
      }
    } else if (cost.type === 'liberate_backstage') {
      for (let i = 0; i < cost.count; i += 1) {
        const popped = popBackstageTop(
          state.backstage,
          'discard',
          state.discardPile,
          state.hand,
          state.exhaustPile,
        );
        if (popped) state.turnCounters.liberatedCount += 1;
      }
    } else if (cost.type === 'consume_backstage') {
      for (let i = 0; i < cost.count; i += 1) {
        popBackstageTop(
          state.backstage,
          'exhaust',
          state.discardPile,
          state.hand,
          state.exhaustPile,
        );
      }
    }
  }
}

/** 结算单条出牌即时效果 */
export function applyCardPlayEffect(
  state: BattleState,
  card: CardInstance,
  eff: CardEffectSpec,
  drawCards: (count: number) => void,
  createInstance: (defId: string, name: string, stacks: number) => CardInstance,
  target?: CardPlayTarget,
): void {
  const momentumStacks = getStatusStacks(state.backstage, MOMENTUM_STATUS_ID);
  const momentumBonus = card.color === 'red' ? momentumStacks * MOMENTUM_BONUS_PER_STACK : 0;

  switch (eff.type) {
    case 'add_member_temp_score':
    case 'add_member_perm_score': {
      const recipients = resolveMemberTargets(state, eff.target ?? 'selected', target);
      for (const m of recipients) {
        const gain = eff.amount + momentumBonus;
        if (eff.type === 'add_member_perm_score') m.permBonus += gain;
        else m.tempBonus += gain;
      }
      break;
    }
    case 'add_member_personal_mult': {
      const recipients = resolveMemberTargets(state, eff.target ?? 'selected', target);
      for (const m of recipients) {
        m.personalMult = Number((m.personalMult + eff.amount).toFixed(4));
      }
      break;
    }
    case 'draw_cards':
      drawCards(eff.count);
      break;
    case 'retrieve_backstage_top':
      for (let i = 0; i < eff.count; i += 1) {
        popBackstageTop(
          state.backstage,
          'hand',
          state.discardPile,
          state.hand,
          state.exhaustPile,
        );
      }
      break;
    case 'add_status_backstage': {
      const statusCard = createInstance(eff.statusId, eff.statusName, eff.stacks);
      pushToBackstage(
        state.backstage,
        statusCard,
        eff.position ?? 'top',
        state.discardPile,
      );
      break;
    }
    case 'perform_team_base_mult':
      state.teamBaseMult = Number((state.teamBaseMult + eff.amount).toFixed(4));
      break;
    case 'perform_team_indep_mult':
      state.teamIndepMults.push(eff.amount);
      break;
    default:
      break;
  }
}
