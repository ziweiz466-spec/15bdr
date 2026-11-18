import type {
  CardDef,
  CardEffect,
  CharacterDef,
  Condition,
  ContentBundle,
} from './types';
import { buildStartingDeck, summarizeDeck } from '../draft/deck';

export type IssueLevel = 'error' | 'warning';

export type ValidationIssue = {
  level: IssueLevel;
  code: string;
  message: string;
};

const COLORS = new Set(['red', 'yellow', 'blue']);
const CARD_COLORS = new Set(['red', 'yellow', 'blue', 'colorless']);
const RARITIES = new Set(['common', 'uncommon', 'rare', 'legendary']);
const EFFECT_KINDS = new Set([
  'score',
  'baseMult',
  'mult',
  'draw',
  'drawIfNoHandColor',
  'scoreIfDiscarded',
  'moveHandCardToDrawTop',
  'bonusIfFromTop',
  'setNextRedToTop',
  'foreseeDiscardNonRed',
  'autoPlayTopTimes',
  'recoverBackstageBottom',
  'moveBackstageTopToBottom',
  'armComposerBuff',
  'discard',
  'discardAllOf',
  'moveToBackstage',
  'releaseBackstage',
  'recoverFromDiscard',
  'discardThenDrawSame',
  'nextCardScore',
  'nextCardBaseMult',
  'nextCardMult',
  'growCharacterScore',
  'growPlayedCardScore',
  'growHandCardScore',
  'growHandColorScore',
  'discardToDrawTop',
  'scorePerBackstage',
  'nextTurnDraw',
  'generate',
  'shuffleDiscardDraw',
  'morale',
  'doubleMorale',
  'scorePerRetained',
  'scorePerMorale',
  'scorePerDrawColor',
  'buryTop',
  'scorePerCharacterBase',
  'growAllCopies',
  'growAdjacentScore',
  'autoPlayTopIfColor',
  'enterSolo',
  'exitSolo',
  'lowerBaseScore',
  'growBaseScore',
  'stealBaseScore',
  'exhaustBackstageAll',
  'discardHandAllScore',
  'exhaustRandomHand',
  'moveNonRedToBackstageBottom',
  'scorePerColorPlayed',
  'scorePerExhausted',
  'scorePerNonRedPlayed',
  'scorePerAdjacentBase',
  'redCardFlatBonus',
  'grantAllColor',
  'copyHandCard',
  'drawUntil',
  'drawToBackstage',
  'scoreRepeatPerHand',
  'scoreIfAllColor',
  'baseMultPerBackstage',
  'baseMultRepeatPerBackstage',
  'copyHandCardByDef',
  'grantNextAllColor',
]);

const PASSIVE_TRIGGERS = new Set([
  'turnStart',
  'firstDraw',
  'firstDiscard',
  'firstCardOfColorPlayed',
  'firstCardToBackstage',
  'firstCardToBackstageBottom',
  'firstBackstageLeave',
  'firstColorSwitch',
  'firstMultiplierGain',
  'firstCardNotOfColorPlayed',
  'thirdCardPlayed',
  'onScoreSettlement',
  'onBaseScoreLowered',
  'onCardExhausted',
  'onBaseScoreLoweredOrExhausted',
  'onHandAtMost',
  'onConsecutiveRed',
  'onColorSwitch',
]);

function isInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function checkCondition(condition: Condition, path: string, issues: ValidationIssue[]): void {
  if (!condition || typeof condition !== 'object') {
    issues.push({ level: 'error', code: 'condition/shape', message: `${path} 不是有效条件` });
    return;
  }
  switch (condition.kind) {
    case 'cardsPlayedAtLeast':
    case 'colorsPlayedAtLeast':
    case 'backstageEnteredAtLeast':
    case 'backstageLeftAtLeast':
    case 'handAtLeast':
    case 'backstageAtLeast':
    case 'drewAtLeast':
      if (!isInt(condition.count) || condition.count < 1) {
        issues.push({
          level: 'error',
          code: 'condition/count',
          message: `${path} 的 count 必须是 ≥1 的整数`,
        });
      }
      break;
    case 'handAtMost':
    case 'cardsPlayedAtMost':
      if (!isInt(condition.count) || condition.count < 0) {
        issues.push({
          level: 'error',
          code: 'condition/count',
          message: `${path} 的 count 必须是 ≥0 的整数`,
        });
      }
      break;
    case 'cardsPlayedParity':
      if (condition.parity !== 'even' && condition.parity !== 'odd') {
        issues.push({ level: 'error', code: 'condition/parity', message: `${path} 的奇偶必须为 even/odd` });
      }
      break;
    case 'backstageHasAllColors':
    case 'allColor':
      break;
    case 'notFirst':
      break;
    case 'previousColorDifferent':
      break;
    case 'positionIs':
      if (!isInt(condition.pos) || condition.pos < 0 || condition.pos > 4) {
        issues.push({ level: 'error', code: 'condition/pos', message: `${path} 的站位必须为 0–4` });
      }
      break;
    case 'previousColor':
      if (!COLORS.has(condition.color)) {
        issues.push({ level: 'error', code: 'condition/color', message: `${path} 颜色非法` });
      }
      break;
    case 'backstageTopColor':
      if (!COLORS.has(condition.color)) {
        issues.push({ level: 'error', code: 'condition/color', message: `${path} 颜色非法` });
      }
      break;
    case 'colorPlayedAtLeast':
      if (!COLORS.has(condition.color)) {
        issues.push({ level: 'error', code: 'condition/color', message: `${path} 颜色非法` });
      }
      if (!isInt(condition.count) || condition.count < 1) {
        issues.push({
          level: 'error',
          code: 'condition/count',
          message: `${path} 的 count 必须是 ≥1 的整数`,
        });
      }
      break;
    case 'colorPlayed':
      if (!COLORS.has(condition.color)) {
        issues.push({ level: 'error', code: 'condition/color', message: `${path} 颜色非法` });
      }
      break;
    case 'movedToBackstageThisPlay':
    case 'releasedThisPlay':
      break;
    case 'solo':
    case 'highestBaseScore':
    case 'backstageEmpty':
    case 'backstageFull':
    case 'baseLoweredThisTurn':
    case 'copiedThisTurn':
      break;
    case 'exhaustedAtLeast':
    case 'handRedAtLeast':
      if (!isInt(condition.count) || condition.count < 1) {
        issues.push({ level: 'error', code: 'condition/count', message: `${path} 的 count 必须是 ≥1 的整数` });
      }
      break;
    case 'targetBaseAtLeast':
      if (!isInt(condition.amount) || condition.amount < 0) {
        issues.push({ level: 'error', code: 'condition/amount', message: `${path} 的 amount 必须是 ≥0 的整数` });
      }
      break;
    case 'othersBaseAtLeast':
      if (!isInt(condition.count) || condition.count < 1) {
        issues.push({ level: 'error', code: 'condition/count', message: `${path} 的 count 必须是 ≥1 的整数` });
      }
      if (!isInt(condition.amount) || condition.amount < 0) {
        issues.push({ level: 'error', code: 'condition/amount', message: `${path} 的 amount 必须是 ≥0 的整数` });
      }
      break;
    case 'not':
      checkCondition(condition.of, `${path}.of`, issues);
      break;
    case 'all':
    case 'any':
      if (!Array.isArray(condition.of) || condition.of.length === 0) {
        issues.push({ level: 'error', code: 'condition/empty', message: `${path} 条件列表为空` });
        break;
      }
      condition.of.forEach((child, index) => checkCondition(child, `${path}.of[${index}]`, issues));
      break;
    default:
      issues.push({
        level: 'error',
        code: 'condition/kind',
        message: `${path} 使用了未知条件类型：${String((condition as { kind?: unknown }).kind)}`,
      });
  }
}

