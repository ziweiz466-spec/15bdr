/**
 * 单局流程：路线图 → 战斗 → 奖励 → 下一层；精英/Boss 掉落遗物。
 *
 * 纯逻辑，不依赖 DOM。战斗本身仍由 `src/game/combat/engine.ts` 负责。
 */
import { createRng, seedFromNumber, streamSeed, type RngStream } from '../../core/rng';
import { content } from '../../content';
import type { CardDef } from '../data/types';
import { buildStartingDeck } from '../draft/deck';
import { createCombat, endTurn, playCard, resolvePendingRecover } from '../combat/engine';
import type { CombatState } from '../combat/types';
import { generateMap, nodeAt, type MapNode } from './map';
import { startEvent } from './events';
import { startRest } from './rest';
import { startShop } from './shop';
import { levelForExp } from './level';
import { isV32PoolCard } from '../data/pool';
import type { RunConfig, RunPhase, RunState } from './types';

const EXP_BY_KIND = { normal: 0, elite: 1, boss: 2 } as const;

const commonPool: CardDef[] = content.cards.filter((card) => card.rewardPool === 'common' && isV32PoolCard(card));
const rarePool: CardDef[] = content.cards.filter((card) => card.rewardPool === 'rare' && isV32PoolCard(card));
const legendaryPool: CardDef[] = content.cards.filter((card) => card.rewardPool === 'legendary' && isV32PoolCard(card));

function charactersByIds(ids: string[]) {
  return ids.map((id) => {
    const char = content.characters.find((item) => item.id === id);
    if (!char) throw new Error(`未知角色：${id}`);
    return char;
  });
}

function charactersOf(bandId: RunState['bandId']) {
  const band = content.bands.find((item) => item.id === bandId);
  if (!band) throw new Error(`未知乐队：${bandId}`);
  return charactersByIds(band.characterIds);
}

function streamRng(run: RunState, stream: RngStream) {
  const counter = run.rngCounters[stream] ?? 0;
  run.rngCounters[stream] = counter + 1;
  return createRng(streamSeed(run.masterSeed, stream, counter));
}

function combatSeed(run: RunState): number {
  return streamSeed(run.masterSeed, 'combat', run.layer + 1);
}

function entryCombat(run: RunState, node: MapNode): CombatState {
  const passiveOverrides: Record<string, ReturnType<typeof resolveLv3Passives>> = {};
  for (const charId of run.characterIds) {
    const passives = resolveLv3Passives(run, charId);
    if (passives.length > 0) passiveOverrides[charId] = passives;
  }
  return createCombat({
    seed: combatSeed(run),
    bandId: run.bandId,
    characterIds: run.characterIds,
    enemyId: node.enemyId,
    deck: run.deck.map((ref) => ({ ...ref })),
    deckCardIds: [...run.deckCardIds],
    levels: { ...run.levels },
    characterBaseBonus: { ...(run.characterBaseBonus ?? {}) },
    passiveOverrides,
    relics: [...run.relics],
    upgradedCardIds: [...run.upgradedCardIds],
    cardIdBonus: { ...(run.cardIdBonus ?? {}) },
  });
}

export function createRun(config: RunConfig): RunState {
  const characterIds = config.characterIds ?? charactersOf(config.bandId).map((char) => char.id);
  if (characterIds.length !== 5) throw new Error('队伍必须恰好 5 人');
  const chars = charactersByIds(characterIds);
  const deckCardIds = [...buildStartingDeck(chars, content.fixedCards)];
  const deck = deckCardIds.map((cardId, index) => ({ uid: `d${index}`, cardId }));
  const masterSeed = config.masterSeed ?? seedFromNumber(config.seed);
  return {
    seed: config.seed,
    masterSeed,
    rngCounters: { map: 0, card: 0, relic: 0, event: 0, combat: 0 },
    bandId: config.bandId,
    characterIds: [...characterIds],
    phase: 'map',
    layer: -1,
    nodeId: null,
    visitedPath: [],
    gold: 0,
    expPool: 1,
    charExp: {},
    lv2Chosen: [],
    lv3Chosen: {},
    pendingLevel: null,
    lv2Offer: [],
    levelupFrom: null,
    levels: {},
    deck,
    deckCardIds,
    uidSeq: deckCardIds.length,
    upgradedCardIds: [],
    relics: [],
    map: generateMap(streamSeed(masterSeed, 'map')),
    rewardOptions: [],
    lastRelic: null,
    pendingRelic: null,
    relicResolved: false,
    relicChoice: null,
    lastExp: 0,
    lastGold: 0,
    combat: null,
    event: null,
    rest: null,
    shop: null,
  };
}

