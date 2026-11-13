import { describe, expect, it } from 'vitest';
import { canPlay, resolvePendingDiscard, resolvePendingMove, resolvePendingRecover } from '../src/game/combat/engine';
import { closeShop } from '../src/game/run/shop';
import {
  allocateExp,
  availableNodes,
  chooseNode,
  chooseReward,
  createRun,
  currentCombat,
  runEndTurn,
  runPlayCard,
} from '../src/game/run/run';
import {
  chooseEventOption,
  closeEvent,
  currentEvent,
  eventDef,
  optionAvailable,
  resolveEventCard,
  resolveEventCharacter,
  resolveEventRemove,
} from '../src/game/run/events';
import { chooseRestAction, closeRest, resolveRestCharacter } from '../src/game/run/rest';

function resolveEvent(run: ReturnType<typeof createRun>): void {
  const ev = currentEvent(run);
  const def = ev ? eventDef(ev.defId) : undefined;
  if (!def) return;
  const leave = def.options.find((option) => option.effects.length === 0);
  const option = leave ?? def.options.find((item) => optionAvailable(run, item)) ?? def.options[0];
  if (!option) return;
  chooseEventOption(run, option.id);
  if (run.event?.stage === 'pickCard') resolveEventCard(run, run.event.cardChoices[0]!);
  if (run.event?.stage === 'pickCharacter') resolveEventCharacter(run, run.characterIds[0]!);
  if (run.event?.stage === 'pickRemove') resolveEventRemove(run, run.deckCardIds[0]!);
  closeEvent(run);
}

function resolveRest(run: ReturnType<typeof createRun>): void {
  chooseRestAction(run, 'train');
  resolveRestCharacter(run, run.characterIds[0]!);
  closeRest(run);
}

const TEAMS = [
  { bandId: 'b1', characterIds: ['b1-a', 'b1-b', 'b1-c', 'b1-d', 'b1-e'] },
  { bandId: 'b2', characterIds: ['b2-a', 'b2-b', 'b2-c', 'b2-d', 'b2-e'] },
  { bandId: 'b3', characterIds: ['b3-a', 'b3-b', 'b3-c', 'b3-d', 'b3-e'] },
  { bandId: 'b4', characterIds: ['b4-a', 'b4-b', 'b4-c', 'b4-d', 'b4-e'] },
] as const;

/** 简单策略：每个可打出的牌都打，否则结束回合。 */
function playBattle(run: ReturnType<typeof createRun>): void {
  let guard = 0;
  let playsThisTurn = 0;
  let turn = -1;
  while (run.phase === 'battle' && guard < 800) {
    guard++;
    const state = currentCombat(run);
    if (state.turn !== turn) {
      turn = state.turn;
      playsThisTurn = 0;
    }
    if (state.pendingRecover > 0 && state.discard.length > 0) {
      resolvePendingRecover(state, state.discard[0]!.uid);
      continue;
    }
    if (state.pendingMove > 0) {
      if (state.hand.length > 0 && state.backstage.length < state.backstageCap) {
        resolvePendingMove(state, state.hand[0]!.uid);
        continue;
      }
      runEndTurn(run);
      continue;
    }
    if (state.pendingDiscard > 0) {
      resolvePendingDiscard(state);
      continue;
    }
    // 简单策略每回合最多打 12 张，避免调度牌无限循环。
    const playable = playsThisTurn < 12 ? state.hand.find((card) => canPlay(state, card.uid)) : undefined;
    if (playable) {
      const result = runPlayCard(run, playable.uid);
      if (!result.ok) {
        console.info('play failed', playable.uid, result.error, 'turn', state.turn, 'hand', state.hand.length);
        break;
      }
      playsThisTurn++;
      continue;
    }
    runEndTurn(run);
  }
  if (guard >= 800) {
    const st = currentCombat(run);
    console.info('STUCK', st.turn, st.phase, st.pendingMove, st.pendingRecover, st.pendingDiscard, st.hand.length, st.backstage.length, st.backstageCap);
  }
  expect(guard).toBeLessThan(800);
}

describe('第一幕整局模拟', () => {
  it('1000 局都能正常结束，并输出胜率与深度分布', { timeout: 120_000 }, () => {
    let runs = 0;
    let wins = 0;
    let totalLayers = 0;
    let totalBattles = 0;
    let totalGold = 0;
    const reason = new Map<string, number>();

    for (const team of TEAMS) {
      for (let seed = 1; seed <= 250; seed++) {
        runs++;
        const run = createRun({ seed: seed * 104729, bandId: team.bandId, characterIds: [...team.characterIds] });
        let guard = 0;
        while (
          guard++ < 60 &&
          (run.phase === 'map' ||
            run.phase === 'battle' ||
            run.phase === 'reward' ||
            run.phase === 'event' ||
            run.phase === 'rest' ||
            run.phase === 'shop')
        ) {
          if (run.phase === 'map') {
            const next = availableNodes(run).find(() => true);
            expect(next).toBeTruthy();
            expect(chooseNode(run, next!.id).ok).toBe(true);
          } else if (run.phase === 'battle') {
            totalBattles++;
            playBattle(run);
            if (run.phase === 'battle') break;
          } else if (run.phase === 'event') {
            resolveEvent(run);
          } else if (run.phase === 'rest') {
            resolveRest(run);
          } else if (run.phase === 'shop') {
            closeShop(run);
          } else {
            // 经验优先给下一个还没满级的角色。
            while (run.expPool > 0) {
              const target = run.characterIds.find((id) => (run.charExp[id] ?? 0) < 5);
              if (!target) break;
              const result = allocateExp(run, target, 1);
              if (!result.ok) break;
            }
            chooseReward(run, run.rewardOptions[0] ?? null);
          }
        }
        expect(guard).toBeLessThan(60);
        expect(['won', 'lost']).toContain(run.phase);
        if (run.phase === 'won') wins++;
        totalGold += run.gold;
        totalLayers += run.layer + 1;
        reason.set(run.phase, (reason.get(run.phase) ?? 0) + 1);
      }
    }

    console.info(
      `整局模拟：${runs} 局，胜利 ${wins}（${((wins / runs) * 100).toFixed(1)}%），` +
        `平均战斗 ${(totalBattles / runs).toFixed(2)} 场，平均金币 ${(totalGold / runs).toFixed(1)}，` +
        `平均到达 ${(totalLayers / runs).toFixed(2)} 层`,
    );
    expect(runs).toBe(1000);
    expect(wins).toBeGreaterThanOrEqual(0);
    expect(wins).toBeLessThanOrEqual(runs);
    expect(totalBattles / runs).toBeGreaterThan(1);
    expect([...reason.keys()]).toContain('lost');
  });
});
