import { resolvePendingDiscard, resolvePendingMove, resolvePendingRecover } from './combat/engine';
/**
 * 自动化游戏测试接口（TestHarness）。
 *
 * 面向脚本/自动化测试：按名称创建固定场景、按 cardId 出牌、读取状态、重置。
 * 不接触任何生产存档；当前尚无存档系统，后续由 StoragePort 隔离。
 */
import {
  canPlay,
  createCombat,
  endTurn,
  getCombatView,
  playCard,
} from './combat/engine';
import type { CombatState, CombatView, PlayOptions } from './combat/types';
import type { BandId } from './data/types';

export interface HarnessScenario {
  id: string;
  name: string;
  bandId: BandId;
  enemyId: string;
  seed: number;
  deckCardIds?: string[];
}

export const HARNESS_SCENARIOS: readonly HarnessScenario[] = [
  {
    id: 'b1-practice',
    name: '第一队 vs 空旷练习室',
    bandId: 'b1',
    enemyId: 'enemy-practice-room',
    seed: 1001,
  },
  {
    id: 'b2-metronome',
    name: '第二队 vs 失控的节拍器',
    bandId: 'b2',
    enemyId: 'enemy-metronome',
    seed: 1002,
  },
  {
    id: 'b3-stage-gear',
    name: '第三队 vs 沉重的舞台设备',
    bandId: 'b3',
    enemyId: 'enemy-stage-gear',
    seed: 1003,
  },
  {
    id: 'b4-boss',
    name: '第四队 vs 严厉的指挥家',
    bandId: 'b4',
    enemyId: 'boss-conductor',
    seed: 1004,
  },
];

export function findScenario(id: string): HarnessScenario {
  const scenario = HARNESS_SCENARIOS.find((item) => item.id === id);
  if (!scenario) throw new Error(`未知测试场景：${id}`);
  return scenario;
}

export class CombatHarness {
  private state: CombatState;
  readonly scenario: HarnessScenario;

  constructor(scenarioId: string) {
    this.scenario = findScenario(scenarioId);
    this.state = this.fresh();
  }

  private fresh(): CombatState {
    const { bandId, enemyId, seed, deckCardIds } = this.scenario;
    return createCombat({ bandId, enemyId, seed, deckCardIds });
  }

  reset(): void {
    this.state = this.fresh();
  }

  view(): CombatView {
    return getCombatView(this.state);
  }

  /** 只读快照（深拷贝），用于断言与复现。 */
  snapshot(): CombatState {
    return JSON.parse(JSON.stringify(this.state)) as CombatState;
  }

  playByCardId(cardId: string, options?: PlayOptions): { ok: boolean; error?: string } {
    const entry = this.state.hand.find((card) => card.cardId === cardId);
    if (!entry) return { ok: false, error: `手牌中没有 ${cardId}` };
    const result = playCard(this.state, entry.uid, options);
    this.resolveChoices();
    return result;
  }

  /** 测试接口：自动处理所有待选目标，保持战斗可继续。 */
  resolveChoices(): void {
    while (this.state.pendingRecover > 0 && this.state.discard.length > 0) {
      resolvePendingRecover(this.state, this.state.discard[0]!.uid);
    }
    while (this.state.pendingMove > 0 && this.state.hand.length > 0) {
      resolvePendingMove(this.state, this.state.hand[0]!.uid);
    }
    if (this.state.pendingDiscard > 0) resolvePendingDiscard(this.state);
  }

  canPlayCardId(cardId: string): boolean {
    const entry = this.state.hand.find((card) => card.cardId === cardId);
    return entry ? canPlay(this.state, entry.uid) : false;
  }

  endTurn(): void {
    endTurn(this.state);
  }
}