/** 当前可选的下一层节点。 */
export function availableNodes(run: RunState): MapNode[] {
  if (run.phase !== 'map') return [];
  const current = currentNode(run);
  if (!current) return run.map[0] ?? [];
  if (!current.next) return run.map[run.layer + 1] ?? [];
  const all = run.map.flat();
  return current.next
    .map((id) => all.find((node) => node.id === id))
    .filter((node): node is MapNode => Boolean(node));
}

export function currentNode(run: RunState): MapNode | null {
  if (run.layer < 0 || !run.nodeId) return null;
  return nodeAt(run.map, run.layer, run.nodeId) ?? null;
}

/** 选择一个节点并开始战斗。 */
export function chooseNode(run: RunState, nodeId: string): { ok: boolean; error?: string } {
  if (run.phase !== 'map') return { ok: false, error: '当前不在路线选择阶段' };
  const reachable = availableNodes(run).some((node) => node.id === nodeId);
  if (!reachable) return { ok: false, error: '该节点不可达' };
  const node = nodeAt(run.map, run.layer + 1, nodeId);
  if (!node) return { ok: false, error: '该节点不可达' };
  run.layer = node.layer;
  run.nodeId = node.id;
  if (!run.visitedPath) run.visitedPath = [];
  if (!run.visitedPath.includes(node.id)) run.visitedPath.push(node.id);
  run.combat = null;
  run.rewardOptions = [];
  run.lastRelic = null;
  if (node.kind === 'chest') {
    return startChest(run, node);
  }
  if (node.kind === 'event') {
    return startEvent(run, node);
  }
  if (node.kind === 'rest') {
    return startRest(run, node);
  }
  if (node.kind === 'shop') {
    return startShop(run);
  }
  run.combat = entryCombat(run, node);
  run.phase = 'battle';
  return { ok: true };
}

export type ChestTier = 'small' | 'locked' | 'mimic';

/** ? 箱档位：70% 小箱、20% 上锁箱、10% 宝箱怪。 */
export function chestTierForRoll(roll: number): ChestTier {
  if (roll < 0.7) return 'small';
  if (roll < 0.9) return 'locked';
  return 'mimic';
}

/** ? 箱：按档位进入对应事件。 */
function startChest(run: RunState, node: MapNode): { ok: boolean; error?: string } {
  const tier = chestTierForRoll(streamRng(run, 'event').next());
  if (tier === 'mimic') {
    const pool = content.enemies.filter((enemy) => enemy.kind === 'elite');
    if (pool.length === 0) return { ok: false, error: '没有可用的宝箱怪' };
    node.kind = 'elite';
    node.chestMimic = true;
    node.enemyId = streamRng(run, 'event').pick(pool).id;
    run.combat = entryCombat(run, node);
    run.phase = 'battle';
    return { ok: true };
  }
  node.kind = 'event';
  node.eventId = tier === 'small' ? 'ev-chest-small' : 'ev-chest-locked';
  return startEvent(run, node);
}

export function currentCombat(run: RunState): CombatState {
  if (!run.combat) throw new Error('当前没有进行中的战斗');
  return run.combat;
}

