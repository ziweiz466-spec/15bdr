/**
 * 战斗核心：回合状态机、四区域、卡牌效果、被动与得分结算。
 *
 * 纯逻辑，不依赖 DOM；随机全部来自 `src/core/rng.ts`。
 * 约定：所有函数直接修改传入的 state，便于 UI 读取快照与测试复现。
 */
import { createRng, rngFromState, type Rng } from '../../core/rng';
import { content } from '../../content';
import type {
  BackstagePick,
  BandId,
  CardColor,
  CardDef,
  CardEffect,
  CharacterDef,
  Color,
  Condition,
  EnemyDef,
  PassiveDef,
} from '../data/types';
import { buildStartingDeck } from '../draft/deck';
import type {
  CardInstance,
  CardModifier,
  CombatConfig,
  CombatState,
  CombatView,
  GameEvent,
  PendingChoice,
  PlayOptions,
  ScoreBreakdown,
  TurnStats,
  BattleReward,
  PresentationEvent,
} from './types';

const PLAYER_HAND_LIMIT = 10;
const BASE_BACKSTAGE_CAP = 6;
const DRAW_PER_TURN = 5;

const cardById = new Map(content.cards.map((card) => [card.id, card]));
const characterById = new Map(content.characters.map((char) => [char.id, char]));
const bandById = new Map(content.bands.map((band) => [band.id, band]));
const enemyById = new Map(content.enemies.map((enemy) => [enemy.id, enemy]));

function getCard(cardId: string): CardDef {
  const card = cardById.get(cardId);
  if (!card) throw new Error(`未知卡牌：${cardId}`);
  return card;
}

function getCharacter(id: string): CharacterDef {
  const char = characterById.get(id);
  if (!char) throw new Error(`未知角色：${id}`);
  return char;
}

function emptyStats(): TurnStats {
  return {
    cardsPlayed: 0,
    colorCount: { red: 0, yellow: 0, blue: 0 },
    colors: [],
    backstageEntered: 0,
    backstageLeft: 0,
    drawn: 0,
    discarded: 0,
    lastColor: null,
  };
}

function bandCharacters(bandId: BandId): CharacterDef[] {
  const band = bandById.get(bandId);
  if (!band) throw new Error(`未知乐队：${bandId}`);
  return band.characterIds.map(getCharacter);
}

function resolveCharacters(config: CombatConfig): CharacterDef[] {
  if (config.characterIds) {
    if (config.characterIds.length !== 5) throw new Error('队伍必须恰好 5 人');
    return config.characterIds.map(getCharacter);
  }
  return bandCharacters(config.bandId);
}

function combatCharacters(state: CombatState): CharacterDef[] {
  return state.characterIds.map(getCharacter);
}

function getEnemy(enemyId: string): EnemyDef {
  const enemy = enemyById.get(enemyId);
  if (!enemy) throw new Error(`未知敌人：${enemyId}`);
  return enemy;
}

export function createCombat(config: CombatConfig): CombatState {
  const chars = resolveCharacters(config);
  const enemy = getEnemy(config.enemyId);
  const deckIds = config.deckCardIds ?? buildStartingDeck(chars, content.fixedCards);
  const deckRefs = config.deck;
  const hasRefs = Boolean(deckRefs && deckRefs.length > 0);
  const rng = createRng(config.seed);

  const deck: CardInstance[] = hasRefs
    ? deckRefs!.map((ref) => ({ uid: ref.uid, cardId: ref.cardId, upgraded: ref.upgraded }))
    : deckIds.map((cardId, index) => ({ uid: `c${index}`, cardId }));

  const state: CombatState = {
    seed: config.seed,
    rng: rng.state(),
    bandId: config.bandId,
    characterIds: chars.map((char) => char.id),
    upgradedCardIds: [...(config.upgradedCardIds ?? [])],
    cardIdBonus: { ...(config.cardIdBonus ?? {}) },

    enemyId: config.enemyId,
    turn: 1,
    phase: 'player',
    totalScore: 0,
    targetScore: Math.round(enemy.targetScore * (config.targetScale ?? 1)),
    turnLimit: enemy.turnLimit,
    drawPile: rng.shuffle(deck),
    hand: [],
    discard: [],
    backstage: [],
    spent: [],
  exhaust: [],
    playedThisTurn: [],
    stats: emptyStats(),
    pending: [],
    pendingQueue: [],
  effectCursor: null,
  pendingDiscard: 0,
  pendingRecover: 0,
  pendingMove: 0,
    scoreCard: 0,
    scorePassive: 0,
    scorePenalty: 0,
    baseMultiplier: 1,
    multipliers: [],
    bossMultFactor: 1,
    onceFlags: {},
    triggerCounts: {},
    enemyFlags: {},
    heroFlags: {},
    heroBonus: { ...(config.characterBaseBonus ?? {}) },
    cardBonus: {},
    nextCardMults: [],
    nextTurnDraw: 0,
    playingUid: null,
    backstageCap:
      (config.backstageCap ?? BASE_BACKSTAGE_CAP) + relicBackstageCapBonus(config.relics ?? []),
    drawPerTurn: config.drawPerTurn ?? DRAW_PER_TURN,
    handLimit: config.handLimit ?? PLAYER_HAND_LIMIT,
    maxPlaysPerTurn: config.maxPlaysPerTurn === undefined ? null : config.maxPlaysPerTurn,
    levels: config.levels ?? {},
    passiveOverrides: Object.fromEntries(
      Object.entries(config.passiveOverrides ?? {}).map(([id, passive]) => [
        id,
        Array.isArray(passive) ? passive : [passive],
      ]),
    ),
    relics: config.relics ?? [],
    log: [],
  events: [],
  lastEvents: [],
  conditionStats: {},
  gameEvents: [],
  copySeq: 0,
  sourceName: '',
    lastBreakdown: null,
    gold: 0,
    morale: 0,
    solo: false,
    soloTurn: 0,
    consecutiveRed: 0,
    allColorUids: [],
    copiedThisTurn: 0,
    retrievedThisTurn: 0,
    baseLoweredThisTurn: 0,
    exhaustedThisTurn: 0,
    colorChangedThisTurn: 0,
    redCardFlatBonus: 0,
    lastReward: null,
  };

  applyEnemyBattleStart(state, enemy);
  startTurn(state);
  applyRelicBattleStart(state);
  state.baseScoreInitial = Object.fromEntries(
    combatCharacters(state).map((char) => [
      char.id,
      char.baseScore + (state.levels[char.id] ?? 0) + (state.heroBonus[char.id] ?? 0),
    ]),
  );
  return state;
}

function getRelic(relicId: string) {
  return content.relics.find((relic) => relic.id === relicId);
}

function relicBackstageCapBonus(relicIds: string[]): number {
  let bonus = 0;
  for (const relicId of relicIds) {
    if (relicId === 'relic-mango-box') bonus += 1;
    const relic = getRelic(relicId);
    if (!relic) continue;
    for (const effect of relic.effects) {
      if (effect.kind === 'backstageCap') bonus += effect.amount;
    }
  }
  return bonus;
}

/** 每回合首次类触发。 */
function relicTriggerFor(event: TriggerEvent, payload: TriggerPayload): string | null {
  if (event === 'draw') return 'firstDraw';
  if (event === 'multiplierGain') return 'firstMultiplierGain';
  if (event === 'backstageLeft') return 'firstBackstageLeave';
  if (event === 'cardPlayed') {
    if (payload.color === 'red') return 'firstRedCard';
    if (payload.color === 'yellow') return 'firstYellowCard';
  }
  return null;
}

function applyRelicTrigger(state: CombatState, event: TriggerEvent, payload: TriggerPayload): void {
  const trigger = relicTriggerFor(event, payload);
  if (!trigger) return;
  for (const relicId of state.relics) {
    const relic = getRelic(relicId);
    if (!relic) continue;
    const matches = relic.effects.filter(
      (effect) => 'trigger' in effect && effect.trigger === trigger,
    );
    if (matches.length === 0) continue;
    const flag = `relic:${relic.id}:${trigger}`;
    if (state.onceFlags[flag]) continue;
    state.onceFlags[flag] = true;
    log(state, `遗物触发：${relic.name}「${relic.text}」`);
    for (const effect of matches) applyRelicEffect(state, effect);
  }
}

function applyRelicBattleStart(state: CombatState): void {
  if (state.relics.includes('relic-old-pick')) {
    changeMorale(state, 2);
    log(state, '旧拨片：开演获得 2 层气势。');
  }
  if (state.relics.includes('relic-tuner-fork')) {
    drawCards(state, 1);
    log(state, '调音器：开演额外抽取 1 张。');
  }
  if (state.relics.includes('relic-blank-score') && state.drawPile.length > 0) {
    const top = state.drawPile.shift()!;
    insertNormal(state, top, 'top');
    log(state, '空白乐谱：开演将牌库顶 1 张放上后台顶。');
  }
  if (state.relics.includes('relic-gita-pick')) {
    state.nextAllColor = true;
    log(state, '吉太拨片：本场第 1 张牌视为全色。');
  }
  if (state.relics.includes('relic-baton')) {
    const fifth = combatCharacters(state)[4];
    if (fifth) {
      state.heroBonus[fifth.id] = (state.heroBonus[fifth.id] ?? 0) + 20;
      state.lockedSeats = Array.from(new Set([...(state.lockedSeats ?? []), 4]));
      log(state, `指挥棒：${fifth.displayName} 固定 5 号位，本局基础分 +20。`);
    }
  }
  if (state.relics.includes('relic-tokyo-brooch')) {
    const roster = combatCharacters(state);
    for (const index of [0, 4]) {
      const member = roster[index];
      if (member) state.heroBonus[member.id] = (state.heroBonus[member.id] ?? 0) - 2;
    }
    const center = roster[2];
    if (center) {
      state.heroBonus[center.id] =
        (state.heroBonus[center.id] ?? 0) + center.baseScore;
    }
    log(state, '东京胸针：3 号位基础分 ×2，1/5 号位基础分 -2。');
  }
  for (const relicId of state.relics) {
    const relic = getRelic(relicId);
    if (!relic) continue;
    const matches = relic.effects.filter(
      (effect) => 'trigger' in effect && effect.trigger === 'battleStart',
    );
    if (matches.length === 0) continue;
    log(state, `遗物生效：${relic.name}「${relic.text}」`);
    for (const effect of matches) applyRelicEffect(state, effect);
  }
}

function applyRelicEffect(
  state: CombatState,
  effect: NonNullable<ReturnType<typeof getRelic>>['effects'][number],
): void {
  switch (effect.kind) {
    case 'score':
      addScore(state, effect.amount, 'relic');
      break;
    case 'baseMult':
      addBaseMultiplier(state, effect.amount);
      break;
    case 'draw':
      drawCards(state, effect.count);
      break;
    default:
      break;
  }
}

function log(state: CombatState, message: string): void {
  state.log.push(message);
}

function present(state: CombatState, event: PresentationEvent): void {
  const queue = state.presentation ?? (state.presentation = []);
  queue.push(event);
  if (queue.length > 40) queue.splice(0, queue.length - 40);
}

function presentEnemy(state: CombatState, ruleTitle: string, detailText: string): void {
  present(state, {
    kind: 'ENEMY_TRIGGER',
    enemyName: getEnemy(state.enemyId).name,
    ruleTitle,
    detailText,
  });
}

function presentScore(state: CombatState): void {
  const chars = combatCharacters(state);
  const base = chars.reduce(
    (sum, char) => sum + char.baseScore + (state.levels[char.id] ?? 0) + (state.heroBonus[char.id] ?? 0),
    0,
  ) + state.scoreCard + state.scorePassive - state.scorePenalty;
  const mult = state.baseMultiplier;
  const turnTotal = Math.max(0, Math.floor(Math.max(0, base) * mult * state.multipliers.reduce((acc, value) => acc * value, 1)));
  present(state, { kind: 'SCORE_DELTA', base, mult, turnTotal });
}

/** ---- 抽牌 / 弃牌 / 后台 ---- */

function reshuffleDiscard(state: CombatState, rng: Rng): void {
  if (state.discard.length === 0) return;
  if (state.relics.includes('relic-cork')) {
    for (const char of combatCharacters(state)) {
      state.heroBonus[char.id] = (state.heroBonus[char.id] ?? 0) + 2;
    }
    log(state, '酒瓶塞：洗回弃牌堆，全队基础表演分 +2（本场战斗）。');
  }
  state.drawPile = rng.shuffle(state.discard);
  state.discard = [];
  log(state, '弃牌堆洗回抽牌堆。');
}

function drawCards(state: CombatState, count: number): number {
  const rng = rngFromState(state.rng);
  let drawn = 0;
  for (let i = 0; i < count; i++) {
    if (state.hand.length >= state.handLimit) break;
    if (state.drawPile.length === 0) reshuffleDiscard(state, rng);
    const card = state.drawPile.shift();
    if (!card) break;
    state.hand.push(card);
    emitGameEvent(state, 'draw', { cardUid: card.uid, cardId: card.cardId });
    drawn++;
  }
  state.rng = rng.state();
  if (drawn < count && state.hand.length >= state.handLimit) {
    log(state, `手牌已满（${state.handLimit}/${state.handLimit}），多出的抽牌留在牌堆。`);
  }
  if (drawn > 0) {
    state.stats.drawn += drawn;
    dispatch(state, 'draw', { count: drawn });
    applyEnemyFirstDraw(state);
  }
  return drawn;
}

function triggerCatCounter(state: CombatState, reason: string): void {
  if (state.enemyId !== 'enemy-cat' || state.hand.length === 0) return;
  const uses = state.catCounter ?? 0;
  if (uses >= 2) return;
  state.catCounter = uses + 1;
  const index = (state.turn + uses) % state.hand.length;
  const [card] = state.hand.splice(index, 1);
  if (!card) return;
  state.discard.push(card);
  present(state, { kind: 'CARD_FORCE_MOVE', cardId: card.cardId, direction: 'TO_DISCARD', sourceLabel: '【耄耋哈气】强制弃置' });
  present(state, { kind: 'ENEMY_TRIGGER', enemyName: '圆头耄耋', ruleTitle: '哈气警告', detailText: '随机弃置 1 张手牌！' });
  log(state, `敌方干扰：耄耋哈气反击，因${reason}随机弃置「${getCard(card.cardId).name}」。`);
}

