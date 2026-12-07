/**
 * V4.5 卡牌执行管线与免费打牌库顶（playTopDeckFree）辅助模块
 * 从 battle.ts 拆分，严守单文件 350 行红线，严禁依赖 DOM 或浏览器 API。
 */
import { CARD_BY_ID, getMemberBaseScore } from '../content/catalog';
import type { CardColor, CardDef, EnemyDef, MemberCraftKind, MemberDef, MemberStar } from '../content/types';
import type { MultiStreamRng } from '../core/rng';
import { getStatusStacks, pushToBackstage } from './backstage';
import { getAffixHandLimitDelta, resolveAffixBattleSetup, type SpecialBattleAffixId } from './battle-affixes';
import { getMemberCraftBaseBonus } from './crafts';
import { createCardInstance, createCardInstanceFromRun, type InteractiveHooks } from './battle-interactive';
import {
  type BattleState,
  type CardInstance,
  type CardPlayTarget,
  createEmptyBattleCounters,
  createEmptyTurnCounters,
  type MemberSlot,
} from './battle-types';
import { applyCardPlayEffect, type EffectContext } from './card-effects';
import {
  applyEnemyTurnEndTrait,
  canTargetMemberSlot,
  createEmptyEnemyRuntimeState,
  DISTRACTED_STATUS_ID,
  getBackstageCapacity,
  getEnemyBaseHandLimit,
  isMikuExhaustingUnplayedHand,
  OFF_PITCH_STATUS_ID,
} from './enemy-traits';
import {
  type MemberPassiveHooks,
  onMemberPassivesBackstageEntered,
  onMemberPassivesTurnEnd,
} from './member-passives';
import {
  applyRelicsTurnEndRetain,
  getRelicBackstageCapacityBonus,
  getRelicHandLimitBonus,
  hasBackstageOverflowRelic,
  notifyBackstageLeave,
  onRelicsBackstageEntered,
} from './relics';
import type { RunCardInstance } from './run-types';
import { NERVOUS_STATUS_ID } from './scoring';

export const MAX_FREE_PLAY_DEPTH = 10;

export interface BattleInitParams {
  enemy: EnemyDef;
  specialAffix?: SpecialBattleAffixId;
  members: readonly MemberDef[];
  memberLevels?: readonly (0 | 1 | 2 | 3)[];
  memberStars?: readonly MemberStar[];
  memberPermBonuses?: readonly number[];
  memberCrafts?: readonly (MemberCraftKind | undefined)[];
  relicIds?: readonly string[];
  relicCounters?: Readonly<Record<string, number>>;
  deck?: readonly CardDef[];
  runDeck?: readonly RunCardInstance[];
  initialGold?: number;
  initialStamina?: number;
  rng: MultiStreamRng;
}

/** 同步当前回合的有效手牌上限（结合敌人特质、走神紫牌、遗物与特殊战斗词缀） */
export function syncBattleHandLimit(state: BattleState): void {
  const distracted = getStatusStacks(state.backstage, DISTRACTED_STATUS_ID);
  const delta = state.enemyState?.handLimitDelta ?? 0;
  const base = getEnemyBaseHandLimit(state.enemy) + getRelicHandLimitBonus(state.relicIds) - distracted + delta;
  state.handLimit = Math.max(1, base + getAffixHandLimitDelta(state.specialAffix, state.turn));
}

export function createInitialBattleState(params: BattleInitParams): BattleState {
  const relicIds = [...(params.relicIds ?? [])];
  const members: MemberSlot[] = params.members.map((m, idx) => {
    const craft = params.memberCrafts?.[idx];
    const hasExplicitStar = params.memberStars !== undefined;
    const star: MemberStar | undefined = hasExplicitStar
      ? m.rarity === 'N'
        ? 1
        : (params.memberStars?.[idx] ?? 1)
      : m.rarity === 'N'
        ? 1
        : params.memberLevels?.[idx] && params.memberLevels[idx]! >= 1
          ? (params.memberLevels[idx] as MemberStar)
          : undefined;
    const level: 0 | 1 | 2 | 3 = hasExplicitStar
      ? (star ?? 1)
      : m.rarity === 'N'
        ? 1
        : (params.memberLevels?.[idx] ?? 0);
    const rawBase = getMemberBaseScore(m, 1);
    return {
      slotIndex: idx,
      defId: m.id,
      name: m.name,
      rarity: m.rarity,
      baseScore: rawBase + (params.memberPermBonuses?.[idx] ?? 0) + getMemberCraftBaseBonus(craft),
      permBonus: 0,
      tempBonus: 0,
      level,
      star,
      locked: false,
      craft,
    };
  });

  const instances: CardInstance[] = params.runDeck
    ? params.runDeck
        .map((rc) => {
          const def = CARD_BY_ID.get(rc.defId);
          return def ? createCardInstanceFromRun(rc, def) : null;
        })
        .filter((c): c is CardInstance => Boolean(c))
    : (params.deck ?? []).map((def) => createCardInstance(def));

  const setup = resolveAffixBattleSetup(params.enemy, params.specialAffix);
  const handLimit = Math.max(
    1,
    getEnemyBaseHandLimit(params.enemy) + getRelicHandLimitBonus(relicIds) + getAffixHandLimitDelta(params.specialAffix, 1),
  );

  return {
    turn: 1,
    maxTurns: setup.maxTurns,
    phase: 'setup',
    enemy: params.enemy,
    specialAffix: params.specialAffix,
    relicIds,
    relicCounters: params.relicCounters ? { ...params.relicCounters } : undefined,
    backstageCapacity: getBackstageCapacity(params.enemy) + getRelicBackstageCapacityBonus(relicIds),
    handLimit,
    turnFlatBonus: 0,
    turnCursePenalty: 0,
    nextTurnCursePenalty: 0,
    targetScore: setup.targetScore,
    totalScore: 0,
    remainingTurnGold: 0,
    staminaRemaining:
      typeof params.initialStamina === 'number' && Number.isFinite(params.initialStamina)
        ? Math.max(0, Math.floor(params.initialStamina))
        : undefined,
    overtimeTurnsUsed: 0,
    lastOvertimeEvent: null,
    members,
    drawPile: params.rng.stream('draw').shuffle(instances),
    hand: [],
    discardPile: [],
    exhaustPile: [],
    backstage: [],
    teamBaseMult: 1.0,
    teamIndepMults: [],
    turnCounters: createEmptyTurnCounters(),
    battleCounters: createEmptyBattleCounters(),
    enemyState: createEmptyEnemyRuntimeState(params.initialGold),
  };
}

