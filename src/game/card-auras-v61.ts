/**
 * V6.1 协作链驻场光环、固有词条、黑牌交互与新诅咒辅助引擎（严守 350 行红线，严禁依赖 DOM）
 */
import { CARD_BY_ID } from '../content/catalog';
import { pushToBackstage } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import { isBackstageTimeStopped } from './enemy-traits';
import { isDerivativeCard } from './member-passives-exp';
import { recordPurpleGenerated } from './quest-engine';
import { getRelicBackstagePushOptions, hasBackstageOverflowRelic } from './relics';
import { onRelicCardExhausted } from './relic-hooks-extra';

export const CURSE_LYRIC_FREEZE_ID = 'curse_lyric_freeze';
export const CURSE_CONTRACT_LIMIT_ID = 'curse_contract_limit';
export const CURSE_JOINT_DEFAULT_ID = 'curse_joint_default';
export const CURSE_ANTI_FAN_ID = 'curse_anti_fan';

/** 【固有】：将带有 innate 的牌置入牌库顶部（保持各自抽牌顺序） */
export function applyInnateCardsToTop(drawPile: CardInstance[]): void {
  if (drawPile.length <= 1) return;
  const innateCards: CardInstance[] = [];
  const normalCards: CardInstance[] = [];
  for (const c of drawPile) {
    if (c.innate) innateCards.push(c);
    else normalCards.push(c);
  }
  if (innateCards.length === 0) return;
  drawPile.splice(0, drawPile.length, ...innateCards, ...normalCards);
}

/** 《双卡转录》：后台所有【酝酿】牌每回合末额外成长次数（V6.5 已改为成长系数 gainMult，此项仅兼容旧配置） */
export function getBrewExtraTicks(state: BattleState): number {
  if (isBackstageTimeStopped(state)) return 0;
  let extra = 0;
  for (const c of state.backstage) {
    if (c.backstageSupport && c.supportAura?.type === 'brew_extra_tick_and_retrieve_draw') {
      extra += c.supportAura.extraBrewTicks ?? 0;
    }
  }
  return extra;
}

/** 《双卡转录》：每当 1 张【酝酿】牌被【取回】时额外抽牌数 */
export function getBrewRetrieveDrawCount(state: BattleState, retrievedCard: Pick<CardInstance, 'brewSpec'>): number {
  if (!retrievedCard.brewSpec || isBackstageTimeStopped(state)) return 0;
  let draw = 0;
  for (const c of state.backstage) {
    if (c.backstageSupport && c.supportAura?.type === 'brew_extra_tick_and_retrieve_draw') {
      draw += c.supportAura.drawOnBrewRetrieve;
    }
  }
  return draw;
}

/** 《周边加印线》：判定卡牌是否为白牌或【衍生物】 */
export function isWhiteOrDerivativeCard(card: Pick<CardInstance, 'defId' | 'color' | 'rarity'>): boolean {
  return card.color === 'white' || isDerivativeCard(card);
}

/** 《周边加印线》：判定生成目标卡牌 ID 是否属于白牌/正面衍生物（排除黑牌诅咒与纯净紫牌） */
export function isGeneratableWhiteOrTokenDef(cardDefId: string): boolean {
  const def = CARD_BY_ID.get(cardDefId);
  if (!def) return false;
  if (def.color === 'black' || def.color === 'purple') return false;
  return def.color === 'white' || def.rarity === 'token';
}

/** 《周边加印线》：白牌与【衍生物】提供的能力值/固定分额外加成与每次生成数量加成 */
export function getWhiteTokenAmpBonuses(state: BattleState): { bonusScore: number; extraGenerate: number } {
  if (isBackstageTimeStopped(state)) return { bonusScore: 0, extraGenerate: 0 };
  let bonusScore = 0;
  let extraGenerate = 0;
  for (const c of state.backstage) {
    if (c.backstageSupport && c.supportAura?.type === 'white_token_amp') {
      bonusScore += c.supportAura.bonusScore;
      extraGenerate += c.supportAura.extraGenerate;
    }
  }
  return { bonusScore, extraGenerate };
}