function discardCard(state: CombatState, uid: string): boolean {
  const index = state.hand.findIndex((card) => card.uid === uid);
  if (index < 0) return false;
  const [card] = state.hand.splice(index, 1);
  if (!card) return false;
  state.discard.push(card);
  state.stats.discarded += 1;
  if (state.relics.includes('relic-bandage') && !state.onceFlags['relic:bandage']) {
    state.onceFlags['relic:bandage'] = true;
    addScore(state, 8, 'relic');
    log(state, '创可贴：首次弃牌额外 +8 分。');
  }
  if (state.relics.includes('relic-lucky-bell')) {
    const key = 'relic:lucky-bell';
    const count = (state.triggerCounts?.[key] ?? 0) + 1;
    if (!state.triggerCounts) state.triggerCounts = {};
    state.triggerCounts[key] = count;
    if (count % 3 === 0) {
      drawCards(state, 1);
      log(state, '招财铃：弃置 3 张牌，抽 1 张。');
    }
  }
  emitGameEvent(state, 'discard', { cardUid: card.uid, cardId: card.cardId });
  log(state, `弃掉「${getCard(card.cardId).name}」。`);
  dispatch(state, 'discard', {});
  applyEquip(state, 'discard');
  return true;
}

function moveToBackstage(state: CombatState, uid: string, position: 'top' | 'bottom' = 'top'): boolean {
  if (state.backstage.length >= state.backstageCap) return false;
  const index = state.hand.findIndex((card) => card.uid === uid);
  if (index < 0) return false;
  const [card] = state.hand.splice(index, 1);
  if (!card) return false;
  const wasEmpty = normalBackstage(state).length === 0;
  insertNormal(state, card, position);
  state.stats.backstageEntered += 1;
  emitGameEvent(state, 'backstageEntered', { cardUid: card.uid, cardId: card.cardId });
  present(state, { kind: 'CARD_FORCE_MOVE', cardId: card.cardId, direction: 'TO_BACKSTAGE', sourceLabel: '进入后台' });
  log(state, `「${getCard(card.cardId).name}」进入后台。`);
  dispatch(state, 'backstageEntered', { cardId: card.cardId });
  if (position === 'bottom' || wasEmpty) dispatch(state, 'backstageBottom', { cardId: card.cardId });
  applyEnemyFirstCardToBackstage(state);
  return true;
}

/** 解放后台顶部（数组末尾）一张。 */
function tickCountdowns(state: CombatState, reason: 'turnEnd' | 'leave'): void {
  for (const card of [...state.backstage]) {
    if (!state.backstage.some((item) => item.uid === card.uid)) continue;
    const def = getCard(card.cardId);
    if (def.countdown === undefined) continue;
    const left = (card.countdown ?? def.countdown) - 1;
    card.countdown = left;
    if (left > 0) {
      log(state, `「${def.name}」倒计时 ${left}。`);
      continue;
    }
    const index = state.backstage.findIndex((item) => item.uid === card.uid);
    if (index >= 0) state.backstage.splice(index, 1);
    state.exhaust.push(card);
    log(state, `「${def.name}」倒计时归零，消耗。${reason === 'turnEnd' ? '（回合末）' : ''}`);
    for (const effect of def.countdownEffects ?? []) {
      if (effect.kind === 'mult') addMultiplier(state, effect.amount);
      else if (effect.kind === 'baseMult') addBaseMultiplier(state, effect.amount);
      else if (effect.kind === 'score') addScore(state, effect.amount, 'card');
      else if (effect.kind === 'generateToBackstage') {
        for (let i = 0; i < effect.count && state.backstage.length < state.backstageCap; i += 1) {
          state.backstage.push({ uid: `copy-${state.copySeq++}`, cardId: effect.cardId, createdInBattle: true });
        }
      }
    }
    emitGameEvent(state, 'exhaust', { cardUid: card.uid, cardId: def.id });
  }
}

function changeMorale(state: CombatState, delta: number): void {
  const next = Math.max(0, state.morale + delta);
  state.morale = next;
  const index = state.backstage.findIndex((card) => getCard(card.cardId).statusMorale);
  if (next <= 0) {
    if (index >= 0) state.backstage.splice(index, 1);
    return;
  }
  if (index >= 0) {
    state.backstage[index]!.layers = next;
    return;
  }
  if (state.backstage.length < state.backstageCap) {
    state.backstage.unshift({ uid: `morale-${state.copySeq++}`, cardId: 'card-status-morale', layers: next });
  }
}

function isStatusCard(card: CardInstance): boolean {
  const def = getCard(card.cardId);
  return Boolean(def.statusCard || def.statusMorale);
}

/** 常规后台费用只能使用非状态牌。 */
function backstageCostPool(state: CombatState): CardInstance[] {
  return state.backstage.filter((card) => !isStatusCard(card));
}

/** 后台普通牌在数组中的区间：状态牌固定在前，普通牌在后。 */
function normalBackstage(state: CombatState): CardInstance[] {
  return state.backstage.filter((card) => !isStatusCard(card));
}

function normalStart(state: CombatState): number {
  return state.backstage.findIndex((card) => !isStatusCard(card));
}

/** 普通牌入栈；状态牌永远留在状态区，不参与顶/底顺序。 */
function insertNormal(state: CombatState, card: CardInstance, position: 'top' | 'bottom'): void {
  if (isStatusCard(card)) {
    state.backstage.unshift(card);
    return;
  }
  if (position === 'bottom') {
    const index = normalStart(state);
    state.backstage.splice(index < 0 ? state.backstage.length : index, 0, card);
    if (state.relics.includes('relic-snow-leopard')) {
      addCardModifier(state, card, 6, 'relic', '雪豹皮');
    }
  } else {
    state.backstage.push(card);
  }
}

function releaseOne(
  state: CombatState,
  to: 'hand' | 'discard' | 'exhaust' = 'hand',
  position: BackstagePick = 'top',
  targetUid?: string,
  skipStatus = true,
): CardInstance | null {
  const valid = state.backstage
    .map((card, index) => ({ card, index }))
    .filter((entry) => !skipStatus || !isStatusCard(entry.card));
  if (valid.length === 0) return null;
  const picked = targetUid
    ? valid.find((entry) => entry.card.uid === targetUid)
    : position === 'bottom'
      ? valid[0]!
      : position === 'random'
        ? valid[(state.stats.backstageLeft * 7 + state.turn * 11 + valid.length) % valid.length]!
        : valid[valid.length - 1]!;
  if (!picked) return null;
  const index = picked.index;
  const card = state.backstage.splice(index, 1)[0]!;
  state.stats.backstageLeft += 1;
  const def = getCard(card.cardId);
  if (def.statusMorale) state.morale = 0;
  if (card.cardId === 'card-obstacle') {
    state.scorePenalty += 10;
    state.discard.push(card);
    log(state, '设备障碍离开后台：本次演奏 -10，进入弃牌堆。');
  } else if (to === 'hand') {
    log(state, `从后台顶将「${def.name}」加入手牌。`);
    state.hand.push(card);
    if (state.relics.includes('relic-monitor-headphones')) drawCards(state, 1);
  } else if (to === 'exhaust') {
    log(state, `将「${def.name}」移入消耗区。`);
    state.exhaust.push(card);
  } else {
    log(state, `将「${def.name}」置入弃牌堆。`);
    state.discard.push(card);
  }
  dispatch(state, 'backstageLeft', { cardId: card.cardId });
  triggerCatCounter(state, '后台牌离开');
  // selfOnly 装备已离开后台，applyEquip 扫不到它，这里单独结算。
  if (def.equip?.trigger === 'backstageLeft' && def.equip.selfOnly) {
    const previous = state.sourceName;
    state.sourceName = def.name;
    for (const effect of def.equip.effects) {
      if (effect.kind === 'score') addScore(state, effect.amount, 'equip');
      else if (effect.kind === 'baseMult') addBaseMultiplier(state, effect.amount);
      else if (effect.kind === 'mult') addMultiplier(state, effect.amount);
      else if (effect.kind === 'morale') changeMorale(state, effect.count);
    }
    state.sourceName = previous;
    log(state, `装备离场：${def.name}「${def.equip.text}」`);
  }
  applyEquip(state, 'backstageLeft', card.uid);
  emitGameEvent(state, 'backstageLeft', {
    cardUid: card.uid,
    cardId: card.cardId,
    data: { to: card.cardId === 'card-obstacle' ? 'discard' : to },
  });
  if (!def.statusCard) tickCountdowns(state, 'leave');
  return card;
}

/** ---- 条件判断 ---- */

function recordConditionPlay(state: CombatState, def: CardDef, local: LocalContext): void {
  const conditions = def.effects.flatMap((effect) => (effect.when ? [effect.when] : []));
  if (conditions.length === 0) return;
  const stats = state.conditionStats ?? (state.conditionStats = {});
  const entry = stats[def.id] ?? { total: 0, met: 0 };
  entry.total += 1;
  if (conditions.every((condition) => checkCondition(state, condition, local))) entry.met += 1;
  stats[def.id] = entry;
}

function checkCondition(state: CombatState, condition: Condition, local: LocalContext): boolean {
  switch (condition.kind) {
    case 'cardsPlayedAtLeast':
      return state.stats.cardsPlayed >= condition.count;
    case 'cardsPlayedAtMost':
      return state.stats.cardsPlayed <= condition.count;
    case 'allColor': {
      const uid = local.played?.uid;
      return Boolean(uid && state.allColorUids?.includes(uid));
    }
    case 'cardsPlayedParity':
      return state.stats.cardsPlayed % 2 === (condition.parity === 'even' ? 0 : 1);
    case 'colorPlayed':
      return state.stats.colorCount[condition.color] > 0;
    case 'colorPlayedAtLeast':
      return state.stats.colorCount[condition.color] >= condition.count;
    case 'colorsPlayedAtLeast':
      return state.stats.colors.length >= condition.count;
    case 'backstageEnteredAtLeast':
      return state.stats.backstageEntered >= condition.count;
    case 'backstageLeftAtLeast':
      return state.stats.backstageLeft >= condition.count;
    case 'handAtLeast':
      return state.hand.length >= condition.count;
    case 'handAtMost':
      return state.hand.length <= condition.count;
    case 'backstageAtLeast':
      return state.backstage.length >= condition.count;
    case 'backstageHasAllColors': {
      const colors = new Set(state.backstage.map((item) => getCard(item.cardId).color));
      return colors.has('red') && colors.has('yellow') && colors.has('blue');
    }
    case 'backstageTopColor': {
      const normal = normalBackstage(state);
      const top = normal[normal.length - 1];
      return Boolean(top && getCard(top.cardId).color === condition.color);
    }
    case 'drewAtLeast':
      return state.stats.drawn >= condition.count;
    case 'movedToBackstageThisPlay':
      return local.moved;
    case 'releasedThisPlay':
      return local.released;
    case 'notFirst':
      return state.stats.cardsPlayed > 1;
    case 'solo':
      return Boolean(state.solo);
    case 'highestBaseScore': {
      const chars = combatCharacters(state);
      const owner = chars.find((char) => char.id === local.ownerId);
      if (!owner) return false;
      const score = (char: typeof owner) => char.baseScore + (state.heroBonus[char.id] ?? 0);
      return chars.every((char) => char.id === owner.id || score(char) <= score(owner));
    }
    case 'backstageEmpty':
      return normalBackstage(state).length === 0;
    case 'backstageFull':
      return state.backstage.length >= state.backstageCap;
    case 'exhaustedAtLeast':
      return state.exhaust.length >= condition.count;
    case 'handRedAtLeast':
      return state.hand.filter((card) => getCard(card.cardId).color === 'red').length >= condition.count;
    case 'baseLoweredThisTurn':
      return (state.baseLoweredThisTurn ?? 0) > 0;
    case 'copiedThisTurn':
      return (state.copiedThisTurn ?? 0) > 0;
    case 'targetBaseAtLeast': {
      const chars = combatCharacters(state);
      const index = chars.findIndex((char) => char.id === local.ownerId);
      const target = chars[index + (condition.target === 'leftOfOwner' ? -1 : 1)];
      return Boolean(target && target.baseScore + (state.heroBonus[target.id] ?? 0) >= condition.amount);
    }
    case 'othersBaseAtLeast': {
      const chars = combatCharacters(state);
      return chars.filter(
        (char) => char.id !== local.ownerId && char.baseScore + (state.heroBonus[char.id] ?? 0) >= condition.amount,
      ).length >= condition.count;
    }
    case 'previousColorDifferent': {
      const current = local.played ? getCard(local.played.cardId).color : null;
      return Boolean(current && local.previousColor && current !== local.previousColor);
    }
    case 'previousColor':
      return local.previousColor === condition.color;
    case 'positionIs':
      return combatCharacters(state).findIndex((char) => char.id === local.ownerId) === condition.pos;
    case 'not':
      return !checkCondition(state, condition.of, local);
    case 'all':
      return condition.of.every((child) => checkCondition(state, child, local));
    case 'any':
      return condition.of.some((child) => checkCondition(state, child, local));
    default:
      return false;
  }
}

interface LocalContext {
  moved: boolean;
  released: boolean;
  ownerId?: string;
  played?: CardInstance;
  previousColor?: Color | null;
  lastDiscardedCardId?: string;
  fromTop?: boolean;
}

function pauseEffects(
  state: CombatState,
  effects: readonly CardEffect[],
  index: number,
  source: ScoreSource,
  options: PlayOptions,
  local: LocalContext,
  finish?: { card?: CardInstance; scoreBefore?: number; previousColor?: Color | null },
): void {
  state.effectCursor = {
    effects,
    index,
    source: source === 'relic' ? 'relic' : source === 'passive' ? 'passive' : 'card',
    options,
    moved: local.moved,
    released: local.released,
    card: finish?.card ?? local.played,
    scoreBefore: finish?.scoreBefore ?? 0,
    previousColor: finish?.previousColor,
  };
}

/** ---- 得分池 ---- */

type ScoreSource = 'card' | 'passive' | 'relic' | 'equip';

function enqueueChoice(state: CombatState, kind: PendingChoice['kind'], count: number): void {
  if (count <= 0) return;
  if (kind === 'discard') state.pendingDiscard += count;
  else if (kind === 'move') state.pendingMove += count;
  else state.pendingRecover += count;
  const last = state.pendingQueue[state.pendingQueue.length - 1];
  if (last && last.kind === kind) last.count += count;
  else state.pendingQueue.push({ kind, count });
}