/** 战斗结束后调用；胜利则进入奖励/通关，失败则结束本局。 */
export function settleBattle(run: RunState): void {
  const combat = run.combat;
  if (!combat || run.phase !== 'battle') return;
  if (combat.phase === 'lost') {
    run.phase = 'lost';
    return;
  }
  if (combat.phase !== 'won') return;

  const node = currentNode(run);
  if (
    !node ||
    node.kind === 'event' ||
    node.kind === 'chest' ||
    node.kind === 'rest' ||
    node.kind === 'shop'
  ) return;
  const kind = node.kind;
  const enemy = content.enemies.find((item) => item.id === combat.enemyId);

  run.gold += combat.gold;
  run.lastGold = combat.gold;
  run.lastExp = EXP_BY_KIND[enemy?.kind ?? kind];
  run.expPool += run.lastExp;

  if (run.relics.includes('relic-scorebook')) {
    const reds = run.deck.filter((ref) => {
      const card = content.cards.find((item) => item.id === ref.cardId);
      return card?.color === 'red';
    });
    if (reds.length > 0) {
      const rng = streamRng(run, 'card');
      const picked = rng.pick(reds).cardId;
      run.cardIdBonus ??= {};
      run.cardIdBonus[picked] = (run.cardIdBonus[picked] ?? 0) + 4;
    }
  }

  if (kind === 'elite') {
    run.pendingRelic = node.chestMimic ? rollRelic(run, 'rare') : rollRelic(run);
    run.lastRelic = run.pendingRelic;
    run.relicResolved = false;
    if (node.chestMimic) {
      run.gold += 40;
      run.lastGold += 40;
    }
  } else if (kind === 'boss') {
    run.lastRelic = rollRelic(run);
    if (run.lastRelic) run.relics.push(run.lastRelic);
  }

  if (kind === 'boss') {
    run.phase = 'won';
    return;
  }

  run.phase = 'reward';
  run.rewardOptions = rollRewardOptions(run, kind);
}

function rollRelic(run: RunState, rarity?: 'common' | 'uncommon' | 'rare'): string | null {
  const owned = new Set(run.relics);
  const pool = content.relics.filter(
    (relic) =>
      relic.active !== false &&
      !owned.has(relic.id) &&
      (!rarity || relic.rarity === rarity),
  );
  if (pool.length === 0) return null;
  const rng = streamRng(run, 'relic');
  return rng.pick(pool).id;
}

function rollRewardOptions(run: RunState, kind: 'normal' | 'elite'): string[] {
  const rng = streamRng(run, 'card');
  const unlocked = (run.unlockedRareCardIds ?? [])
    .map((id) => content.cards.find((card) => card.id === id))
    .filter((card): card is (typeof content.cards)[number] => Boolean(card));
  let source = kind === 'elite' ? [...rarePool, ...unlocked] : commonPool;
  if (kind === 'elite' && legendaryPool.length > 0 && rng.next() < 0.15) {
    source = legendaryPool;
  }
  const picked = rng.shuffle([...source]).slice(0, 2).map((card) => card.id);
  const unlockedChars = run.lv2Chosen
    .map((id) => content.characters.find((char) => char.id === id))
    .filter((char): char is (typeof content.characters)[number] => Boolean(char));
  const exclusive = unlockedChars.flatMap((char) => char.lv2Cards ?? []);
  const thirdPool = exclusive.length > 0 ? exclusive : source.map((card) => card.id);
  const third = rng.shuffle([...thirdPool]).find((id) => !picked.includes(id));
  if (third) picked.push(third);
  return picked;
}

/** 领取或跳过待领取遗物。 */
export function claimRelic(run: RunState, take: boolean): void {
  if (!run.pendingRelic) return;
  const relicId = run.pendingRelic;
  if (take) {
    run.relics.push(relicId);
    if (relicId === 'relic-new-strings') {
      const reds = run.deck.filter((ref) => {
        const card = content.cards.find((item) => item.id === ref.cardId);
        return card?.color === 'red';
      });
      if (reds.length > 0) {
        run.relicChoice = { kind: 'red-upgrade', uids: reds.map((ref) => ref.uid) };
      }
    } else if (relicId === 'relic-old-case' && run.deck.length > 1) {
      run.relicChoice = { kind: 'remove', uids: run.deck.map((ref) => ref.uid) };
    }
  }
  run.pendingRelic = null;
  run.relicResolved = true;
}