function checkEffects(effects: unknown, path: string, issues: ValidationIssue[]): void {
  if (!Array.isArray(effects)) {
    issues.push({ level: 'error', code: 'effect/shape', message: `${path} 必须是数组` });
    return;
  }
  effects.forEach((effect, index) => {
    const item = effect as CardEffect;
    if (!item || typeof item !== 'object' || !EFFECT_KINDS.has(item.kind)) {
      issues.push({
        level: 'error',
        code: 'effect/kind',
        message: `${path}[${index}] 效果类型非法`,
      });
      return;
    }
    if (item.when) checkCondition(item.when, `${path}[${index}].when`, issues);
    if (item.kind === 'score') {
      if (!isInt(item.amount) || item.amount < 0) {
        issues.push({
          level: 'error',
          code: 'effect/amount',
          message: `${path}[${index}] score 数值必须是 ≥0 的整数`,
        });
      }
    } else if (item.kind === 'baseMult') {
      if (typeof item.amount !== 'number' || !(item.amount > 0)) {
        issues.push({
          level: 'error',
          code: 'effect/amount',
          message: `${path}[${index}] baseMult 必须是正数`,
        });
      }
    } else if (item.kind === 'mult') {
      if (typeof item.amount !== 'number' || !(item.amount >= 1)) {
        issues.push({
          level: 'error',
          code: 'effect/amount',
          message: `${path}[${index}] mult 必须 ≥1`,
        });
      }
    } else if (item.kind === 'nextCardScore') {
      if (!isInt(item.amount) || item.amount < 0) {
        issues.push({
          level: 'error',
          code: 'effect/amount',
          message: `${path}[${index}] nextCardScore 数值必须是 ≥0 的整数`,
        });
      }
      if (!Array.isArray(item.colors) || item.colors.length === 0 || item.colors.some((c) => !COLORS.has(c))) {
        issues.push({
          level: 'error',
          code: 'effect/colors',
          message: `${path}[${index}] nextCardScore 颜色列表非法`,
        });
      }
    } else if (item.kind === 'nextCardBaseMult') {
      if (typeof item.amount !== 'number' || !(item.amount > 0)) {
        issues.push({
          level: 'error',
          code: 'effect/amount',
          message: `${path}[${index}] nextCardBaseMult 必须是正数`,
        });
      }
      if (!COLORS.has(item.color)) {
        issues.push({
          level: 'error',
          code: 'effect/color',
          message: `${path}[${index}] nextCardBaseMult 颜色非法`,
        });
      }
    } else if (item.kind === 'discardThenDrawSame') {
      if (!isInt(item.max) || item.max < 1) {
        issues.push({
          level: 'error',
          code: 'effect/count',
          message: `${path}[${index}] discardThenDrawSame 的 max 必须是 ≥1 的整数`,
        });
      }
    } else if (
      item.kind === 'growCharacterScore' ||
      item.kind === 'growPlayedCardScore' ||
      item.kind === 'growHandCardScore' || item.kind === 'growHandColorScore'
    ) {
      if (!isInt(item.amount) || item.amount < 1) {
        issues.push({
          level: 'error',
          code: 'effect/amount',
          message: `${path}[${index}] ${item.kind} 的 amount 必须是 ≥1 的整数`,
        });
      }
      if (item.kind === 'growCharacterScore' && item.target && !['self', 'lowest', 'pos1', 'pos2', 'pos3', 'pos4', 'pos5', 'leftOfOwner', 'rightOfOwner'].includes(item.target)) {
        issues.push({
          level: 'error',
          code: 'effect/target',
          message: `${path}[${index}] growCharacterScore 的 target 非法`,
        });
      }
    } else if (item.kind === 'nextCardMult') {
      if (typeof item.factor !== 'number' || !(item.factor >= 1)) {
        issues.push({
          level: 'error',
          code: 'effect/factor',
          message: `${path}[${index}] nextCardMult 的 factor 必须 ≥1`,
        });
      }
    } else if (item.kind === 'scoreRepeatPerHand') {
      if (!isInt(item.amount) || item.amount < 1 || !isInt(item.max) || item.max < 1) {
        issues.push({ level: 'error', code: 'effect/amount', message: `${path}[${index}] scoreRepeatPerHand amount/max invalid` });
      }
    } else if (item.kind === 'scoreIfAllColor') {
      if (!isInt(item.amount) || item.amount < 1) {
        issues.push({ level: 'error', code: 'effect/amount', message: `${path}[${index}] scoreIfAllColor amount must be >=1` });
      }
    } else if (item.kind === 'baseMultPerBackstage') {
      if (typeof item.base !== 'number' || !(item.base > 0) || typeof item.per !== 'number' || !(item.per > 0)) {
        issues.push({ level: 'error', code: 'effect/amount', message: `${path}[${index}] baseMultPerBackstage base/per must be >0` });
      }
      if (item.cap !== undefined && (typeof item.cap !== 'number' || !(item.cap > 0))) {
        issues.push({ level: 'error', code: 'effect/cap', message: `${path}[${index}] baseMultPerBackstage cap invalid` });
      }
    } else if (item.kind === 'baseMultRepeatPerBackstage') {
      if (typeof item.amount !== 'number' || !(item.amount > 0)) {
        issues.push({ level: 'error', code: 'effect/amount', message: `${path}[${index}] baseMultRepeatPerBackstage amount must be >0` });
      }
      if (item.baseTimes !== undefined && (!isInt(item.baseTimes) || item.baseTimes < 1)) {
        issues.push({ level: 'error', code: 'effect/baseTimes', message: `${path}[${index}] baseTimes invalid` });
      }
    } else if (item.kind === 'copyHandCardByDef') {
      if (typeof item.cardId !== 'string' || item.cardId.length === 0) {
        issues.push({ level: 'error', code: 'effect/cardId', message: `${path}[${index}] copyHandCardByDef cardId missing` });
      }
      if (item.count !== undefined && (!isInt(item.count) || item.count < 1)) {
        issues.push({ level: 'error', code: 'effect/count', message: `${path}[${index}] copyHandCardByDef count invalid` });
      }
      if (item.exhaustCopy !== undefined && typeof item.exhaustCopy !== 'boolean') {
        issues.push({ level: 'error', code: 'effect/exhaustCopy', message: `${path}[${index}] exhaustCopy must be boolean` });
      }
    } else if (item.kind === 'drawToBackstage') {
      if (!isInt(item.count) || item.count < 1) {
        issues.push({ level: 'error', code: 'effect/count', message: `${path}[${index}] drawToBackstage count must be >=1` });
      }
      if (item.position !== undefined && item.position !== 'top' && item.position !== 'bottom') {
        issues.push({ level: 'error', code: 'effect/position', message: `${path}[${index}] drawToBackstage position invalid` });
      }
    } else if (item.kind === 'grantNextAllColor') {
      // no parameters
    } else if (item.kind === 'scorePerBackstage') {
      if (!isInt(item.amount) || item.amount < 1 || !isInt(item.cap) || item.cap < 1) {
        issues.push({
          level: 'error',
          code: 'effect/amount',
          message: `${path}[${index}] scorePerBackstage 的 amount/cap 必须是 ≥1 的整数`,
        });
      }
    } else if (item.kind === 'morale') {
      if (!isInt(item.count) || item.count === 0) {
        issues.push({
          level: 'error',
          code: 'effect/count',
          message: `${path}[${index}] morale 的 count 必须是非零整数`,
        });
      }
    } else if (item.kind === 'growAdjacentScore') {
      if (!isInt(item.amount) || item.amount < 1) {
        issues.push({
          level: 'error',
          code: 'effect/amount',
          message: `${path}[${index}] growAdjacentScore 的 amount 必须是 ≥1 的整数`,
        });
      }
    } else if (item.kind === 'scorePerRetained') {
      if (!isInt(item.amount) || item.amount < 1 || !isInt(item.cap) || item.cap < item.amount) {
        issues.push({
          level: 'error',
          code: 'effect/amount',
          message: `${path}[${index}] scorePerRetained 的 amount/cap 非法`,
        });
      }
    } else if (item.kind === 'autoPlayTopIfColor') {
      if (item.color !== undefined && !COLORS.has(item.color)) {
        issues.push({ level: 'error', code: 'effect/color', message: `${path}[${index}] 颜色非法` });
      }
    } else if (item.kind === 'enterSolo' || item.kind === 'exitSolo' || item.kind === 'doubleMorale') {
      // 无额外参数。
    } else if (
      item.kind === 'redCardFlatBonus' ||
      item.kind === 'scorePerMorale' ||
      item.kind === 'scorePerColorPlayed' ||
      item.kind === 'scorePerExhausted' ||
      item.kind === 'scorePerNonRedPlayed'
    ) {
      if (!isInt(item.amount) || item.amount < 1) {
        issues.push({ level: 'error', code: 'effect/amount', message: `${path}[${index}] ${item.kind} 的 amount 必须是 ≥1 的整数` });
      }
    } else if (item.kind === 'discardHandAllScore') {
      if (item.base !== undefined && (!isInt(item.base) || item.base < 0)) {
        issues.push({ level: 'error', code: 'effect/base', message: `${path}[${index}] discardHandAllScore 的 base 非法` });
      }
    } else if (item.kind === 'exhaustRandomHand') {
      if (!isInt(item.count) || item.count < 1) {
        issues.push({ level: 'error', code: 'effect/count', message: `${path}[${index}] count 必须是 ≥1 的整数` });
      }
    } else if (item.kind === 'exhaustBackstageAll') {
      if (!isInt(item.max) || item.max < 1) {
        issues.push({ level: 'error', code: 'effect/max', message: `${path}[${index}] exhaustBackstageAll 的 max 必须是 ≥1 的整数` });
      }
    } else if (item.kind === 'scorePerAdjacentBase') {
      if (typeof item.factor !== 'number' || !(item.factor > 0)) {
        issues.push({ level: 'error', code: 'effect/factor', message: `${path}[${index}] scorePerAdjacentBase 的 factor 必须为正数` });
      }
    } else if (item.kind === 'growBaseScore' || item.kind === 'lowerBaseScore') {
      if (!isInt(item.amount) || item.amount < 0) {
        issues.push({ level: 'error', code: 'effect/amount', message: `${path}[${index}] ${item.kind} 的 amount 必须是 ≥0 的整数` });
      }
    } else if (item.kind === 'scorePerCharacterBase') {
      if (typeof item.factor !== 'number' || !(item.factor > 0)) {
        issues.push({ level: 'error', code: 'effect/factor', message: `${path}[${index}] scorePerCharacterBase 的 factor 必须为正数` });
      }
    } else if (item.kind === 'stealBaseScore') {
      // allOthers 固定，无数值字段
    } else if (item.kind === 'discardAllOf') {
      if (typeof item.cardId !== 'string' || !isInt(item.baseScore) || !isInt(item.scorePer) || typeof item.multPer !== 'number') {
        issues.push({ level: 'error', code: 'effect/discardAllOf', message: `${path}[${index}] discardAllOf 参数非法` });
      }
    } else {
      const count = (item as { count?: unknown }).count;
      if (!isInt(count) || count < 1) {
        issues.push({
          level: 'error',
          code: 'effect/count',
          message: `${path}[${index}] count 必须是 ≥1 的整数`,
        });
      }
    }
  });
}