function consumeChoice(state: CombatState, kind: PendingChoice['kind'], amount: number): void {
  let left = amount;
  for (let i = 0; i < state.pendingQueue.length && left > 0; i++) {
    const entry = state.pendingQueue[i];
    if (!entry || entry.kind !== kind) continue;
    const take = Math.min(entry.count, left);
    entry.count -= take;
    left -= take;
    if (entry.count === 0) state.pendingQueue.splice(i, 1);
    i -= 1;
  }
  if (kind === 'discard') state.pendingDiscard = Math.max(0, state.pendingDiscard - amount);
  else if (kind === 'move') {
    state.pendingMove = Math.max(0, state.pendingMove - amount);
    if (state.pendingMove === 0) state.pendingMovePosition = undefined;
  }
  else state.pendingRecover = Math.max(0, state.pendingRecover - amount);
}

function emitGameEvent(
  state: CombatState,
  type: GameEvent['type'],
  extra: Omit<GameEvent, 'seq' | 'turn' | 'type'> = {},
): void {
  if (type === 'exhaust') applyCanTabOnExhaust(state);
  state.gameEvents.push({ seq: state.gameEvents.length + 1, turn: state.turn, type, ...extra });
}

function pushCombatEvent(
  state: CombatState,
  type: 'score' | 'baseMult' | 'mult',
  label: string,
  oldValue: number,
  change: number,
  newValue: number,
): void {
  state.events.push({
    type,
    source: state.sourceName || (type === 'score' ? '演奏' : '演奏'),
    label,
    oldValue,
    change,
    newValue,
  });
}

function addCardModifier(
  state: CombatState,
  card: CardInstance,
  amount: number,
  source: CardModifier['source'] = 'card',
  label?: string,
): void {
  state.cardBonus[card.uid] = (state.cardBonus[card.uid] ?? 0) + amount;
  card.modifiers ??= [];
  card.modifiers.push({
    id: `mod-${card.uid}-${card.modifiers.length}`,
    source,
    property: 'score',
    value: amount,
    duration: 'battle',
    stackRule: 'stack',
    label: label ?? state.sourceName,
  });
}

function addScore(state: CombatState, amount: number, source: ScoreSource): void {
  const before = state.scoreCard + state.scorePassive;
  if (source === 'card') state.scoreCard += amount;
  else state.scorePassive += amount;
  pushCombatEvent(
    state,
    'score',
    source === 'card' ? '卡牌固定分' : source === 'relic' ? '遗物固定分' : source === 'equip' ? '装备固定分' : '被动固定分',
    before,
    amount,
    before + amount,
  );
}

function computeBossFactor(state: CombatState): number {
  const mods = getEnemy(state.enemyId).mods;
  let factor = 1;
  if (mods?.lowPlayPenalty && state.stats.cardsPlayed < mods.lowPlayPenalty.plays) factor *= mods.lowPlayPenalty.factor;
  if (mods?.singleColorPenalty && state.stats.cardsPlayed > 0 && state.stats.colors.length === 1) factor *= mods.singleColorPenalty;
  if (mods?.backstageTrioPenalty && state.backstage.length >= 3) {
    const colors = new Set(state.backstage.map((item) => getCard(item.cardId).color));
    if (!(colors.has("red") && colors.has("yellow") && colors.has("blue"))) factor *= mods.backstageTrioPenalty;
  }
  if (state.enemyId === "enemy-dingzhen" && state.hand.some((card) => card.locked)) factor *= 0.8;
  // 纯函数重算；四舍五入到 4 位，避免浮点残余在 UI 里形成 0.644444 这一类的长尾。
  return Math.round(factor * 10000) / 10000;
}

function updateBossFactor(state: CombatState): void {
  state.bossMultFactor = computeBossFactor(state);
}

function addBaseMultiplier(state: CombatState, amount: number): void {
  if (state.enemyId === 'enemy-teio' && state.playingUid && state.stats.cardsPlayed <= 2) {
    amount /= 2;
    if (!state.enemyFlags.teioShown) {
      state.enemyFlags.teioShown = true;
      presentEnemy(state, '帝王威压', '本回合前两张牌的基础倍率增益减半。');
    }
  }
  const before = state.baseMultiplier;
  const cap = getEnemy(state.enemyId).mods?.baseMultCap;
  state.baseMultiplier += amount;
  if (cap !== undefined && state.baseMultiplier > cap) {
    state.baseMultiplier = cap;
    log(state, `基础倍率被限制在 ×${cap.toFixed(1)}。`);
  }
  pushCombatEvent(state, 'baseMult', '基础倍率', before, amount, state.baseMultiplier);
  dispatch(state, 'multiplierGain', { amount });
  applyEnemyFirstMultiplierGain(state);
}

function addMultiplier(state: CombatState, amount: number): void {
  const before = state.multipliers.reduce((product, value) => product * value, 1);
  state.multipliers.push(amount);
  pushCombatEvent(state, 'mult', '独立倍率', before, amount, before * amount);
  dispatch(state, 'multiplierGain', { amount });
  applyEnemyFirstMultiplierGain(state);
}

/** ---- 效果执行 ---- */

