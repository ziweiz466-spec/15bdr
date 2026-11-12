/**
 * 单局流程：连续战斗、金币与经验、战斗后卡牌奖励。
 *
 * 纯逻辑，不依赖 DOM。战斗本身仍由 `src/game/combat/engine.ts` 负责。
 */
import { createRng } from '../../core/rng';
import { content } from '../../content';
import type { BandId, CardDef } from '../data/types';
import { buildStartingDeck } from '../draft/deck';
import { createCombat, endTurn, playCard } from '../combat/engine';
import type { CombatState } from '../combat/types';
import type { RunConfig, RunPhase, RunState } from './types';

/** 第一幕原型固定三场普通战；后续由地图决定。 */
export const RUN_ENEMY_IDS = [
  'enemy-practice-room',
  'enemy-metronome',
  'enemy-stage-gear',
] as const;

const EXP_BY_KIND = { normal: 1, elite: 2, boss: 2 } as const;

const rewardPool: CardDef[] = content.cards.filter((card) => card.rewardPool === 'common');

function charactersOf(bandId: BandId) {
  const band = content.bands.find((item) => item.id === bandId);
  if (!band) throw new Error(`未知乐队：${bandId}`);
  return band.characterIds.map((id) => {
    const char = content.characters.find((item) => item.id === id);
    if (!char) throw new Error(`未知角色：${id}`);
    return char;
  });
}

function combatSeed(run: Pick<RunState, 'seed' | 'battleIndex'>): number {
  return (run.seed + run.battleIndex * 1009) >>> 0;
}

function entryCombat(run: RunState): CombatState {
  return createCombat({
    seed: combatSeed(run),
    bandId: run.bandId,
    enemyId: RUN_ENEMY_IDS[run.battleIndex] ?? RUN_ENEMY_IDS[0],
    deckCardIds: [...run.deckCardIds],
    levels: { ...run.levels },
  });
}

export function createRun(config: RunConfig): RunState {
  const chars = charactersOf(config.bandId);
  const deck = [...buildStartingDeck(chars, content.fixedCards)];
  const run: RunState = {
    seed: config.seed,
    bandId: config.bandId,
    battleIndex: 0,
    phase: 'battle',
    gold: 0,
    expPool: 0,
    levels: {},
    deckCardIds: deck,
    enemyIds: [...RUN_ENEMY_IDS],
    rewardOptions: [],
    lastExp: 0,
    lastGold: 0,
    combat: null,
  };
  run.combat = entryCombat(run);
  return run;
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

  const enemy = content.enemies.find((item) => item.id === combat.enemyId);
  run.gold += combat.gold;
  run.lastGold = combat.gold;
  run.lastExp = EXP_BY_KIND[enemy?.kind ?? 'normal'];
  run.expPool += run.lastExp;

  if (run.battleIndex >= run.enemyIds.length - 1) {
    run.phase = 'won';
    return;
  }
  run.phase = 'reward';
  run.rewardOptions = rollRewardOptions(run);
}

function rollRewardOptions(run: RunState): string[] {
  const rng = createRng((run.seed + run.battleIndex * 7919 + 17) >>> 0);
  const pool = rng.shuffle([...rewardPool]);
  return pool.slice(0, 3).map((card) => card.id);
}

/** 选择奖励卡；传 null 表示跳过。随后进入下一场或结算通关。 */
export function chooseReward(run: RunState, cardId: string | null): void {
  if (run.phase !== 'reward') return;
  if (cardId) {
    if (!run.rewardOptions.includes(cardId)) throw new Error('奖励卡不在本次候选中');
    run.deckCardIds.push(cardId);
  }
  run.rewardOptions = [];
  run.battleIndex += 1;
  run.phase = 'battle';
  run.combat = entryCombat(run);
}

export type { RunPhase };

/** 便捷封装：出牌并同步战斗结果。 */
export function runPlayCard(run: RunState, uid: string, options?: Parameters<typeof playCard>[2]) {
  const result = playCard(currentCombat(run), uid, options ?? {});
  if (result.ok) settleBattle(run);
  return result;
}

/** 便捷封装：结束回合并同步战斗结果。 */
export function runEndTurn(run: RunState): void {
  endTurn(currentCombat(run));
  settleBattle(run);
}