/** 处理新琴弦/旧琴盒的卡牌选择；uid 为 null 表示跳过。 */
export function resolveRelicChoice(run: RunState, uid: string | null): void {
  const choice = run.relicChoice;
  if (!choice) return;
  if (uid && choice.uids.includes(uid)) {
    const index = run.deck.findIndex((ref) => ref.uid === uid);
    const ref = run.deck[index];
    if (ref && choice.kind === 'red-upgrade') {
      run.cardIdBonus ??= {};
      run.cardIdBonus[ref.cardId] = (run.cardIdBonus[ref.cardId] ?? 0) + 6;
    }
    if (ref && choice.kind === 'remove') {
      run.deck.splice(index, 1);
      const defIndex = run.deckCardIds.indexOf(ref.cardId);
      if (defIndex >= 0) run.deckCardIds.splice(defIndex, 1);
    }
  }
  run.relicChoice = null;
}

/** 选择奖励卡；传 null 表示跳过。随后回到路线图。 */
export function chooseReward(run: RunState, cardId: string | null): void {
  if (run.phase !== 'reward') return;
  if (cardId) {
    if (!run.rewardOptions.includes(cardId)) throw new Error('奖励卡不在本次候选中');
    run.deck.push({ uid: `r${run.uidSeq++}`, cardId });
    run.deckCardIds.push(cardId);
  }
  run.rewardOptions = [];
  run.lastRelic = null;
  run.phase = 'map';
  run.combat = null;
}

export type { RunPhase };

export { levelForExp, expToNextLevel } from './level';

/**
 * 把经验池中的经验分配给角色。
 * `levels` 存角色实际等级（0–3），战斗引擎按每级 +1 基础分计算。
 */
export function allocateExp(
  run: RunState,
  charId: string,
  amount = 1,
): { ok: boolean; error?: string } {
  if (run.phase !== 'reward' && run.phase !== 'map' && run.phase !== 'event') {
    return { ok: false, error: '只能在路线、奖励或事件界面分配经验' };
  }
  if (amount <= 0) return { ok: false, error: '经验数量必须大于 0' };
  if (!charactersByIds(run.characterIds).some((char) => char.id === charId)) {
    return { ok: false, error: '角色不在当前乐队' };
  }
  const current = run.charExp[charId] ?? 0;
  if (current >= 6) return { ok: false, error: '该角色已满级' };
  if (run.expPool < amount) return { ok: false, error: '经验池不足' };
  const next = Math.min(6, current + amount);
  run.charExp[charId] = next;
  run.levels[charId] = levelForExp(next);
  if (current < 1 && next >= 1) {
    const char = charactersByIds([charId])[0];
    for (const cardId of char?.starterCards ?? []) {
      run.deck.push({ uid: `r${run.uidSeq++}`, cardId });
      run.deckCardIds.push(cardId);
    }
  }
  run.expPool -= next - current;
  queueLevelChoice(run, charId);
  return { ok: true };
}

/** 休整特训：不经过经验池，直接给一名角色 1 点排练点，并走统一升级队列。 */
export function grantTraining(run: RunState, charId: string): { ok: boolean; error?: string } {
  if (!charactersByIds(run.characterIds).some((char) => char.id === charId)) {
    return { ok: false, error: '角色不在当前乐队' };
  }
  const current = run.charExp[charId] ?? 0;
  if (current >= 6) return { ok: false, error: '该角色已满级' };
  const next = Math.min(6, current + 1);
  run.charExp[charId] = next;
  run.levels[charId] = levelForExp(next);
  if (current < 1 && next >= 1) {
    const char = charactersByIds([charId])[0];
    for (const cardId of char?.starterCards ?? []) {
      run.deck.push({ uid: `r${run.uidSeq++}`, cardId });
      run.deckCardIds.push(cardId);
    }
  }
  queueLevelChoice(run, charId);
  return { ok: true };
}