function applyEffects(
  state: CombatState,
  effects: readonly CardEffect[],
  local: LocalContext,
  source: ScoreSource,
  options: PlayOptions,
  startIndex = 0,
  finish?: { card?: CardInstance; scoreBefore?: number; previousColor?: Color | null },
): void {
  for (let i = startIndex; i < effects.length; i++) {
    const effect = effects[i];
    if (!effect) continue;
    if (effect.when && !checkCondition(state, effect.when, local)) continue;
    switch (effect.kind) {
      case 'score':
        addScore(state, effect.amount, source);
        break;
      case 'scoreRepeatPerHand': {
        const others = state.hand.filter(
          (card) => card.uid !== state.playingUid && card.uid !== local.played?.uid,
        );
        const times = Math.min(effect.max, others.length);
        if (times > 0) addScore(state, effect.amount * times, 'card');
        break;
      }
      case 'scoreIfAllColor': {
        const uid = local.played?.uid;
        if (uid && state.allColorUids?.includes(uid)) {
          addScore(state, effect.amount, 'card');
          if (effect.thenAllColor) state.nextAllColor = true;
        }
        break;
      }
      case 'baseMult':
        addBaseMultiplier(state, effect.amount);
        break;
      case 'baseMultPerBackstage': {
        const value = effect.base + effect.per * state.backstage.length;
        addBaseMultiplier(state, effect.cap === undefined ? value : Math.min(effect.cap, value));
        break;
      }
      case 'baseMultRepeatPerBackstage': {
        const times = (effect.baseTimes ?? 1) + state.backstage.length;
        addBaseMultiplier(state, effect.amount * times);
        break;
      }
      case 'mult':
        addMultiplier(state, effect.amount);
        break;
      case 'draw':
        drawCards(state, effect.count);
        break;
      case 'drawToBackstage': {
        let done = 0;
        const rng = rngFromState(state.rng);
        while (done < effect.count && state.backstage.length < state.backstageCap) {
          if (state.drawPile.length === 0) reshuffleDiscard(state, rng);
          const card = state.drawPile.shift();
          if (!card) break;
          insertNormal(state, card, effect.position ?? 'bottom');
          state.stats.backstageEntered += 1;
          emitGameEvent(state, 'backstageEntered', { cardUid: card.uid, cardId: card.cardId });
          present(state, { kind: 'CARD_FORCE_MOVE', cardId: card.cardId, direction: 'TO_BACKSTAGE', sourceLabel: '进入后台' });
          dispatch(state, 'backstageEntered', { cardId: card.cardId });
          if ((effect.position ?? 'bottom') === 'bottom') dispatch(state, 'backstageBottom', { cardId: card.cardId });
          done++;
        }
        state.rng = rng.state();
        log(state, `将抽牌堆顶部 ${done} 张牌置入后台。`);
        break;
      }
      case 'drawIfNoHandColor': {
        const hasColor = state.hand.some((item) => getCard(item.cardId).color === effect.color);
        if (!hasColor) drawCards(state, effect.count);
        break;
      }
      case 'discardAllOf': {
        const targets = state.hand.filter((card) => card.cardId === effect.cardId);
        for (const card of [...targets]) discardCard(state, card.uid);
        const count = targets.length;
        addScore(state, effect.baseScore + count * effect.scorePer, 'card');
        if (count > 0) addBaseMultiplier(state, count * effect.multPer);
        log(state, `诗超绊弃置 ${count} 张【${getCard(effect.cardId).name}】，额外 +${count * effect.scorePer} 分。`);
        break;
      }
      case 'discard': {
        if (options.deferDiscard) {
          enqueueChoice(state, 'discard', effect.count);
          pauseEffects(state, effects, i + 1, source, options, local, finish);
          return;
        }
        const uids = options.discardUids ?? [];
        let done = 0;
        for (const uid of uids) {
          if (done >= effect.count) break;
          const target = state.hand.find((item) => item.uid === uid);
          if (target && discardCard(state, uid)) {
            local.lastDiscardedCardId = target.cardId;
            state.lastDiscardedCardId = target.cardId;
            done++;
          }
        }
        while (done < effect.count && state.hand.length > 0) {
          const first = state.hand[0];
          if (!first) break;
          const cardId = first.cardId;
          if (discardCard(state, first.uid)) {
            local.lastDiscardedCardId = cardId;
            state.lastDiscardedCardId = cardId;
            done++;
          }
        }
        break;
      }
      case 'moveToBackstage': {
        const uids = options.moveUids ?? [];
        let done = 0;
        for (const uid of uids) {
          if (done >= effect.count) break;
          if (moveToBackstage(state, uid, effect.position ?? 'top')) {
            done++;
            local.moved = true;
          }
        }
        if (done < effect.count) {
          if (state.backstage.length < state.backstageCap && state.hand.length > 0) {
            state.pendingMovePosition = effect.position ?? 'top';
            enqueueChoice(state, 'move', Math.min(effect.count - done, state.hand.length));
            pauseEffects(state, effects, i + 1, source, options, local, finish);
            return;
          }
          log(state, '后台已满，置入效果落空。');
        }
        break;
      }
      case 'releaseBackstage': {
        for (let i = 0; i < effect.count; i++) {
          if (normalBackstage(state).length === 0) break;
          releaseOne(state);
          local.released = true;
        }
        break;
      }
      case 'recoverFromDiscard': {
        if (state.discard.length > 0 && state.backstage.length < state.backstageCap) {
          enqueueChoice(state, 'recover', Math.min(effect.count, state.discard.length));
          pauseEffects(state, effects, i + 1, source, options, local, finish);
          return;
        }
        log(state, '弃牌堆为空或后台已满，回收效果落空。');
        break;
      }
      case 'discardThenDrawSame': {
        const uids = options.discardUids ?? [];
        let done = 0;
        for (const uid of uids) {
          if (done >= effect.max) break;
          if (discardCard(state, uid)) done++;
        }
        while (done < effect.max && state.hand.length > 0) {
          const first = state.hand[0];
          if (!first) break;
          if (discardCard(state, first.uid)) done++;
        }
        if (done > 0) drawCards(state, done);
        break;
      }
      case 'nextCardScore':
        state.pending.push({ kind: 'score', amount: effect.amount, colors: effect.colors });
        break;
      case 'nextCardBaseMult':
        state.pending.push({ kind: 'baseMult', amount: effect.amount, colors: [effect.color] });
        break;
      case 'nextCardMult':
        state.nextCardMults.push(effect.factor);
        break;
      case 'growCharacterScore': {
        const chars = combatCharacters(state);
        const anchorIndex = chars.findIndex(
          (item) => item.id === (effect.anchorId ?? local.ownerId),
        );
        const target =
          effect.target === 'lowest'
            ? chars.reduce((best, item) =>
                (state.heroBonus[best.id] ?? 0) <= (state.heroBonus[item.id] ?? 0) ? best : item,
              )
            : effect.target === 'leftOfOwner'
              ? anchorIndex > 0
                ? chars[anchorIndex - 1]
                : undefined
              : effect.target === 'rightOfOwner'
                ? anchorIndex >= 0 && anchorIndex < chars.length - 1
                  ? chars[anchorIndex + 1]
                  : undefined
                : effect.target === 'pos1'
                  ? chars[0]
                  : effect.target === 'pos5'
                    ? chars[4]
                    : effect.target && /^pos[2-4]$/.test(effect.target)
                      ? chars[Number(effect.target.slice(3)) - 1]
                      : chars.find((item) => item.id === local.ownerId);
        if (target) {
          state.heroBonus[target.id] = (state.heroBonus[target.id] ?? 0) + effect.amount;
          log(state, `${target.displayName} 基础表演分 +${effect.amount}（本场战斗）。`);
        }
        break;
      }
      case 'growAllCopies': {
        const played = local.played;
        if (played) {
          state.cardIdBonus[played.cardId] = (state.cardIdBonus[played.cardId] ?? 0) + effect.amount;
          log(state, `所有「${getCard(played.cardId).name}」固定分 +${effect.amount}（本场战斗）。`);
        }
        break;
      }
      case 'growPlayedCardScore': {
        const played = local.played;
        if (played) {
          addCardModifier(state, played, effect.amount);
          log(state, `「${getCard(played.cardId).name}」固定分 +${effect.amount}（本场战斗）。`);
        }
        break;
      }
      case 'growHandCardScore': {
        const target = state.hand.find(
          (item) =>
            item.uid !== local.played?.uid &&
            item.uid !== state.playingUid &&
            (!effect.color || getCard(item.cardId).color === effect.color),
        );
        if (target) {
          addCardModifier(state, target, effect.amount, 'card', state.sourceName);
          log(state, `「${getCard(target.cardId).name}」固定分 +${effect.amount}（本场战斗）。`);
        }
        break;
      }
      case 'growHandColorScore': {
        for (const item of state.hand) {
          if (item.uid === local.played?.uid || item.uid === state.playingUid) continue;
          if (getCard(item.cardId).color !== effect.color) continue;
          addCardModifier(state, item, effect.amount, 'card', state.sourceName);
        }
        log(state, '手牌全部' + (effect.color === 'red' ? '红' : effect.color === 'yellow' ? '黄' : '蓝') + '牌本战 +' + effect.amount + '。');
        break;
      }
      case 'discardToDrawTop': {
        let moved = 0;
        while (moved < effect.count && state.discard.length > 0) {
          const top = state.discard.pop();
          if (!top) break;
          state.drawPile.unshift(top);
          moved++;
        }
        if (moved > 0) log(state, `弃牌堆顶 ${moved} 张放回抽牌堆顶。`);
        break;
      }
      case 'scorePerBackstage':
        addScore(state, Math.min(state.backstage.length, effect.cap) * effect.amount, source);
        break;
      case 'scorePerRetained':
        addScore(
          state,
          Math.min(state.hand.filter((card) => getCard(card.cardId).retain).length, effect.cap) *
            effect.amount,
          source,
        );
        break;
      case 'moveHandCardToDrawTop': {
        const candidates = state.hand.filter(
          (card) => !effect.color || getCard(card.cardId).color === effect.color,
        );
        let movedCount = 0;
        for (const card of candidates) {
          if (movedCount >= effect.count) break;
          state.hand = state.hand.filter((item) => item.uid !== card.uid);
          if (effect.score) addCardModifier(state, card, effect.score, 'card', `来自：${getCard(local.played?.cardId ?? card.cardId).name}`);
          state.drawPile.unshift(card);
          movedCount++;
          log(state, `「${getCard(card.cardId).name}」放回抽牌堆顶。`);
        }
        break;
      }
      case 'foreseeDiscardNonRed': {
        const peek = state.drawPile.splice(0, effect.count);
        const kept = peek.filter((card) => getCard(card.cardId).color === 'red');
        const discarded = peek.filter((card) => getCard(card.cardId).color !== 'red');
        state.drawPile.unshift(...kept);
        for (const card of discarded) state.discard.push(card);
        const nameOf = (cardId: string) => `「${getCard(cardId).name}」`;
        log(
          state,
          `预见 ${peek.length} 张：${peek.map((card) => nameOf(card.cardId)).join('')}；保留 ${kept.map((card) => nameOf(card.cardId)).join('')}；弃置 ${discarded.map((card) => nameOf(card.cardId)).join('')}。`,
        );
        break;
      }
      case 'recoverBackstageBottom': {
        for (let n = 0; n < effect.count; n += 1) {
          const normal = normalBackstage(state);
          const index = state.backstage.findIndex((card) => card.uid === normal[0]?.uid);
          if (index < 0) break;
          const [card] = state.backstage.splice(index, 1);
          if (!card) break;
          state.hand.push(card);
          if (card && effect.bonusIfRed && getCard(card.cardId).color === 'red') {
            addScore(state, effect.bonusIfRed, source);
          }
        }
        break;
      }
      case 'armComposerBuff':
        state.composerBuff = { score: effect.score, baseMult: effect.baseMult };
        log(state, '迷子集会：本回合偶数位牌获得额外加成。');
        break;
      case 'moveBackstageTopToBottom': {
        for (let n = 0; n < effect.count; n += 1) {
          const normal = normalBackstage(state);
          const top = normal[normal.length - 1];
          if (!top) break;
          const index = state.backstage.findIndex((card) => card.uid === top.uid);
          if (index < 0) break;
          const [card] = state.backstage.splice(index, 1);
          if (card) insertNormal(state, card, 'bottom');
        }
        break;
      }
      case 'autoPlayTopTimes': {
        for (let n = 0; n < effect.count; n += 1) {
          const top = state.drawPile[0];
          if (!top) break;
          if (state.hand.length >= state.handLimit) break;
          state.drawPile.shift();
          if (getCard(top.cardId).color === 'red') addCardModifier(state, top, 10, 'card', '来自：有趣的女人');
          state.hand.push(top);
          state.ranaResolving = true;
          const result = playCard(state, top.uid, { fromTop: true });
          if (!result.ok) {
            state.hand = state.hand.filter((item) => item.uid !== top.uid);
            state.drawPile.unshift(top);
            break;
          }
        }
        break;
      }
      case 'setNextRedToTop':
        state.nextRedToTop = true;
        state.nextRedToTopSourceUid = local.played?.uid;
        log(state, '本回合下一张红牌结算后回到抽牌堆顶。');
        break;
      case 'bonusIfFromTop':
        if (local.fromTop) {
          addScore(state, effect.amount, source);
          if (effect.draw) drawCards(state, effect.draw);
        }
        break;
      case 'scoreIfDiscarded':
        if ((local.lastDiscardedCardId ?? state.lastDiscardedCardId) === effect.cardId) {
          addScore(state, effect.amount, source);
        }
        break;
      case 'scorePerDrawColor': {
        const count = state.drawPile.filter((card) => getCard(card.cardId).color === effect.color).length;
        const bonus = Math.min(effect.cap ?? Number.POSITIVE_INFINITY, count * effect.amount);
        addScore(state, bonus, source);
        break;
      }
      case 'scorePerMorale':
        addScore(state, state.morale * effect.amount, source);
        break;
      case 'buryTop': {
        const rng = rngFromState(state.rng);
        let buried = 0;
        while (buried < effect.count && state.backstage.length < state.backstageCap) {
          if (state.drawPile.length === 0) reshuffleDiscard(state, rng);
          const card = state.drawPile.shift();
          if (!card) break;
          insertNormal(state, card, 'bottom');
          buried++;
          emitGameEvent(state, 'backstageEntered', { cardUid: card.uid, cardId: card.cardId });
          dispatch(state, 'backstageEntered', { cardId: card.cardId });
        }
        state.rng = rng.state();
        if (buried > 0) log(state, `将抽牌堆顶 ${buried} 张埋入后台底部。`);
        break;
      }
      case 'scorePerCharacterBase': {
        const chars = combatCharacters(state);
        const ownerIndex = chars.findIndex((char) => char.id === local.ownerId);
        const target =
          effect.target === 'self'
            ? chars[ownerIndex]
            : effect.target === 'leftOfOwner'
              ? chars[ownerIndex - 1]
              : effect.target === 'rightOfOwner'
                ? chars[ownerIndex + 1]
                : chars[(effect.pos ?? 1) - 1];
        if (target) {
          addScore(
            state,
            ((target.baseScore ?? 0) + (state.heroBonus[target.id] ?? 0)) * effect.factor,
            source,
          );
        }
        break;
      }
      case 'nextTurnDraw':
        state.nextTurnDraw += effect.count;
        break;
      case 'generate': {
        for (let n = 0; n < effect.count; n++) {
          const generated: CardInstance = {
            uid: `copy-${state.copySeq++}`,
            cardId: effect.cardId,
            createdInBattle: true,
          };
          if (state.hand.length < state.handLimit) {
            state.hand.push(generated);
          } else {
            state.discard.push(generated);
          }
        }
        log(state, `生成 ${effect.count} 张「${getCard(effect.cardId).name}」。`);
        break;
      }
      case 'generateToBackstage': {
        for (let n = 0; n < effect.count && state.backstage.length < state.backstageCap; n += 1) {
          state.backstage.push({
            uid: `copy-${state.copySeq++}`,
            cardId: effect.cardId,
            createdInBattle: true,
          });
        }
        log(state, `生成 ${effect.count} 张「${getCard(effect.cardId).name}」置入后台。`);
        break;
      }
      case 'shuffleDiscardDraw': {
        if (state.discard.length > 0) {
          const rng = rngFromState(state.rng);
          state.drawPile = [...state.drawPile, ...rng.shuffle(state.discard)];
          state.discard = [];
          state.rng = rng.state();
        }
        drawCards(state, effect.count);
        break;
      }
      case 'morale':
        changeMorale(state, effect.count);
        log(state, `${effect.count >= 0 ? '获得' : '失去'} ${Math.abs(effect.count)} 层气势（当前 ${state.morale}）。`);
        break;
      case 'doubleMorale':
        changeMorale(state, state.morale);
        log(state, `气势翻倍至 ${state.morale}。`);
        break;
      case 'growAdjacentScore': {
        const chars = combatCharacters(state);
        const index = chars.findIndex((char) => char.id === local.ownerId);
        for (const pos of [index - 1, index + 1]) {
          const target = chars[pos];
          if (!target) continue;
          state.heroBonus[target.id] = (state.heroBonus[target.id] ?? 0) + effect.amount;
        }
        break;
      }
      case 'autoPlayTopIfColor': {
        if (state.drawPile.length === 0 && state.discard.length > 0) {
          const rng = rngFromState(state.rng);
          reshuffleDiscard(state, rng);
          state.rng = rng.state();
        }
        const top = state.drawPile.shift();
        if (!top) {
          log(state, '牌库与弃牌堆均为空，翻开牌库顶落空。');
          break;
        }
        const topDef = getCard(top.cardId);
        if ((!effect.color || topDef.color === effect.color) && state.hand.length < state.handLimit) {
          state.hand.push(top);
          if (effect.score) addCardModifier(state, top, effect.score, 'card', '来自：野猫本色');
          present(state, { kind: 'CARD_AUTO_PLAY', cardId: top.cardId, sourceLabel: '牌库顶免费打出' });
          state.ranaResolving = true;
          const result = playCard(state, top.uid, { fromTop: true });
          if (!result.ok) {
            state.hand = state.hand.filter((item) => item.uid !== top.uid);
            state.drawPile.unshift(top);
          } else {
            if ((state.levels['b5-e'] ?? 0) >= 3) state.ranaTopPlayed = true;
            log(state, `牌库顶「${topDef.name}」被免费打出。`);
          }
        } else {
          state.discard.push(top);
          state.stats.discarded += 1;
          present(state, { kind: 'CARD_FORCE_MOVE', cardId: top.cardId, direction: 'TO_DISCARD', sourceLabel: '牌库顶非红，弃置' });
          emitGameEvent(state, 'discard', { cardUid: top.uid, cardId: top.cardId });
          dispatch(state, 'discard', {});
          applyEquip(state, 'discard');
          triggerCatCounter(state, '牌库顶弃置');
          log(state, `牌库顶「${topDef.name}」不是红牌，弃置。`);
        }
        break;
      }
      case 'enterSolo':
        state.solo = true;
        state.soloTurn = state.turn;
        log(state, '进入独奏态。');
        break;
      case 'exitSolo':
        state.solo = false;
        log(state, '退出独奏态。');
        break;
      case 'lowerBaseScore': {
        const chars = combatCharacters(state);
        const index = chars.findIndex((char) => char.id === local.ownerId);
        const targets =
          effect.target === 'allOthers'
            ? chars.filter((char) => char.id !== local.ownerId)
            : effect.target === 'leftOfOwner'
              ? [chars[index - 1]].filter((char): char is CharacterDef => Boolean(char))
              : effect.target === 'rightOfOwner'
                ? [chars[index + 1]].filter((char): char is CharacterDef => Boolean(char))
                : [chars[index]].filter((char): char is CharacterDef => Boolean(char));
        for (const char of targets) {
          const current = char.baseScore + (state.heroBonus[char.id] ?? 0);
          const loss = Math.min(effect.amount, Math.max(0, current));
          state.heroBonus[char.id] = (state.heroBonus[char.id] ?? 0) - loss;
          if (loss > 0) state.baseLoweredThisTurn = (state.baseLoweredThisTurn ?? 0) + 1;
        }
        if (targets.length > 0) dispatch(state, 'baseLowered', {});
        break;
      }
      case 'growBaseScore': {
        const chars = combatCharacters(state);
        const index = chars.findIndex((char) => char.id === local.ownerId);
        const targets =
          effect.target === 'all'
            ? chars
            : effect.target === 'allOthers'
              ? chars.filter((char) => char.id !== local.ownerId)
              : effect.target === 'leftOfOwner'
                ? [chars[index - 1]].filter((char): char is CharacterDef => Boolean(char))
                : effect.target === 'rightOfOwner'
                  ? [chars[index + 1]].filter((char): char is CharacterDef => Boolean(char))
                  : [chars[index]].filter((char): char is CharacterDef => Boolean(char));
        for (const char of targets) {
          state.heroBonus[char.id] = (state.heroBonus[char.id] ?? 0) + effect.amount;
        }
        break;
      }
      case 'stealBaseScore': {
        const chars = combatCharacters(state);
        const owner = chars.find((char) => char.id === local.ownerId);
        if (owner) {
          let stolen = 0;
          for (const char of chars) {
            if (char.id === owner.id) continue;
            const current = char.baseScore + (state.heroBonus[char.id] ?? 0);
            const loss = Math.floor(current / 2);
            state.heroBonus[char.id] = (state.heroBonus[char.id] ?? 0) - loss;
            stolen += loss;
          }
          state.heroBonus[owner.id] = (state.heroBonus[owner.id] ?? 0) + stolen;
          if (stolen > 0) {
            state.baseLoweredThisTurn = (state.baseLoweredThisTurn ?? 0) + 1;
            dispatch(state, 'baseLowered', {});
          }
        }
        break;
      }
      case 'exhaustBackstageAll': {
        const pool = normalBackstage(state).slice(-effect.max);
        let count = 0;
        for (const card of [...pool]) {
          if (exhaustCard(state, card.uid)) count++;
        }
        if (effect.scorePer) addScore(state, count * effect.scorePer, 'card');
        if (effect.drawPer && count > 0) drawCards(state, count * effect.drawPer);
        if (effect.moralePer && count > 0) changeMorale(state, count * effect.moralePer);
        break;
      }
      case 'discardHandAllScore': {
        const cards = [...state.hand];
        let count = 0;
        for (const card of cards) if (discardCard(state, card.uid)) count++;
        addScore(state, (effect.base ?? 0) + count * (effect.scorePer ?? 0), 'card');
        if (effect.moralePer) changeMorale(state, count * effect.moralePer);
        break;
      }
      case 'exhaustRandomHand': {
        const rng = rngFromState(state.rng);
        let done = 0;
        while (done < effect.count && state.hand.length > 0) {
          const index = rng.int(state.hand.length);
          state.rng = rng.state();
          const card = state.hand[index];
          if (!card) break;
          exhaustCard(state, card.uid);
          done++;
        }
        break;
      }
      case 'moveNonRedToBackstageBottom': {
        let done = 0;
        for (const card of [...state.hand]) {
          if (done >= effect.count || state.backstage.length >= state.backstageCap) break;
          if (getCard(card.cardId).color === 'red') continue;
          if (moveToBackstage(state, card.uid, 'bottom')) done++;
        }
        break;
      }
      case 'scorePerColorPlayed': {
        const count = Math.min(effect.cap ?? 99, state.stats.colors.length);
        addScore(state, count * effect.amount, 'card');
        break;
      }
      case 'scorePerExhausted': {
        const count = Math.min(effect.cap ?? 99, state.exhaust.length);
        addScore(state, count * effect.amount, 'card');
        break;
      }
      case 'scorePerNonRedPlayed': {
        const count = Math.min(
          effect.cap ?? 99,
          state.playedThisTurn.filter((item) => item.color !== 'red').length,
        );
        addScore(state, count * effect.amount, 'card');
        break;
      }
      case 'scorePerAdjacentBase': {
        const chars = combatCharacters(state);
        const index = chars.findIndex((char) => char.id === local.ownerId);
        const total = [chars[index - 1], chars[index + 1]]
          .filter((char): char is NonNullable<typeof char> => Boolean(char))
          .reduce((sum, char) => sum + char.baseScore + (state.heroBonus[char.id] ?? 0), 0);
        addScore(state, Math.round(total * effect.factor), 'card');
        break;
      }
      case 'redCardFlatBonus':
        state.redCardFlatBonus = (state.redCardFlatBonus ?? 0) + effect.amount;
        break;
      case 'grantAllColor': {
        const count = effect.count ?? 1;
        let done = 0;
        for (const card of state.hand) {
          if (done >= count) break;
          if (state.allColorUids?.includes(card.uid)) continue;
          state.allColorUids = [...(state.allColorUids ?? []), card.uid];
          done++;
        }
        break;
      }
      case 'copyHandCard': {
        const count = effect.count ?? 1;
        const sourceCard = state.hand.find((card) => card.uid !== state.playingUid);
        if (!sourceCard) break;
        for (let i = 0; i < count; i++) {
          const copy: CardInstance = {
            uid: `copy-${state.copySeq++}`,
            cardId: sourceCard.cardId,
            createdInBattle: true,
            flags: effect.exhaustCopy === false ? [] : ['exhaust'],
          };
          if (state.hand.length < state.handLimit) state.hand.push(copy);
          else state.discard.push(copy);
        }
        state.copiedThisTurn = (state.copiedThisTurn ?? 0) + count;
        dispatch(state, 'copy', {});
        break;
      }
      case 'grantNextAllColor':
        state.nextAllColor = true;
        break;
      case 'copyHandCardByDef': {
        const count = effect.count ?? 1;
        const sourceCard = state.hand.find((card) => card.cardId === effect.cardId && card.uid !== state.playingUid);
        if (!sourceCard) break;
        for (let i = 0; i < count; i++) {
          const copy: CardInstance = {
            uid: `copy-${state.copySeq++}`,
            cardId: sourceCard.cardId,
            createdInBattle: true,
            flags: effect.exhaustCopy === false ? [] : ['exhaust'],
          };
          if (state.hand.length < state.handLimit) state.hand.push(copy);
          else state.discard.push(copy);
        }
        state.copiedThisTurn = (state.copiedThisTurn ?? 0) + count;
        dispatch(state, 'copy', {});
        break;
      }
      case 'drawUntil':
        while (state.hand.length < effect.count) {
          const before = state.hand.length;
          drawCards(state, 1);
          if (state.hand.length === before) break;
        }
        break;
      default:
        break;
    }
  }
}

