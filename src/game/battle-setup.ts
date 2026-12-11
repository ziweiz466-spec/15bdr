/**
 * V5.1 战斗状态初始化、开场后台预设注入与手牌上限同步（从 battle-play.ts 拆分，严守 350 行红线）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import { CARD_BY_ID, getMemberBaseScore } from '../content/catalog';
import type { CardDef, EnemyDef, MemberCraftKind, MemberDef, MemberStar } from '../content/types';
import type { MultiStreamRng } from '../core/rng';
import { getStatusStacks, pushToBackstage } from './backstage';
import { getAffixHandLimitDelta, resolveAffixBattleSetup, type SpecialBattleAffixId } from './battle-affixes';
import { createCardInstance, createCardInstanceFromRun, type InteractiveHooks } from './battle-interactive';
import {
  type BattleState,
  type CardInstance,
  createEmptyBattleCounters,
  createEmptyTurnCounters,
  type MemberSlot,
} from './battle-types';
import { getMemberCraftBaseBonus } from './crafts';
import {
  createEmptyEnemyRuntimeState,
  DISTRACTED_STATUS_ID,
  getBackstageCapacity,
  getEnemyBaseHandLimit,
} from './enemy-traits';
import { isPurpleInverted, recordPurpleGenerated } from './quest-engine';
import { getRelicBackstageCapacityBonus, getRelicHandLimitBonus } from './relics';
import type { RunCardInstance } from './run-types';

export interface BattleInitParams {
  enemy: EnemyDef;
  runFloor?: number;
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

/** 同步当前回合的有效手牌上限（结合敌人特质、走神紫牌[含任务反转]、遗物、本回合修正与特殊词缀） */
export function syncBattleHandLimit(state: BattleState): void {
  const distracted = getStatusStacks(state.backstage, DISTRACTED_STATUS_ID);
  const purpleSign = isPurpleInverted(state) ? 1 : -1;
  const delta = (state.enemyState?.handLimitDelta ?? 0) + (state.turnCounters.turnHandLimitDelta ?? 0);
  const base = getEnemyBaseHandLimit(state.enemy) + getRelicHandLimitBonus(state.relicIds) + purpleSign * distracted + delta;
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
    runFloor: params.runFloor ?? 1,
    specialAffix: params.specialAffix,
    relicIds,
    relicCounters: params.relicCounters ? { ...params.relicCounters } : undefined,
    backstageCapacity: Math.max(1, getBackstageCapacity(params.enemy) + getRelicBackstageCapacityBonus(relicIds)),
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
    quests: [],
    pendingQuestCompletions: [],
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
    nervous.originNote = `来源：事件惩罚（本场战斗开场带入 ${opts.initialNervousStacks} 层「紧张」）`;
    const res = pushToBackstage(state.backstage, nervous, 'top', state.discardPile, state.backstageCapacity, { allowOverflow: false });
    if (res.pushed) recordPurpleGenerated(state, opts.initialNervousStacks);
  }
  const blankCount = Math.max(0, Math.floor(opts.initialBlankPrepCount ?? 0));
  if (blankCount > 0) state.initialBlankPrepRule = true;
  for (let i = 0; i < blankCount; i += 1) {
    const blank = hooks.createCardById('token_blank_prep');
    if (!blank) break;
    blank.originNote = '场馆规则（第 6 层起 / 第 2–3 幕）：每场战斗开局自动置入后台 1 张「空白筹备」';
    pushToBackstage(state.backstage, blank, 'top', state.discardPile, state.backstageCapacity, { allowOverflow: false });
  }
}