const RELIC_SCORE_TRIGGERS = new Set(['firstRedCard', 'firstYellowCard', 'firstBackstageLeave']);
const RELIC_BASE_MULT_TRIGGERS = new Set(['firstMultiplierGain', 'battleStart']);
const RELIC_DRAW_TRIGGERS = new Set(['firstDraw', 'battleStart']);

function checkRelicEffects(effects: unknown, path: string, issues: ValidationIssue[]): void {
  if (!Array.isArray(effects)) {
    issues.push({ level: 'error', code: 'relic/effect-shape', message: `${path} 必须是数组` });
    return;
  }
  effects.forEach((effect, index) => {
    const item = effect as Record<string, unknown>;
    const at = `${path}[${index}]`;
    switch (item.kind) {
      case 'score':
        if (!isInt(item.amount) || item.amount < 0) {
          issues.push({ level: 'error', code: 'relic/amount', message: `${at} score 必须是 ≥0 的整数` });
        }
        if (!RELIC_SCORE_TRIGGERS.has(String(item.trigger))) {
          issues.push({ level: 'error', code: 'relic/trigger', message: `${at} score 触发时机非法` });
        }
        break;
      case 'baseMult':
        if (typeof item.amount !== 'number' || !(item.amount > 0)) {
          issues.push({ level: 'error', code: 'relic/amount', message: `${at} baseMult 必须是正数` });
        }
        if (!RELIC_BASE_MULT_TRIGGERS.has(String(item.trigger))) {
          issues.push({ level: 'error', code: 'relic/trigger', message: `${at} baseMult 触发时机非法` });
        }
        break;
      case 'draw':
        if (!isInt(item.count) || item.count < 1) {
          issues.push({ level: 'error', code: 'relic/count', message: `${at} draw 数量必须是 ≥1 的整数` });
        }
        if (!RELIC_DRAW_TRIGGERS.has(String(item.trigger))) {
          issues.push({ level: 'error', code: 'relic/trigger', message: `${at} draw 触发时机非法` });
        }
        break;
      case 'goldOnWin':
        if (!isInt(item.amount) || item.amount < 0) {
          issues.push({ level: 'error', code: 'relic/amount', message: `${at} 金币必须是 ≥0 的整数` });
        }
        break;
      case 'backstageCap':
        if (!isInt(item.amount) || item.amount < 1) {
          issues.push({ level: 'error', code: 'relic/amount', message: `${at} 后台上限增量必须是 ≥1 的整数` });
        }
        break;
      default:
        issues.push({ level: 'error', code: 'relic/effect-kind', message: `${at} 遗物效果类型非法` });
    }
  });
}