/** ---- 被动 ---- */

type TriggerEvent =
  | 'turnStart'
  | 'draw'
  | 'discard'
  | 'cardPlayed'
  | 'backstageEntered'
  | 'backstageBottom'
  | 'backstageLeft'
  | 'multiplierGain'
  | 'baseLowered'
  | 'exhausted'
  | 'copy'
  | 'handAtMost'
  | 'consecutiveRed'
  | 'colorSwitch';

function passiveMatches(
  passive: PassiveDef,
  event: TriggerEvent,
  payload: { color?: Color; previousColor?: Color | null; count?: number },
): boolean {
  switch (passive.trigger) {
    case 'turnStart':
      return event === 'turnStart';
    case 'firstDraw':
      return event === 'draw';
    case 'firstDiscard':
      return event === 'discard';
    case 'firstCardToBackstage':
      return event === 'backstageEntered';
    case 'firstCardToBackstageBottom':
      return event === 'backstageBottom';
    case 'firstBackstageLeave':
      return event === 'backstageLeft';
    case 'firstMultiplierGain':
      return event === 'multiplierGain';
    case 'firstCardOfColorPlayed':
      return event === 'cardPlayed' && payload.color === passive.color;
    case 'firstCardNotOfColorPlayed':
      return event === 'cardPlayed' && payload.color !== passive.color;
    case 'firstColorSwitch':
      return (
        event === 'cardPlayed' &&
        payload.previousColor != null &&
        payload.color != null &&
        payload.color !== payload.previousColor
      );
    case 'thirdCardPlayed':
      return event === 'cardPlayed' && payload.count === 3;
    case 'onScoreSettlement':
      return false;
    case 'onBaseScoreLowered':
      return event === 'baseLowered';
    case 'onCardExhausted':
      return event === 'exhausted';
    case 'onBaseScoreLoweredOrExhausted':
      return event === 'baseLowered' || event === 'exhausted';
    case 'onHandAtMost':
      return event === 'handAtMost';
    case 'onConsecutiveRed':
      return event === 'consecutiveRed';
    case 'onColorSwitch':
      return event === 'colorSwitch';
    default:
      return false;
  }
}

interface TriggerPayload {
  color?: Color;
  previousColor?: Color | null;
  count?: number;
  amount?: number;
  cardId?: string;
}

interface PassiveSnapshot {
  score: number;
  baseMult: number;
  mult: number;
  hero: number;
  cardBonus: number;
  morale: number;
  hand: number;
  backstage: number;
}

function passiveSnapshot(state: CombatState): PassiveSnapshot {
  return {
    score: state.scoreCard + state.scorePassive - state.scorePenalty,
    baseMult: state.baseMultiplier,
    mult: state.baseMultiplier * state.multipliers.reduce((product, value) => product * value, 1),
    hero: Object.values(state.heroBonus).reduce((sum, value) => sum + value, 0),
    cardBonus: Object.values(state.cardBonus).reduce((sum, value) => sum + value, 0),
    morale: state.morale,
    hand: state.hand.length,
    backstage: state.backstage.length,
  };
}

function describePassive(before: PassiveSnapshot, after: PassiveSnapshot): string {
  const parts: string[] = [];
  const score = after.score - before.score;
  const base = after.hero + after.cardBonus - before.hero - before.cardBonus;
  if (score !== 0) parts.push(`${score > 0 ? '+' : ''}${score} 分`);
  if (base !== 0) parts.push(`${base > 0 ? '+' : ''}${base} 基础分`);
  if (after.baseMult !== before.baseMult) {
    const delta = after.baseMult - before.baseMult;
    parts.push(`${delta > 0 ? '+' : ''}${delta.toFixed(2)} 倍率`);
  }
  if (Math.abs(after.mult - before.mult) > 0.001) parts.push(`×${after.mult.toFixed(2)} 倍率`);
  if (after.morale !== before.morale) {
    const delta = after.morale - before.morale;
    parts.push(`${delta > 0 ? '+' : ''}${delta} 气势`);
  }
  if (after.hand > before.hand) parts.push(`抽 ${after.hand - before.hand}`);
  else if (after.backstage > before.backstage) parts.push(`+${after.backstage - before.backstage} 后台`);
  return parts.slice(0, 2).join(' · ') || '被动触发';
}

function passiveOf(state: CombatState, char: CharacterDef): PassiveDef[] {
  return state.passiveOverrides[char.id] ?? [char.passive, ...(char.extraPassives ?? [])];
}

/** 装备：后台牌在指定时机持续提供效果。 */
function applyEquip(
  state: CombatState,
  trigger: 'turnStart' | 'settle' | 'backstageLeft' | 'discard' | 'thirdCard' | 'colorSwitch',
  leavingUid?: string,
): void {
  for (const inst of [...state.backstage]) {
    if (!state.backstage.some((item) => item.uid === inst.uid)) continue;
    const def = getCard(inst.cardId);
    const equip = def.equip;
    if (!equip || equip.trigger !== trigger) continue;
    if (equip.selfOnly && inst.uid !== leavingUid) continue;
    const flag = `equip:${inst.uid}`;
    if (equip.oncePerTurn && state.onceFlags[flag]) continue;
    if (equip.oncePerTurn) state.onceFlags[flag] = true;
    const previous = state.sourceName;
    state.sourceName = def.name;
    for (const effect of equip.effects) {
      if (effect.kind === 'score') addScore(state, effect.amount, 'equip');
      else if (effect.kind === 'baseMult') addBaseMultiplier(state, effect.amount);
      else if (effect.kind === 'mult') addMultiplier(state, effect.amount);
      else if (effect.kind === 'draw') drawCards(state, effect.count);
      else if (effect.kind === 'nextCardScore') {
        state.pending.push({
          kind: 'score',
          amount: effect.amount,
          colors: effect.colors,
          source: def.name,
        });
      }
    }
    state.sourceName = previous;
    log(state, `装备生效：${def.name}「${equip.text}」`);
  }
}

function dispatch(state: CombatState, event: TriggerEvent, payload: TriggerPayload): void {
  applyRelicTrigger(state, event, payload);
  for (const char of combatCharacters(state)) {
    if ((state.levels[char.id] ?? 0) < 1) continue;
    const passives = passiveOf(state, char);
    for (const passive of passives) {
      if (!passive || !passiveMatches(passive, event, payload)) continue;
      if (state.ranaResolving && passive.id.startsWith('passive-b5-e')) continue;
      if (passive.id.startsWith('passive-b5-e') && state.ranaLastTriggerCount === state.stats.cardsPlayed) continue;
      if (passive.maxPerTurn) {
        const used = state.triggerCounts?.[passive.id] ?? 0;
        if (used >= passive.maxPerTurn) continue;
        if (!state.triggerCounts) state.triggerCounts = {};
        state.triggerCounts[passive.id] = used + 1;
      } else {
        if (passive.oncePerTurn && state.onceFlags[passive.id]) continue;
        if (passive.oncePerTurn) state.onceFlags[passive.id] = true;
      }
      if (passive.id.startsWith('passive-b5-e')) state.ranaLastTriggerCount = state.stats.cardsPlayed;
      const played = state.playingUid
        ? state.discard.find((item) => item.uid === state.playingUid) ??
          state.backstage.find((item) => item.uid === state.playingUid)
        : undefined;
      const local: LocalContext = { moved: false, released: false, ownerId: char.id, played };
      const before = passiveSnapshot(state);
      const previousSource = state.sourceName;
      state.sourceName = char.displayName;
      applyEffects(state, passive.effects, local, 'passive', {});
      state.sourceName = previousSource;
      present(state, {
        kind: 'PASSIVE_TRIGGER',
        targetType: 'ROLE',
        targetIndex: state.characterIds.indexOf(char.id) + 1,
        floatText: describePassive(before, passiveSnapshot(state)),
      });
      log(state, `被动触发：${char.displayName}「${passive.text}」`);
    }
  }
}

/** ---- 敌人 ---- */

function applyEnemyBattleStart(state: CombatState, enemy: EnemyDef): void {
  for (const effect of enemy.effects) {
    switch (effect.kind) {
      case 'addObstacleToBackstage':
        if (effect.trigger === 'battleStart') {
          addObstacles(state, effect.count, effect.onlyIfSpace ?? false);
        }
        break;
      case 'reduceBackstageCap':
        state.backstageCap = Math.max(1, state.backstageCap - effect.amount);
        break;
      default:
        break;
    }
  }
}

function addObstacles(state: CombatState, count: number, onlyIfSpace: boolean): void {
  for (let i = 0; i < count; i++) {
    if (onlyIfSpace && state.backstage.length >= state.backstageCap) break;
    // 放入后台底部，因此用普通牌栈底部插入。
    insertNormal(state, {
      uid: `o${state.turn}-${i}-${state.backstage.length}-${Math.floor(state.totalScore)}`,
      cardId: 'card-obstacle',
    }, 'bottom');
  }
  log(state, `后台底部放入 ${count} 张设备障碍。`);
}

function addCurse(state: CombatState, cardId = 'card-misbeat'): void {
  if (state.hand.length >= state.handLimit) {
    log(state, '手牌已满，错拍落空。');
    return;
  }
  state.hand.push({
    uid: `x${state.turn}-${state.hand.length}-${Math.floor(state.totalScore)}`,
    cardId,
  });
  present(state, {
    kind: 'CARD_FORCE_MOVE',
    cardId,
    direction: 'TO_HAND',
    sourceLabel: `敌方干扰：${getCard(cardId).name}塞入手牌`,
  });
  presentEnemy(state, '龙息污染', `「${getCard(cardId).name}」被塞入手牌。`);
  log(state, `一张「${getCard(cardId).name}」进入手牌。`);
}

function applyEnemyTurnStart(state: CombatState): void {
  const enemy = getEnemy(state.enemyId);
  for (const effect of enemy.effects) {
    switch (effect.kind) {
      case 'addCurseToHand':
        if (effect.turns.includes(state.turn)) {
          const count = effect.count ?? 1;
          for (let i = 0; i < count; i++) addCurse(state, effect.cardId);
        }
        break;
      case 'addObstacleToBackstage':
        if (effect.trigger === 'turnStart' && (!effect.turns || effect.turns.includes(state.turn))) {
          addObstacles(state, effect.count, effect.onlyIfSpace ?? false);
        }
        break;
      case 'discardRandomHandCard':
        if (effect.trigger === 'turnStart' && (!effect.turns || effect.turns.includes(state.turn))) {
          discardRandom(state);
        }
        break;
      default:
        break;
    }
  }
}

function discardRandom(state: CombatState): void {
  if (state.hand.length === 0) return;
  const rng = rngFromState(state.rng);
  const index = rng.int(state.hand.length);
  state.rng = rng.state();
  const card = state.hand[index];
  if (!card) return;
  discardCard(state, card.uid);
}

function applyEnemyAfterFirstCard(state: CombatState): void {
  const enemy = getEnemy(state.enemyId);
  if (state.stats.cardsPlayed !== 1) return;
  for (const effect of enemy.effects) {
    if (effect.kind === 'discardRandomHandCard' && effect.trigger === 'afterFirstCardPlayed') {
      discardRandom(state);
    }
  }
}

function applyEnemyFirstDraw(state: CombatState): void {
  if (state.enemyFlags['firstDraw']) return;
  state.enemyFlags['firstDraw'] = true;
  for (const effect of getEnemy(state.enemyId).effects) {
    if (effect.kind === 'addCurseOnFirstDraw') addCurse(state);
  }
}

function applyEnemyFirstMultiplierGain(state: CombatState): void {
  if (state.enemyFlags['firstMult']) return;
  state.enemyFlags['firstMult'] = true;
  for (const effect of getEnemy(state.enemyId).effects) {
    if (effect.kind === 'addCurseOnFirstMultiplierGain') addCurse(state);
  }
}

