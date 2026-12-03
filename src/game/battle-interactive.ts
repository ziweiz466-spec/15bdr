/**
 * V4 交互式选牌辅助（《温柔的微笑》《即兴编排》《暗度陈仓》抽牌后选择）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import type { CardDef } from '../content/types';
import { cardMatchesColor, pushToBackstage } from './backstage';
import type { BattleState, CardInstance, CardPlayTarget, PendingBattleChoice } from './battle-types';
import { MOMENTUM_STATUS_ID } from './card-effects';
import { triggerEchoBlankOnLeave } from './hidden-mechanics';
import { onRelicsBackstageLeft } from './relics';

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
    leaveBackstageTrigger: def.leaveBackstageTrigger,
    hiddenMechanicId: def.hiddenMechanicId,
    costs: def.costs,
    playEffects: def.playEffects,
    performEffects: def.performEffects,
    stacks,
  };
}

export interface InteractiveHooks {
  drawCards: (count: number) => CardInstance[];
  reshuffleDrawPileIfEmpty: () => void;
  createStatusInstance: (id: string, name: string, stacks: number) => CardInstance;
  recordEnterBackstage: () => void;
}

/** 尝试进入抽牌后交互选择状态；若无需交互或无可选项则直接完成 */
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

  return null;
}

export type ResolveChoiceInput =
  | { kind: 'scry_backstage'; scryPickIndex: number }
  | { kind: 'discard_hand'; discardHandUids: string[] }
  | { kind: 'bury_hand'; buryHandUid: string };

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

  if (pending.kind === 'scry_backstage' && input.kind === 'scry_backstage') {
    const list = [...pending.lookedCards];
    const idx = input.scryPickIndex;
    if (idx < 0 || idx >= list.length) {
      return { ok: false, reason: '无效的检视卡牌索引' };
    }
    const [picked] = list.splice(idx, 1);
    if (picked) {
      const res = pushToBackstage(state.backstage, picked, 'top', state.discardPile, state.backstageCapacity);
      if (res.evicted) {
        state.turnCounters.backstageLeftThisTurn = true;
        triggerEchoBlankOnLeave(state, res.evicted, 'evict', hooks.drawCards);
        onRelicsBackstageLeft(state);
      }
      hooks.recordEnterBackstage();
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
      const res = pushToBackstage(state.backstage, momentum, 'top', state.discardPile, state.backstageCapacity);
      if (res.evicted) {
        state.turnCounters.backstageLeftThisTurn = true;
        triggerEchoBlankOnLeave(state, res.evicted, 'evict', hooks.drawCards);
        onRelicsBackstageLeft(state);
      }
      hooks.recordEnterBackstage();
    }
    return { ok: true, fullTarget: { ...(pending.target ?? {}), discardHandUids: uniqueUids } };
  }

  if (pending.kind === 'bury_hand' && input.kind === 'bury_hand') {
    const idx = state.hand.findIndex((c) => c.uid === input.buryHandUid);
    if (idx < 0) return { ok: false, reason: '所选埋入手牌不在手牌中' };
    const [buried] = state.hand.splice(idx, 1);
    if (buried) {
      const res = pushToBackstage(state.backstage, buried, 'bottom', state.discardPile, state.backstageCapacity);
      if (res.evicted) {
        state.turnCounters.backstageLeftThisTurn = true;
        triggerEchoBlankOnLeave(state, res.evicted, 'evict', hooks.drawCards);
        onRelicsBackstageLeft(state);
      }
      hooks.recordEnterBackstage();
    }
    return { ok: true, fullTarget: { ...(pending.target ?? {}), buryHandUid: input.buryHandUid } };
  }

  return { ok: false, reason: '无法结算当前选择' };
}