/** 经验达到 2/3 级门槛时，排队一次升级选择。 */
function queueLevelChoice(run: RunState, charId: string): void {
  if (run.pendingLevel) return;
  const char = charactersByIds([charId])[0];
  const level = levelForExp(run.charExp[charId] ?? 0);
  if (level >= 2 && char?.lv2Cards?.length && !run.lv2Chosen.includes(charId)) {
    run.pendingLevel = { characterId: charId, level: 2 };
    const rng = createRng(streamSeed(run.masterSeed, 'card', run.uidSeq * 331 + 97));
    run.lv2Offer = rng.shuffle([...char.lv2Cards]).slice(0, 3);
  } else if (level >= 3 && char?.lv3Options?.length && !run.lv3Chosen[charId]) {
    run.pendingLevel = { characterId: charId, level: 3 };
  }
  if (run.pendingLevel) {
    run.levelupFrom =
      run.phase === 'reward' || run.phase === 'rest' || run.phase === 'event' ? run.phase : null;
    run.phase = 'levelup';
  }
}

/** LV2 三选一：把选中的专属卡加入卡组。 */
export function chooseLv2Card(run: RunState, cardId: string): { ok: boolean; error?: string } {
  const pending = run.pendingLevel;
  if (!pending || pending.level !== 2) return { ok: false, error: '当前没有待选的 LV2 奖励' };
  if (!run.lv2Offer.includes(cardId)) return { ok: false, error: '这张卡不在本次三选一中' };
  if (run.lv2Chosen.includes(pending.characterId)) return { ok: false, error: '已经选过 LV2 卡' };
  run.deck.push({ uid: `r${run.uidSeq++}`, cardId });
  run.deckCardIds.push(cardId);
  run.lv2Chosen.push(pending.characterId);
  finishLevelChoice(run);
  return { ok: true };
}

/** LV3 二选一：记录被动升级选项，战斗开始时替换基础被动。 */
export function chooseLv3Option(run: RunState, optionId: string): { ok: boolean; error?: string } {
  const pending = run.pendingLevel;
  if (!pending || pending.level !== 3) return { ok: false, error: '当前没有待选的 LV3 奖励' };
  const char = charactersByIds([pending.characterId])[0];
  if (!char?.lv3Options?.some((option) => option.id === optionId)) {
    return { ok: false, error: '这个升级不属于该角色' };
  }
  run.lv3Chosen[pending.characterId] = optionId;
  const rares = char.lv3Cards ?? [];
  if (rares.length > 0) {
    run.unlockedRareCardIds = [...new Set([...(run.unlockedRareCardIds ?? []), ...rares])];
  }
  finishLevelChoice(run);
  return { ok: true };
}

function finishLevelChoice(run: RunState): void {
  const from = run.levelupFrom;
  run.pendingLevel = null;
  run.lv2Offer = [];
  run.levelupFrom = null;
  run.phase = from ?? 'map';
  // 若经验已经越过下一档，继续排队下一次选择。
  for (const charId of run.characterIds) {
    if (!run.pendingLevel) queueLevelChoice(run, charId);
  }
}

/** LV3 选择后返回完整被动列表（旧单条 passive 兼容）。 */
export function resolveLv3Passives(run: RunState, characterId: string): import('../data/types').PassiveDef[] {
  const optionId = run.lv3Chosen[characterId];
  if (!optionId) return [];
  const option = charactersByIds([characterId])[0]?.lv3Options?.find((item) => item.id === optionId);
  if (!option) return [];
  if (option.passives?.length) return option.passives;
  return option.passive ? [option.passive] : [];
}

/** 兼容旧调用：返回第一条被动。 */
export function resolveLv3Passive(
  run: RunState,
  characterId: string,
): import('../data/types').PassiveDef | undefined {
  return resolveLv3Passives(run, characterId)[0];
}

/** 便捷封装：出牌并同步战斗结果。 */
export function runPlayCard(run: RunState, uid: string, options?: Parameters<typeof playCard>[2]) {
  const combat = currentCombat(run);
  const result = playCard(combat, uid, options ?? {});
  while (result.ok && combat.pendingRecover > 0 && combat.discard.length > 0) {
    resolvePendingRecover(combat, combat.discard[0]!.uid);
  }
  if (result.ok) settleBattle(run);
  return result;
}

/** 便捷封装：结束回合并同步战斗结果。 */
export function runEndTurn(run: RunState): void {
  endTurn(currentCombat(run));
  settleBattle(run);
}