function applyEnemyFirstCardToBackstage(state: CombatState): void {
  if (state.enemyFlags['firstBackstage']) return;
  state.enemyFlags['firstBackstage'] = true;
  for (const effect of getEnemy(state.enemyId).effects) {
    if (effect.kind === 'addCurseOnFirstCardToBackstage') addCurse(state);
  }
}

function applyEnemyFirstYellowCard(state: CombatState): void {
  if (state.enemyFlags['firstYellow']) return;
  state.enemyFlags['firstYellow'] = true;
  for (const effect of getEnemy(state.enemyId).effects) {
    if (effect.kind === 'addCurseOnFirstYellowCard') addCurse(state);
  }
}

/** ---- 回合流程 ---- */

function startTurn(state: CombatState): void {
  state.stats = emptyStats();
  state.playedThisTurn = [];
  state.pending = [];
  state.onceFlags = {};
  state.triggerCounts = {};
  state.ranaTopPlayed = false;
  state.ranaLastTriggerUid = null;
  state.ranaLastTriggerCount = -1;
  state.ranaFreeUid = null;
  state.ranaFreeCount = -1;
  state.scoreCard = 0;
  state.scorePassive = 0;
  state.scorePenalty = 0;
  state.baseMultiplier = 1;
  state.multipliers = [];
  state.bossMultFactor = 1;
  state.events = [];
  state.sourceName = '';
  state.solo = false;
  state.soloTurn = state.turn;
  state.consecutiveRed = 0;
  state.allColorUids = [];
  state.copiedThisTurn = 0;
  state.retrievedThisTurn = 0;
  state.baseLoweredThisTurn = 0;
  state.exhaustedThisTurn = 0;
  state.colorChangedThisTurn = 0;
  state.onceFlags['relic:broken-string'] = false;
  if (state.relics.includes('relic-v50-receipt')) {
    addScore(state, -15, 'relic');
    log(state, 'V50小票：回合开始，基础分 -15。');
  }
  const enemyMods = getEnemy(state.enemyId).mods;
  state.handLimit = enemyMods?.handLimit ?? 10;

  log(state, `—— 第 ${state.turn} 回合 ——`);
  emitGameEvent(state, 'turnStart');
  applyEnemyTurnStart(state);
  if (state.enemyId === 'enemy-thursday') {
    state.scoreCard = -10;
    presentEnemy(state, '癫狂星期四', '回合开始，基础得分 -10。');
  }
  if (state.turn === 1 && state.enemyId === 'enemy-manbo') {
    presentEnemy(state, '洗脑循环', '本关禁用「保留」，手牌上限降为 6。');
  }
  if (state.turn === 1 && state.enemyId === 'enemy-usagi') {
    presentEnemy(state, '兔兔冲刺', '本关每回合额外抽 1 张。');
  }
  updateBossFactor(state);
  dispatch(state, 'turnStart', {});
  applyEquip(state, 'turnStart');
  const bonus = state.nextTurnDraw;
  state.nextTurnDraw = 0;
  const penalty = state.enemyFlags.floroPenalty ? enemyMods?.nextTurnDrawPenalty ?? 1 : 0;
  state.enemyFlags.floroPenalty = false;
  state.catCounter = 0;
  state.enemyFlags.floroCleared = false;
  state.enemyFlags.teioShown = false;
  drawCards(state, Math.max(1, state.drawPerTurn + bonus + (enemyMods?.extraDraw ?? 0) - penalty));
  if (state.relics.includes('relic-mask')) {
    drawCards(state, 2);
    state.maskFirstCard = true;
    log(state, '假面：本回合额外抽 2 张，首张牌不得分。');
  }
  if (state.enemyId === 'enemy-dingzhen' && state.hand.length > 0) {
    for (const card of state.hand) delete card.locked;
    const locked = state.hand[state.turn % state.hand.length]!;
    locked.locked = true;
    log(state, `雪豹闭嘴：手牌「${getCard(locked.cardId).name}」被封锁，本回合不可打出。`);
    presentEnemy(state, '雪豹闭嘴', `手牌「${getCard(locked.cardId).name}」被封锁，仅可弃置或放入后台。`);
  }
  if (state.enemyId === 'enemy-quarry' && state.hand.length >= 2) {
    for (const card of state.hand) delete card.appraisal;
    const real = (state.turn * 3) % state.hand.length;
    let fake = (state.turn * 7 + 1) % state.hand.length;
    if (fake === real) fake = (fake + 1) % state.hand.length;
    state.hand[real]!.appraisal = 'real';
    state.hand[fake]!.appraisal = 'fake';
    log(state, `鉴宝：手牌「${getCard(state.hand[real]!.cardId).name}」开门真品，「${getCard(state.hand[fake]!.cardId).name}」一眼假。`);
    presentEnemy(state, '鉴宝', '1 张开门真品 +6；1 张一眼假固定分归零。');
  }
}

export function endTurn(state: CombatState): void {
  if (state.phase !== 'player') return;
  state.composerBuff = undefined;
  if (state.pendingMove > 0 && state.hand.length > 0 && state.backstage.length < state.backstageCap) {
    return;
  }
  if (state.pendingRecover > 0 && state.discard.length > 0) return;
  if (state.pendingRecover > 0) {
    state.pendingRecover = 0;
    state.pendingQueue = state.pendingQueue.filter((entry) => entry.kind !== 'recover');
    log(state, '弃牌堆为空，回收效果落空。');
  }
  if (state.pendingMove > 0 && (state.hand.length === 0 || state.backstage.length >= state.backstageCap)) {
    state.pendingMove = 0;
    state.pendingMovePosition = undefined;
    state.pendingQueue = state.pendingQueue.filter((entry) => entry.kind !== 'move');
    log(state, '后台已满或手牌为空，置入效果落空。');
  }
  if (state.pendingDiscard > 0) resolvePendingDiscard(state);
  continueEffects(state);
  if (state.effectCursor) return;
  emitGameEvent(state, 'turnEnd');
  for (const card of state.hand) {
    const penalty = getCard(card.cardId).endTurnInHandScore;
    if (penalty) {
      addScore(state, penalty, 'card');
      log(state, `回合结束：手牌【${getCard(card.cardId).name}】${penalty} 固定分。`);
    }
  }
  tickCountdowns(state, 'turnEnd');
  settle(state);
  presentScore(state);
  if (state.totalScore >= state.targetScore) return;

  // 回合结束：弃掉手牌（不触发弃牌效果）；“保留”牌留在手中。
  const noRetain = getEnemy(state.enemyId).mods?.noRetain === true || state.relics.includes('relic-loudspeaker');
  const retained: CardInstance[] = [];
  for (const card of state.hand) {
    if (!noRetain && getCard(card.cardId).retain) retained.push(card);
    else state.discard.push(card);
  }
  state.hand = retained;
  if (retained.length > 0) log(state, `保留了 ${retained.length} 张手牌。`);

  if (state.turn >= state.turnLimit) {
    state.phase = 'lost';
    log(state, '回合耗尽，未能达到目标分。');
    return;
  }
  state.turn += 1;
  startTurn(state);
}

/** 提前达成目标的额外金币：每剩余 1 回合 +10，Boss 同样适用。 */
export function earlyWinBonus(remainingTurns: number, _kind: EnemyDef['kind']): number {
  return Math.max(0, Math.floor(remainingTurns)) * 10;
}

const OBSTACLE_PENALTY = 4;

function settle(state: CombatState): void {
  state.sourceName = '';
  const obstacles = state.backstage.filter((card) => card.cardId === 'card-obstacle').length;
  if (obstacles > 0) {
    const penalty = obstacles * OBSTACLE_PENALTY;
    const before = state.scorePenalty;
    state.scorePenalty += penalty;
    pushCombatEvent(state, 'score', '设备障碍', before, -penalty, state.scorePenalty);
    state.log.push(`设备障碍：后台 ${obstacles} 张，本次演奏 -${penalty} 分。`);
  }
  updateBossFactor(state);
  if (state.bossMultFactor < 1) {
    const reasons: Record<string, { title: string; text: string }> = {
      'enemy-dingzhen': { title: '雪豹闭嘴', text: '手牌仍有被封锁的牌，本回合倍率 ×0.8。' },
      'enemy-floro': { title: '后台三色', text: '后台未凑齐红/黄/蓝三色，本回合倍率 ×0.6。' },
      'enemy-cat': { title: '观众起哄', text: '本回合出牌不足 3 张，本回合倍率 ×0.75。' },
      'enemy-usagi': { title: '兔兔较真', text: '本回合只打出一种颜色，本回合倍率降低。' },
      'enemy-teio': { title: '帝王威压', text: '本回合出牌不足 3 张，本回合倍率 ×0.7。' },
    };
    const reason = reasons[state.enemyId];
    if (reason) presentEnemy(state, reason.title, reason.text);
  }
  const settleMods = getEnemy(state.enemyId).mods;
  if (settleMods?.endRoundFlatPerCard && state.stats.cardsPlayed > 0) {
    const bonus = settleMods.endRoundFlatPerCard * state.stats.cardsPlayed;
    addScore(state, bonus, 'card');
    log(state, `【情绪稳定】本回合打出 ${state.stats.cardsPlayed} 张，额外 +${bonus} 固定分。`);
    presentEnemy(state, '情绪稳定', `本回合每张牌 +2，共 +${bonus} 固定分。`);
  }
  const milkCount = state.hand.filter((card) => card.cardId === 'card-v3-milk-curse').length;
  if (milkCount > 0) {
    const penalty = milkCount * 2 * state.stats.cardsPlayed;
    state.scorePenalty += penalty;
    log(state, `【我是奶龙！】手中 ${milkCount} 张，本次演奏 -${penalty} 分。`);
  }
  if (state.relics.includes('relic-mango-box')) {
    const reds = state.backstage.filter((card) => getCard(card.cardId).color === 'red').length;
    if (reds > 0) {
      addScore(state, reds * 2, 'relic');
      log(state, `芒果箱：后台红牌 ${reds} 张，本次演奏 +${reds * 2} 固定分。`);
    }
  }
  if (
    state.relics.includes('relic-spider-lily') &&
    state.stats.discarded >= 2 &&
    state.backstage.every((card) => getCard(card.cardId).statusCard)
  ) {
    addMultiplier(state, 1.5);
    log(state, '彼岸花：弃空后台，本回合获得独立 ×1.5。');
  }
  if (state.relics.includes('relic-cake-fork')) {
    const seat3 = combatCharacters(state)[2];
    const retainedCount = state.hand.filter((card) => getCard(card.cardId).retain).length;
    if (seat3 && retainedCount > 0) {
      state.heroBonus[seat3.id] = (state.heroBonus[seat3.id] ?? 0) + retainedCount;
      log(state, `蛋糕叉：保留 ${retainedCount} 张，3 号位本场基础分 +${retainedCount}。`);
    }
  }
  if (state.relics.includes('relic-sticky-note') && state.discard.length > 0) {
    addScore(state, 8, 'relic');
    log(state, '便签条：弃牌堆顶的牌 +8 固定分。');
  }
  if (state.relics.includes('relic-v50-receipt')) addMultiplier(state, 1.5);
  state.lastEvents = state.events.slice();
  state.phase = 'settling';
  applyEquip(state, 'settle');
  const chars = combatCharacters(state);

  // 严格按 1→5 座位顺序：先计入该座位基础分，再立刻触发该座位的结算被动。
  // 这样被动对左侧已结算座位只影响下回合，对右侧未结算座位会立刻生效。
  const perCharacter: ScoreBreakdown['perCharacter'] = [];
  let base = 0;
  for (const char of chars) {
    const seatBase = char.baseScore + (state.levels[char.id] ?? 0) + (state.heroBonus[char.id] ?? 0);
    base += seatBase;
    perCharacter.push({ characterId: char.id, baseScore: seatBase });

    if ((state.levels[char.id] ?? 0) < 1) continue;
    const passives = passiveOf(state, char);
    for (const passive of passives) {
      if (passive.trigger !== 'onScoreSettlement') continue;
      const local: LocalContext = { moved: false, released: false, ownerId: char.id };
      const applicable = passive.effects.filter(
        (effect) => !effect.when || checkCondition(state, effect.when, local),
      );
      if (applicable.length === 0) continue;
      applyEffects(state, applicable, local, 'passive', {});
      log(state, `被动结算：${char.displayName}「${passive.text}」`);
    }
  }

  state.lastEvents = state.events.slice();
  const addPool = Math.max(0, base + state.scoreCard + state.scorePassive - state.scorePenalty);
  let product = state.multipliers.reduce((acc, value) => acc * value, 1);
  if (state.ranaTopPlayed && (state.levels['b5-e'] ?? 0) >= 3) {
    product *= 1.5;
    log(state, '野猫本色：本回合从牌库顶打出过牌，独立倍率 ×1.5。');
  }
  const mods = getEnemy(state.enemyId).mods;
  updateBossFactor(state);
  const enemyFactor = state.bossMultFactor;
  if (enemyFactor < 1) log(state, "敌方干扰：实时倍率 ×" + enemyFactor + " 生效。");

  const total = Math.floor(addPool * state.baseMultiplier * product * enemyFactor);

  const breakdown: ScoreBreakdown = {
    base,
    cardScore: state.scoreCard,
    passiveScore: state.scorePassive,
    penalty: state.scorePenalty,
    addPool,
    cardPool: Math.max(0, state.scoreCard + state.scorePassive - state.scorePenalty),
    baseMultiplier: state.baseMultiplier,
    multipliers: [...state.multipliers],
    bossMultFactor: state.bossMultFactor,
    total,
    perCharacter,
  };
  state.lastBreakdown = breakdown;
  state.totalScore += total;
  emitGameEvent(state, 'settle', {
    data: { total, addPool, baseMultiplier: state.baseMultiplier, totalScore: state.totalScore },
  });
  log(state, `本次演奏得分 ${total}（累计 ${state.totalScore} / ${state.targetScore}）。`);

  if (state.totalScore >= state.targetScore) {
    state.phase = 'won';
    const enemy = getEnemy(state.enemyId);
    const remainingTurns = Math.max(0, state.turnLimit - state.turn);
    const earlyBonus = earlyWinBonus(remainingTurns, enemy.kind);
    const relicGold = state.relics.reduce((sum, relicId) => {
      if (relicId === 'relic-piggy-bank') return sum + 10;
      const relic = getRelic(relicId);
      if (!relic) return sum;
      return (
        sum +
        relic.effects.reduce(
          (inner, effect) => (effect.kind === 'goldOnWin' ? inner + effect.amount : inner),
          0,
        )
      );
    }, 0);
    const reward: BattleReward = {
      baseGold: enemy.rewardGold,
      earlyBonus,
      remainingTurns,
      relicGold,
      totalGold: enemy.rewardGold + earlyBonus + relicGold,
    };
    state.gold += reward.totalGold;
    state.lastReward = reward;
    log(state, '达到目标分，演出成功！');
    if (earlyBonus > 0) {
      log(state, `提前 ${remainingTurns} 回合达成，额外获得 ${earlyBonus} 金币。`);
    }
    log(state, `获得金币 ${reward.totalGold}（基础 ${reward.baseGold} + 提前 ${reward.earlyBonus}）。`);
    return;
  }
  state.phase = 'player';
}