/**
 * 校验内容包。返回全部问题；调用方只把 `error` 视为失败。
 * 纯函数、不读写文件，便于测试与负向测试。
 */
export function validateContent(bundle: ContentBundle): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const error = (code: string, message: string) =>
    issues.push({ level: 'error', code, message });

  // ---- 卡牌 ----
  const cardById = new Map<string, CardDef>();
  const cardNames = new Map<string, CardDef>();
  for (const card of bundle.cards) {
    if (!card.id) {
      error('card/id', '存在缺少 id 的卡牌');
      continue;
    }
    if (cardById.has(card.id)) error('card/duplicate-id', `卡牌 id 重复：${card.id}`);
    cardById.set(card.id, card);
    if (!card.name) error('card/name', `${card.id} 缺少名称`);
    if (cardNames.has(card.name)) {
      error('card/duplicate-name', `卡牌名称重复：${card.name}（${card.id}）`);
    } else {
      cardNames.set(card.name, card);
    }
    if (!CARD_COLORS.has(card.color)) error('card/color', `${card.id} 颜色非法`);
    if (!RARITIES.has(card.rarity)) error('card/rarity', `${card.id} 罕贵度非法`);
    if (!card.text) error('card/text', `${card.id} 缺少说明文本`);
    if (!card.cost || !['none', 'moveHandToBackstage', 'discardBackstage', 'releaseBackstage', 'exhaustBackstage'].includes(card.cost.kind)) {
      error('card/cost', `${card.id} 费用类型非法`);
    } else if (
      ['moveHandToBackstage', 'discardBackstage', 'releaseBackstage', 'exhaustBackstage'].includes(card.cost.kind) &&
      (!('count' in card.cost) || !isInt(card.cost.count) || card.cost.count < 1)
    ) {
      error('card/cost', `${card.id} 费用数量必须是 ≥1 的整数`);
    } else if (
      (card.cost.kind === 'discardBackstage' || card.cost.kind === 'exhaustBackstage') &&
      card.cost.position !== undefined &&
      !['top', 'bottom', 'random', 'choose'].includes(card.cost.position)
    ) {
      error('card/cost', `${card.id} 后台位置非法`);
    }
    checkEffects(card.effects, `card:${card.id}`, issues);
    if (card.equip) {
      if (!card.deployToBackstage) {
        error('card/equip', `${card.id} 装备牌必须打出后进入后台`);
      }
      if (!['turnStart', 'settle', 'backstageLeft', 'discard', 'thirdCard', 'colorSwitch'].includes(card.equip.trigger)) {
        error('card/equip', `${card.id} 装备触发时机非法`);
      }
      checkEffects(card.equip.effects, `card:${card.id}:equip`, issues);
    }
    if (card.deployToBackstage && !card.equip && !card.statusCard && !card.text.includes('装备')) {
      error('card/deploy', `${card.id} 进入后台的牌需说明装备效果`);
    }
    if (card.rewardPool !== undefined) {
      if (card.rewardPool !== 'common' && card.rewardPool !== 'rare' && card.rewardPool !== 'legendary') {
        error('card/reward-pool', `${card.id} 奖励池非法：${String(card.rewardPool)}`);
      } else if (card.rewardPool === 'common' && card.rarity !== 'common') {
        error('card/reward-pool', `${card.id} 在普通奖励池但罕贵度不是普通`);
      } else if (card.rewardPool === 'rare' && card.rarity !== 'uncommon') {
        error('card/reward-pool', `${card.id} 在罕见奖励池但罕贵度不是罕见`);
      } else if (card.rewardPool === 'legendary' && card.rarity !== 'rare') {
        error('card/reward-pool', `${card.id} 在稀有奖励池但罕贵度不是稀有`);
      }
    }
  }

  if (bundle.cards.length === 0) error('card/empty', '卡牌数据为空');

  // ---- 乐队与角色 ----
  const bandById = new Map(bundle.bands.map((band) => [band.id, band]));
  if (bundle.bands.length === 0) error('band/empty', '乐队数据为空');

  const charById = new Map<string, CharacterDef>();
  const passiveIds = new Set<string>();
  for (const character of bundle.characters) {
    if (!character.id) {
      error('character/id', '存在缺少 id 的角色');
      continue;
    }
    if (charById.has(character.id)) {
      error('character/duplicate-id', `角色 id 重复：${character.id}`);
    }
    charById.set(character.id, character);
    if (!bandById.has(character.bandId)) {
      error('character/band', `${character.id} 的乐队不存在：${character.bandId}`);
    }
    if (!character.displayName) error('character/name', `${character.id} 缺少显示名`);
    if (!isInt(character.price) || character.price < 1 || character.price > 5) {
      error('character/price', `${character.id} 价格必须是 1–5 的整数`);
    }
    if (!isInt(character.baseScore) || character.baseScore < 0) {
      error('character/base-score', `${character.id} 基础分必须是 ≥0 的整数`);
    }
    for (const color of COLORS) {
      const value = character.attrs?.[color as 'red' | 'yellow' | 'blue'];
      if (!isInt(value) || value < 0) {
        error('character/attrs', `${character.id} 的 ${color} 属性必须是 ≥0 的整数`);
      }
    }
    if (!character.passive?.id) {
      error('character/passive', `${character.id} 缺少被动 id`);
    } else if (passiveIds.has(character.passive.id)) {
      error('character/passive', `被动 id 重复：${character.passive.id}`);
    } else {
      passiveIds.add(character.passive.id);
    }
    if (!character.passive?.text) error('character/passive', `${character.id} 缺少被动说明`);
    if (!PASSIVE_TRIGGERS.has(String(character.passive?.trigger))) {
      error(
        'character/passive-trigger',
        `${character.id} 的被动触发时机非法：${String(character.passive?.trigger)}`,
      );
    }
    if (character.passive?.color && !COLORS.has(character.passive.color)) {
      error('character/passive-color', `${character.id} 的被动颜色非法`);
    }
    checkEffects(character.passive?.effects, `passive:${character.id}`, issues);
    for (const [index, passive] of (character.extraPassives ?? []).entries()) {
      if (!PASSIVE_TRIGGERS.has(String(passive?.trigger))) {
        error('character/extra-passive-trigger', `${character.id} 的额外被动触发时机非法`);
      }
      checkEffects(passive?.effects, `extraPassive:${character.id}:${index}`, issues);
    }

    if (character.lv2Cards) {
      if (character.lv2Cards.length !== 3 && character.lv2Cards.length !== 4) {
        error('character/lv2-count', `${character.id} 的 LV2 专属卡必须为 3 或 4 张`);
      }
      const seen = new Set<string>();
      for (const cardId of character.lv2Cards) {
        if (seen.has(cardId)) error('character/lv2-duplicate', `${character.id} 的 LV2 卡重复：${cardId}`);
        seen.add(cardId);
        const card = cardById.get(cardId);
        if (!card) error('character/lv2-missing', `${character.id} 的 LV2 卡不存在：${cardId}`);
        else if (card.rewardPool) {
          error('character/lv2-reward', `${character.id} 的 LV2 卡不应进入奖励池：${cardId}`);
        }
      }
    }
    if (character.starterCards) {
      if (character.starterCards.length !== 2) {
        error('character/starter-count', `${character.id} 的入队卡必须正好 2 张`);
      }
      const seen = new Set<string>();
      for (const cardId of character.starterCards) {
        if (seen.has(cardId)) error('character/starter-duplicate', `${character.id} 的入队卡重复：${cardId}`);
        seen.add(cardId);
        const card = cardById.get(cardId);
        if (!card) error('character/starter-missing', `${character.id} 的入队卡不存在：${cardId}`);
        else if (card.rewardPool) {
          error('character/starter-reward', `${character.id} 的入队卡不应进入奖励池：${cardId}`);
        }
      }
    }
    if (character.lv3Options) {
      if (character.lv3Options.length !== 2 && character.lv3Options.length !== 1) {
        error('character/lv3-count', `${character.id} 的 LV3 选项必须为 1 或 2 个`);
      }
      const ids = new Set<string>();
      for (const option of character.lv3Options) {
        if (!option.id || ids.has(option.id)) {
          error('character/lv3-id', `${character.id} 的 LV3 选项 id 缺失或重复`);
        }
        ids.add(option.id);
        const passives = option.passives?.length ? option.passives : option.passive ? [option.passive] : [];
        if (!option.name || !option.description || passives.length === 0 || passives.some((passive) => !passive.text)) {
          error('character/lv3-text', `${character.id} 的 LV3 选项缺少名称/说明/被动文本`);
        }
        for (const passive of passives) {
          if (!passive.id) error('character/lv3-passive-id', `${character.id} 的 LV3 被动缺少 id`);
          if (!PASSIVE_TRIGGERS.has(String(passive.trigger))) {
            error('character/lv3-trigger', `${character.id} 的 LV3 触发时机非法`);
          }
          checkEffects(passive.effects, `lv3:${character.id}`, issues);
        }
      }
    }
  }

  for (const band of bundle.bands) {
    if (!band.name) error('band/name', `乐队 ${band.id} 缺少名称`);
    const members = band.characterIds
      .map((id) => charById.get(id))
      .filter((character): character is CharacterDef => Boolean(character));
    if (members.length < 4 || members.length > 5) {
      error('band/size', `${band.id} 需要 4–5 名角色，当前 ${members.length}`);
    }
    if (new Set(band.characterIds).size !== band.characterIds.length) {
      error('band/duplicate', `${band.id} 的角色列表有重复`);
    }
    const letters = new Set(members.map((member) => member.letter));
    if (letters.size !== members.length) error('band/letter', `${band.id} 的角色字母有重复`);
    for (const member of members) {
      if (member.bandId !== band.id) {
        error('band/member', `${member.id} 属于 ${member.bandId}，被列在 ${band.id}`);
      }
    }
    const totalPrice = members.reduce((sum, member) => sum + member.price, 0);
    if (totalPrice > 15) {
      error('band/budget', `${band.id} 五人总价 ${totalPrice} 超过 15`);
    }
  }

  // ---- 固定卡 ----
  let fixedTotal = 0;
  for (const entry of bundle.fixedCards) {
    const card = cardById.get(entry.cardId);
    if (!card) error('fixed/missing', `固定卡不存在：${entry.cardId}`);
    if (!isInt(entry.count) || entry.count < 1) {
      error('fixed/count', `${entry.cardId} 的固定数量必须是 ≥1 的整数`);
      continue;
    }
    fixedTotal += entry.count;
  }
  if (fixedTotal !== 10) error('fixed/total', `固定初始卡总数必须是 10，当前 ${fixedTotal}`);

  // ---- 初始卡组 ----
  for (const band of bundle.bands) {
    const members = band.characterIds
      .map((id) => charById.get(id))
      .filter((character): character is CharacterDef => Boolean(character));
    if (members.length !== 5) continue;
    const deck = buildStartingDeck(members, bundle.fixedCards);
    const missingCardId = deck.find((cardId) => !cardById.has(cardId));
    if (missingCardId) {
      error('deck/missing', `${band.id} 初始卡组引用了不存在的卡牌：${missingCardId}`);
      continue;
    }
    const summary = summarizeDeck(deck, bundle.cards);
    if (summary.total < 10 || summary.total > 12) {
      error('deck/size', `${band.id} 初始卡组应为 10–12 张，当前 ${summary.total}`);
    }
    if (summary.byRarity.legendary > 0) {
      error('deck/legendary', `${band.id} 初始卡组包含传奇卡`);
    }
  }

  // ---- 敌人 ----
  const enemyIds = new Set<string>();
  if (bundle.enemies.length === 0) error('enemy/empty', '敌人数据为空');
  for (const enemy of bundle.enemies) {
    if (enemyIds.has(enemy.id)) error('enemy/duplicate-id', `敌人 id 重复：${enemy.id}`);
    enemyIds.add(enemy.id);
    if (!enemy.name) error('enemy/name', `${enemy.id} 缺少名称`);
    if (!isInt(enemy.targetScore) || enemy.targetScore <= 0) {
      error('enemy/target', `${enemy.id} 目标分必须是正整数`);
    }
    if (!isInt(enemy.turnLimit) || enemy.turnLimit < 1 || enemy.turnLimit > 20) {
      error('enemy/turns', `${enemy.id} 回合上限必须是 1–20 的整数`);
    }
    if (enemy.act !== 1 && enemy.act !== 2 && enemy.act !== 3) {
      error('enemy/act', `${enemy.id} 幕数必须是 1–3`);
    }
    if (!isInt(enemy.rewardGold) || enemy.rewardGold < 0) {
      error('enemy/reward-gold', `${enemy.id} 基础金币必须是 ≥0 的整数`);
    }
    const turnsValid = (turns: unknown): boolean =>
      Array.isArray(turns) &&
      turns.length > 0 &&
      turns.every((turn) => isInt(turn) && turn >= 1 && turn <= enemy.turnLimit);

    for (const effect of enemy.effects ?? []) {
      switch (effect.kind) {
        case 'addCurseToHand':
          if (!cardById.has(effect.cardId)) {
            error('enemy/curse', `${enemy.id} 引用了不存在的诅咒卡：${effect.cardId}`);
          }
          if (!turnsValid(effect.turns)) {
            error('enemy/curse', `${enemy.id} 的塞牌回合为空或超出回合上限`);
          }
          if (effect.count !== undefined && (!isInt(effect.count) || effect.count < 1)) {
            error('enemy/curse', `${enemy.id} 的塞牌数量必须是 ≥1 的整数`);
          }
          break;
        case 'addObstacleToBackstage':
          if (!isInt(effect.count) || effect.count < 1) {
            error('enemy/obstacle', `${enemy.id} 的障碍数量必须是 ≥1 的整数`);
          }
          if (effect.trigger !== 'battleStart' && effect.trigger !== 'turnStart') {
            error('enemy/obstacle', `${enemy.id} 的障碍触发时机非法`);
          }
          break;
        case 'discardRandomHandCard':
          if (effect.trigger !== 'turnStart' && effect.trigger !== 'afterFirstCardPlayed') {
            error('enemy/discard', `${enemy.id} 的随机弃牌触发时机非法`);
          }
          if (effect.trigger === 'turnStart' && effect.turns !== undefined && !turnsValid(effect.turns)) {
            error('enemy/discard', `${enemy.id} 的随机弃牌回合非法`);
          }
          break;
        case 'reduceBackstageCap':
          if (!isInt(effect.amount) || effect.amount < 1 || effect.amount > 10) {
            error('enemy/cap', `${enemy.id} 的后台上限削减必须是 1–10 的整数`);
          }
          break;
        case 'addCurseOnFirstDraw':
        case 'addCurseOnFirstMultiplierGain':
        case 'addCurseOnFirstCardToBackstage':
        case 'addCurseOnFirstYellowCard':
          if (!cardById.has(effect.cardId)) {
            error('enemy/curse', `${enemy.id} 引用了不存在的诅咒卡：${effect.cardId}`);
          }
          break;
        default:
          error('enemy/effect', `${enemy.id} 使用了未知干扰类型`);
      }
    }
  }

  // ---- 遗物 ----
  const relicIds = new Set<string>();
  for (const relic of bundle.relics) {
    if (relicIds.has(relic.id)) error('relic/duplicate-id', `遗物 id 重复：${relic.id}`);
    relicIds.add(relic.id);
    if (!RARITIES.has(relic.rarity)) error('relic/rarity', `${relic.id} 罕贵度非法`);
    checkRelicEffects(relic.effects, `relic:${relic.id}`, issues);
  }

  // ---- 事件 ----
  const cardIds = new Set(bundle.cards.map((card) => card.id));
  const eventIds = new Set<string>();
  for (const event of bundle.events) {
    if (!event.id || eventIds.has(event.id)) {
      error('event/id', `事件 id 缺失或重复：${event.id}`);
      continue;
    }
    eventIds.add(event.id);
    if (!event.title || !event.tag || !event.text) {
      error('event/text', `${event.id} 缺少标题、标签或正文`);
    }
    if (!Array.isArray(event.options) || event.options.length < 2) {
      error('event/options', `${event.id} 至少需要两个选项`);
      continue;
    }
    const optionIds = new Set<string>();
    for (const option of event.options) {
      if (!option.id || optionIds.has(option.id)) {
        error('event/option-id', `${event.id} 选项 id 缺失或重复：${option.id}`);
      }
      optionIds.add(option.id);
      if (!option.label || !option.text) error('event/option-text', `${event.id}/${option.id} 缺少文案`);
      if (option.cost !== undefined && (!Number.isInteger(option.cost) || option.cost < 0)) {
        error('event/cost', `${event.id}/${option.id} 费用必须是非负整数`);
      }
      for (const effect of option.effects) {
        switch (effect.kind) {
          case 'gold':
            if (!Number.isFinite(effect.amount) || effect.amount === 0) {
              error('event/gold', `${event.id}/${option.id} 金币变化必须是非零数字`);
            }
            break;
          case 'grantExp':
            if (!Number.isInteger(effect.amount) || effect.amount <= 0) {
              error('event/exp', `${event.id}/${option.id} 经验必须是正整数`);
            }
            break;
          case 'addCard':
            if (!Number.isInteger(effect.choices) || effect.choices <= 0) {
              error('event/add-card', `${event.id}/${option.id} 候选数量必须是正整数`);
            }
            if (effect.pool !== 'common' && effect.pool !== 'rare') {
              error('event/add-card', `${event.id}/${option.id} 卡池非法`);
            }
            break;
          case 'removeCard':
            if (
              effect.filter !== undefined &&
              effect.filter !== 'basic' &&
              effect.filter !== 'nonBasic' &&
              effect.filter !== 'rare'
            ) {
              error('event/remove-card', `${event.id}/${option.id} 卡牌过滤条件非法`);
            }
            if (effect.rewardGold !== undefined && (!Number.isInteger(effect.rewardGold) || effect.rewardGold < 0)) {
              error('event/remove-card', `${event.id}/${option.id} 移除返金必须是非负整数`);
            }
            break;
          case 'grantRelic':
            if (
              effect.rarity !== undefined &&
              effect.rarity !== 'common' &&
              effect.rarity !== 'uncommon' &&
              effect.rarity !== 'rare' &&
              effect.rarity !== 'commonOrUncommon'
            ) {
              error('event/relic', `${event.id}/${option.id} 遗物稀有度非法`);
            }
            break;
          case 'grantRelicById':
            if (!relicIds.has(effect.relicId)) {
              error('event/relic', `${event.id}/${option.id} 指定遗物不存在：${effect.relicId}`);
            }
            break;
          case 'grantRelicChance':
            if (
              !Number.isFinite(effect.chance) ||
              effect.chance <= 0 ||
              effect.chance >= 1 ||
              !Number.isInteger(effect.elseGold)
            ) {
              error('event/relic-chance', `${event.id}/${option.id} 概率或补偿金币非法`);
            }
            break;
          case 'addCardById':
            if (!cardIds.has(effect.cardId) || !Number.isInteger(effect.count) || effect.count <= 0) {
              error('event/add-card-id', `${event.id}/${option.id} 指定卡牌或数量非法`);
            }
            break;
          case 'adjustBase':
            if (!Number.isFinite(effect.amount) || effect.amount === 0) {
              error('event/base', `${event.id}/${option.id} 基础分调整必须是非零数字`);
            }
            break;
          case 'grantCharacterExp':
            if (!Number.isInteger(effect.amount) || effect.amount <= 0) {
              error('event/char-exp', `${event.id}/${option.id} 角色经验必须是正整数`);
            }
            break;
          default:
            error('event/effect', `${event.id}/${option.id} 使用了未知事件效果`);
        }
      }
    }
  }

  return issues;
}

export function formatIssues(issues: readonly ValidationIssue[]): string {
  return issues
    .map((issue) => `[${issue.level}] ${issue.code}: ${issue.message}`)
    .join('\n');
}