/** 《混响放大器》：绿色状态牌层数收益提升百分比（如 50 代表 +50%）及每次生成绿状态额外层数 */
export function getGreenStatusAmpBonuses(state: BattleState): { pctBonus: number; extraStacks: number } {
  if (isBackstageTimeStopped(state)) return { pctBonus: 0, extraStacks: 0 };
  let pctBonus = 0;
  let extraStacks = 0;
  for (const c of state.backstage) {
    if (c.backstageSupport && c.supportAura?.type === 'green_status_amp') {
      pctBonus += c.supportAura.pctBonus;
      extraStacks += c.supportAura.extraStacks;
    }
  }
  return { pctBonus, extraStacks };
}

/** 应用《混响放大器》绿色状态整数量收益放大（+pct%，向上取整） */
export function scaleGreenStatusIntYield(state: BattleState, baseYield: number): number {
  if (baseYield <= 0) return baseYield;
  const { pctBonus } = getGreenStatusAmpBonuses(state);
  if (pctBonus <= 0) return baseYield;
  return Math.ceil(baseYield * (1 + pctBonus / 100));
}

/** 应用《混响放大器》绿色状态倍率收益放大（如「余韵」+0.15 -> +0.23） */
export function scaleGreenStatusMultYield(state: BattleState, baseMult: number): number {
  if (baseMult <= 0) return baseMult;
  const { pctBonus } = getGreenStatusAmpBonuses(state);
  if (pctBonus <= 0) return baseMult;
  return Number((baseMult * (1 + pctBonus / 100)).toFixed(2));
}

/** 《延音踏板》：己方【爆发型倒计时】卡归 0 爆发时额外结算 1 次（绝不触发光环型） */
export function getCountdownBurstEncoreBonus(
  state: BattleState,
  card: Pick<CardInstance, 'color' | 'unplayable' | 'cdType'>,
): number {
  if (isBackstageTimeStopped(state) || card.color === 'purple' || card.unplayable || card.cdType === 'aura') return 0;
  let encore = 0;
  for (const c of state.backstage) {
    if (c.backstageSupport && c.supportAura?.type === 'countdown_burst_encore') {
      encore += c.supportAura.encoreCount;
    }
  }
  return encore;
}

/** 《固定机位》：回合初每有 1 名处于「锁位」的角色，全队能力值 +N */
export function applyTurnStartFixedCameraAura(state: BattleState): void {
  if (isBackstageTimeStopped(state)) return;
  let perLocked = 0;
  for (const c of state.backstage) {
    if (c.backstageSupport && c.supportAura?.type === 'turn_start_per_locked_team_score') {
      perLocked += c.supportAura.amount;
    }
  }
  if (perLocked <= 0) return;
  const lockedCount = state.members.filter((m) => !m.absent && m.locked).length;
  if (lockedCount <= 0) return;
  const total = lockedCount * perLocked;
  for (const m of state.members) {
    if (!m.absent) m.tempBonus += total;
  }
}

/** 《曲谱折页》：回合末每有 1 张手牌被【保留】，下回合初额外多抽 1 张（至多 +maxExtra） */
export function applyTurnEndScoreBookmarkAura(state: BattleState, retainedCount: number): void {
  if (retainedCount <= 0 || isBackstageTimeStopped(state)) return;
  for (const c of state.backstage) {
    if (c.backstageSupport && c.supportAura?.type === 'turn_end_per_retained_extra_draw') {
      const bonus = Math.min(c.supportAura.maxExtra, retainedCount);
      if (bonus > 0) state.battleCounters.nextTurnDrawBonus += bonus;
    }
  }
}