/** ---- 出牌 ---- */

function consumePending(state: CombatState, color: CardColor, local: LocalContext): void {
  const remaining: typeof state.pending = [];
  for (const buff of state.pending) {
    if (buff.colors.includes(color)) {
      if (buff.kind === 'score') addScore(state, buff.amount, 'card');
      else addBaseMultiplier(state, buff.amount);
    } else {
      remaining.push(buff);
    }
  }
  state.pending = remaining;
}

export function canPlay(state: CombatState, uid: string): boolean {
  return playBlockReason(state, uid) === null;
}

/** 返回不能打出的原因；可以打出时返回 null。 */
export function playBlockReason(state: CombatState, uid: string): string | null {
  if (state.phase !== 'player') return '现在不是出牌阶段';
  if (state.pendingDiscard > 0 || state.pendingMove > 0 || state.pendingRecover > 0) {
    return '请先处理当前的选择';
  }
  if (state.maxPlaysPerTurn !== null && state.stats.cardsPlayed >= state.maxPlaysPerTurn) {
    return '本回合出牌次数已用尽';
  }
  const card = state.hand.find((item) => item.uid === uid);
  if (!card) return '这张牌不在手牌里';
  if (card.locked) return '这张牌被雪豹封锁，本回合不可打出';
  const def = getCard(card.cardId);
  if (def.deployToBackstage && state.backstage.length >= state.backstageCap) {
    return '后台已满，无法装备';
  }
  if (def.effects.some((effect) => effect.kind === 'recoverFromDiscard')) {
    if (state.discard.length === 0) return '弃牌堆为空，无法回收';
    if (state.backstage.length >= state.backstageCap) return '后台已满，无法回收';
  }
  if (def.color === 'colorless') return '诅咒牌不能打出';
  if (def.cost.kind === 'moveHandToBackstage') {
    const others = state.hand.filter((item) => item.uid !== uid).length;
    if (others < def.cost.count) {
      return `需要 ${def.cost.count} 张其他手牌作为费用（当前 ${others} 张）`;
    }
    if (state.backstage.length + def.cost.count > state.backstageCap) {
      return '后台空位不足，无法支付置入费用';
    }
    return null;
  }
  if (def.cost.kind === 'discardBackstage' || def.cost.kind === 'exhaustBackstage') {
    const usable = backstageCostPool(state).length;
    return usable >= def.cost.count
      ? null
      : `需要从后台移出 ${def.cost.count} 张牌（状态牌不可作为费用，当前可移出 ${usable} 张）`;
  }
  if (def.cost.kind === 'releaseBackstage') {
    const usable = normalBackstage(state).length;
    return usable >= def.cost.count
      ? null
      : `需要解放后台 ${def.cost.count} 张牌（当前可解放 ${usable} 张）`;
  }
  if (def.requires) {
    const local: LocalContext = {
      moved: false,
      released: false,
      played: card,
      previousColor: state.stats.lastColor,
      ownerId: def.ownerId,
    };
    if (!checkCondition(state, def.requires, local)) return '未满足这张牌的打出条件';
  }
  return null;
}

/** 结算“先抽牌、后弃牌”的待选弃牌；返回实际弃掉的数量。 */
export function resolvePendingDiscard(state: CombatState, uids: readonly string[] = []): number {
  let done = 0;
  const limit = state.pendingDiscard;
  if (limit > 0 && state.hand.length === 0) {
    consumeChoice(state, 'discard', limit);
    log(state, '手牌为空，弃牌效果落空。');
    continueEffects(state);
    return 0;
  }
  for (const uid of uids) {
    if (done >= limit) break;
    if (discardCard(state, uid)) done++;
  }
  while (done < limit && state.hand.length > 0) {
    const first = state.hand[0];
    if (!first || !discardCard(state, first.uid)) break;
    done++;
  }
  consumeChoice(state, 'discard', done);
  continueEffects(state);
  return done;
}

/** 把一张手牌或弃牌堆的牌移入通用消耗区；后台牌需先离开后台。 */
function applyCanTabOnExhaust(state: CombatState): void {
  if (!state.relics.includes('relic-can-tab')) return;
  addBaseMultiplier(state, 0.1);
  log(state, '易拉环：一张牌被消耗，基础倍率 +0.1。');
}

export function exhaustCard(state: CombatState, uid: string): boolean {
  for (const zone of [state.hand, state.discard] as CardInstance[][]) {
    const index = zone.findIndex((item) => item.uid === uid);
    if (index < 0) continue;
    const [card] = zone.splice(index, 1);
    if (!card) return false;
    state.exhaust.push(card);
    state.exhaustedThisTurn = (state.exhaustedThisTurn ?? 0) + 1;
    dispatch(state, 'exhausted', { cardId: card.cardId });
    emitGameEvent(state, 'exhaust', { cardUid: card.uid, cardId: card.cardId });
    log(state, `「${getCard(card.cardId).name}」被消耗。`);
    return true;
  }
  return false;
}

/**
 * 把一张牌的复制品随机放入抽牌堆（M2.5）。
 * 复制品不继承强化/战斗成长；复制品不能再次被复制，避免无限套娃。
 */
export function copyCardToDrawPile(state: CombatState, uid: string): CardInstance | null {
  const zones = [state.hand, state.discard, state.backstage, state.drawPile];
  const card = zones.flat().find((item) => item.uid === uid);
  if (!card || card.createdInBattle) return null;
  const copy: CardInstance = {
    uid: `copy-${state.copySeq++}`,
    cardId: card.cardId,
    createdInBattle: true,
  };
  const rng = rngFromState(state.rng);
  const index = rng.int(state.drawPile.length + 1);
  state.rng = rng.state();
  state.drawPile.splice(index, 0, copy);
  emitGameEvent(state, 'cardCopied', {
    cardUid: copy.uid,
    cardId: copy.cardId,
    data: { from: card.uid },
  });
  log(state, `复制了「${getCard(card.cardId).name}」，放入抽牌堆。`);
  return copy;
}

/** 结算“从弃牌堆回收”：把指定实例置入后台顶部。 */
export function resolvePendingRecover(state: CombatState, uid: string): boolean {
  if (state.pendingRecover <= 0) return false;
  const index = state.discard.findIndex((item) => item.uid === uid);
  if (index < 0) return false;
  if (state.backstage.length >= state.backstageCap) {
    consumeChoice(state, 'recover', 1);
    log(state, '后台已满，回收效果落空。');
    continueEffects(state);
    return false;
  }
  const [card] = state.discard.splice(index, 1);
  if (!card) return false;
  const def = getCard(card.cardId);
  state.backstage.push(card);
  consumeChoice(state, 'recover', 1);
  log(state, `把弃牌堆的「${def.name}」置入后台。`);
  dispatch(state, 'backstageEntered', {
    color: def.color === 'colorless' ? undefined : (def.color as Color),
  });
  continueEffects(state);
  return true;
}

/** 处理“置入后台”的待选：从手牌选择一张放入后台。 */
export function resolvePendingMove(state: CombatState, uid: string): boolean {
  if (state.pendingMove <= 0) return false;
  if (state.backstage.length >= state.backstageCap) {
    consumeChoice(state, 'move', 1);
    log(state, '后台已满，置入效果落空。');
    continueEffects(state);
    return false;
  }
  if (!moveToBackstage(state, uid, state.pendingMovePosition ?? 'top')) return false;
  const def = getCard(normalBackstage(state)[normalBackstage(state).length - 1]!.cardId);
  consumeChoice(state, 'move', 1);
  log(state, `把「${def.name}」置入后台。`);
  dispatch(state, 'backstageEntered', {
    color: def.color === 'colorless' ? undefined : (def.color as Color),
  });
  continueEffects(state);
  return true;
}

export function playCard(
  state: CombatState,
  uid: string,
  options: PlayOptions = {},
): { ok: boolean; error?: string } {
  if (!options.fromTop) state.ranaResolving = false;
  if (state.phase !== 'player') return { ok: false, error: '当前不是玩家出牌阶段' };
  if (state.pendingDiscard > 0) return { ok: false, error: '请先选择要弃掉的手牌' };
  if (state.pendingRecover > 0) return { ok: false, error: '请先选择要回收的卡牌' };
  if (state.maxPlaysPerTurn !== null && state.stats.cardsPlayed >= state.maxPlaysPerTurn) {
    return { ok: false, error: '本回合出牌次数已达上限' };
  }
  const index = state.hand.findIndex((item) => item.uid === uid);
  if (index < 0) return { ok: false, error: '手牌中没有这张牌' };
  state.lastDiscardedCardId = undefined;
  const card = state.hand[index];
  if (!card) return { ok: false, error: '手牌中没有这张牌' };
  const def = getCard(card.cardId);
  if (def.color === 'colorless') return { ok: false, error: '这张牌无法打出' };
  const previousColor = state.stats.lastColor;
  if (def.requires) {
    const conditionLocal: LocalContext = {
      moved: false,
      released: false,
      played: card,
      previousColor,
      fromTop: options.fromTop,
      ownerId: def.ownerId,
    };
    if (!checkCondition(state, def.requires, conditionLocal)) {
      return { ok: false, error: '未满足这张牌的打出条件' };
    }
  }

  if (!canPlay(state, uid)) return { ok: false, error: '费用不足（没有可置入后台的其他手牌）' };

  const maskSnapshot = state.maskFirstCard
    ? {
        scoreCard: state.scoreCard,
        scorePassive: state.scorePassive,
        scorePenalty: state.scorePenalty,
        baseMultiplier: state.baseMultiplier,
        multipliers: [...state.multipliers],
      }
    : null;
  state.playingUid = uid;
  const local: LocalContext = { moved: false, released: false, played: card, previousColor, fromTop: options.fromTop, ownerId: def.ownerId };

  // 支付费用。
  if (def.cost.kind === 'moveHandToBackstage') {
    const candidates = state.hand
      .filter((item) => item.uid !== uid)
      .map((item) => item.uid);
    const chosen = (options.costUids ?? options.moveUids ?? candidates).filter((id) => candidates.includes(id));
    for (const costUid of chosen.slice(0, def.cost.count)) {
      if (moveToBackstage(state, costUid)) local.moved = true;
    }
    if (chosen.length < def.cost.count) {
      state.playingUid = null;
      return { ok: false, error: '费用支付失败' };
    }
  }

  if (def.cost.kind === 'releaseBackstage') {
    const picks = options.backstageCostUids ?? [];
    for (let i = 0; i < def.cost.count; i++) {
      releaseOne(state, 'discard', 'top', picks[i], true);
    }
    local.released = true;
    local.moved = true;
  }

  if (def.cost.kind === 'discardBackstage' || def.cost.kind === 'exhaustBackstage') {
    const usable = backstageCostPool(state).length;
    if (usable < def.cost.count) {
      state.playingUid = null;
      return { ok: false, error: '后台没有可作为费用的非状态牌' };
    }
    const destination = def.cost.kind === 'exhaustBackstage' ? 'exhaust' : 'discard';
    const picks = def.cost.position === 'choose' ? options.backstageCostUids ?? [] : [];
    for (let i = 0; i < def.cost.count; i++) {
      releaseOne(state, destination, def.cost.position ?? 'top', picks[i], true);
    }
    local.released = true;
    local.moved = true;
  }

  // 移出手牌并记录。
  const handIndex = state.hand.findIndex((item) => item.uid === uid);
  state.hand.splice(handIndex, 1);
  local.played = card;
  recordConditionPlay(state, def, local);
  state.stats.cardsPlayed += 1;
  if (state.relics.includes('relic-loudspeaker')) {
    addScore(state, 8, 'relic');
  }
  if (state.relics.includes('relic-citrus') && state.stats.cardsPlayed === 1) {
    addScore(state, 6, 'relic');
    log(state, '小柚子：本回合首张牌 +6 分。');
  }
  if (state.relics.includes('relic-horseshoe') && state.stats.cardsPlayed === 4) {
    drawCards(state, 1);
    log(state, '马蹄铁：本回合第 4 张牌，抽 1 张。');
  }
  updateBossFactor(state);
  const color = def.color as Color;
  const nextAllColor = state.nextAllColor === true;
  const allColor = (state.allColorUids?.includes(uid) ?? false) || nextAllColor;
  if (nextAllColor) {
    state.nextAllColor = false;
    if (!state.allColorUids?.includes(uid)) state.allColorUids = [...(state.allColorUids ?? []), uid];
  }
  const colorsThisCard: Color[] = allColor ? ['red', 'blue', 'yellow'] : [color];
  for (const playedColor of colorsThisCard) {
    state.stats.colorCount[playedColor] += 1;
    if (!state.stats.colors.includes(playedColor)) state.stats.colors.push(playedColor);
  }
  if (color !== 'red' && state.solo) {
    state.solo = false;
    log(state, '退出【独奏态】。');
  }
  if (color === 'red') {
    state.consecutiveRed = (state.consecutiveRed ?? 0) + 1;
    if (state.consecutiveRed === 2) dispatch(state, 'consecutiveRed', { count: 2 });
  } else {
    state.consecutiveRed = 0;
  }
  if (color === 'red' && (state.redCardFlatBonus ?? 0) > 0) {
    addScore(state, state.redCardFlatBonus ?? 0, 'card');
    log(state, `红牌固定分加成 +${state.redCardFlatBonus ?? 0}。`);
  }
  if (previousColor && previousColor !== color) {
    state.colorChangedThisTurn = (state.colorChangedThisTurn ?? 0) + 1;
    if (state.colorChangedThisTurn === 1 && state.relics.includes('relic-arm-guard')) {
      addBaseMultiplier(state, 0.15);
      log(state, '铁臂铠：本回合首次切换牌色，基础倍率 +0.15。');
    }
    dispatch(state, 'colorSwitch', { previousColor, color });
    applyEquip(state, 'colorSwitch');
  }
  state.stats.lastColor = color;
  state.sourceName = def.name;
  log(state, `打出「${def.name}」。`);
  const enemyMods = getEnemy(state.enemyId).mods;
  if (enemyMods?.flatPerCard) addScore(state, enemyMods.flatPerCard, 'card');
  if (enemyMods?.firstPlayFlat && state.stats.cardsPlayed === 1 && state.enemyId !== 'enemy-thursday') {
    addScore(state, enemyMods.firstPlayFlat, 'card');
    log(state, `敌人干扰：首张牌 ${enemyMods.firstPlayFlat} 分。`);
  }

  // 先处理“下一张”增益，再执行卡面效果。
  const scoreBefore = state.scoreCard;
  consumePending(state, def.color, local);
  while (state.nextCardMults.length > 0) {
    const factor = state.nextCardMults.shift();
    if (factor) addMultiplier(state, factor);
  }
  const permanentBonus = state.cardBonus[uid] ?? 0;
  if (permanentBonus !== 0) addScore(state, permanentBonus, 'card');
  const allCopiesBonus = state.cardIdBonus[def.id] ?? 0;
  if (allCopiesBonus !== 0) addScore(state, allCopiesBonus, 'card');
  // 休整点强化：红 +3 固定分，蓝 +1 抽牌，黄 +0.1 基础倍率。
  if (card.upgraded || state.upgradedCardIds.includes(def.id)) {
    if (def.color === 'red') addScore(state, 3, 'card');
    else if (def.color === 'blue') drawCards(state, 1);
    else if (def.color === 'yellow') addBaseMultiplier(state, 0.1);
    log(state, `「${def.name}」强化生效。`);
  }
  const tempoCount = state.backstage.filter((item) => item.cardId === 'card-v3-tempo').length;
  if (def.color === 'red' && tempoCount > 0) {
    addScore(state, tempoCount * 6, 'card');
    log(state, `节奏大师使「${def.name}」固定分 +${tempoCount * 6}。`);
  }
  if (def.color === 'red' && state.morale > 0) {
    addScore(state, state.morale * 2, 'card');
    log(state, `气势使「${def.name}」固定分 +${state.morale * 2}。`);
  }
  const tigerInvalid = getEnemy(state.enemyId).mods?.invalidSameColor === true && previousColor === def.color && state.stats.cardsPlayed > 1;
  if (tigerInvalid) {
    log(state, '【铜头铁臂】同色连打，这张牌完全无效。');
    present(state, { kind: 'ENEMY_TRIGGER', enemyName: '虎先锋', ruleTitle: '铜头铁臂', detailText: '连续同色，这张牌完全无效！' });
  }
  const effects = tigerInvalid ? [] : card.appraisal === 'fake'
    ? def.effects.map((effect, index) => (index === 0 && effect.kind === 'score' ? { ...effect, amount: 0 } : effect))
    : def.effects;
  applyEffects(state, effects, local, 'card', options, 0, {
    card,
    scoreBefore,
    previousColor,
  });
  if (state.effectCursor) return { ok: true };
  if (
    !tigerInvalid &&
    effects.length > 0 &&
    state.hand.length === 0 &&
    state.relics.includes('relic-broken-string') &&
    !state.onceFlags['relic:broken-string']
  ) {
    state.onceFlags['relic:broken-string'] = true;
    log(state, '断琴弦：打空手牌，最后一张牌额外结算一次。');
    applyEffects(state, effects, local, 'card', options, 0, {
      card,
      scoreBefore,
      previousColor,
    });
  }
  if (card.appraisal === 'real') {
    addScore(state, 6, 'card');
    log(state, `「${def.name}」鉴定为开门真品，额外 +6 固定分。`);
  }
  const wendyMods = getEnemy(state.enemyId).mods;
  if (wendyMods?.firstTwoPlaysBackstage && state.stats.cardsPlayed <= 2 && state.hand.length > 0) {
    const rng = rngFromState(state.rng);
    const pick = state.hand[rng.int(state.hand.length)]!;
    state.rng = rng.state();
    if (state.backstage.length < state.backstageCap) moveToBackstage(state, pick.uid, 'top');
    else {
      state.hand = state.hand.filter((item) => item.uid !== pick.uid);
      state.discard.push(pick);
    }
    log(state, `【狂风骤起】将手中的【${getCard(pick.cardId).name}】吹入后台。`);
    presentEnemy(state, '狂风骤起', `前两张牌后，将「${getCard(pick.cardId).name}」吹入后台。`);
  }
  if (maskSnapshot) {
    state.scoreCard = maskSnapshot.scoreCard;
    state.scorePassive = maskSnapshot.scorePassive;
    state.scorePenalty = maskSnapshot.scorePenalty;
    state.baseMultiplier = maskSnapshot.baseMultiplier;
    state.multipliers = maskSnapshot.multipliers;
    state.maskFirstCard = false;
    log(state, '假面：本回合首张牌不产生得分与倍率。');
  }
  finishCardPlay(state, def, card, scoreBefore, previousColor);
  updateBossFactor(state);
  presentScore(state);
  return { ok: true };
}

