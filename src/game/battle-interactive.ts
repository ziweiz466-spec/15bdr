/**
 * V4.5 交互式选牌辅助（检视/弃牌/埋入/走后门投入后台）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import type { CardDef } from '../content/types';
import { cardMatchesColor, pushToBackstage } from './backstage';
import type { BattleState, CardInstance, CardPlayTarget, PendingBattleChoice } from './battle-types';
import { MOMENTUM_STATUS_ID } from './card-effects';
import { hasBackstageOverflowRelic, notifyBackstageLeave } from './relics';

let nextUidCounter = 1;

export function createCardInstance(def: CardDef, stacks = 1): CardInstance {
  const uid = `${def.id}#${nextUidCounter}`;
  nextUidCounter += 1;
  return {
    uid,
    defId: def.id,
    name: def.name,
    color: def.color,
    rarity: def.rarity,
    text: def.text,
    tooltip: def.tooltip,
    keywords: [...(def.keywords ?? [])],
    requiresTarget: def.requiresTarget,
    retain: def.retain,
    exhaust: def.exhaust,
    backstageSupport: def.backstageSupport,
    backstagePerform: def.backstagePerform,
    destroyOnLeaveBackstage: def.destroyOnLeaveBackstage,
    costs: def.costs,
    playEffects: def.playEffects,
    onDiscarded: def.onDiscarded,
    performEffects: def.performEffects,
    stacks,
  };
}

export interface InteractiveHooks {
  drawCards: (count: number) => CardInstance[];
  reshuffleDrawPileIfEmpty: () => void;
  createStatusInstance: (id: string, name: string, stacks: number) => CardInstance;
  createCardById: (id: string) => CardInstance | null;
  recordEnterBackstage: () => void;
}

/** 尝试进入抽牌/手牌交互选择状态；若无需交互或无可选项则直接完成 */
export function tryBeginInteractiveEffect(
  state: BattleState,
  card: CardInstance,
  target: CardPlayTarget | undefined,
  hooks: InteractiveHooks,
): PendingBattleChoice | null {
  const eff = card.playEffects?.[0];
  if (!eff) return null;

  if (eff.type === 'gentle_smile' && target?.scryPickIndex === undefined) {
    const lookedCards: CardInstance[] = [];
    for (let i = 0; i < eff.lookCount; i += 1) {
      hooks.reshuffleDrawPileIfEmpty();
      const top = state.drawPile.shift();
      if (!top) break;
      lookedCards.push(top);
    }
    if (lookedCards.length === 0) {
      hooks.drawCards(eff.drawCount);
      return null;
    }
    return {
      kind: 'scry_backstage',
      card,
      target,
      lookedCards,
      drawAfterCount: eff.drawCount,
    };
  }

  if (eff.type === 'improv_arrange' && !target?.discardHandUids) {
    hooks.drawCards(eff.drawCount);
    const count = Math.min(eff.discardCount, state.hand.length);
    if (count <= 0) return null;
    return { kind: 'discard_hand', card, target, count };
  }

  if (eff.type === 'bury_hand_card' && !target?.buryHandUid) {
    hooks.drawCards(eff.drawCount);
    if (state.hand.length === 0) return null;
    return { kind: 'bury_hand', card, target };
  }

  if (eff.type === 'put_hand_card_backstage' && !target?.putBackstageHandUid) {
    if (state.hand.length === 0) return null;
    return {
      kind: 'put_hand_backstage',
      card,
      target,
      position: eff.position,
      allowOverflow: eff.allowOverflow,
    };
  }

  return null;
}

export type ResolveChoiceInput =
  | { kind: 'scry_backstage'; scryPickIndex: number }
  | { kind: 'discard_hand'; discardHandUids: string[] }
  | { kind: 'bury_hand'; buryHandUid: string }
  | { kind: 'put_hand_backstage'; putBackstageHandUid: string };