/** V5.1 战斗开场后台预设注入（负面「紧张」层数 + F6+ 初始「空白筹备」） */
export function applyInitialBattleBackstage(
  state: BattleState,
  opts: { initialNervousStacks?: number; initialBlankPrepCount?: number },
  hooks: Pick<InteractiveHooks, 'createStatusInstance' | 'createCardById'>,
): void {
  if (opts.initialNervousStacks && opts.initialNervousStacks > 0) {
    const nervous = hooks.createStatusInstance('status_nervous', '紧张', opts.initialNervousStacks);
    pushToBackstage(state.backstage, nervous, 'top', state.discardPile, state.backstageCapacity, { allowOverflow: false });
  }
  const blankCount = Math.max(0, Math.floor(opts.initialBlankPrepCount ?? 0));
  for (let i = 0; i < blankCount; i += 1) {
    const blank = hooks.createCardById('token_blank_prep');
    if (!blank) break;
    pushToBackstage(state.backstage, blank, 'top', state.discardPile, state.backstageCapacity, { allowOverflow: false });
  }
}

export function runEndTurnCleanup(
  state: BattleState,
  passiveHooks: MemberPassiveHooks,
  hooks?: InteractiveHooks,
  onGoldDelta?: (delta: number) => void,
): void {
  if (hooks) {
    applyEnemyTurnEndTrait(state, {
      createStatusInstance: hooks.createStatusInstance,
      createCardById: hooks.createCardById,
      pickRandomIndex: passiveHooks.pickRandomIndex,
      hasOverflowRelic: passiveHooks.hasOverflowRelic,
      onBackstageEvicted: passiveHooks.onBackstageEvicted,
      recordEnterBackstage: hooks.recordEnterBackstage,
      onGoldDelta,
    });
  }
  onMemberPassivesTurnEnd(state, passiveHooks);
  const curseInHand = state.hand.filter((c) => c.defId === 'curse_high_pitch').length;
  const retained: CardInstance[] = [];
  const toDiscard: CardInstance[] = [];
  if (isMikuExhaustingUnplayedHand(state)) {
    for (const c of state.hand) { c.zeroedByEnemy = false; state.exhaustPile.push(c); }
    state.hand = [];
  } else {
    for (const c of state.hand) {
      if (c.retain) retained.push(c);
      else toDiscard.push(c);
    }
    applyRelicsTurnEndRetain(state, retained, toDiscard, passiveHooks.pickRandomIndex);
    for (const c of toDiscard) { c.zeroedByEnemy = false; state.discardPile.push(c); }
    state.hand = retained;
  }
  for (const m of state.members) {
    m.tempBonus = 0;
    m.locked = false;
  }
  state.teamBaseMult = 1.0;
  state.teamIndepMults = [];
  state.turnFlatBonus = 0;
  state.turnCursePenalty = state.nextTurnCursePenalty + curseInHand * 12;
  state.nextTurnCursePenalty = 0;
  state.turnCounters = createEmptyTurnCounters();
}