/** 卡面效果全部执行完后，结算“打出”的善后动作。 */
function finishCardPlay(
  state: CombatState,
  def: CardDef,
  card: CardInstance,
  scoreBefore: number,
  previousColor: Color | null,
): void {
  state.playedThisTurn.push({
    cardId: def.id,
    color: def.color,
    scoreDelta: state.scoreCard - scoreBefore,
  });
  const mods = getEnemy(state.enemyId).mods;
  if (state.composerBuff && state.stats.cardsPlayed % 2 === 0) {
    addScore(state, state.composerBuff.score, 'card');
    addBaseMultiplier(state, state.composerBuff.baseMult);
  }
  if (mods?.firstTwoHalf && state.stats.cardsPlayed <= 2) {
    const delta = state.scoreCard - scoreBefore;
    if (delta > 0) {
      state.scoreCard = scoreBefore + Math.floor(delta / 2);
      log(state, '东海帝王的领跑：前两张牌固定分减半。');
    }
  }
  if (mods?.sameColorZero && previousColor === def.color && state.stats.cardsPlayed > 1) {
    state.scoreCard = Math.min(state.scoreCard, scoreBefore);
    present(state, { kind: 'ENEMY_TRIGGER', enemyName: enemyById.get(state.enemyId)?.name ?? '敌人', ruleTitle: '铜头铁臂', detailText: '连续同色，本张固定分归零！' });
    log(state, '同色连击被弹反，本张基础分归零。');
  }
  if (state.hand.length <= 2) dispatch(state, 'handAtMost', { count: state.hand.length });
  emitGameEvent(state, 'cardPlayed', {
    cardUid: card.uid,
    cardId: def.id,
    data: { color: def.color },
  });
  const forcedBackstage =
    mods?.firstPlayToBackstage === true &&
    state.stats.cardsPlayed === 1 &&
    state.backstage.length < state.backstageCap;
  if (forcedBackstage || (def.deployToBackstage && state.backstage.length < state.backstageCap)) {
    if (forcedBackstage) {
      present(state, { kind: 'CARD_FORCE_MOVE', cardId: card.cardId, direction: 'TO_BACKSTAGE', sourceLabel: '敌人强制吹入后台' });
      presentEnemy(state, '后台吃人', `「${def.name}」被强制放入后台。`);
    }
    card.countdown = def.countdown ?? card.countdown;
    state.backstage.push(card);
    emitGameEvent(state, 'backstageEntered', { cardUid: card.uid, cardId: def.id });
    dispatch(state, 'backstageEntered', { cardId: def.id });
  } else if (def.exhaust) {
    state.exhaust.push(card);
    emitGameEvent(state, 'exhaust', { cardUid: card.uid, cardId: def.id });
  } else {
    state.discard.push(card);
  }
  if (state.nextRedToTop && def.color === 'red' && card.uid !== state.nextRedToTopSourceUid) {
    state.discard = state.discard.filter((item) => item.uid !== card.uid);
    state.exhaust = state.exhaust.filter((item) => item.uid !== card.uid);
    state.backstage = state.backstage.filter((item) => item.uid !== card.uid);
    state.drawPile.unshift(card);
    state.nextRedToTop = false;
    state.nextRedToTopSourceUid = undefined;
    log(state, `「${def.name}」结算后回到抽牌堆顶。`);
  }

  dispatch(state, 'cardPlayed', {
    color: def.color as Color,
    previousColor: previousColor ?? undefined,
    count: state.stats.cardsPlayed,
  });
  if (state.stats.cardsPlayed === 3) applyEquip(state, 'thirdCard');
  if (def.color === 'yellow') applyEnemyFirstYellowCard(state);
  applyEnemyAfterFirstCard(state);
  if (mods?.thirdPlayDiscard && state.stats.cardsPlayed === 3) {
    discardRandom(state);
    releaseOne(state, 'discard');
    log(state, '乌萨奇暴走：随机弃 1 张并解放后台顶。');
    presentEnemy(state, '兔兔暴走', '第 3 张牌后随机弃 1 张，并解放后台顶。');
  }
  state.effectCursor = null;
  state.playingUid = null;
}

/** 玩家完成一次待选目标后，继续执行卡面剩余效果。 */
function continueEffects(state: CombatState): void {
  const cursor = state.effectCursor;
  if (!cursor) return;
  if (state.pendingMove > 0 || state.pendingRecover > 0 || state.pendingDiscard > 0) return;
  state.effectCursor = null;
  const local: LocalContext = {
    moved: cursor.moved,
    released: cursor.released,
    played: cursor.card,
    previousColor: cursor.previousColor ?? null,
  };
  applyEffects(state, cursor.effects, local, cursor.source, cursor.options, cursor.index, {
    card: cursor.card,
    scoreBefore: cursor.scoreBefore,
    previousColor: cursor.previousColor,
  });
  if (state.effectCursor) return;
  if (cursor.card) {
    finishCardPlay(state, getCard(cursor.card.cardId), cursor.card, cursor.scoreBefore, cursor.previousColor ?? 'red');
  }
}

/** 只读：按当前状态估算本次演奏得分（不触发被动、不写状态）。 */
/** 判断这张牌若现在打出，是否有条件效果会被触发（用于卡面流光）。 */
export function cardConditionGlow(state: CombatState, def: CardDef, ownerId?: string): boolean {
  const hasConditional = def.effects.some((effect) => Boolean(effect.when));
  if (!hasConditional) return false;
  const saved = state.stats;
  const stats = structuredClone(saved);
  stats.cardsPlayed += 1;
  if (def.color !== 'colorless') {
    stats.colorCount[def.color] = (stats.colorCount[def.color] ?? 0) + 1;
    if (!stats.colors.includes(def.color)) stats.colors.push(def.color);
  }
  state.stats = stats;
  const local = {
    moved: false,
    released: false,
    ownerId,
    played: { uid: 'preview', cardId: def.id } as CardInstance,
    previousColor: saved.lastColor ?? null,
  };
  const hit = def.effects.some((effect) => effect.when && checkCondition(state, effect.when, local));
  state.stats = saved;
  return hit;
}

export function characterConditionGlow(state: CombatState, charId: string, index: number): boolean {
  if (state.phase !== 'player') return false;
  if ((state.levels[charId] ?? 0) < 1) return false;
  const c = getCharacter(charId);
  const remaining = (passiveId: string): number => {
    const passive = passiveOf(state, c).find((item) => item.id === passiveId);
    if (!passive) return 0;
    if (passive.maxPerTurn) return Math.max(0, passive.maxPerTurn - (state.triggerCounts?.[passive.id] ?? 0));
    if (passive.oncePerTurn) return state.onceFlags[passive.id] ? 0 : 1;
    return Number.POSITIVE_INFINITY;
  };
  if (charId === 'b5-a') {
    return remaining('passive-b5-a-discard') > 0
      && state.hand.some((item) => item.cardId === 'card-v3-pebble');
  }
  if (charId === 'b5-b') return index === 2;
  if (charId === 'b5-c') {
    return (state.levels[charId] ?? 0) >= 3 && normalBackstage(state).length >= 3;
  }
  if (charId === 'b5-d') {
    return state.stats.cardsPlayed === 2 && remaining('passive-b5-d-lv1') > 0;
  }
  if (charId === 'b5-e') {
    return remaining('passive-b5-e-lv1') > 0
      && state.hand.some((item) => getCard(item.cardId).color === 'red');
  }
  return false;
}



export function previewScore(state: CombatState): {
  total: number;
  base: number;
  addPool: number;
} {
  const chars = combatCharacters(state);
  const base = chars.reduce(
    (sum, char) => sum + char.baseScore + (state.levels[char.id] ?? 0) + (state.heroBonus[char.id] ?? 0),
    0,
  );
  const addPool = Math.max(0, base + state.scoreCard + state.scorePassive - state.scorePenalty);
  const product = state.multipliers.reduce((acc, value) => acc * value, 1);
  return { total: Math.floor(addPool * state.baseMultiplier * product * (state.bossMultFactor ?? 1)), base, addPool };
}

/** 只读预览：按当前状态模拟打出该牌，返回本次演奏总分的预计变化。 */
export function previewPlayDelta(state: CombatState, uid: string): number | null {
  const clone = structuredClone(state);
  const before = previewScore(clone).total;
  if (!playCard(clone, uid).ok) return null;
  for (let guard = 0; guard < 4; guard += 1) {
    let acted = false;
    if (clone.pendingDiscard > 0 && clone.hand.length > 0) {
      resolvePendingDiscard(clone, [clone.hand[0]!.uid]);
      acted = true;
    } else if (clone.pendingMove > 0 && clone.hand.length > 0) {
      resolvePendingMove(clone, clone.hand[0]!.uid);
      acted = true;
    } else if (clone.pendingRecover > 0 && clone.discard.length > 0) {
      resolvePendingRecover(clone, clone.discard[0]!.uid);
      acted = true;
    }
    if (!acted) break;
  }
  return previewScore(clone).total - before;
}

/** ---- 只读视图 ---- */

export function getCombatView(state: CombatState): CombatView {
  return {
    turn: state.turn,
    phase: state.phase,
    totalScore: state.totalScore,
    targetScore: state.targetScore,
    turnLimit: state.turnLimit,
    hand: [...state.hand],
    drawCount: state.drawPile.length,
    discardCount: state.discard.length,
    backstage: [...state.backstage],
    backstageCap: state.backstageCap,
    log: [...state.log],
    gold: state.gold,
    lastReward: state.lastReward ? { ...state.lastReward } : null,
  };
}