/** 结算待处理交互选择，返回补全后的 CardPlayTarget（供回放记录） */
export function applyPendingChoice(
  state: BattleState,
  pending: PendingBattleChoice,
  input: ResolveChoiceInput,
  hooks: InteractiveHooks,
): { ok: true; fullTarget: CardPlayTarget } | { ok: false; reason: string } {
  if (pending.kind !== input.kind) {
    return { ok: false, reason: '选择类型与当前待处理卡牌不匹配' };
  }
  const globalOverflow = hasBackstageOverflowRelic(state.relicIds);
  const leaveHooks = { drawCards: hooks.drawCards };

  if (pending.kind === 'scry_backstage' && input.kind === 'scry_backstage') {
    const list = [...pending.lookedCards];
    const idx = input.scryPickIndex;
    if (idx < 0 || idx >= list.length) {
      return { ok: false, reason: '无效的检视卡牌索引' };
    }
    const [picked] = list.splice(idx, 1);
    if (picked) {
      const res = pushToBackstage(state.backstage, picked, 'top', state.discardPile, state.backstageCapacity, {
        allowOverflow: globalOverflow,
      });
      if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
      if (res.pushed) hooks.recordEnterBackstage();
      else state.discardPile.push(picked);
    }
    state.discardPile.push(...list);
    hooks.drawCards(pending.drawAfterCount);
    return { ok: true, fullTarget: { ...(pending.target ?? {}), scryPickIndex: idx } };
  }

  if (pending.kind === 'discard_hand' && input.kind === 'discard_hand') {
    const uniqueUids = Array.from(new Set(input.discardHandUids));
    if (uniqueUids.length !== pending.count) {
      return { ok: false, reason: `请选择 ${pending.count} 张手牌弃置` };
    }
    for (const uid of uniqueUids) {
      if (!state.hand.some((c) => c.uid === uid)) {
        return { ok: false, reason: '所选弃置手牌不在手牌中' };
      }
    }
    let redDiscarded = 0;
    for (const uid of uniqueUids) {
      const idx = state.hand.findIndex((c) => c.uid === uid);
      const [discarded] = state.hand.splice(idx, 1);
      if (discarded) {
        if (cardMatchesColor(discarded.color, 'red')) redDiscarded += 1;
        state.discardPile.push(discarded);
      }
    }
    if (redDiscarded > 0) {
      const momentum = hooks.createStatusInstance(MOMENTUM_STATUS_ID, '气势', redDiscarded);
      const res = pushToBackstage(state.backstage, momentum, 'top', state.discardPile, state.backstageCapacity, {
        allowOverflow: globalOverflow,
      });
      if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
      if (res.pushed) hooks.recordEnterBackstage();
    }
    return { ok: true, fullTarget: { ...(pending.target ?? {}), discardHandUids: uniqueUids } };
  }

  if (pending.kind === 'bury_hand' && input.kind === 'bury_hand') {
    const idx = state.hand.findIndex((c) => c.uid === input.buryHandUid);
    if (idx < 0) return { ok: false, reason: '所选埋入手牌不在手牌中' };
    const [buried] = state.hand.splice(idx, 1);
    if (buried) {
      const buryEff = pending.card.playEffects?.find((e) => e.type === 'bury_hand_card');
      const allowOverflow = (buryEff?.type === 'bury_hand_card' && Boolean(buryEff.allowOverflow)) || globalOverflow;
      const res = pushToBackstage(state.backstage, buried, 'bottom', state.discardPile, state.backstageCapacity, {
        allowOverflow,
      });
      if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
      if (res.pushed) hooks.recordEnterBackstage();
      else state.hand.splice(idx, 0, buried);
    }
    return { ok: true, fullTarget: { ...(pending.target ?? {}), buryHandUid: input.buryHandUid } };
  }

  if (pending.kind === 'put_hand_backstage' && input.kind === 'put_hand_backstage') {
    const idx = state.hand.findIndex((c) => c.uid === input.putBackstageHandUid);
    if (idx < 0) return { ok: false, reason: '所选手牌不在手牌中' };
    const [picked] = state.hand.splice(idx, 1);
    if (picked) {
      const allowOverflow = Boolean(pending.allowOverflow) || globalOverflow;
      const res = pushToBackstage(state.backstage, picked, pending.position, state.discardPile, state.backstageCapacity, {
        allowOverflow,
      });
      if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
      if (res.pushed) hooks.recordEnterBackstage();
      else state.hand.splice(idx, 0, picked);
    }
    return {
      ok: true,
      fullTarget: { ...(pending.target ?? {}), putBackstageHandUid: input.putBackstageHandUid },
    };
  }

  return { ok: false, reason: '无法结算当前选择' };
}