/** 《黑料变流量》：是否允许将手牌中的黑牌作为可打出并【消耗】的牌打出 */
export function hasPlayableBlackCardAura(state: BattleState): boolean {
  if (isBackstageTimeStopped(state)) return false;
  return state.backstage.some(
    (c) => c.backstageSupport && c.supportAura?.type === 'black_card_indep_mult_and_playable',
  );
}

/** 常规出牌态下是否被 unplayable / black 规则硬拦截（仅在《黑料变流量》生效时放行黑牌） */
export function isCardBlockedAsUnplayable(
  state: BattleState,
  card: Pick<CardInstance, 'color' | 'unplayable'>,
): boolean {
  if (card.color === 'black' && hasPlayableBlackCardAura(state)) return false;
  return Boolean(card.unplayable || card.color === 'black');
}

/** 《黑料变流量》：统计手牌或牌库中的黑牌张数并计算独立倍率 */
export function getScandalBlackIndepMult(state: BattleState, card: Pick<CardInstance, 'supportAura'>): { blackCount: number; mult: number } {
  const per = card.supportAura?.type === 'black_card_indep_mult_and_playable' ? card.supportAura.indepMultPerBlack : 1;
  if (per <= 1) return { blackCount: 0, mult: 1 };
  const blackCount =
    state.hand.filter((c) => c.color === 'black').length +
    state.drawPile.filter((c) => c.color === 'black').length;
  if (blackCount <= 0) return { blackCount: 0, mult: 1 };
  return { blackCount, mult: Number(Math.pow(per, blackCount).toFixed(4)) };
}

/** 《合同限制》：在手牌中时本回合至多再打出 4 张牌 */
export function isContractLimitBlocked(state: BattleState): boolean {
  if (!state.hand.some((c) => c.defId === CURSE_CONTRACT_LIMIT_ID)) return false;
  return (state.turnCounters.contractLimitPlays ?? 0) >= 4;
}

/** 出牌后记录《合同限制》剩余可打计数与《连带违约》每打 1 牌演奏基本分 -4 */
export function recordCardPlayedAgainstCurses(state: BattleState): void {
  if (state.hand.some((c) => c.defId === CURSE_CONTRACT_LIMIT_ID)) {
    state.turnCounters.contractLimitPlays = (state.turnCounters.contractLimitPlays ?? 0) + 1;
  }
  const jointCount = state.hand.filter((c) => c.defId === CURSE_JOINT_DEFAULT_ID).length;
  if (jointCount > 0) {
    state.turnCounters.jointDefaultPenalty = (state.turnCounters.jointDefaultPenalty ?? 0) + jointCount * 4;
  }
}

/** 《黑粉应援》：回合末仍在手牌时生成 1 层「紧张」入底并自身【消耗】 */
export function resolveTurnEndAntiFanCurses(
  state: BattleState,
  hooks?: {
    createStatusInstance: (id: string, name: string, stacks: number) => CardInstance;
    recordEnterBackstage: () => void;
    onBackstageEvicted: (card: CardInstance) => void;
  },
): void {
  const remainingHand: CardInstance[] = [];
  let antiFanCount = 0;
  for (const c of state.hand) {
    if (c.defId === CURSE_ANTI_FAN_ID) {
      c.zeroedByEnemy = false;
      state.exhaustPile.push(c);
      antiFanCount += 1;
    } else {
      remainingHand.push(c);
    }
  }
  if (antiFanCount === 0) return;
  state.hand = remainingHand;
  onRelicCardExhausted(state, antiFanCount);
  if (hooks) {
    const nervous = hooks.createStatusInstance('status_nervous', '紧张', antiFanCount);
    const res = pushToBackstage(
      state.backstage,
      nervous,
      'bottom',
      state.discardPile,
      state.backstageCapacity,
      getRelicBackstagePushOptions(state.relicIds, hasBackstageOverflowRelic(state.relicIds)),
    );
    if (res.evicted) hooks.onBackstageEvicted(res.evicted);
    if (res.pushed) {
      recordPurpleGenerated(state, antiFanCount);
      hooks.recordEnterBackstage();
    }
  }
}