export function createInteractiveHooks(
  state: BattleState,
  rng: MultiStreamRng,
  drawCards: (count: number) => CardInstance[],
): InteractiveHooks {
  return {
    drawCards,
    reshuffleDrawPileIfEmpty: () => {
      if (state.drawPile.length === 0 && state.discardPile.length > 0) {
        state.drawPile = rng.stream('draw').shuffle(state.discardPile);
        state.discardPile = [];
      }
    },
    createStatusInstance: (id, name, stacks) => {
      const def = CARD_BY_ID.get(id);
      if (def) return createCardInstance(def, stacks);
      const isPurple = id === NERVOUS_STATUS_ID || id === OFF_PITCH_STATUS_ID || id === DISTRACTED_STATUS_ID;
      const color: CardColor = isPurple ? 'purple' : 'green';
      return createCardInstance({ id, name, color, rarity: 'status', text: `状态牌（层数：${stacks}）` }, stacks);
    },
    createCardById: (id) => {
      const def = CARD_BY_ID.get(id);
      return def ? createCardInstance(def) : null;
    },
    recordEnterBackstage: () => {
      state.turnCounters.backstageEnteredThisTurn += 1;
      syncBattleHandLimit(state);
      onMemberPassivesBackstageEntered(state);
      onRelicsBackstageEntered(state);
    },
    pickRandomIndex: (len) => rng.stream('battle').int(0, Math.max(0, len - 1)),
  };
}

export function createMemberPassiveHooks(
  state: BattleState,
  rng: MultiStreamRng,
  hooks: InteractiveHooks,
): MemberPassiveHooks {
  const pickRandomIndex = (len: number) => rng.stream('battle').int(0, Math.max(0, len - 1));
  return {
    drawCards: hooks.drawCards,
    createCardById: hooks.createCardById,
    pickRandomIndex,
    nextRandom: () => rng.stream('battle').next(),
    recordEnterBackstage: hooks.recordEnterBackstage,
    hasOverflowRelic: () => hasBackstageOverflowRelic(state.relicIds),
    onBackstageEvicted: (evicted) =>
      notifyBackstageLeave(state, evicted, 'evict', { drawCards: hooks.drawCards, pickRandomIndex }),
  };
}

export function getCardPlayCountWeight(state: BattleState, card: CardInstance): number {
  const base = card.playCountValue ?? 1;
  return state.turnCounters.doubleCardPlayCount ? Math.max(2, base) : base;
}

export function buildCardEffectContext(
  state: BattleState, rng: MultiStreamRng, hooks: InteractiveHooks, card: CardInstance,
  playTopDeckFreeFn: (nextDepth: number) => CardInstance | null,
  consumedCards: CardInstance[] = [], freePlayDepth = 0, onGoldDelta?: (delta: number) => void,
): EffectContext {
  return {
    drawCards: hooks.drawCards, reshuffleDrawPileIfEmpty: hooks.reshuffleDrawPileIfEmpty,
    createInstance: hooks.createStatusInstance, createCardById: hooks.createCardById,
    pickRandomIndex: (len) => rng.stream('battle').int(0, Math.max(0, len - 1)),
    onEnterBackstage: hooks.recordEnterBackstage,
    playTopDeckFree: () => { playTopDeckFreeFn(freePlayDepth + 1); },
    currentPlayWeight: getCardPlayCountWeight(state, card),
    consumedCards, onGoldDelta,
  };
}

export function executeCardPlayEffects(
  state: BattleState, rng: MultiStreamRng, hooks: InteractiveHooks, card: CardInstance,
  target: CardPlayTarget | undefined, consumedCards: CardInstance[],
  playTopDeckFreeFn: (nextDepth: number) => CardInstance | null, freePlayDepth = 0,
  onGoldDelta?: (delta: number) => void,
): boolean {
  const globalOverflow = hasBackstageOverflowRelic(state.relicIds);
  const leaveHooks = { drawCards: hooks.drawCards, pickRandomIndex: hooks.pickRandomIndex };
  const playCtx = buildCardEffectContext(state, rng, hooks, card, playTopDeckFreeFn, consumedCards, freePlayDepth, onGoldDelta);
  let movedToBackstage = false;

  for (const eff of card.playEffects ?? []) {
    if (eff.type === 'put_self_backstage') {
      const res = pushToBackstage(
        state.backstage, card, eff.position, state.discardPile, state.backstageCapacity,
        { allowOverflow: Boolean(eff.allowOverflow) || globalOverflow },
      );
      if (res.evicted) notifyBackstageLeave(state, res.evicted, 'evict', leaveHooks);
      if (res.pushed) { hooks.recordEnterBackstage(); movedToBackstage = true; }
    } else {
      applyCardPlayEffect(state, card, eff, playCtx, target);
    }
  }
  return movedToBackstage;
}

/** 为免费打出的牌库顶卡牌构造合法随机目标（若需指定角色但无合法目标则标记跳过） */
export function resolveAutoTargetForFreePlay(
  state: BattleState,
  card: CardInstance,
  rng: MultiStreamRng,
): { autoTarget?: CardPlayTarget; skipEffects: boolean } {
  const needsTarget =
    Boolean(card.requiresTarget) ||
    Boolean(card.playEffects?.some((e) => 'target' in e && e.target === 'selected'));
  if (!needsTarget) return { skipEffects: false };

  const legalSlots = state.members
    .filter((m) => !m.absent && canTargetMemberSlot(state.enemy, card, m.slotIndex))
    .map((m) => m.slotIndex);
  if (legalSlots.length === 0) return { skipEffects: true };

  const pickIdx = rng.stream('battle').int(0, legalSlots.length - 1);
  return { autoTarget: { memberSlot: legalSlots[pickIdx] }, skipEffects: false };
}
